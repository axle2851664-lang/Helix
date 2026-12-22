/**
 * How often an assistant addresses the user by name, and never twice running.
 *
 * The rule exists because of what happens without it. The original instruction
 * for one of these assistants was to use the address in almost every sentence,
 * and the result read as parody rather than courtesy — "Yes sir." /
 * "Certainly sir." / "Of course sir." in succession sounds like a machine
 * performing deference, not a person being polite. A real assistant addresses
 * you when it is natural to: opening a reply, confirming something, delivering
 * news. Not four times a minute.
 *
 * The rate is enforced rather than left to chance, because a rule applied by
 * feel drifts — and because a model given the rate *in words* used the address
 * in five replies out of six. It is a request to a model and a rule here.
 *
 * The target rate is a constructor argument because it is part of a character.
 * One assistant addressing the user at the same cadence as another is one of
 * the ways two assistants stop being two assistants.
 */
export interface AddressWindowOptions {
  /**
   * Target share of conversational replies carrying the address, 0 to 1.
   *
   * Frequent enough to be characteristic, sparse enough that it never lands
   * twice in a row by default — where that balance sits is the character's.
   */
  readonly rate: number;
  /**
   * The forms used, in alternation.
   *
   * Alternating rather than randomising: random choice produces runs, and the
   * same form three times running reads as a tic. Strict alternation is the
   * simplest thing that never does that, and being deterministic it keeps
   * tests predictable.
   */
  readonly forms: readonly string[];
  /** How many recent replies the rate is measured over. Defaults to 12. */
  readonly window?: number;
}

export class AddressWindow {
  readonly #rate: number;
  readonly #forms: readonly string[];
  readonly #window: number;
  /** true where the address was used, newest last. */
  #history: boolean[] = [];
  #form = 0;

  constructor(options: AddressWindowOptions) {
    if (options.forms.length === 0) {
      throw new Error('An address window needs at least one form to alternate between.');
    }
    if (!(options.rate >= 0 && options.rate <= 1)) {
      throw new Error(`An address rate must be between 0 and 1; got ${options.rate}.`);
    }
    this.#rate = options.rate;
    this.#forms = options.forms;
    this.#window = options.window ?? 12;
  }

  get rate(): number {
    return this.#rate;
  }

  /** Share of the recent window that carried the address. */
  recentRate(): number {
    if (this.#history.length === 0) return 0;
    return this.#history.filter(Boolean).length / this.#history.length;
  }

  /**
   * Should this reply carry the address?
   *
   * Rate-based rather than random: randomness produces runs, and a run of four
   * is exactly the effect being avoided. Never twice in immediate succession,
   * which is checked first because it holds regardless of the rate — at a high
   * target rate the arithmetic alone would permit a run.
   */
  shouldAddress(): boolean {
    if (this.#history.at(-1) === true) return false;
    return this.recentRate() < this.#rate;
  }

  /** Record what this reply actually did, so the window reflects reality. */
  record(used: boolean): void {
    this.#history.push(used);
    if (this.#history.length > this.#window) this.#history.shift();
  }

  /** The next form in the alternation. Advances only when one is taken. */
  next(): string {
    const form = this.#forms[this.#form % this.#forms.length] as string;
    this.#form += 1;
    return form;
  }

  /** For tests, and for a fresh conversation. */
  reset(): void {
    this.#history = [];
    this.#form = 0;
  }
}
