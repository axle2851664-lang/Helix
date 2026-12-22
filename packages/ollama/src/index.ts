/**
 * @hx/ollama — talking to a local model runtime, and reporting what is there.
 *
 * Facts only: this package returns states and content and **never a sentence
 * for a user**. Which words describe "the runtime is refusing this page" is a
 * question about a character, and two assistants answer it differently.
 *
 * ## Why this does not replace the existing provider
 *
 * The other assistant already talks to Ollama, through a native proxy, with
 * three hundred lines of working and tested code behind it. It does not face
 * the cross-origin problem this package exists for, and its tag parser builds
 * its own router's model type rather than this one.
 *
 * Refactoring it to sit on this would be churn with real risk — its
 * user-facing sentences are woven through it — for no behaviour anyone would
 * see. The genuinely shared insight, keeping the failure modes apart, was
 * already its idea; what is new here is the third failure, which only exists
 * in a browser. So this is additive, and that is deliberate rather than an
 * oversight.
 */
export type { Reachability, ProbeResult, InstalledModel, ProbeOptions } from './probe.js';
export { probe, readModels, DEFAULT_ORIGIN, TAGS_PATH, CHAT_PATH } from './probe.js';

export type { ChatMessage, ChatRequest, ChatOutcome, ChatFailure } from './chat.js';
export { chat } from './chat.js';
