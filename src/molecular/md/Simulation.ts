import { findingOf, Watcher, type Finding, type Measure } from './watch.js';
import { midway, type Plan } from './plan.js';
import { Noticer, type SimEvent } from '../aware/events.js';
import type { FromSim, ToSim } from './sim.worker.js';
import type { How } from './world.js';

export interface Shown { readonly at: Float32Array<ArrayBuffer>; readonly box: number; readonly seen: Measure }
export type Phase = 'settling' | 'running' | 'paused' | 'done' | 'failed';
const REPLAY_MS = 50;
const MORE = 60;
/** Longer than this after the one that is watched, and the others are not waited for. */
const LATE_MS = 12_000;
/** Kept to be played again. Past this every other one goes, and then every other one again. */
const KEPT = 420;
/** What is kept of one that has been run, so that it can be looked at again without running it. */
export interface Film {
  /** Of every atom in turn, so that it is never laid over a box that was packed another way. */
  readonly symbols: string;
  /** One after another, in steps of `step` angstroms. */
  readonly places: Int16Array<ArrayBuffer>;
  readonly step: number;
  readonly boxes: readonly number[];
  readonly seen: readonly Measure[];
  readonly events: readonly SimEvent[];
  readonly finding: Finding | null;
  readonly why: string | null;
  readonly how?: How;
  /** It had come to its end. Otherwise it is as far as it got. */
  readonly whole: boolean;
}
const FILMED = 120;
const SILENT: () => Machine = () => ({ postMessage() { /* nothing is computed */ }, terminate() { /* nor to be stopped */ }, onmessage: null, onerror: null });
interface Machine { postMessage(message: ToSim): void; terminate(): void; onmessage: ((event: { data: FromSim }) => void) | null; onerror: ((event: { message?: string }) => void) | null }

const WORKER = (): Machine => new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' }) as unknown as Machine;

/** One simulation, from the first jostle to what it came to. */
export class Simulation {
  readonly plan: Plan;
  phase: Phase = 'settling';
  /** How far through whatever it is doing, 0 to 1. */
  part = 0;
  why: string | null = null;
  finding: Finding | null = null;
  readonly frames: Shown[] = [];
  readonly seen: Measure[] = [];
  last: Shown | null = null;
  /** Which of the kept frames is looked at. Null is the newest, whatever that is. */
  cursor: number | null = null;
  /** Played back, not computed. */
  replaying = false;
  /** Brought back from what was kept. There is no engine behind it, so it can be run again but not on. */
  saved: 'whole' | 'part' | null = null;
  #kept: readonly SimEvent[] | null = null;
  version = 0;
  /** Those bonds and contacts that can be asked for at any frame. */
  readonly watcher: Watcher;
  readonly #noticer: Noticer;
  #timer: ReturnType<typeof setInterval> | undefined;
  readonly #machine: Machine;
  /** The same again, begun differently, and not drawn. What they counted is only waited for at the end. */
  readonly #beside: Machine[] = [];
  readonly #others: Array<readonly Measure[]> = [];
  #awaited = 0;
  #late: ReturnType<typeof setTimeout> | undefined;
  readonly #heard = new Set<() => void>();
  readonly #finished: Array<(finding: Finding | null) => void> = [];
  #every = 1;
  #count = 0;

