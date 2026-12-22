import { CHAT_PATH, DEFAULT_ORIGIN } from './probe.js';

/**
 * One turn of conversation with a local runtime.
 *
 * Non-streaming, deliberately. A streamed reply cannot be put through a
 * register check until it is finished — the check works on whole sentences and
 * strips openers and trailing clauses — so streaming would mean showing the
 * user text that the character layer is about to change under them. A reply
 * that appears a second later, correct, beats one that appears immediately and
 * then edits itself.
 *
 * Streaming can come back if the register check is ever made incremental. It
 * is not a small change and it is not needed yet.
 */

export interface ChatMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
}

export interface ChatRequest {
  readonly model: string;
  readonly messages: readonly ChatMessage[];
  readonly origin?: string;
  readonly fetcher?: typeof fetch;
  readonly signal?: AbortSignal;
}

export type ChatOutcome =
  | { readonly ok: true; readonly content: string }
  | { readonly ok: false; readonly failure: ChatFailure };

export type ChatFailure =
  | 'unreachable'
  | 'model-missing'
  | 'refused'
  | 'empty-reply'
  | 'cancelled';

/**
 * Ask the runtime for a reply.
 *
 * Never throws, for the same reason `probe` does not: a caller who has to
 * remember a try/catch will eventually not, and the person on the other end
 * gets a stack trace instead of a sentence.
 */
export async function chat(request: ChatRequest): Promise<ChatOutcome> {
  const origin = request.origin ?? DEFAULT_ORIGIN;
  const fetcher = request.fetcher ?? globalThis.fetch;

  let response: Response;
  try {
    response = await fetcher(`${origin}${CHAT_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: request.model,
        messages: request.messages,
        // The whole reply at once. See the note above on streaming.
        stream: false,
      }),
      ...(request.signal ? { signal: request.signal } : {}),
    });
  } catch {
    return { ok: false, failure: request.signal?.aborted === true ? 'cancelled' : 'unreachable' };
  }

  if (!response.ok) {
    // 404 from Ollama's chat endpoint means the model is not pulled, which is
    // a different problem from the service refusing the request and has a
    // different fix.
    return { ok: false, failure: response.status === 404 ? 'model-missing' : 'refused' };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { ok: false, failure: 'refused' };
  }

  const content = readContent(payload);
  // An empty reply is reported rather than shown. A blank bubble is worse than
  // a sentence saying the model returned nothing.
  return content === null || content.trim() === ''
    ? { ok: false, failure: 'empty-reply' }
    : { ok: true, content };
}

function readContent(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const message = (payload as Record<string, unknown>)['message'];
  if (typeof message !== 'object' || message === null) return null;
  const content = (message as Record<string, unknown>)['content'];
  return typeof content === 'string' ? content : null;
}
