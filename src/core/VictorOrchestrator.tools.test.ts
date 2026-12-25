import { describe, expect, it, vi } from 'vitest';
import { ActivityManager } from './ActivityManager.js';
import { VictorOrchestrator } from './VictorOrchestrator.js';
import { Logger } from './Logger.js';
import { ConversationStore } from '../conversations/ConversationStore.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { ProjectManager } from '../projects/ProjectManager.js';
import { MemoryManager } from '../memory/MemoryManager.js';
import { KnowledgeIndex } from '../knowledge/KnowledgeIndex.js';
import { PathManager } from '../storage/PathManager.js';
import { ActionRegistry } from '../actions/ActionRegistry.js';
import type { ActionDefinition } from '../actions/action.js';
import type { ActionRunner } from '../actions/ActionRunner.js';
import type { AIRouter } from '../ai/AIRouter.js';
import type { GenerateRequest } from '../ai/types.js';

/**
 * The reply path, with actions offered alongside it.
 *
 * These exercise the seam added to `respond`: that tools reach the model,
 * that a proposed call runs through the runner rather than around it, and
 * that a reply with no runner is exactly the reply it always was.
 */

const testAction = (id: string): ActionDefinition =>
  ({
    id,
    label: id,
    group: 'workspace',
    summary: `Does ${id}.`,
    parameters: { note: { type: 'string', description: 'a note', required: false } },
    permission: null,
    confirmation: 'none',
    reversible: true,
    appliesTo: [],
    describe: () => id,
    run: async () => ({ message: 'done' }),
  }) as ActionDefinition;

interface Turn {
  text?: string;
  toolCalls?: Array<{ id: string; name: string; arguments: string }>;
}

async function makeContext(options: { turns: Turn[]; withRunner: boolean }) {
  const kv = new MemoryKeyValueStore();
  const logger = new Logger('test', { level: 'ERROR', sinks: [] });
  const settings = new SettingsManager({ store: kv, logger });
  await settings.load();

  const conversations = new ConversationStore({ store: kv, settings, logger });
  const paths = new PathManager({ root: 'E:/Victor' });
  const projects = new ProjectManager({ store: kv, logger, paths });
  const memory = new MemoryManager({ store: kv, settings, logger });
  const knowledge = new KnowledgeIndex({ store: kv, projects, logger });

  const actions = new ActionRegistry();
  actions.register(testAction('notepad.write'));

  const ran: Array<{ id: string; params: unknown }> = [];
  const run = vi.fn(async (id: string, params: unknown) => {
    ran.push({ id, params });
    return { status: 'ok' as const, action: id, message: `${id} done` };
  });
  const runner = { run } as unknown as ActionRunner;

  const requests: GenerateRequest[] = [];
  const turns = [...options.turns];
  const answer = (messages: unknown, _req: unknown, maybeTools: unknown) => {
    // `generate` takes tools third; `stream` takes them fourth.
    const tools = Array.isArray(maybeTools) ? maybeTools : undefined;
    requests.push({ model: 'test', messages: messages as never, ...(tools ? { tools } : {}) });
    const turn = turns.shift() ?? { text: 'Nothing more.' };
    return {
      text: turn.text ?? '',
      toolCalls: turn.toolCalls ?? [],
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
    generate: async (messages: unknown, req: unknown, tools: unknown) => answer(messages, req, tools),
    stream: async (messages: unknown, req: unknown, _onChunk: unknown, tools: unknown) =>
      answer(messages, req, tools),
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
    actions,
    ...(options.withRunner ? { runner } : {}),
  });
  const conversation = await conversations.create();

  return {
    ran,
    run,
    requests,
    ask: (text: string) => orchestrator.submit({ text, conversationId: conversation.id }),
  };
}

describe('a reply that can act', () => {
  it('offers the registry to the model', async () => {
    const { ask, requests } = await makeContext({
      turns: [{ text: 'Done thinking.' }],
      withRunner: true,
    });
    await ask('why is the sky blue');
    expect(JSON.stringify(requests[0]?.tools)).toContain('notepad__write');
  });

  // Shown its own replies with "sir" in each, a model starts adding its own.
  it('never shows the model the address that was added to its replies', async () => {
    const { ask, requests } = await makeContext({
      turns: [{ text: 'It scatters blue light.' }, { text: 'Less of it.' }],
      withRunner: false,
    });
    expect((await ask('why is the sky blue')).text).toBe('It scatters blue light, sir.');
    await ask('and at sunset');

    const past = (requests[1]?.messages ?? []).filter((message) => message.role === 'assistant');
    expect(past.map((message) => message.content)).toContain('It scatters blue light.');
    expect(past.map((message) => message.content)).not.toContain('It scatters blue light, sir.');
  });

  // Offering a tool that cannot be run is worse than offering none.
  it('offers nothing when there is no runner to run it', async () => {
    const { ask, requests } = await makeContext({
      turns: [{ text: 'Done thinking.' }],
      withRunner: false,
    });
    await ask('why is the sky blue');
    // Empty, not absent: dropping an empty list before the wire is the
    // router's job, and `toolCalls.test.ts` pins it there.
    expect(requests[0]?.tools ?? []).toEqual([]);
  });

  it('runs a proposed action through the runner and answers afterwards', async () => {
    const { ask, ran } = await makeContext({
      turns: [
        { toolCalls: [{ id: 'c1', name: 'notepad__write', arguments: '{"note":"hi"}' }] },
        { text: 'Written it down.' },
      ],
      withRunner: true,
    });
    const response = await ask('what is your opinion on jazz');
    expect(ran).toEqual([{ id: 'notepad.write', params: { note: 'hi' } }]);
    expect(response.plainText).toContain('Written it down.');
  });

  it('sends the proposal and its result back on the next round', async () => {
    const { ask, requests } = await makeContext({
      turns: [
        { toolCalls: [{ id: 'c1', name: 'notepad__write', arguments: '{}' }] },
        { text: 'Done.' },
      ],
      withRunner: true,
    });
    await ask('what is your opinion on jazz');
    const second = requests[1]?.messages ?? [];
    expect(second.some((m) => m.role === 'assistant')).toBe(true);
    expect(second.find((m) => m.role === 'tool')?.toolCallId).toBe('c1');
  });

  it('does not run anything when the model only answers', async () => {
    const { ask, run } = await makeContext({
      turns: [{ text: 'No action needed.' }],
      withRunner: true,
    });
    await ask('why is the sky blue');
    expect(run).not.toHaveBeenCalled();
  });

  it('survives arguments that are not valid JSON', async () => {
    const { ask, run } = await makeContext({
      turns: [
        { toolCalls: [{ id: 'c1', name: 'notepad__write', arguments: '{"note": ' }] },
        { text: 'Sorry about that.' },
      ],
      withRunner: true,
    });
    const response = await ask('what is your opinion on jazz');
    expect(run).not.toHaveBeenCalled();
    expect(response.plainText).toContain('Sorry about that.');
  });
});
