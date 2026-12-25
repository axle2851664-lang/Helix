import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivityManager } from './ActivityManager.js';
import { VictorOrchestrator } from './VictorOrchestrator.js';
import { Logger } from './Logger.js';
import { ConversationStore } from '../conversations/ConversationStore.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { PathManager } from '../storage/PathManager.js';
import { ProjectManager } from '../projects/ProjectManager.js';
import { MemoryManager } from '../memory/MemoryManager.js';
import { KnowledgeIndex } from '../knowledge/KnowledgeIndex.js';

/**
 * Asking for an Ollama model by name, end to end.
 *
 * The matcher is tested on its own in models/localNames.test.ts. This
 * is the other half: that saying it to Victor reaches the router and
 * pins the model, rather than falling through to the cloud catalogue
 * and being ignored.
 */

function routerWith(installed: readonly string[]) {
  const setPreferredModel = vi.fn();
  return {
    setPreferredModel,
    registry: { byProvider: (id: string) => (id === 'ollama' ? installed.map((m) => ({ id: m })) : []) },
    describeSelection: () => ({
      model: { id: installed[0] ?? 'none', name: installed[0] ?? 'none' },
      provider: { name: 'Ollama', location: 'local' },
      reason: 'An ordinary request.',
    }),
  };
}

async function makeContext(ai: unknown) {
  const kv = new MemoryKeyValueStore();
  const logger = new Logger('test', { level: 'ERROR', sinks: [] });
  const settings = new SettingsManager({ store: kv, logger });
  await settings.load();

  const conversations = new ConversationStore({ store: kv, settings, logger });
  const projects = new ProjectManager({ store: kv, logger, paths: new PathManager({ root: 'E:/Victor' }) });
  const orchestrator = new VictorOrchestrator({
    settings,
    conversations,
    activity: new ActivityManager(),
    projects,
    memory: new MemoryManager({ store: kv, settings, logger }),
    knowledge: new KnowledgeIndex({ store: kv, projects, logger }),
    logger,
    ai: ai as never,
  });
  const conversation = await conversations.create();
  return { orchestrator, settings, conversation };
}

describe('asking for a local model by name', () => {
  const INSTALLED = ['llama3.1:8b', 'qwen2.5-coder:14b'];
  let router: ReturnType<typeof routerWith>;
  let context: Awaited<ReturnType<typeof makeContext>>;

  beforeEach(async () => {
    router = routerWith(INSTALLED);
    context = await makeContext(router);
  });

  const ask = (text: string) =>
    context.orchestrator.submit({ text, conversationId: context.conversation.id });

  it('pins the model that was named', async () => {
    const response = await ask('use llama');
    expect(router.setPreferredModel).toHaveBeenCalledWith('llama3.1:8b');
    expect(response.text).toContain('llama3.1:8b');
  });

  it('says it runs on this machine', async () => {
    const response = await ask('switch to qwen');
    expect(response.text).toMatch(/on this machine/i);
  });

  it('pins the other one when that is the one named', async () => {
    await ask('use qwen');
    expect(router.setPreferredModel).toHaveBeenCalledWith('qwen2.5-coder:14b');
  });

  /* The cloud catalogue must still work; local is tried first, not instead. */
  it('still switches to a cloud model by name', async () => {
    await ask('switch to Sonnet');
    expect(router.setPreferredModel).not.toHaveBeenCalled();
    expect(context.settings.get('languageModel')).not.toBe('mistral-5-flash');
  });

  it('does not pin anything for a model that is not installed', async () => {
    await ask('use gemma');
    expect(router.setPreferredModel).not.toHaveBeenCalled();
  });
});

describe('when the request cannot be acted on', () => {
  const ask = async (text: string, installed: readonly string[]) => {
    const router = routerWith(installed);
    const context = await makeContext(router);
    const response = await context.orchestrator.submit({
      text,
      conversationId: context.conversation.id,
    });
    return { text: response.text, router };
  };

  /*
    Silence here would be the worst answer: the person can see the
    model is installed, so saying nothing reads as Victor being broken.
  */
  it('asks which one when two share a family', async () => {
    const { text, router } = await ask('use llama', ['llama3.1:8b', 'llama3.1:70b']);
    expect(text).toMatch(/Which one, (sir|boss)\?/);
    expect(router.setPreferredModel).not.toHaveBeenCalled();
  });

  it('picks it once the size is given', async () => {
    const { router } = await ask('use llama 70b', ['llama3.1:8b', 'llama3.1:70b']);
    expect(router.setPreferredModel).toHaveBeenCalledWith('llama3.1:70b');
  });
});
