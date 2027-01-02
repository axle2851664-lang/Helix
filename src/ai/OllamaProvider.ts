import { CONVERSATIONAL_CONTEXT, CONVERSATIONAL_TOKEN_CAP, KEEP_ALIVE } from './speed.js';
import { canStream } from './transport.js';
import type {
  ChatMessage,
  GenerateRequest,
  GenerateResult,
  InferenceProvider,
  InferenceTransport,
  ModelInfo,
  ProviderConfiguration,
} from './types.js';

/**
 * Local inference through an Ollama-compatible runtime.
 *
 * This is meant to be the primary brain: normal conversation should not need a
 * paid cloud API, and the words a user says to their own assistant should not
 * leave their machine to get an answer. Cloud providers stay available and
 * stay optional.
 *
 * It implements the same `InferenceProvider` interface as CerebrasProvider, so
 * the router does not know or care which is which beyond `location`. Nothing
 * about the model is hard-coded: the runtime is asked what it has, and the
 * model arrives in the request. Changing model is configuration.
 *
 * Two failures are kept firmly apart, because they need different fixes and
 * because collapsing them into "local AI unavailable" tells the user nothing:
 *
 *   - the service is not running (start Ollama)
 *   - the service is running with no models pulled (pull one)
 *
 * The status object below reports which, and the sentences the interface shows
 * are the ones in the brief rather than invented paraphrases.
 */

/**
 * How long to wait for a local model before giving up on it.
 *
 * Generous on purpose. The first request after a model is chosen has to load
 * the weights into memory - several gigabytes off disk - and on a slow drive
 * that legitimately takes minutes. Anything shorter would abandon a machine
 * that was about to answer.
 *
 * But not unbounded, which is what it was. The shell sets no timeout on its
 * HTTP client, so a stalled request waited for ever and the interface sat on
 * "Standing by" with nothing to read and nothing to do. A wait that never
 * ends is indistinguishable from a program that has crashed, and is worse,
 * because the user keeps waiting.
 */
const FIRST_REPLY_TIMEOUT_MS = 180_000;

/** Listing models is a cheap call. If it is slow, it is not coming. */
const PROBE_TIMEOUT_MS = 10_000;

const TAGS_PATH = '/api/tags';
const CHAT_PATH = '/api/chat';

/** What Ollama returns from /api/tags. Read defensively; it is not our type. */
interface TagsResponse {
  models?: Array<{
    name?: unknown;
    model?: unknown;
    size?: unknown;
    /** Ollama reports this alongside the model, not inside `details`. */
    context_length?: unknown;
    details?: { parameter_size?: unknown; family?: unknown; quantization_level?: unknown };
  }>;
}

interface ChatResponse {
  model?: unknown;
  message?: { content?: unknown };
  done_reason?: unknown;
  prompt_eval_count?: unknown;
  eval_count?: unknown;
}

/**
 * Race a request against the clock.
 *
 * `Promise.race` rather than an AbortSignal, because the desktop transport
 * cannot cancel a request already handed to the shell. This does not stop the
 * work; it stops the waiting, which is the part the user is stuck in. The
 * abandoned request finishes into nothing.
 */
async function withTimeout<T>(work: Promise<T>, ms: number, whenSlow: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(whenSlow)), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Where a local model's status stands, in enough detail to act on. */
export interface LocalAIStatus {
  /** Can the runtime be reached at all? */
  serviceRunning: boolean;
  /** Models actually pulled onto this machine. */
  installedModels: number;
  /** Null when nothing is selected or nothing is installed. */
  activeModel: string | null;
  /** One sentence, in Victor's voice, safe to show the user. */
  message: string;
}

/** Pictures go beside the words, without the part that says what kind they are. */
const wire = ({ images, ...message }: ChatMessage) => (images === undefined || images.length === 0 ? message : { ...message, images: images.map((address) => address.slice(address.indexOf(',') + 1)) });

export interface OllamaProviderOptions {
  transport: InferenceTransport;
  /** Which model to use. Never defaulted to a guess about what is installed. */
  model?: string;
}

export class OllamaProvider implements InferenceProvider {
  readonly id = 'ollama';
  readonly name = 'Local inference';
  readonly location = 'local' as const;

