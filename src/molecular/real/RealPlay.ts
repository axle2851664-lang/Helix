import type { Conditions } from './conditions.js';
import { estimate, type Estimate } from './estimate.js';

/** However long it takes, it is watched in about this long. */
const FILM_MS = 14_000;
const TICK_MS = 40;
/** Something over in a blink is still given long enough to be seen. */
export const CURVE = 0.6;
/** What somebody timed, by what it was. Kept with their experiments. */
const TIMED = new Map<string, number>();
export const timings = (): Array<[string, number]> => [...TIMED];
export const useTimings = (all: ReadonlyArray<readonly [string, number]>): void => { for (const [what, off] of all) if (typeof what === 'string' && Number.isFinite(off) && off > 0) TIMED.set(what, off); };

/** Something happening in a glass, at the speed that it does, or as many times that as it takes to watch. */
export class RealPlay {
  #it: Estimate;
  /** Seconds in. */
  at = 0;
  playing = false;
  /** One second for one second. */
  live = false;
  version = 0;
  /** As they were asked about. */
  readonly names: readonly [string, string];
  readonly #heard = new Set<() => void>();
  #timer: ReturnType<typeof setInterval> | undefined;
  constructor(it: Estimate, names: readonly [string, string]) { this.#it = it; this.names = names; }
  /** Null when there is nothing honest to go by. */
  static of(put: string, into: string, given: Partial<Conditions> = {}): RealPlay | null {
    const first = estimate(put, into, given);
    if (first === null) return null;
    const tuned = TIMED.get(keyOf(first));
    return new RealPlay(tuned === undefined ? first : estimate(put, into, given, tuned) ?? first, [put, into]);
  }
  get it(): Estimate { return this.#it; }
  readonly subscribe = (hear: () => void): (() => void) => { this.#heard.add(hear); return () => { this.#heard.delete(hear); }; };
  #tell(): void { this.version += 1; for (const hear of this.#heard) hear(); }
  /** The slider goes slowly at first, since that is when most of it happens. */
  get place(): number { return (this.at / this.#it.ends) ** CURVE; }
  seekPlace(place: number): void { this.seek(this.#it.ends * Math.max(0, Math.min(1, place)) ** (1 / CURVE)); }
  seek(seconds: number): void { this.pause(); this.at = Math.max(0, Math.min(this.#it.ends, seconds)); this.#tell(); }
  play(live = false): void {
    this.pause();
    if (this.at >= this.#it.ends) this.at = 0;
    this.playing = true;
    this.live = live;
    const [from, start, first] = [this.place, performance.now(), this.at];
    this.#timer = setInterval(() => {
      const gone = performance.now() - start;
      if (live) this.at = Math.min(this.#it.ends, first + gone / 1_000);
      else this.at = Math.min(1, from + gone / FILM_MS) ** (1 / CURVE) * this.#it.ends;
      if (this.at >= this.#it.ends) this.pause(); else this.#tell();
    }, TICK_MS);
    this.#tell();
  }
  pause(): void { clearInterval(this.#timer); if (!this.playing) return; this.playing = false; this.#tell(); }
  end(): void { clearInterval(this.#timer); this.playing = false; }
  /** Done another way. It is as far along as it was, by the clock. */
  change(given: Partial<Conditions>): boolean {
    const next = estimate(...this.names, { ...this.#it.how, ...given });
    if (next === null) return false;
    const tuned = TIMED.get(keyOf(next));
    this.#it = tuned === undefined ? next : estimate(...this.names, next.how, tuned) ?? next;
    this.at = Math.min(this.at, this.#it.ends);
    this.#tell();
    return true;
  }
  /** It is going by somebody's own timing. */
  get tuned(): boolean { return TIMED.has(keyOf(this.#it)); }
  /** Back to what is worked out. */
  untime(): void {
    TIMED.delete(keyOf(this.#it));
    this.#it = estimate(...this.names, this.#it.how) ?? this.#it;
    this.at = Math.min(this.at, this.#it.ends);
    this.#tell();
  }
  /** It was timed, and that is better than anything worked out. Says by how much this was off. */
  timed(seconds: number): { readonly off: number; readonly believable: boolean } | null {
    const plain = estimate(...this.names, this.#it.how);
    if (plain?.takes == null || seconds <= 0) return null;
    const off = seconds / plain.takes.likely;
    // A hundred times out is some other thing being timed, or done another way than was said.
    if (off > 60 || off < 1 / 60) return { off, believable: false };
    TIMED.set(keyOf(plain), off);
    this.#it = estimate(...this.names, plain.how, off) ?? plain;
    this.at = Math.min(this.at, this.#it.ends);
    this.#tell();
    return { off, believable: true };
  }
}
const keyOf = (it: Estimate) => `${it.put}|${it.into}|${it.kind}|${it.how.mixing}|${it.how.grain}`;
/** Only for tests: nothing remembered from the last. */
export const forgetTimings = (): void => TIMED.clear();
