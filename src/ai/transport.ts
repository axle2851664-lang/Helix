import type { InferenceTransport, StreamEvent } from './types.js';

/**
 * How an inference request leaves the machine, and why it usually cannot.
 *
 * This is the file where "the API key never reaches the browser" stops being a
 * promise and becomes a fact about the code. A provider cannot call `fetch`;
 * it can only ask a transport, and the browser transport has no key to give it
 * and no permission to reach anything.
 *
 * Two hosts, three honest answers:
 *
 * - **Browser, cloud provider.** Refused, permanently. Anything the page holds
 *   as a credential is readable by everything else in the page, so a key
 *   pasted into a web build is a leaked key. No arrangement fixes that, and it
 *   is not a missing feature to be added later.
 *
 * - **Browser, local provider.** Allowed. This was refused too until it was
 *   looked at properly, and the refusal was wrong: it applied a rule about
 *   credentials to a server that has none. Ollama listens on loopback, wants
 *   no key, and is not an outside origin - it is the same machine, reached
 *   over a socket instead of a function call. The reason to keep a key out of
 *   the page does not arise where there is no key, and the reason to keep the
 *   page off the network does not arise where the request never leaves the
 *   machine.
 *
 *   The permission is deliberately narrow: one fixed origin, and only for a
 *   provider named local below. It is not a general opening of the page to the
 *   network, and the content policy still forbids everything else.
 *
 * - **Desktop shell.** The request is made in Rust. The key is read from the
 *   environment there and never crosses into the web view, so the page can
 *   trigger a request without ever being able to see what authorised it. This
 *   remains the only way a cloud provider is reachable at all.
 */

/**
 * Where a local model server listens.
 *
 * Loopback, and fixed rather than configurable. A configurable origin here
 * would be a setting whose wrong value turns the browser build into something
 * that posts the user's conversation to an arbitrary host, which is the exact
 * outcome the rest of this file exists to prevent.
 *
 * The content policy in `index.html` names the same origin and must agree with
 * this. Changing one without the other produces a blocked request and a
 * confusing error rather than a working feature, so a test asserts they match.
 */
export const LOCAL_INFERENCE_ORIGIN = 'http://127.0.0.1:11434';

/** Providers that run on this machine and need no credential. */
const LOCAL_PROVIDERS: ReadonlySet<string> = new Set(['ollama']);

export interface BrowserInferenceTransportOptions {
  /** Injected in tests. Production always uses the real thing. */
  fetch?: typeof globalThis.fetch;
}

/** The browser build's transport: local inference, and nothing else. */
export class BrowserInferenceTransport implements InferenceTransport {
  readonly id = 'browser';
  readonly #fetch: typeof globalThis.fetch;

  constructor(options: BrowserInferenceTransportOptions = {}) {
    this.#fetch = options.fetch ?? ((...args) => globalThis.fetch(...args));
  }

  unavailableReason(providerId?: string): string | null {
    if (providerId !== undefined && LOCAL_PROVIDERS.has(providerId)) return null;

    return 'This is a web build. A key held in the page would be readable by everything in the page, so cloud inference needs the desktop shell. Local models on this machine work here.';
  }

  /**
   * Always false, and deliberately not "not yet".
   *
   * Unchanged by the loopback permission above, and the two must not be
   * confused: the browser may reach a local server precisely because that
   * server needs no credential. It still holds none, for anyone.
   */
  hasCredential(): boolean {
    return false;
  }

  async request(options: {
    providerId: string;
    path: string;
    body: unknown;
    signal?: AbortSignal;
  }): Promise<unknown> {
    const refusal = this.unavailableReason(options.providerId);
    if (refusal !== null) throw new Error(refusal);

    let response: Response;
    try {
      response = await this.#fetch(`${LOCAL_INFERENCE_ORIGIN}${options.path}`, {
        method: options.body === null ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json' },
        ...(options.body === null ? {} : { body: JSON.stringify(options.body) }),
        ...(options.signal ? { signal: options.signal } : {}),
      });
    } catch (error) {
      // A refused connection and a blocked request are indistinguishable from
      // here, and they have different fixes, so both are named rather than one
      // being guessed at.
      throw new Error(
        `I could not reach the local AI service at ${LOCAL_INFERENCE_ORIGIN}. Either it is not running, or this page is not permitted to reach it.`,
        { cause: error },
      );
    }

    if (!response.ok) {
      throw new Error(
        `The local AI service answered with ${response.status} ${response.statusText}.`,
      );
    }

    return response.json();
  }
}

