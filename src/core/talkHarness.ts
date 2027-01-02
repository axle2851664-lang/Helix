import { desktopActions } from '../actions/desktop.js';
import { ActionRegistry } from '../actions/ActionRegistry.js';
import { ActionRunner } from '../actions/ActionRunner.js';
import { webActions } from '../actions/web.js';
import type { AIRouter } from '../ai/AIRouter.js';
import type { ChatMessage } from '../ai/types.js';
import { ConversationStore } from '../conversations/ConversationStore.js';
import { Desktop } from '../desktop/Desktop.js';
import { FakeDesktop } from '../desktop/FakeDesktop.js';
import { Feed } from '../desktop/Feed.js';
import { KnowledgeIndex } from '../knowledge/KnowledgeIndex.js';
import { MemoryManager } from '../memory/MemoryManager.js';
import { NotepadManager } from '../notepad/NotepadManager.js';
import { ProjectManager } from '../projects/ProjectManager.js';
import { PermissionManager } from '../security/PermissionManager.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { PathManager } from '../storage/PathManager.js';
import type { SearchResult } from '../web/types.js';
import { WebResearch } from '../web/WebResearch.js';
import { ActivityManager } from './ActivityManager.js';
import { Logger } from './Logger.js';
import { Recall } from '../conversations/Recall.js';
import { VictorOrchestrator, type OrchestratorOptions } from './VictorOrchestrator.js';

/**
 * A whole conversation with Victor, for tests: the real orchestrator, tools,
 * permissions and search, with stand-ins for the model, the web and the
 * desktop. `think` is the model, given everything it was sent.
 */
export async function conversation(think: (messages: readonly ChatMessage[], tools: readonly unknown[]) => { text?: string; toolCalls?: Array<{ name: string; arguments: unknown }> } = () => ({ text: 'Noted.' }), also: Partial<Pick<OrchestratorOptions, 'running' | 'stage' | 'recall' | 'chemistry' | 'vision' | 'photos' | 'earth' | 'solid' | 'paint' | 'spatial' | 'bus'>> & { local?: boolean; recalls?: boolean } = {}) {
  const store = new MemoryKeyValueStore();
  const logger = new Logger('test', { level: 'ERROR', sinks: [] });
  const settings = new SettingsManager({ store, logger });
  await settings.load();
  const conversations = new ConversationStore({ store, settings, logger });
  const projects = new ProjectManager({ store, logger, paths: new PathManager({ root: 'E:/Victor' }) });
  const memory = new MemoryManager({ store, settings, logger });
  const knowledge = new KnowledgeIndex({ store, projects, logger });
  const notepad = new NotepadManager({ store, logger });

  const fake = new FakeDesktop();
  const desktop = new Desktop({ port: fake.port(), now: () => fake.time, wait: async (ms) => void (fake.time += ms) });
  const feed = new Feed({ port: desktop.port, hide: async () => [], easy: () => false, later: () => 0, cancel: () => {} });

  const questions: string[] = [];
  const permissions = new PermissionManager({ store, logger, prompter: async () => 'allow' });
  await permissions.load();
  for (const id of ['SCREEN_VIEW', 'DESKTOP_CONTROL', 'BROWSER_CONTROL'] as const) await permissions.grant(id);

  const searched: string[] = [];
  const results = (query: string): SearchResult[] => ['one', 'two', 'three'].map((n) => ({ title: `${query}: page ${n}`, url: `https://${n}.example/page`, snippet: `About ${query}.`, provider: 'Web' }));
  const research = new WebResearch({
    providers: [{ id: 'web', name: 'Web', covers: '', general: true, unavailableReason: () => null, search: async (query) => { searched.push(query); return results(query); } }],
  });
  const opened: string[] = [];
  const registry = new ActionRegistry();
  registry.registerAll(desktopActions({ desktop, feed, settings, looked: () => {} }));
  registry.registerAll(webActions({ research, transport: { unavailableReason: () => null, fetch: async (url) => ({ url, status: 200, body: `<title>${url}</title><p>${'The words of the page. '.repeat(10)}</p>` }) } }));
  const runner = new ActionRunner({ registry, permissions, logger, confirmer: async ({ description }) => { questions.push(description); return true; } });

  /** Every request the model was sent, newest last. */
  const asked: Array<readonly ChatMessage[]> = [];
  /** And how hard it was told to think about each, and what it was given to do it with. */
  const hows: Array<{ readonly effort: string | undefined; readonly tools: readonly string[] }> = [];
  let call = 0;
  const generate = async (messages: readonly ChatMessage[], _requirement: unknown, tools: readonly unknown[] = [], how: { readonly effort?: string } = {}) => {
    asked.push(messages);
    hows.push({ effort: how.effort, tools: tools.map((one) => (one as { function: { name: string } }).function.name) });
    const reply = think(messages, tools);
    return {
      text: reply.text ?? '', model: 'test', requestedModel: 'test', inferenceProvider: 'test', substituted: false, attempts: [],
      toolCalls: (reply.toolCalls ?? []).map((one) => ({ id: `c${(call += 1)}`, name: one.name, arguments: JSON.stringify(one.arguments) })),
      usage: { inputTokens: null, outputTokens: null },
    };
  };
  const ai = { generate, stream: async (m: never, r: unknown, emit: (text: string) => void, t: never, how: never) => { const said = await generate(m, r, t, how); for (const word of said.text.match(/\S+\s*/g) ?? []) emit(word); return said; }, describeSelection: () => ({ model: { id: 'test', name: 'Mistral 5 Flash' }, provider: also.local === true ? { id: 'ollama', name: 'Ollama', location: 'local' } : { id: 'mistral', name: 'Mistral', location: 'cloud' } }) } as unknown as AIRouter;

  const make = () => new VictorOrchestrator({
    settings, conversations, activity: new ActivityManager(), projects, memory, notepad, knowledge, logger, permissions,
    desktop, openInside: async (url) => void opened.push(url), research, ai, runner, actions: registry,
    ...(also.bus === undefined ? {} : { bus: also.bus }), ...(also.running === undefined ? {} : { running: also.running }), ...(also.stage === undefined ? {} : { stage: also.stage }),
    ...(also.chemistry === undefined ? {} : { chemistry: also.chemistry }), ...(also.vision === undefined ? {} : { vision: also.vision }), ...(also.photos === undefined ? {} : { photos: also.photos }), ...(also.earth === undefined ? {} : { earth: also.earth }), ...(also.solid === undefined ? {} : { solid: also.solid }), ...(also.paint === undefined ? {} : { paint: also.paint }), ...(also.spatial === undefined ? {} : { spatial: also.spatial }),
    ...(also.recalls === true ? { recall: new Recall({ conversations }) } : {}),
  });
  let victor = make();
  const id = (await conversations.create()).id;
  const say = (text: string, spoken = false, picture?: string) => victor.submit({ text, conversationId: id, spoken, ...(picture === undefined ? {} : { picture }) });
  /** Closed and opened again: only what was stored is left. */
  const restart = () => { victor = make(); };
  return { say, restart, id, fake, desktop, searched, opened, asked, hows, questions, conversations, settings, notepad, memory };
}