  constructor(plan: Plan, make: () => Machine = WORKER, beside: number = make !== WORKER || typeof navigator === 'undefined' ? 0 : Math.max(0, Math.floor((navigator.hardwareConcurrency ?? 2) / 2) - 1)) {
    this.plan = plan;
    this.watcher = new Watcher(plan.world);
    this.#noticer = new Noticer({ guest: midway(plan.guest.name), medium: midway(plan.medium.name), ions: plan.guest.pieces.length > 1, guests: plan.world.guests });
    this.#machine = make();
    this.#machine.onerror = (event) => this.#broken(event.message ?? 'Its thread stopped.');
    this.#machine.onmessage = ({ data }) => this.#hear(data);
    const begin = { do: 'begin' as const, world: plan.world, how: plan.how, liquid: plan.medium.state === 'l' };
    this.#machine.postMessage({ ...begin, seed: 7 });
    // Half of what the computer has is left for everything else.
    for (let i = 0; i < Math.min(plan.how.beside, beside); i += 1) {
      const one = make();
      this.#beside.push(one);
      this.#awaited += 1;
      const gone = () => { this.#awaited -= 1; if (this.#awaited <= 0) this.#together(); };
      one.onerror = gone;
      one.onmessage = ({ data }) => { if (data.is === 'counted') this.#others.push(data.seen); if (data.is === 'done' || data.is === 'broken') { one.terminate(); gone(); } };
      one.postMessage({ ...begin, seed: 101 + 37 * i, quiet: true });
    }
  }
  /** As much of it as is worth keeping. Null until there is something to see. */
  film(): Film | null {
    if (this.frames.length < 2) return null;
    const many = Math.min(FILMED, this.frames.length);
    const kept = Array.from({ length: many }, (_, i) => this.frames[Math.round((i * (this.frames.length - 1)) / (many - 1))]!);
    let far = 1;
    for (const { at } of kept) for (const one of at) if (Math.abs(one) > far) far = Math.abs(one);
    const step = far / 32_000;
    const long = kept[0]!.at.length;
    const places = new Int16Array(long * many);
    kept.forEach(({ at }, f) => { for (let i = 0; i < long; i += 1) places[f * long + i] = Math.round((at[i] ?? 0) / step); });
    return { symbols: this.plan.world.topology.symbols.join(' '), places, step, boxes: kept.map((one) => one.box), seen: kept.map((one) => one.seen), events: [...this.events], finding: this.finding, why: this.why, how: this.plan.how, whole: this.phase === 'done' && this.saved !== 'part' };
  }
  /** As it was left. Null when it was made by a version that packed the box otherwise. */
  static fromFilm(plan: Plan, film: Film): Simulation | null {
    const long = plan.world.topology.symbols.length * 3;
    if (plan.world.topology.symbols.join(' ') !== film.symbols || film.places.length !== long * film.boxes.length || film.boxes.length < 2) return null;
    const run = new Simulation(plan, SILENT);
    film.boxes.forEach((box, f) => { run.frames.push({ at: Float32Array.from({ length: long }, (_, i) => (film.places[f * long + i] ?? 0) * film.step), box, seen: film.seen[f]! }); });
    run.seen.push(...film.seen);
    run.last = run.frames.at(-1)!;
    run.phase = 'done';
    run.part = 1;
    run.finding = film.finding;
    run.why = film.why;
    run.saved = film.whole ? 'whole' : 'part';
    run.#kept = film.events;
    return run;
  }
  readonly subscribe = (hear: () => void): (() => void) => { this.#heard.add(hear); return () => { this.#heard.delete(hear); }; };
  #tell(): void { this.version += 1; for (const hear of this.#heard) hear(); }
  #broken(why: string): void {
    this.phase = 'failed';
    this.why = why;
    for (const one of [this.#machine, ...this.#beside]) one.terminate();
    for (const done of this.#finished.splice(0)) done(null);
    this.#tell();
  }
  #hear(data: FromSim): void {
    if (data.is === 'broken') return this.#broken(data.why);
    if (data.is === 'counted') return;
    if (data.is === 'settling') this.part = data.part;
    else if (data.is === 'frame') {
      if (this.phase !== 'paused') this.phase = 'running';
      this.part = data.part;
      this.last = { at: data.at, box: data.box, seen: data.seen };
      this.seen.push(data.seen);
      this.#noticer.hear(data.seen);
      if (this.#count % this.#every === 0) this.frames.push(this.last);
      this.#count += 1;
      if (this.frames.length > KEPT) { for (let i = this.frames.length - 1; i > 0; i -= 2) this.frames.splice(i, 1); this.#every *= 2; }
    } else if (data.is === 'paused') {
      this.phase = 'paused';
      this.#keepLast();
    } else {
      this.phase = 'done';
      this.#keepLast();
      this.#noticer.end(this.last?.seen.ps ?? 0);
      this.part = 1;
      this.finding = this.#found();
      // The others were begun at the same time, and end a moment later if at all.
      if (this.#awaited > 0) { this.#late = setTimeout(() => this.#together(), LATE_MS); this.#tell(); return; }
      for (const done of this.#finished.splice(0)) done(this.finding);
    }
    this.#tell();
  }
  #found(): Finding | null {
    const { guest, medium, copies, world } = this.plan;
    const heavy = world.topology.symbols.slice(0, world.groups[world.guests - 1]?.[1]).filter((one) => one !== 'H').length;
    return findingOf(this.seen, { guest: midway(guest.name), medium: midway(medium.name), mediumState: medium.state, salt: guest.pieces.length > 1, guests: guest.pieces.length > 1 ? world.guests : copies.guest, heavy, celsius: this.plan.how.celsius, places: new Watcher(world).places, ...(guest.wet === undefined ? {} : { wet: guest.wet }) }, this.#others);
  }
  /** All of them are in, or have been waited for long enough. */
  #together(): void {
    clearTimeout(this.#late);
    if (this.phase !== 'done') return;
    this.#awaited = 0;
    this.finding = this.#found() ?? this.finding;
    for (const done of this.#finished.splice(0)) done(this.finding);
    this.#tell();
  }
  /** When it is over, whichever way. */
  finished(): Promise<Finding | null> {
    if ((this.phase === 'done' && this.#awaited <= 0) || this.phase === 'failed') return Promise.resolve(this.finding);
    return new Promise((done) => { this.#finished.push(done); });
  }
  /** The very moment it was stopped at is one that can be gone back to. */
  #keepLast(): void { if (this.last !== null && this.frames.at(-1) !== this.last) this.frames.push(this.last); }
  /** What is on the screen, and so what is being talked about. */
  get shown(): Shown | null { return this.cursor === null ? this.last : this.frames[Math.min(this.cursor, this.frames.length - 1)] ?? this.last; }
  /** Everything that has been noticed, or only as far as the moment shown. */
  get events(): readonly SimEvent[] { return this.#kept ?? this.#noticer.events; }
  get soFar(): readonly SimEvent[] { const ps = this.shown?.seen.ps ?? 0; return this.cursor === null ? this.events : this.events.filter((one) => one.at <= ps + 1e-6); }
  pause(): void {
    this.#hold();
    if (this.phase === 'running') { this.phase = 'paused'; this.#keepLast(); this.#all({ do: 'pause' }); }
    else if (this.cursor === null && this.phase !== 'settling') this.cursor = this.frames.length - 1;
    this.#tell();
  }
  /** Go on computing from the newest, wherever was being looked at. */
  resume(): void { this.#hold(); this.cursor = null; if (this.phase === 'paused') { this.phase = 'running'; this.#all({ do: 'resume' }); } this.#tell(); }
  seek(to: number): void { if (this.frames.length === 0) return; if (this.phase === 'running') this.pause(); this.#hold(); this.cursor = Math.max(0, Math.min(this.frames.length - 1, Math.round(to))); this.#tell(); }
  /** To so many picoseconds in. */
  seekTime(ps: number): void { let best = 0; this.frames.forEach((one, i) => { if (Math.abs(one.seen.ps - ps) < Math.abs((this.frames[best]?.seen.ps ?? 0) - ps)) best = i; }); this.seek(best); }
  /** From where it is being looked at, or from the start when that is the end. */
  replay(): void {
    if (this.frames.length < 2) return;
    if (this.phase === 'running') this.pause();
    this.#hold();
    if (this.cursor === null || this.cursor >= this.frames.length - 1) this.cursor = 0;
    this.replaying = true;
    this.#timer = setInterval(() => { this.cursor = (this.cursor ?? 0) + 1; if (this.cursor >= this.frames.length - 1) this.#hold(); this.#tell(); }, REPLAY_MS);
    this.#tell();
  }
  #hold(): void { clearInterval(this.#timer); this.replaying = false; }
  #all(message: ToSim): void { for (const one of [this.#machine, ...this.#beside]) one.postMessage(message); }
  stop(): void { if (this.phase === 'running' || this.phase === 'paused') this.#all({ do: 'stop' }); }
  more(): void { if (this.phase !== 'done' || this.saved !== null) return; this.#hold(); this.cursor = null; this.phase = 'running'; this.part = 0; this.#machine.postMessage({ do: 'more', seconds: MORE }); this.#tell(); }
  end(): void { this.#hold(); clearTimeout(this.#late); for (const one of [this.#machine, ...this.#beside]) one.terminate(); for (const done of this.#finished.splice(0)) done(null); }
}