/** The shape the shell exposes. Kept narrow deliberately. */
interface TauriInvoke {
  <T>(command: string, args?: Record<string, unknown>): Promise<T>;
}

export interface TauriInferenceTransportOptions {
  invoke: TauriInvoke;
  /**
   * Which providers the shell reports a key for. Ids only - the values stay
   * in Rust and are never sent to the web view, not even to be counted.
   */
  configuredProviders?: readonly string[];
}

/**
 * Makes the request in Rust.
 *
 * The web view sends a provider id, a path and a body. It never sends a
 * credential, because it never has one: the shell attaches the key on its side
 * of the boundary, immediately before the request goes out.
 */
export class TauriInferenceTransport implements InferenceTransport {
  readonly id = 'tauri';

  readonly #invoke: TauriInvoke;
  #configured: Set<string>;

  constructor(options: TauriInferenceTransportOptions) {
    this.#invoke = options.invoke;
    this.#configured = new Set(options.configuredProviders ?? []);
  }

  /** Ask the shell which providers it holds a key for. Ids, never values. */
  async refreshCredentials(): Promise<string[]> {
    try {
      const ids = await this.#invoke<string[]>('configured_inference_providers');
      this.#configured = new Set(Array.isArray(ids) ? ids : []);
    } catch {
      this.#configured = new Set();
    }
    return [...this.#configured];
  }

  unavailableReason(): null {
    return null;
  }

  hasCredential(providerId: string): boolean {
    return this.#configured.has(providerId);
  }

  async request(options: {
    providerId: string;
    path: string;
    body: unknown;
    signal?: AbortSignal;
  }): Promise<unknown> {
    if (!this.hasCredential(options.providerId)) {
      throw new Error(`${options.providerId} inference is not configured.`);
    }

    // The argument shape is not free-form, and getting it wrong fails in the
    // most expensive way available.
    //
    // The Rust command is `inference_request(request: InferenceRequest)` - one
    // parameter, named `request` - and Tauri matches arguments by parameter
    // name. Sending `{ provider, path, body }` flat, as this did, never
    // reached Ollama at all: it failed at the argument boundary with a
    // deserialization error, which the provider then reported as "I'm unable
    // to reach the local AI service". So local inference appeared to be a
    // connection problem, in the desktop shell only, for as long as this code
    // existed - while the browser build worked, because it calls fetch
    // directly and never crosses this boundary.
    //
    // `google_request(path, body)` takes individual parameters and is called
    // flat, correctly. The two conventions sitting side by side is what made
    // this easy to write and invisible to read.
    try {
      return await this.#invoke<unknown>('inference_request', {
        request: {
          provider: options.providerId,
          path: options.path,
          body: options.body ?? null,
        },
      });
    } catch (error) {
      // Tauri rejects with a plain value, not an Error, and an unwrapped
      // rejection loses its message to every `instanceof Error` check between
      // here and the screen - which is how the real reason above stayed
      // hidden even after the message that would have shown it was written.
      throw error instanceof Error ? error : new Error(messageFrom(error));
    }
  }

  /**
   * Stream a reply, a piece at a time.
   *
   * Uses a Tauri channel rather than global events, so a reply cannot be
   * delivered to the wrong listener: the channel belongs to this call and
   * nothing else can receive on it. With global events, two conversations
   * running at once would interleave into each other.
   *
   * The `Channel` class is imported here rather than at module load, because
   * this file is also used in the browser, where importing the Tauri API at
   * the top would fail before anything could explain why.
   */
  async streamChat(options: {
    providerId: string;
    path: string;
    body: unknown;
    onEvent: (event: StreamEvent) => void;
  }): Promise<void> {
    const { Channel } = await import('@tauri-apps/api/core');

    const channel = new Channel<StreamEvent>();
    channel.onmessage = (event) => options.onEvent(event);

    try {
      await this.#invoke<void>('inference_stream', {
        request: {
          provider: options.providerId,
          path: options.path,
          body: options.body ?? null,
        },
        onEvent: channel,
      });
    } catch (error) {
      throw error instanceof Error ? error : new Error(messageFrom(error));
    }
  }
}

/**
 * Whether this transport can stream, and how.
 *
 * Optional on purpose: a transport that cannot stream should not have to
 * pretend. Callers check for it and fall back to a whole-reply request, which
 * is what the browser does - it has no channel to stream over.
 */
export interface StreamingTransport {
  streamChat(options: {
    providerId: string;
    path: string;
    body: unknown;
    onEvent: (event: StreamEvent) => void;
  }): Promise<void>;
}

