/**
 * Finding a local model runtime from a browser, and telling three failures apart.
 *
 * The other assistant already talks to Ollama, through a native proxy, and does
 * not face the problem this file exists for. It keeps two failures firmly
 * apart — the service is not running, and the service is running with nothing
 * pulled — because they need different fixes and collapsing them into "local
 * AI unavailable" tells the user nothing.
 *
 * **A browser adds a third**, and it is the one most likely to be misreported:
 * the runtime is running, and refusing this page. `fetch` cannot see the
 * difference, because a cross-origin rejection and a dead port both surface as
 * the same opaque `TypeError: Failed to fetch` — by design, so that a page
 * cannot port-scan the machine it is on.
 *
 * Guessing wrong here is not a cosmetic failure. "Ollama isn't running" sends
 * someone to start a service that is already running, and they will not find
 * the real fix by trying harder at the wrong one.
 *
 * ## How the three are separated
 *
 * A second request with `mode: 'no-cors'`. The response is opaque and unusable
 * — status 0, no headers, no body — but *whether it resolves at all* is the
 * signal, because the browser still has to make the connection:
 *
 * | | normal `fetch` | `mode: 'no-cors'` |
 * |---|---|---|
 * | nothing listening | throws | **throws** |
 * | running, origin refused | throws | **resolves, opaque** |
 * | running, origin allowed | works | resolves |
 *
 * Measured in Chromium against a server with and without the header, and
 * against a closed port. It is not a documented guarantee, so `unknown` exists
 * for the case where the opaque probe itself does something unexpected — a
 * wrong answer here is worse than no answer.
 *
 * This leaks only whether *something* is listening on a port the user told us
 * to look at, which the user already knows.
 */

export type Reachability =
  /** Answered, and this page may read the answer. */
  | 'reachable'
  /** Something is listening and refused this origin. Almost always CORS. */
  | 'blocked'
  /** Nothing is listening. */
  | 'absent'
  /** The probes disagreed in a way this code does not model. */
  | 'unknown';

/** The default Ollama endpoint. Loopback only — never a remote host by default. */
export const DEFAULT_ORIGIN = 'http://127.0.0.1:11434';

export const TAGS_PATH = '/api/tags';
export const CHAT_PATH = '/api/chat';

export interface ProbeResult {
  readonly reachability: Reachability;
  /** The models the runtime reports. Empty unless `reachable`. */
  readonly models: readonly InstalledModel[];
}

export interface InstalledModel {
  readonly id: string;
  /** Null where the runtime does not say, which is not the same as zero. */
  readonly parameterSize: string | null;
  readonly family: string | null;
  readonly diskBytes: number | null;
}

export interface ProbeOptions {
  readonly origin?: string;
  /**
   * Injected so this is testable and so a native host can substitute its own.
   * Defaults to the global `fetch`.
   */
  readonly fetcher?: typeof fetch;
  readonly timeoutMs?: number;
}

/**
 * Ask what is there.
 *
 * Never throws. Every outcome is one of the four states, because a caller that
 * has to wrap this in a try/catch will eventually forget and will then show a
 * stack trace to someone who wanted to know whether their model was running.
 */
export async function probe(options: ProbeOptions = {}): Promise<ProbeResult> {
  const origin = options.origin ?? DEFAULT_ORIGIN;
  const fetcher = options.fetcher ?? globalThis.fetch;
  const url = `${origin}${TAGS_PATH}`;

  let response: Response;
  try {
    response = await withTimeout(fetcher(url), options.timeoutMs ?? 2000);
  } catch {
    // Could be anything. The second probe says which.
    return { reachability: await classifyFailure(fetcher, url, options.timeoutMs ?? 2000), models: [] };
  }

  if (!response.ok) {
    // It answered and said no. That is a running service, not an absent one.
    return { reachability: 'blocked', models: [] };
  }

  try {
    return { reachability: 'reachable', models: readModels(await response.json()) };
  } catch {
    // Something is there and speaking, but not Ollama's dialect.
    return { reachability: 'unknown', models: [] };
  }
}

async function classifyFailure(
  fetcher: typeof fetch,
  url: string,
  timeoutMs: number,
): Promise<Reachability> {
  try {
    const opaque = await withTimeout(fetcher(url, { mode: 'no-cors' }), timeoutMs);
    // It resolved, so the connection was made and only the *reading* was
    // refused. `type` is checked rather than assumed: a fetcher that does not
    // implement no-cors the way a browser does would otherwise be read as a
    // CORS rejection, which is a confident wrong answer.
    return opaque.type === 'opaque' ? 'blocked' : 'unknown';
  } catch {
    return 'absent';
  }
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const expiry = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), ms);
  });
  try {
    return await Promise.race([work, expiry]);
  } finally {
    clearTimeout(timer!);
  }
}

/**
 * Read the tag list defensively; it is not our type.
 *
 * Every field is checked, and an entry without a usable name is dropped rather
 * than given a placeholder — a model called "unknown" in a picker is a model
 * someone will try to select.
 */
export function readModels(payload: unknown): InstalledModel[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const models = (payload as Record<string, unknown>)['models'];
  if (!Array.isArray(models)) return [];

  return models
    .map((raw): InstalledModel | null => {
      if (typeof raw !== 'object' || raw === null) return null;
      const entry = raw as Record<string, unknown>;
      const id = entry['name'];
      if (typeof id !== 'string' || id === '') return null;

      const details =
        typeof entry['details'] === 'object' && entry['details'] !== null
          ? (entry['details'] as Record<string, unknown>)
          : {};

      return {
        id,
        parameterSize:
          typeof details['parameter_size'] === 'string' ? details['parameter_size'] : null,
        family: typeof details['family'] === 'string' ? details['family'] : null,
        // Null rather than zero where the runtime is silent. Zero would render
        // as "0 GB on disk", which reads as a fact rather than a gap.
        diskBytes: typeof entry['size'] === 'number' ? entry['size'] : null,
      };
    })
    .filter((model): model is InstalledModel => model !== null);
}
