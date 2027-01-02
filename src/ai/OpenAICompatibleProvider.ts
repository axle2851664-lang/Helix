import type {
  ChatMessage,
  GenerateRequest,
  GenerateResult,
  InferenceProvider,
  InferenceTransport,
  ModelInfo,
  ProviderConfiguration,
  ToolCallRequest,
} from './types.js';
import { nextEffort, type Effort } from './effort.js';
import { MODEL_REGISTRY } from './registry.js';
import { canStream } from './transport.js';

/**
 * The shape several providers share.
 *
 * Cerebras and Mistral both expose OpenAI-compatible chat completions, and
 * before this existed the second one would have been a copy of the first with
 * two strings changed. Two copies of a response parser is two places for a
 * provider's quirk to be handled in one and not the other, and the second one
 * only gets found when a user sees a wrong answer.
 *
 * What differs between them is small and declared: the id, the display name,
 * and which parameter the provider spells the output cap with. Everything a
 * subclass does not state is identical because it genuinely is identical.
 *
 * None of these call `fetch`. Requests go through an `InferenceTransport`,
 * because whether a request can be made at all - and whether a key can be
 * held without being readable by the page - depends on the host. In a browser
 * the answer is no on both counts, and the transport says so rather than this
 * class pretending otherwise.
 */

const CHAT_PATH = '/v1/chat/completions';
const MODELS_PATH = '/v1/models';

/** The OpenAI-compatible response shape, read defensively. */
interface ChatCompletionResponse {
  choices?: Array<{
    message?: { content?: unknown; tool_calls?: unknown };
    delta?: { content?: unknown };
    finish_reason?: unknown;
  }>;
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown; prompt_tokens_details?: { cached_tokens?: unknown } | null } | null;
  model?: unknown;
}

interface ModelListResponse {
  data?: Array<{ id?: unknown; context_length?: unknown; capabilities?: { vision?: unknown } | null }>;
}

/**
 * The answer text, whether the model sent a string or a list of chunks.
 *
 * A reasoning model does not return `content` as a string. Mistral's own
 * documentation: "When reasoning_effort is set to high, the response
 * message.content is a list of chunks instead of a plain string." The
 * chunks are `{type: "thinking", thinking: [...]}` for the reasoning
 * trace and `{type: "text", text: "..."}` for the answer.
 *
 * Victor accepted only a string, so a perfectly good reply arrived and
 * was reported as "a response with no text in it" - which reads as the
 * model having failed, when in fact it had answered and Victor could not
 * read the envelope.
 *
 * The thinking trace is deliberately dropped. It is the model working
 * out loud, not its answer, and showing it would put a page of
 * deliberation where a reply belongs.
 *
 * Returns null, not an empty string, when there is no answer text at
 * all - a model that spent its whole output budget thinking has not
 * answered, and the caller's existing error is the honest response.
 */
export function readAnswer(content: unknown): string | null {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return null;

  let text = '';
  for (const chunk of content) {
    // Tolerated: a provider that puts bare strings in the list.
    if (typeof chunk === 'string') {
      text += chunk;
      continue;
    }
    if (typeof chunk !== 'object' || chunk === null) continue;

    const part = chunk as { type?: unknown; text?: unknown };
    // Only the answer. `thinking`, `reference`, `image_url` and the rest
    // are skipped rather than guessed at.
    if (part.type === 'text' && typeof part.text === 'string') text += part.text;
  }

  return text === '' ? null : text;
}

/**
 * What a model may think, besides what it may write. Mistral counts the one as part of the
 * other, and with room for only four thousand in all, anything that took some thought came
 * back as nothing but thought. Only what is used of it is paid for.
 */