  readonly #transport: InferenceTransport;
  #model: string | null;

  /** Cached so the status panel does not re-probe on every render. */
  #cachedModels: ModelInfo[] | null = null;
  readonly #sees = new Map<string, boolean>();
  #lastProbeFailed = false;
  /**
   * Why the last probe failed, kept verbatim.
   *
   * The transport already distinguishes the cases that matter - a service
   * that is not running, and a page that is not permitted to reach one - and
   * `isConfigured` used to replace that with one generic sentence. The two
   * have completely different fixes, and collapsing them cost a real
   * debugging session: a desktop build with Ollama stopped and a browser tab
   * that cannot reach localhost produced identical words, so neither the
   * user nor I could tell which had happened.
   */
  #lastProbeError: string | null = null;

  constructor(options: OllamaProviderOptions) {
    this.#transport = options.transport;
    this.#model = options.model ?? null;
  }

  get activeModel(): string | null {
    return this.#model;
  }

  setModel(modelId: string | null): void {
    this.#model = modelId;
  }

  isConfigured(): ProviderConfiguration {
    const hostProblem = this.#transport.unavailableReason(this.id);
    if (hostProblem !== null) return { configured: false, reason: hostProblem };

    // A probe that has already failed is remembered rather than repeated on
    // every keystroke; `refresh()` is how the user re-checks deliberately.
    if (this.#lastProbeFailed) {
      return {
        configured: false,
        reason:
          this.#lastProbeError ??
          "The local AI service is not reachable. Start the configured local model service.",
      };
    }

    if (this.#cachedModels !== null && this.#cachedModels.length === 0) {
      return {
        configured: false,
        reason: 'No local model is installed.',
      };
    }

    return { configured: true };
  }

  /**
   * The detailed picture, for the model-management screen.
   *
   * Deliberately probes rather than reading the cache: this is what runs when
   * the user presses refresh, and a stale answer there is worse than a slow
   * one.
   */
  async getStatus(): Promise<LocalAIStatus> {
    const hostProblem = this.#transport.unavailableReason(this.id);
    if (hostProblem !== null) {
      return {
        serviceRunning: false,
        installedModels: 0,
        activeModel: this.#model,
        message: hostProblem,
      };
    }

    let models: readonly ModelInfo[];
    try {
      models = await this.#probe();
    } catch {
      return {
        serviceRunning: false,
        installedModels: 0,
        activeModel: this.#model,
        message:
          "The local AI service is not reachable. Start the configured local model service.",
      };
    }

    if (models.length === 0) {
      return {
        serviceRunning: true,
        installedModels: 0,
        activeModel: null,
        message: 'No local model is installed.',
      };
    }

    const active = this.#model ?? models[0]?.id ?? null;
    return {
      serviceRunning: true,
      installedModels: models.length,
      activeModel: active,
      message: `Running locally with ${models.length} ${models.length === 1 ? 'model' : 'models'} installed.`,
    };
  }

