import { describe, expect, it, vi } from 'vitest';

import { ActivityManager } from './ActivityManager.js';
import { Logger } from './Logger.js';
import { VictorOrchestrator } from './VictorOrchestrator.js';
import { ConversationStore } from '../conversations/ConversationStore.js';
import { KnowledgeIndex } from '../knowledge/KnowledgeIndex.js';
import { MemoryManager } from '../memory/MemoryManager.js';
import { ProjectManager } from '../projects/ProjectManager.js';
import { RoutineMemory } from '../routine/RoutineMemory.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { PathManager } from '../storage/PathManager.js';
import type { AIRouter } from '../ai/AIRouter.js';

/**
 * Routine memory, through the orchestrator.
 *
 * The pure pieces are covered in `src/routine`. What these cover is the
 * wiring, which is the part that silently does nothing: an observation
 * recorder hooked to the wrong place records nothing and every unit test
 * still passes.
 */

let clockNow = new Date(2026, 10, 30, 9, 0).getTime();

async function makeContext() {
  const kv = new MemoryKeyValueStore();
  const logger = new Logger('test', { level: 'ERROR', sinks: [] });
  const settings = new SettingsManager({ store: kv, logger });
  await settings.load();

  const conversations = new ConversationStore({ store: kv, settings, logger });
  const paths = new PathManager({ root: 'E:/Victor' });
  const projects = new ProjectManager({ store: kv, logger, paths });
  const memory = new MemoryManager({ store: kv, settings, logger });
  const knowledge = new KnowledgeIndex({ store: kv, projects, logger });
  const routine = new RoutineMemory({ store: kv, clock: () => clockNow });

  const prompts: string[] = [];
  const asked: string[] = [];
  const reply = (messages: unknown) => {
    asked.push(JSON.stringify((messages as Array<{ content: string }>).slice(1)));
    const first = (messages as Array<{ role: string; content: string }>)[0];
    prompts.push(first?.content ?? '');
    return {
      text: 'A reply.',
      toolCalls: [],
      model: 'test-model',
      inferenceProvider: 'test',
      usage: { inputTokens: null, outputTokens: null },
      stopReason: null,
      requestedModel: 'test-model',
      requestedProvider: 'test',
      substituted: false,
      capabilityLoss: null,
      attempts: [],
    };
  };

  const ai = {
    describeSelection: () => ({ provider: { id: 'test', location: 'cloud' }, model: null }),
    generate: async (messages: unknown) => reply(messages),
    stream: async (messages: unknown) => reply(messages),
  } as unknown as AIRouter;

  const orchestrator = new VictorOrchestrator({
    settings,
    conversations,
    activity: new ActivityManager(),
    projects,
    memory,
    knowledge,
    logger,
    ai,
    routine,
  });

  const conversation = await conversations.create();
  const say = (text: string) =>
    orchestrator.submit({ conversationId: conversation.id, text });

  const shown = async () => (await conversations.get(conversation.id))!.messages.at(-1)!;

  return { say, routine, prompts, asked, shown };
}

describe('recording what happened', () => {
  /**
   * The hook is on `lastAction` changing, not on each of the thirty-odd
   * sites that record one. If it were ever moved to the wrong place it
   * would record nothing and every unit test in `src/routine` would still
   * pass, which is exactly why this test exists.
   */
  it('records what the user opened, by name and not by handler', async () => {
    const { say, routine } = await makeContext();
    await say('open the notepad');

    // One use is not a habit, so the observation is checked by supplying
    // the three that make it one.
    expect(await routine.habits()).toEqual([]);
    for (const day of [23, 24, 25]) {
      await routine.observe('notepad', new Date(2026, 10, day, 9, 5).getTime());
    }

    // 'notepad', not 'navigate'. The tool that handled it routes every
    // destination, so its own name would collapse them all into one label
    // and the only habit anyone could ever have would be "uses Victor".
    expect((await routine.habits()).map((h) => h.capability)).toEqual(['notepad']);
  });

  it('tells two destinations apart', async () => {
    const { say, routine } = await makeContext();
    await say('open the notepad');
    await say('open my files');

    for (const day of [23, 24, 25]) {
      await routine.observe('notepad', new Date(2026, 10, day, 9, 5).getTime());
      await routine.observe('files', new Date(2026, 10, day, 9, 5).getTime());
    }

    expect((await routine.habits()).map((h) => h.capability).sort()).toEqual([
      'files',
      'notepad',
    ]);
  });

  it('records nothing for a turn that used no capability', async () => {
    const { say, routine } = await makeContext();
    await say('why is the sky blue');

    for (const day of [23, 24, 25]) {
      await routine.observe('weather', new Date(2026, 10, day, 9, 5).getTime());
    }
    // Three uses on three days is still short of the four-occurrence floor,
    // so nothing the reply path did can have added a fourth.
    expect(await routine.habits()).toEqual([]);
  });
});