export const THINKING_ROOM = 16_000;
/** It came to the end of the length it was allowed, or only thought, and there is no answer in it. */
function wroteNothing(response: ChatCompletionResponse): boolean {
  const choice = response.choices?.[0];
  const content = choice?.message?.content;
  if ((readAnswer(content) ?? '').trim() !== '' || readToolCalls(choice?.message?.tool_calls).length > 0) return false;
  return choice?.finish_reason === 'length' || choice?.finish_reason === 'model_length' || (Array.isArray(content) && content.some((chunk) => (chunk as { type?: unknown } | null)?.type === 'thinking'));
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Read `tool_calls` off a response, defensively.
 *
 * Anything malformed is dropped rather than throwing. A provider that returns
 * one unreadable call among three should still run the other two, and a call
 * with no name is not a call - it is noise that would otherwise become an
 * exception on a path the model cannot be told about.
 */
export function readToolCalls(value: unknown): ToolCallRequest[] {
  if (!Array.isArray(value)) return [];
  const calls: ToolCallRequest[] = [];
  for (const [index, entry] of value.entries()) {
    if (typeof entry !== 'object' || entry === null) continue;
    const row = entry as { id?: unknown; function?: unknown };
    const fn = row.function as { name?: unknown; arguments?: unknown } | undefined;
    if (typeof fn?.name !== 'string' || fn.name === '') continue;
    calls.push({
      // Some providers omit the id when there is only one call. The index is
      // a stable stand-in: it is unique within the response, which is all a
      // tool result needs to be matched back to its call.
      id: typeof row.id === 'string' && row.id !== '' ? row.id : `call_${index}`,
      name: fn.name,
      arguments: typeof fn.arguments === 'string' ? fn.arguments : '{}',
    });
  }
  return calls;
}

/**
 * An assistant turn that says nothing and calls nothing.
 *
 * Refused outright by Mistral, and with it the whole request, so one blank
 * reply saved in a conversation stopped every message after it. Dropped here
 * as well as where they came from, since no caller can have meant to send one.
 */
const isBlank = (message: ChatMessage): boolean =>
  message.role === 'assistant' && message.content.trim() === '' && (message.toolCalls?.length ?? 0) === 0;

/** A message in the shape the wire expects. */
function wireMessage(message: ChatMessage, picture: (address: string) => unknown): Record<string, unknown> {
  const images = message.images ?? [];
  const base: Record<string, unknown> = { role: message.role, content: images.length === 0 ? message.content : [{ type: 'text', text: message.content }, ...images.map((address) => ({ type: 'image_url', image_url: picture(address) }))] };
  if (message.toolCallId !== undefined) base.tool_call_id = message.toolCallId;
  if (message.toolCalls && message.toolCalls.length > 0) {
    base.tool_calls = message.toolCalls.map((call) => ({
      id: call.id,
      type: 'function',
      function: { name: call.name, arguments: call.arguments },
    }));
  }
  return base;
}

export interface OpenAICompatibleOptions {
  transport: InferenceTransport;
}

export abstract class OpenAICompatibleProvider implements InferenceProvider {
  abstract readonly id: string;
  abstract readonly name: string;
  readonly location = 'cloud' as const;

  /**
   * What this provider calls the output cap.
   *
   * Cerebras takes `max_completion_tokens`; Mistral takes `max_tokens`. Sending
   * the wrong one is not an error - it is silently ignored, and the first sign
   * is a reply that runs far longer than it was asked to.
   */
  protected abstract readonly maxTokensParam: string;

  /**
   * Whether this model accepts a `temperature` at all.
   *
   * True for the ordinary case. Overridden by a provider that serves
   * models governing their own sampling. See `MistralProvider`.
   */
  protected acceptsTemperature(_model: string): boolean {
    return true;
  }

  /** An object with the address in it, as OpenAI has it. */
  protected pictureOnTheWire(address: string): unknown {
    return { url: address };
  }

  readonly #transport: InferenceTransport;

  constructor(options: OpenAICompatibleOptions) {
    this.#transport = options.transport;
  }

  /**
   * Two separate things can be missing, and they need different fixes, so
   * they are reported separately rather than as one "not available".
   */
  isConfigured(): ProviderConfiguration {
    const hostProblem = this.#transport.unavailableReason(this.id);
    if (hostProblem !== null) {
      return { configured: false, reason: hostProblem };
    }

    if (!this.#transport.hasCredential(this.id)) {
      return { configured: false, reason: `${this.name} inference is not configured.` };
    }
    return { configured: true };
  }

  /**
   * The live model list, which is the authority.
   *
   * Falls back to the registry's seeded entries when the provider cannot be
   * reached - and those are marked `unverified`, so nothing here can turn a
   * guess into a claim.
   */
  async getAvailableModels(): Promise<readonly ModelInfo[]> {
    const seeded = MODEL_REGISTRY.filter((model) => model.inferenceProvider === this.id);
    if (!this.isConfigured().configured) return seeded;

    try {
      const response = (await this.#transport.request({
        providerId: this.id,
        path: MODELS_PATH,
        body: null,
      })) as ModelListResponse;

      const entries = (response.data ?? []).filter((entry): entry is typeof entry & { id: string } => typeof entry.id === 'string');
      const listed = entries.map((entry) => entry.id);
      // Whether it can be shown a picture is the provider's to say, where it does.
      const sees = new Map(entries.map((entry) => [entry.id, typeof entry.capabilities?.vision === 'boolean' ? entry.capabilities.vision : null] as const));

      if (listed.length === 0) return seeded;

      return listed.map((id) => {
        // Keep what the seed knew about a model the provider confirms, but the
        // status becomes `available` because the provider has now named it.
        const known = seeded.find((model) => model.id === id);
        const said = sees.get(id) ?? null;
        const able = known?.capabilities ?? (['chat'] as const);
        return {
          ...(known ?? {
            name: id,
            family: id.split(/[-_]/)[0] ?? id,
            author: 'Unknown',
            capabilities: ['chat'] as const,
            contextLength: 0,
            maxOutputTokens: null,
          }),
          id,
          capabilities: said === null ? able : said ? [...new Set([...able, 'vision' as const])] : able.filter((one) => one !== 'vision'),
          inferenceProvider: this.id,
          status: 'available' as const,
        } as ModelInfo;
      });
    } catch {
      return seeded;
    }
  }

  async getModelInfo(modelId: string): Promise<ModelInfo | undefined> {
    return (await this.getAvailableModels()).find((model) => model.id === modelId);
  }

  /** Whether this model thinks first, and what it thinks is taken out of the length it is allowed. */
  protected thinks(_model: string): boolean {
    return false;
  }
  /** How hard a model can be told to think, where it is known that it takes only some of these. */
  protected effortFor(_model: string, effort: Effort): Effort {
    return effort;
  }
  /** What else goes with a request of this provider's. */
  protected besides(): Record<string, unknown> {
    return {};
  }
  /** What has been refused: a model, and how hard it was told to think. It is not told so again. */
  readonly #refused = new Set<string>(remembered());

  /** It has refused what else goes with it, so that is left out. */
  #alone = false;
  /** What to leave out after it said no: what it named, or else the thinking first and the rest after. Nothing, when there is nothing left to leave out. */
  #leaveOut(error: unknown, model: string, told: Effort | undefined): boolean {
    if (!refuses(error)) return false;
    const named = Object.keys(this.besides()).some((one) => (error instanceof Error ? error.message : String(error)).includes(one));
    if (told !== undefined && !named) { this.#refuse(model, told); return true; }
    if (this.#alone || Object.keys(this.besides()).length === 0) return false;
    this.#alone = true;
    return true;
  }
  #refuse(model: string, effort: Effort): void {
    this.#refused.add(`${model} ${effort}`);
    try { localStorage.setItem(REFUSED, JSON.stringify([...this.#refused].slice(-24))); } catch { /* Then it is found out again next time. */ }
  }
  /** The nearest to it that has not been refused, or nothing at all. */
  #told(model: string, effort: Effort | undefined): Effort | undefined {
    if (effort === undefined || !this.thinks(model)) return undefined;
    let to: Effort | undefined = this.effortFor(model, effort);
    while (to !== undefined && this.#refused.has(`${model} ${to}`)) to = nextEffort(to);
    return to;
  }

  #body(request: GenerateRequest, room: number, effort: Effort | undefined, stream: boolean): Record<string, unknown> {
    return {
          // Never defaulted here. A provider that substituted its own model
          // would make the status panel a lie.
          model: request.model,
          messages: request.messages.filter((message) => !isBlank(message)).map((message) => wireMessage(message, (address) => this.pictureOnTheWire(address))),
          // Omitted rather than sent empty: some providers refuse a request
          // that declares tools and offers none.
          ...(request.tools && request.tools.length > 0 ? { tools: request.tools } : {}),
          /*
            Sent only where the model takes it.

            Not every OpenAI-compatible model accepts `temperature`. A model
            whose sampling is governed by a reasoning-effort setting rejects
            the whole request rather than ignoring the field, so one extra
            parameter is the difference between an answer and a 400.
          */
          ...(request.temperature !== undefined && this.acceptsTemperature(request.model) ? { temperature: request.temperature } : {}),
          ...(effort !== undefined ? { reasoning_effort: effort } : {}),
          ...(this.#alone ? {} : this.besides()),
          // The setting is how long an answer may be. What it thinks first is besides that.
          ...(request.maxOutputTokens !== undefined ? { [this.maxTokensParam]: request.maxOutputTokens + room } : {}),
          stream,
    };
  }

  async #ask(request: GenerateRequest, room: number, effort: Effort | undefined): Promise<ChatCompletionResponse> {
    const told = this.#told(request.model, effort);
    try {
      return (await this.#transport.request({
        providerId: this.id,
        path: CHAT_PATH,
        body: this.#body(request, room, told, false),
        ...(request.signal ? { signal: request.signal } : {}),
      })) as ChatCompletionResponse;
    } catch (error) {
      // Not every one of them can be told. One that cannot says so, and is asked without.
      if (!this.#leaveOut(error, request.model, told)) throw error;
      return this.#ask(request, room, effort);
    }
  }

  /** The same, with the words handed on as they are written. */
  async #askAloud(request: GenerateRequest, room: number, effort: Effort | undefined, onChunk: (text: string) => void): Promise<ChatCompletionResponse> {
    const transport = this.#transport;
    if (!canStream(transport)) throw new NotAloud();
    const told = this.#told(request.model, effort);
    let begun = false;
    try {
      return await new Promise<ChatCompletionResponse>((done, failed) => {
        let over = false;
        const end = (what: () => void) => { if (over) return; over = true; what(); };
        transport.streamChat({
          providerId: this.id,
          path: CHAT_PATH,
          body: this.#body(request, room, told, true),
          onEvent: (event) => {
            if (event.kind === 'chunk') { if (!over && event.text !== '') { begun = true; onChunk(event.text); } } else if (event.kind === 'whole') end(() => done(event.reply as ChatCompletionResponse)); else if (event.kind === 'failed') end(() => failed(new Error(event.message)));
          },
          // The last of it can come a little after the shell says that it is finished.
        }).then(() => { setTimeout(() => end(() => failed(new Error(`${this.name} stopped before the end of its reply.`))), 2_000); }, (error: unknown) => end(() => failed(error instanceof Error ? error : new Error(String(error)))));
      });
    } catch (error) {
      if (!begun && this.#leaveOut(error, request.model, told)) return this.#askAloud(request, room, effort, onChunk);
      throw error;
    }
  }

  async generate(request: GenerateRequest): Promise<GenerateResult> {
    const configuration = this.isConfigured();
    if (!configuration.configured) {
      throw new Error(configuration.reason ?? `${this.name} inference is not configured.`);
    }

    return this.#answer(request, await this.#ask(request, this.thinks(request.model) ? THINKING_ROOM : 0, request.effort));
  }

  /** What is in a reply, however it came. */
  async #answer(request: GenerateRequest, given: ChatCompletionResponse): Promise<GenerateResult> {
    let response = given;
    /*
      It can think until there is no length left and never write a word. That is not
      a refusal and not a fault, so it is asked once more, to think less and with more room.
    */
    if (this.thinks(request.model) && wroteNothing(response)) response = await this.#ask(request, THINKING_ROOM * 2, 'low');

    const choice = response.choices?.[0];
    const content = readAnswer(choice?.message?.content);
    const toolCalls = readToolCalls(choice?.message?.tool_calls);

    // A model that is calling a tool usually returns no text at all, so an
    // absent `content` is only a failure when nothing was proposed either.
    const nothing = this.thinks(request.model) && wroteNothing(response);
    if ((typeof content !== 'string' || nothing) && toolCalls.length === 0) {
      throw new Error(nothing ? `${this.name} thought for the whole length of its answer and wrote nothing, twice.` : `${this.name} returned a response with no text in it.${typeof choice?.finish_reason === 'string' ? ` It stopped because of "${choice.finish_reason}".` : ''}`);
    }

    return {
      text: typeof content === 'string' ? content : '',
      toolCalls,
      // What the provider says it ran, falling back to what was asked. These
      // are usually the same and the difference matters when they are not.
      model: typeof response.model === 'string' ? response.model : request.model,
      inferenceProvider: this.id,
      usage: {
        inputTokens: asNumber(response.usage?.prompt_tokens),
        outputTokens: asNumber(response.usage?.completion_tokens),
        ...((kept) => (kept === null ? {} : { cachedTokens: kept }))(asNumber(response.usage?.prompt_tokens_details?.cached_tokens)),
      },
      stopReason: typeof choice?.finish_reason === 'string' ? choice.finish_reason : null,
      ...((told) => (told === undefined ? {} : { effort: told }))(this.#told(request.model, request.effort)),
    };
  }

  /**
   * The same, with the words handed on as they are written.
   *
   * It used to be one request for the whole of it and one piece at the end, since the shell
   * could not read a service's events. It can now. Where it cannot, in a browser, it is
   * still that, and no typing is pretended.
   */
  async stream(
    request: GenerateRequest,
    onChunk: (text: string) => void,
  ): Promise<GenerateResult> {
    const configuration = this.isConfigured();
    if (!configuration.configured) throw new Error(configuration.reason ?? `${this.name} inference is not configured.`);
    let begun = '';
    let response: ChatCompletionResponse;
    try {
      response = await this.#askAloud(request, this.thinks(request.model) ? THINKING_ROOM : 0, request.effort, (text) => { begun += text; onChunk(text); });
    } catch (error) {
      // A refusal is a refusal however it is asked. Anything else that went wrong on the way is asked once more, whole.
      if (begun === '' && !(error instanceof NotAloud) && /\breturned (?:4\d\d)\b/.test(error instanceof Error ? error.message : '')) throw error;
      const whole = await this.generate(request);
      if (begun === '' && whole.text !== '') onChunk(whole.text);
      return whole;
    }
    const result = await this.#answer(request, response);
    if (begun === '' && result.text !== '') onChunk(result.text);
    return result;
  }
}

/** There is nothing here to hear it through. */
class NotAloud extends Error {}
/** It was asked in a way that it does not take, which is not the same as being unable to answer. */
const refuses = (error: unknown): boolean => /\breturned (?:400|422)\b|\b(?:400|422)\b.{0,40}\b(?:invalid|unprocessable|bad request|extra|unknown)|reasoning[_ ]effort/i.test(error instanceof Error ? error.message : String(error));
const REFUSED = 'victor.effort.refused';
function remembered(): string[] {
  try { const had: unknown = JSON.parse(localStorage.getItem(REFUSED) ?? '[]'); return Array.isArray(had) ? had.filter((one): one is string => typeof one === 'string').slice(-24) : []; } catch { return []; }
}