  /** Ask the runtime what it actually has. The only authority on this. */
  async #probe(): Promise<ModelInfo[]> {
    const response = (await withTimeout(
      this.#transport.request({
        providerId: this.id,
        path: TAGS_PATH,
        body: null,
      }),
      PROBE_TIMEOUT_MS,
      `The local AI service at 127.0.0.1:11434 did not answer within ten seconds. Listing models is a cheap call, so this usually means Ollama is starting up or is wedged rather than busy.`,
    )) as TagsResponse;

    const models = (response.models ?? [])
      .map((entry): ModelInfo | null => {
        const id = typeof entry.name === 'string' ? entry.name : null;
        if (id === null) return null;

        const parameters =
          typeof entry.details?.parameter_size === 'string' ? entry.details.parameter_size : null;
        const family = typeof entry.details?.family === 'string' ? entry.details.family : 'Local';

        return {
          id,
          name: parameters ? `${id} (${parameters})` : id,
          family,
          // Ollama does not report who trained a model, and inventing an
          // author would be worse than admitting the field is unknown.
          author: 'Unknown',
          inferenceProvider: this.id,
          // Not probed. Claiming a model can do vision or code because of its
          // name would be a guess the router would then act on.
          capabilities: ['chat' as const],
          // Read where the runtime states it. Zero was standing in for "not
          // known" and the status panel rendered it as "0K context", which
          // reads as a fact rather than a gap - the one thing a panel of real
          // figures must not do. Still zero when the runtime is silent, and
          // the formatter is what decides how to show an absent value.
          contextLength: asNumber(entry.context_length) ?? 0,
          maxOutputTokens: null,
          status: 'available' as const,
          ...(asNumber(entry.size) !== null
            ? { note: `${Math.round((asNumber(entry.size) as number) / 1e9)} GB on disk.` }
            : {}),
        };
      })
      .filter((model): model is ModelInfo => model !== null);

    this.#cachedModels = models;
    this.#lastProbeFailed = false;
    return models;
  }

  async getAvailableModels(): Promise<readonly ModelInfo[]> {
    if (this.#cachedModels !== null) return this.#cachedModels;
    try {
      return await this.#probe();
    } catch (error) {
      this.#lastProbeFailed = true;
      // Which host Victor is in is the piece that was missing. A desktop
      // build with Ollama stopped and a browser tab that cannot reach
      // localhost are different problems with different fixes, and the
      // sentence now says which one this is.
      const host =
        this.#transport.id === 'browser'
          ? ' This is the web page, not the desktop app; the desktop app is the one that can always reach a local service.'
          : '';
      this.#lastProbeError =
        error instanceof Error && error.message.trim() !== ''
          ? `${error.message}${host}`
          : null;
      this.#cachedModels = [];
      return [];
    }
  }

  /**
   * Load a model into memory before anybody asks it anything.
   *
   * The first request after a model is chosen pays for reading several
   * gigabytes off disk, and that cost lands on whatever the user happens to
   * type first - usually "hello", which is exactly the message that should
   * feel instant. Doing it at startup moves the wait to a moment when nobody
   * is waiting.
   *
   * Asks for a single token: enough to force the load, not enough to spend
   * meaningful time generating. Failure is silent on purpose - this is an
   * optimisation, and a machine that cannot warm up will report the real
   * problem when a real request is made.
   */
  async warm(modelId: string): Promise<boolean> {
    try {
      await withTimeout(
        this.#transport.request({
          providerId: this.id,
          path: CHAT_PATH,
          body: {
            model: modelId,
            messages: [{ role: 'user', content: 'hi' }],
            stream: false,
            keep_alive: KEEP_ALIVE,
            options: { num_predict: 1 },
          },
        }),
        FIRST_REPLY_TIMEOUT_MS,
        'The model did not finish loading.',
      );
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Those installed here that can be shown a picture. Asked of the runtime, one
   * at a time, since a name says nothing about it.
   */
  async thatSee(): Promise<readonly ModelInfo[]> {
    const all = await this.getAvailableModels();
    const able = await Promise.all(all.map(async (model) => {
      const known = this.#sees.get(model.id);
      if (known !== undefined) return known;
      try {
        const shown = (await withTimeout(this.#transport.request({ providerId: this.id, path: '/api/show', body: { model: model.id } }), PROBE_TIMEOUT_MS, 'It did not say.')) as { capabilities?: unknown };
        const sees = Array.isArray(shown.capabilities) && shown.capabilities.includes('vision');
        this.#sees.set(model.id, sees);
        return sees;
      } catch { return false; }
    }));
    return all.filter((_, i) => able[i]);
  }

  /** Re-check from scratch, for the refresh button. */
  async refresh(): Promise<readonly ModelInfo[]> {
    this.#cachedModels = null;
    this.#lastProbeFailed = false;
    this.#lastProbeError = null;
    return this.getAvailableModels();
  }

  async getModelInfo(modelId: string): Promise<ModelInfo | undefined> {
    return (await this.getAvailableModels()).find((model) => model.id === modelId);
  }

  async generate(request: GenerateRequest): Promise<GenerateResult> {
    const response = (await withTimeout(
      this.#transport.request({
        providerId: this.id,
        path: CHAT_PATH,
        body: {
          model: request.model,
          messages: request.messages.map(wire),
          stream: false,
          // Keeps the weights resident between messages. Ollama unloads an
          // idle model after five minutes, and the next message then pays the
          // whole multi-gigabyte load again - so whether a reply takes two
          // seconds or two minutes was decided by how long the user paused.
          keep_alive: KEEP_ALIVE,
          options: {
            ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
            ...(request.maxOutputTokens !== undefined
              ? { num_predict: request.maxOutputTokens }
              : {}),
            // Bounded only when this is a conversational request, which the
            // reply cap identifies. A long-form caller asking for thousands
            // of tokens must not have its window quietly shrunk underneath
            // it and its answer truncated.
            ...(request.maxOutputTokens !== undefined &&
            request.maxOutputTokens <= CONVERSATIONAL_TOKEN_CAP
              ? { num_ctx: CONVERSATIONAL_CONTEXT }
              : {}),
          },
        },
        ...(request.signal ? { signal: request.signal } : {}),
      }),
      FIRST_REPLY_TIMEOUT_MS,
      `${request.model} did not answer within three minutes. The first request after starting loads the whole model into memory, which is slow on a large model or a slow disk - but three minutes is past that. Check that Ollama is still running, or choose a smaller model on the Local AI screen.`,
    )) as ChatResponse;

    const content = response.message?.content;
    if (typeof content !== 'string') {
      throw new Error('The local model returned a response with no text in it.');
    }

    return {
      text: content,
      model: typeof response.model === 'string' ? response.model : request.model,
      inferenceProvider: this.id,
      usage: {
        inputTokens: asNumber(response.prompt_eval_count),
        outputTokens: asNumber(response.eval_count),
      },
      stopReason: typeof response.done_reason === 'string' ? response.done_reason : null,
    };
  }

  /**
   * Streaming.
   *
   * Ollama streams newline-delimited JSON, and the request/response transport
   * that keeps the credential out of the web view cannot carry a stream. Until
   * the shell grows a streaming channel this runs the ordinary call and
   * delivers the text once.
   *
   * Deliberately not faked. Emitting the finished text word by word on a timer
   * would look like streaming and would be a lie about when the answer
   * arrived - and the brief is explicit that no artificial thinking delay
   * should be added to make Victor appear to be working.
   */
  async stream(
    request: GenerateRequest,
    onChunk: (text: string) => void,
  ): Promise<GenerateResult> {
    // A transport that cannot stream is not made to pretend. The browser has
    // no channel to stream over, so it gets the whole reply and hands it
    // across in one piece - which is honest about when the answer arrived.
    if (!canStream(this.#transport)) {
      const result = await this.generate(request);
      if (result.text !== '') onChunk(result.text);
      return result;
    }

    let text = '';
    let model = request.model;
    let failure: string | null = null;

    await withTimeout(
      this.#transport.streamChat({
        providerId: this.id,
        path: CHAT_PATH,
        body: {
          model: request.model,
          messages: request.messages.map(wire),
          stream: true,
          keep_alive: KEEP_ALIVE,
          options: {
            ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
            ...(request.maxOutputTokens !== undefined
              ? { num_predict: request.maxOutputTokens }
              : {}),
            ...(request.maxOutputTokens !== undefined &&
            request.maxOutputTokens <= CONVERSATIONAL_TOKEN_CAP
              ? { num_ctx: CONVERSATIONAL_CONTEXT }
              : {}),
          },
        },
        onEvent: (event) => {
          if (event.kind === 'chunk') {
            text += event.text;
            onChunk(event.text);
          } else if (event.kind === 'done') {
            if (event.model !== '') model = event.model;
          } else if (event.kind === 'failed') {
            failure = event.message;
          }
        },
      }),
      FIRST_REPLY_TIMEOUT_MS,
      `${request.model} did not answer within three minutes. The first request after starting loads the whole model into memory, which is slow on a large model or a slow disk - but three minutes is past that.`,
    );

    // A failure part-way through is reported even though text arrived. The
    // words already on screen are real; what must not happen is a truncated
    // answer presented as a finished one.
    if (failure !== null && text === '') throw new Error(failure);

    return {
      text,
      model,
      ...(failure !== null ? { incomplete: failure } : {}),
    } as GenerateResult;
  }
}