/**
 * Can this transport be asked which credentials the host holds?
 *
 * Duck-typed like `canStream` above, for the same reason: the browser
 * transport has no host to ask, and a required method would force it to
 * answer a question it cannot.
 */
export function canRefreshCredentials(
  value: unknown,
): value is { refreshCredentials(): Promise<string[]> } {
  return typeof (value as { refreshCredentials?: unknown } | null)?.refreshCredentials
    === 'function';
}

export function canStream(value: unknown): value is StreamingTransport {
  return typeof (value as StreamingTransport | null)?.streamChat === 'function';
}

/**
 * Whatever the shell rejected with, as a sentence.
 *
 * Exported because the same bug reappeared in the voice provider: Tauri
 * rejects with a plain object, so `String(error)` gives "[object Object]" and
 * the provider's real message - the one that says whether this was a bad key,
 * a bad request or a rate limit - is lost. One copy of this, used by
 * everything that crosses the shell boundary.
 */
export function messageFrom(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error !== null && typeof error === 'object') {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim() !== '') return message;
    try {
      return JSON.stringify(error);
    } catch {
      return 'The shell refused the request.';
    }
  }
  return 'The shell refused the request.';
}

/**
 * The same boundary, for Google.
 *
 * A separate class rather than another branch inside the one above, because
 * the two are not the same shape underneath: inference carries an API key from
 * the environment, and Google carries an OAuth token the shell minted, stored
 * and refreshes. Sharing a command would mean one `match` deciding between
 * credential kinds, which is the sort of place a path ends up reaching the
 * wrong wall.
 *
 * `hasCredential` is a question about a stored token, which only the shell can
 * answer, so it is cached from `refreshStatus()` rather than guessed. The
 * front end still never sees the token itself - `google_status` returns a
 * boolean and an address, and nothing else.
 */
export class TauriGoogleTransport implements InferenceTransport {
  readonly id = 'tauri-google';

  readonly #invoke: TauriInvoke;
  #connected = false;
  #account: string | null = null;

  constructor(options: { invoke: TauriInvoke }) {
    this.#invoke = options.invoke;
  }

  get account(): string | null {
    return this.#account;
  }

  /** Ask the shell whether a token is held. Never asks for the token. */
  async refreshStatus(): Promise<{ connected: boolean; account: string | null }> {
    try {
      const status = await this.#invoke<{ connected: boolean; account: string | null }>(
        'google_status',
      );
      this.#connected = status.connected === true;
      this.#account = this.#connected ? (status.account ?? null) : null;
    } catch {
      this.#connected = false;
      this.#account = null;
    }
    return { connected: this.#connected, account: this.#account };
  }

  /**
   * Run the consent flow. Resolves with the connected address.
   *
   * The client id and secret pass through the page on their way to the shell,
   * once, because the user types them into a settings field and there is
   * nowhere else for them to enter. They are stored on the far side and never
   * read back - `google_status` has no field for them.
   */
  async connect(clientId: string, clientSecret: string): Promise<string> {
    const account = await this.#invoke<string>('google_connect', { clientId, clientSecret });
    await this.refreshStatus();
    return account;
  }

  async disconnect(): Promise<void> {
    await this.#invoke<void>('google_disconnect');
    this.#connected = false;
    this.#account = null;
  }

  unavailableReason(): null {
    return null;
  }

  hasCredential(): boolean {
    return this.#connected;
  }

  async request(options: { path: string; body: unknown }): Promise<unknown> {
    try {
      return await this.#invoke<unknown>('google_request', {
        path: options.path,
        body: options.body,
      });
    } catch (error) {
      // The shell deletes the stored token when Google declares the grant
      // dead, but this side caches the account, so without re-asking the UI
      // would keep showing "connected to you@example.com" while every call
      // failed. That is the same lie the shell just went to the trouble of
      // removing, moved one layer up.
      //
      // This matters weekly rather than rarely: Victor stays on Google's
      // Testing status by choice, and a test user's sign-in lasts seven days.
      if (expiredConnection(error)) await this.refreshStatus();
      throw error;
    }
  }
}

/**
 * Did this failure mean the Google connection is finished?
 *
 * Matched on the shell's own sentence rather than a status code, because a
 * Tauri command failure arrives as a string. The check is deliberately
 * narrow - a false positive signs the user out of a working connection, which
 * is worse than a status line that is briefly stale.
 */
export function expiredConnection(error: unknown): boolean {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return /has expired this connection/i.test(text);
}
