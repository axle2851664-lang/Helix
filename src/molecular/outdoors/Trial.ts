import type { Molecule } from '../molecule.js';
import { chainNamed, type Chain } from '../polymers.js';
import { hanging, type Hanging } from './hang.js';
import { likely, pullsBack, type Material } from './materials.js';
import { PLACES, type PlaceId } from './places.js';
import { ceilingOf, type Pulled, type PullFrame } from './pull.js';
import type { FromPull, ToPull } from './pull.worker.js';
import { BOUNDS, CALM, outlook, weathered, type Outlook, type Weather } from './weather.js';

interface Machine { postMessage(message: ToPull): void; terminate(): void; onmessage: ((event: { data: FromPull }) => void) | null; onerror: ((event: { message?: string }) => void) | null }
export type MakePull = () => Machine;
const maker = (): MakePull | null => (typeof Worker === 'undefined' ? null : () => new Worker(new URL('./pull.worker.ts', import.meta.url), { type: 'module' }) as unknown as Machine);
/** Where the same words are kept for every one that tells when it changes. */
export class Told {
  version = 0;
  readonly #heard = new Set<() => void>();
  readonly subscribe = (hear: () => void): (() => void) => { this.#heard.add(hear); return () => { this.#heard.delete(hear); }; };
  protected tell(): void { this.version += 1; for (const hear of this.#heard) hear(); }
}

/** A short piece of a chain, pulled apart atom by atom, three times over if there is time. */
export class PullTest extends Told {
  phase: 'building' | 'pulling' | 'done' | 'failed' = 'building';
  why: string | null = null;
  molecule: Molecule | null = null;
  /** Of the first of them, to be looked at again. */
  readonly frames: PullFrame[] = [];
  readonly runs: Pulled[] = [];
  /** Which one is being pulled now. */
  run = 0;
  last: PullFrame | null = null;
  /** Which of the kept ones is looked at. Null is the newest. */
  cursor: number | null = null;
  replaying = false;
  /** Brought back, with what came of it and not the pictures. */
  saved = false;
  #machine: Machine | null = null;
  #over = false;
  #timer: ReturnType<typeof setInterval> | undefined;
  readonly #waiting: Array<() => void> = [];
  constructor(build: Promise<Molecule> | null, make: MakePull | null, kelvin = 298) {
    super();
    void build?.then((molecule) => {
      this.molecule = molecule;
      if (this.#over || make === null) { this.tell(); return; }
      this.phase = 'pulling';
      this.#machine = make();
      this.#machine.onerror = (event) => this.#end('failed', event.message ?? 'Its thread stopped.');
      this.#machine.onmessage = ({ data }) => this.#hear(data);
      this.#machine.postMessage({ molecule, kelvin });
      this.tell();
    }, (error: unknown) => this.#end('failed', error instanceof Error ? error.message : String(error)));
  }
  static kept(runs: readonly Pulled[], build: Promise<Molecule> | null): PullTest {
    const it = new PullTest(build, null);
    it.runs.push(...runs);
    it.phase = 'done';
    it.saved = true;
    return it;
  }
  #hear(data: FromPull): void {
    if (data.is === 'broken') return this.#end('failed', data.why);
    if (data.is === 'done') return this.#end('done');
    if (data.is === 'pulled') this.runs.push(data.one);
    else { this.run = data.run; this.last = data.frame; if (data.run === 0) this.frames.push(data.frame); }
    this.tell();
  }
  #end(phase: 'done' | 'failed', why: string | null = null): void {
    this.phase = phase;
    this.why = why;
    this.#machine?.terminate();
    if (phase === 'done' && this.frames.length > 0 && this.cursor === null) this.cursor = this.frames.length - 1;
    for (const done of this.#waiting.splice(0)) done();
    this.tell();
  }
  finished(): Promise<void> { return this.phase === 'done' || this.phase === 'failed' ? Promise.resolve() : new Promise((done) => { this.#waiting.push(done); }); }
  get shown(): PullFrame | null { return this.cursor === null ? this.last : this.frames[this.cursor] ?? this.last; }
  seek(to: number): void { this.hold(); if (this.frames.length > 0) this.cursor = Math.max(0, Math.min(this.frames.length - 1, Math.round(to))); this.tell(); }
  replay(): void {
    if (this.frames.length < 2) return;
    this.hold();
    if (this.cursor === null || this.cursor >= this.frames.length - 1) this.cursor = 0;
    this.replaying = true;
    this.#timer = setInterval(() => { this.cursor = Math.min(this.frames.length - 1, (this.cursor ?? 0) + 1); if (this.cursor >= this.frames.length - 1) this.hold(); this.tell(); }, 50);
    this.tell();
  }
  hold(): void { clearInterval(this.#timer); this.replaying = false; }
  end(): void { this.#over = true; this.hold(); this.#machine?.terminate(); for (const done of this.#waiting.splice(0)) done(); }
}

/** Kept with an experiment. */
export interface Kept { readonly name: string; readonly how: Weather; readonly open: boolean; readonly pulled: readonly Pulled[]; /** Kilograms, where weights were hung from it. */ readonly hung?: number }
const FILM_MS = 12_000;
/** As long as anybody would leave a line up to see. */
const FILM_MONTHS = 120;

/** A line of one material outside, in whatever weather, and its chain being pulled apart. */
export class Trial extends Told {
  readonly material: Material;
  how: Weather;
  /** Months are going by. */
  playing = false;
  view: 'outside' | 'stretch' | 'hang' | 'pull' = 'outside';
  /** How far it is stretched, in the test that is done with it between two grips: 0 to 1 of the way to breaking, and past that it has. */
  pulled = 0;
  stretching = false;
  /** Kilograms on the end of a piece of it that hangs straight down. */
  hung = 0;
  /** More and more is being put on. */
  filling = false;
  /** It was piled on, and not given as a figure. */
  roughly = false;
  /** When what is on it was last changed. */
  hungAt = 0;
  /** When it last snapped, or was made whole, for the weight to be seen to fall. */
  since = 0;
  pull: PullTest | null = null;
  /** They have set the weather, or looked at it. */
  touched = false;
  #out: Outlook | null = null;
  #timer: ReturnType<typeof setInterval> | undefined;
  constructor(material: Material, how: Partial<Weather> = {}) { super(); this.material = material; this.how = weathered({ ...CALM, ...how }); }
  get out(): Outlook { return (this.#out ??= outlook(this.material, this.how)); }
  /** What is pulled to find how strong one chain of it is. Null for a metal or a glass, which has no chains. */
  get chain(): Chain | null { return chainNamed(this.material.chain ?? CHAIN[this.material.name] ?? this.material.name); }
  #moved(how: Partial<Weather>): void { const was = this.hanging.snapped; this.how = weathered({ ...this.how, ...how }); this.#out = null; this.#hanging = null; if (this.hanging.snapped !== was) this.since = performance.now(); this.tell(); }
  #hanging: Hanging | null = null;
  /** What the weight does to it. */
  get hanging(): Hanging { return (this.#hanging ??= hanging(this.material, this.out, this.hung, this.how)); }
  #weigh(kilos: number): void { const was = this.hanging.snapped; if (kilos !== this.hung) this.hungAt = performance.now(); this.hung = Number.isFinite(kilos) ? Math.min(1e9, Math.max(0, kilos)) : 0; this.#hanging = null; if (this.hanging.snapped !== was) this.since = performance.now(); this.touched = true; this.tell(); }
  #filler: ReturnType<typeof setInterval> | undefined;
  #full(): void { clearInterval(this.#filler); this.filling = false; }
  /** So much on it, and no more. */
  hang(kilos: number): void { this.#full(); this.roughly = false; this.#weigh(kilos); }
  /** No more than is on it now. */
  hold(): void { this.#full(); this.tell(); }
  /** That much more, on a new piece if this one has gone. */
  add(kilos: number): void { this.hang((this.hanging.snapped ? 0 : this.hung) + kilos); }
  /** More and more, until it snaps. */
  fill(): void {
    this.#full();
    const { most, gone } = this.hanging;
    if (gone) return;
    if (this.hanging.snapped) this.#weigh(0);
    this.filling = true;
    this.roughly = true;
    const [from, start] = [this.hung, performance.now()];
    this.#filler = setInterval(() => { const to = Math.min(most, from + ((performance.now() - start) / 7_000) * most); if (to >= most) this.#full(); this.#weigh(to); }, 40);
    this.tell();
  }
  change(how: Partial<Weather>): void { this.pause(); this.#full(); this.touched = true; this.#moved(how); }
  /** Somewhere else, and as it usually is there. */
  move(id: PlaceId): void { const to = PLACES[id]; this.change({ place: id, celsius: to.celsius, wind: to.wind, wet: to.wet ?? false }); }
  look(view: Trial['view']): void { this.view = view; if (view !== 'hang') this.#full(); if (view !== 'stretch') this.#rest(); this.tell(); }
  #rest(): void { clearInterval(this.#stretcher); this.stretching = false; }
  #stretcher: ReturnType<typeof setInterval> | undefined;
  /** Held there, as far as the slider is. */
  stretchTo(part: number): void { this.#rest(); this.pulled = Math.min(1.08, Math.max(0, part)); this.tell(); }
  /** Pulled steadily until it snaps. */
  stretch(): void {
    this.#rest();
    if (this.pulled >= 1) this.pulled = 0;
    this.stretching = true;
    const [from, start] = [this.pulled, performance.now()];
    this.#stretcher = setInterval(() => { this.pulled = Math.min(1.08, from + (performance.now() - start) / 6_000); if (this.pulled >= 1.08) this.#rest(); this.tell(); }, 40);
    this.tell();
  }
  /** What it reads at that stretch. Of a piece as thick as the line is. */
  get reading(): { readonly stretch: number; readonly stress: number; readonly kilos: number; readonly snapped: boolean } {
    const { strength, stretch, stiff } = this.material;
    const [s, e] = [likely(strength), likely(stretch)];
    const snapped = this.pulled >= 1;
    const at = Math.min(1, this.pulled);
    const stress = snapped ? 0 : pullsBack(s, e, likely(stiff))((at * e) / 100);
    return { stretch: at * e, stress, kilos: (stress * Math.PI * this.how.thick ** 2) / 4 / 9.81, snapped };
  }
  play(): void {
    this.pause();
    if (this.how.months >= FILM_MONTHS || this.out.strung.used >= 1) this.#moved({ months: 0 });
    // It is down already, as new, in this weather. Waiting changes nothing.
    if (this.out.strung.used >= 1) return;
    this.playing = true;
    const [from, start] = [this.how.months, performance.now()];
    this.#timer = setInterval(() => {
      const months = Math.min(FILM_MONTHS, from + ((performance.now() - start) / FILM_MS) * FILM_MONTHS);
      if (months >= FILM_MONTHS) this.playing = false;
      this.#moved({ months });
      if (months >= FILM_MONTHS || this.out.strung.used >= 1) this.pause();
    }, 60);
    this.tell();
  }
  pause(): void { clearInterval(this.#timer); if (!this.playing) return; this.playing = false; this.tell(); }
  /** Set going, unless it is or there is nothing to pull. */
  begin(build: (chain: Chain) => Promise<Molecule>, again = false, make: MakePull | null = maker()): PullTest | null {
    const { chain } = this;
    if (chain === null || (this.pull !== null && !again)) return this.pull;
    if (make === null) return null;
    this.pull?.end();
    this.pull = new PullTest(build(chain), make);
    this.pull.subscribe(() => this.tell());
    this.tell();
    return this.pull;
  }
  keep(pulled: readonly Pulled[], build: (chain: Chain) => Promise<Molecule>): void {
    if (pulled.length === 0 || this.chain === null) return;
    this.pull?.end();
    this.pull = PullTest.kept(pulled, build(this.chain));
    this.pull.subscribe(() => this.tell());
  }
  /** How strong a perfect thread would be, and what share of it a real one reaches. Null until it has been pulled. */
  get ceiling(): { readonly strength: number; readonly spread: number; readonly reached: number; readonly bond: readonly [string, string] } | null {
    const { pull } = this;
    if (pull === null || pull.molecule === null || pull.runs.length === 0) return null;
    const all = pull.runs.map((one) => ceilingOf(pull.molecule!, one, this.material.density).strength);
    const strength = all.reduce((a, b) => a + b, 0) / all.length;
    const { a, b } = pull.molecule.bonds[pull.runs[0]!.bond] ?? { a: 0, b: 0 };
    return { strength, spread: (Math.max(...all) - Math.min(...all)) / 2, reached: likely(this.material.strength) / 1_000 / strength, bond: [pull.molecule.atoms[a]?.symbol ?? '', pull.molecule.atoms[b]?.symbol ?? ''] };
  }
  kept(open: boolean): Kept { return { name: this.material.name, how: this.playing ? { ...this.how, months: 0 } : this.how, open, pulled: this.pull?.runs ?? [], ...(this.hung > 0 ? { hung: this.hung } : {}) }; }
  end(): void { clearInterval(this.#timer); this.#full(); this.#rest(); this.playing = false; this.pull?.end(); }
}
/** Spun from the same chain as something else. */
const CHAIN: Readonly<Record<string, string>> = { Dyneema: 'Polyethylene', Hemp: 'Cellulose', 'PVA fibre': 'Polyvinyl alcohol' };
export { BOUNDS };
