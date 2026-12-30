import type { Measure } from '../md/watch.js';

/** What a change is. Told apart everywhere, because on a screen they all look like things moving. */
export type ChangeKind = 'chemical transformation' | 'computed structural change' | 'position' | 'orientation' | 'visual effect';
export interface SimEvent {
  /** Picoseconds in a simulation. In a picture of a reaction, how far through, 0 to 1. */
  readonly at: number;
  readonly what: string;
  readonly kind: ChangeKind | null;
}
interface About { readonly guest: string; readonly medium: string; readonly ions: boolean; readonly guests: number }
/** Over this many looks, so that one jostle is not an event. */
const WINDOW = 4;
const BENDS = [0.6, 1.2, 2] as const;

/**
 * Listens to the measurements as they come and says when something has changed
 * and stayed changed. Nothing is ever put in by hand: every event is a number
 * that crossed a line.
 */
export class Noticer {
  readonly events: SimEvent[] = [];
  readonly #about: About;
  readonly #late: Measure[] = [];
  #links = false;
  #lone = 0;
  #leastLone: number | null = null;
  #bends = 0;
  constructor(about: About) {
    this.#about = about;
  }
  hear(one: Measure): void {
    const { guest, medium, ions, guests } = this.#about;
    const add = (what: string, kind: ChangeKind | null) => { this.events.push({ at: one.ps, what, kind }); };
    if (this.#late.length === 0) {
      add(`It began, with the ${guest} set down in ${medium} and let settle${one.links > 0 ? `. ${one.links} hydrogen bonds had formed by then` : ''}.`, null);
      this.#links = one.links > 0;
      this.#lone = one.lone ?? 0;
      this.#leastLone = one.lone;
    }
    this.#late.push(one);
    if (this.#late.length > WINDOW) this.#late.shift();
    if (this.#late.length < WINDOW) return;
    const all = (by: (each: Measure) => boolean) => this.#late.every(by);
    if (!this.#links && all((each) => each.links > 0)) { this.#links = true; add(`The first hydrogen bond formed between the ${guest} and the ${medium}. That is an attraction, and not a chemical bond.`, 'position'); }
    if (one.lone !== null && this.#leastLone !== null) {
      const now = Math.min(...this.#late.map((each) => each.lone ?? 0));
      const most = Math.max(...this.#late.map((each) => each.lone ?? 0));
      if (now > this.#lone) { add(ions ? `${now - this.#lone === 1 ? 'An ion' : `${now - this.#lone} ions`} came away from the lump and went off into the ${medium}. ${now} of ${guests} ${now === 1 ? 'is' : 'are'} now by ${now === 1 ? 'itself' : 'themselves'}.` : `${now - this.#lone === 1 ? 'One' : now - this.#lone} of the ${guest} molecules moved off from the others.`, 'position'); this.#lone = now; }
      else if (most < this.#lone) { add(ions ? `${this.#lone - most === 1 ? 'An ion' : `${this.#lone - most} ions`} came back to the lump. ${most} of ${guests} ${most === 1 ? 'is' : 'are'} by ${most === 1 ? 'itself' : 'themselves'}.` : `${this.#lone - most === 1 ? 'One' : this.#lone - most} of the ${guest} molecules came up against another.`, 'position'); this.#lone = most; }
    }
    while (this.#bends < BENDS.length && all((each) => each.bend > (BENDS[this.#bends] as number))) {
      add(`The ${guest} ${this.#bends === 0 ? 'bent into another shape' : 'bent further'}: its atoms are ${one.bend.toFixed(1)} \u00e5ngstr\u00f6ms on average from where they were in it. Its bonds turned, and none broke.`, 'computed structural change');
      this.#bends += 1;
    }
  }
  end(ps: number): void { this.events.push({ at: ps, what: 'The computing stopped here.', kind: null }); }
}