describe('asking before remembering', () => {
  it('asks about a preference instead of saving it', async () => {
    const { say, routine } = await makeContext();
    const response = await say('I prefer short answers');

    expect(response.text).toContain('Want me to remember that');
    expect(response.text).toContain('I prefer short answers');
    expect(await routine.preferences()).toEqual([]);
  });

  /**
   * The chat draws what is stored. The question was only ever in the returned
   * text, which nothing but the voice reads, so typed conversations never
   * showed it and every test here still passed.
   */
  it('puts the question where the chat can show it', async () => {
    const { say, shown } = await makeContext();
    await say('I prefer short answers');
    expect((await shown()).aside).toBe('Want me to remember that - "I prefer short answers"?');
    expect((await shown()).text).not.toContain('remember');
  });

  it('answers a yes itself, and shows that', async () => {
    const { say, shown, asked } = await makeContext();
    await say('I prefer short answers');
    const before = asked.length;
    await say('yes');
    expect((await shown()).text).toMatch(/^Noted - I'll keep that in mind, (sir|boss)\.$/);
    expect(asked.length).toBe(before);
  });

  it('never shows the model the question, so it cannot answer for it', async () => {
    const { say, asked } = await makeContext();
    await say('I prefer short answers');
    await say('why is the sky blue');
    expect(asked.at(-1)).not.toContain('Want me to remember');
  });

  it('does not ask after carrying out an order, or about being called sir', async () => {
    const { say, shown } = await makeContext();
    await say('stop the timer now');
    expect((await shown()).aside).toBeUndefined();
    await say('stop calling me boss');
    expect((await shown()).aside).toBeUndefined();
  });

  it('saves it on yes', async () => {
    const { say, routine } = await makeContext();
    await say('I prefer short answers');
    const response = await say('yes');

    expect(response.text).toContain("I'll keep that in mind");
    expect((await routine.preferences()).map((p) => p.text)).toEqual(['I prefer short answers']);
  });

  it('remembers a no, and never asks again', async () => {
    const { say, routine } = await makeContext();
    await say('I prefer short answers');
    const no = await say('no');

    expect(no.text).toContain("I won't");
    expect(await routine.preferences()).toEqual([]);

    const again = await say('I prefer short answers');
    expect(again.text).not.toContain('Want me to remember');
  });

  /**
   * A person who has moved on has not said no. Recording one would stop
   * Victor ever asking about it again.
   */
  it('drops the question when they move on instead of answering', async () => {
    const { say, routine } = await makeContext();
    await say('I prefer short answers');
    await say('open the notepad');

    expect(await routine.preferences()).toEqual([]);
    const again = await say('I prefer short answers');
    expect(again.text).toContain('Want me to remember');
  });

  /**
   * The second statement drops the first question rather than stacking on
   * it, so a later "yes" is never ambiguous about which it answers. The
   * dropped one is not treated as refused: it can be asked about again.
   */
  it('drops the open question when a second preference arrives', async () => {
    const { say, routine } = await makeContext();
    await say('I prefer short answers');
    const second = await say('I hate being asked twice');

    expect(second.text).toContain('I hate being asked twice');
    expect(second.text).not.toContain('short answers');

    await say('yes');
    expect((await routine.preferences()).map((p) => p.text)).toEqual([
      'I hate being asked twice',
    ]);
  });
});

describe('what reaches the model', () => {
  it('says nothing about routine when there is nothing to say', async () => {
    const { say, prompts } = await makeContext();
    await say('why is the sky blue');

    expect(prompts[0]).not.toContain('WHAT YOU KNOW ABOUT HOW THEY WORK');
  });

  it('puts a confirmed preference in the prompt, labelled as told', async () => {
    const { say, prompts } = await makeContext();
    await say('I prefer short answers');
    await say('yes');
    await say('why is the sky blue');

    const prompt = prompts.at(-1)!;
    expect(prompt).toContain('WHAT YOU KNOW ABOUT HOW THEY WORK');
    expect(prompt).toContain('They have told you:');
    expect(prompt).toContain('I prefer short answers');
  });

  it('labels a habit as a guess, and says not to act on it unasked', async () => {
    const { say, routine, prompts } = await makeContext();
    for (const day of [23, 24, 25, 26]) {
      await routine.observe('weather', new Date(2026, 10, day, 8, 5).getTime());
    }
    await say('why is the sky blue');

    const prompt = prompts.at(-1)!;
    expect(prompt).toContain('not something they said');
    expect(prompt).toContain('do not act on it unasked');
    expect(prompt).toContain('weather');
  });
});

describe('without a routine memory at all', () => {
  it('behaves exactly as it did', async () => {
    const kv = new MemoryKeyValueStore();
    const logger = new Logger('test', { level: 'ERROR', sinks: [] });
    const settings = new SettingsManager({ store: kv, logger });
    await settings.load();
    const conversations = new ConversationStore({ store: kv, settings, logger });
    const paths = new PathManager({ root: 'E:/Victor' });
    const projects = new ProjectManager({ store: kv, logger, paths });

    const orchestrator = new VictorOrchestrator({
      settings,
      conversations,
      activity: new ActivityManager(),
      projects,
      memory: new MemoryManager({ store: kv, settings, logger }),
      knowledge: new KnowledgeIndex({ store: kv, projects, logger }),
      logger,
      ai: {
        describeSelection: () => ({ provider: { id: 'test', location: 'cloud' }, model: null }),
        generate: vi.fn(async () => ({
          text: 'A reply.',
          toolCalls: [],
          model: 'm',
          inferenceProvider: 'test',
          usage: { inputTokens: null, outputTokens: null },
          stopReason: null,
          requestedModel: 'm',
          requestedProvider: 'test',
          substituted: false,
          capabilityLoss: null,
          attempts: [],
        })),
        stream: vi.fn(async () => ({
          text: 'A reply.',
          toolCalls: [],
          model: 'm',
          inferenceProvider: 'test',
          usage: { inputTokens: null, outputTokens: null },
          stopReason: null,
          requestedModel: 'm',
          requestedProvider: 'test',
          substituted: false,
          capabilityLoss: null,
          attempts: [],
        })),
      } as unknown as AIRouter,
    });

    const conversation = await conversations.create();
    const response = await orchestrator.submit({
      conversationId: conversation.id,
      text: 'I prefer short answers',
    });

    expect(response.text).not.toContain('Want me to remember');
  });
});
