/**
 * The replay window.
 *
 * A valid signature is reusable forever unless something remembers. Binding
 * the MAC to the content stops a forger from *altering* a captured envelope;
 * it does nothing to stop them sending the same one again. `issued` plus
 * `nonce` plus a bounded memory closes that.
 *
 * The window is short - sixty seconds - because both ends are machines with
 * clocks, not people typing. A long window is a long replay opportunity and
 * buys nothing but tolerance for clocks nobody is synchronising.
 */

/** How far either side of now an envelope's `issued` may fall. */
export const REPLAY_WINDOW_MS = 60_000;

/**
 * A cap on remembered nonces, so a flood cannot exhaust memory.
 *
 * Reached only under a rate no legitimate pair produces: at sixty seconds of
 * window, 20,000 entries is over 300 envelopes a second. When it is reached
 * the oldest are dropped first, which is the safe direction - an entry old
 * enough to be dropped is close to falling outside the window anyway, and
 * `withinWindow` refuses it on `issued` without needing the memory at all.
 */
export const MAX_REMEMBERED = 20_000;

export type WindowVerdict = 'fresh' | 'expired' | 'future-dated';

/**
 * Whether `issued` is close enough to now.
 *
 * Future-dated is reported separately from expired because they mean different
 * things: an expired envelope is usually a slow network or a replay, while a
 * future-dated one is a clock that disagrees, and telling a user to check the
 * network when the real fault is the clock wastes their afternoon.
 */
export function withinWindow(
  issued: number,
  now: number,
  windowMs: number = REPLAY_WINDOW_MS,
): WindowVerdict {
  if (!Number.isFinite(issued)) return 'expired';
  const drift = issued - now;
  if (drift > windowMs) return 'future-dated';
  if (-drift > windowMs) return 'expired';
  return 'fresh';
}

/**
 * Nonces seen inside the window.
 *
 * Deliberately not a cache with a timer. Pruning happens on use, so a receiver
 * that goes quiet holds nothing running, and the memory cannot drift out of
 * step with a clock that changed while nothing was arriving.
 */
export class ReplayMemory {
  readonly #seen = new Map<string, number>();
  readonly #windowMs: number;
  readonly #max: number;

  constructor(options: { windowMs?: number; max?: number } = {}) {
    this.#windowMs = options.windowMs ?? REPLAY_WINDOW_MS;
    this.#max = options.max ?? MAX_REMEMBERED;
  }

  /** How many nonces are currently remembered. For tests and for a status panel. */
  get size(): number {
    return this.#seen.size;
  }

  /** Drop everything that can no longer be replayed anyway. */
  prune(now: number): void {
    for (const [nonce, issued] of this.#seen) {
      if (now - issued > this.#windowMs) this.#seen.delete(nonce);
    }
  }

  /**
   * Record a nonce, and report whether it had been seen.
   *
   * One call rather than a `seen` then a `remember`, because two calls is a
   * race: between them, a second copy of the same envelope can pass the check
   * before the first has been recorded. A receiver that checks and then
   * records has a replay window of its own making.
   */
  admit(nonce: string, issued: number, now: number): boolean {
    this.prune(now);

    if (this.#seen.has(nonce)) return false;

    if (this.#seen.size >= this.#max) {
      // Map iterates in insertion order, so the first entry is the oldest seen.
      const oldest = this.#seen.keys().next();
      if (!oldest.done) this.#seen.delete(oldest.value);
    }

    this.#seen.set(nonce, issued);
    return true;
  }

  /** Forget everything. Used when a key is rotated, which invalidates the lot. */
  clear(): void {
    this.#seen.clear();
  }
}
