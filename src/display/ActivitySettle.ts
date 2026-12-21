import type { Activity } from './brightness.js';

/**
 * Wait until the samples agree before believing them.
 *
 * The same rule the gesture layer follows, for the same reason: one reading is
 * not evidence. A media session reports `Playing` for a frame while a page
 * loads an advertisement; a game's window is briefly borderless-fullscreen
 * while it alt-tabs. Acting on either gives a brightness that flickers, which
 * is worse than a brightness that never changes.
 *
 * Entering and leaving are held for different lengths on purpose. Dimming can
 * afford to be slow - nobody minds the screen settling a few seconds into a
 * film. Coming back has to tolerate a pause: stopping a video for ten seconds
 * to read a message should not brighten the screen and then dim it again, so
 * leaving is held *longer* than entering, not shorter.
 */

export interface SettleRules {
  /** Agreeing samples before a new activity is believed. */
  readonly toEnter: number;
  /** Agreeing samples of `none` before Victor accepts that it has ended. */
  readonly toLeave: number;
}

export const SETTLE_RULES: SettleRules = { toEnter: 3, toLeave: 5 };

export class ActivitySettle {
  readonly #rules: SettleRules;
  /** What Victor currently believes. */
  #settled: Activity = 'none';
  /** The candidate the recent samples have been pointing at. */
  #candidate: Activity = 'none';
  #agreed = 0;

  constructor(rules: SettleRules = SETTLE_RULES) {
    this.#rules = rules;
  }

  get settled(): Activity {
    return this.#settled;
  }

  /** How many samples in a row have agreed with the current candidate. */
  get agreed(): number {
    return this.#agreed;
  }

  /**
   * Feed one sample. Returns the settled activity if this sample changed it,
   * and null otherwise - so a caller can act only on real transitions rather
   * than re-deciding on every tick.
   */
  push(sample: Activity): Activity | null {
    if (sample === this.#settled) {
      // Back to what we already believe: whatever was building, drop it.
      this.#candidate = sample;
      this.#agreed = 0;
      return null;
    }

    if (sample !== this.#candidate) {
      this.#candidate = sample;
      this.#agreed = 1;
    } else {
      this.#agreed += 1;
    }

    const needed = sample === 'none' ? this.#rules.toLeave : this.#rules.toEnter;
    if (this.#agreed < needed) return null;

    this.#settled = sample;
    this.#agreed = 0;
    return sample;
  }

  /** Forget everything. Used when the feature is switched off. */
  reset(): void {
    this.#settled = 'none';
    this.#candidate = 'none';
    this.#agreed = 0;
  }
}
