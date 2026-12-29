import { findingOf, Watcher, type Finding, type Measure } from './watch.js';
import { midway, type Plan } from './plan.js';
import type { FromSim, ToSim } from './sim.worker.js';

export interface Shown { readonly at: Float32Array<ArrayBuffer>; readonly box: number; readonly seen: Measure }
export type Phase = 'settling' | 'running' | 'done' | 'failed';
/** This long unless it is told otherwise. With the settling it stays well inside three minutes. */
const SECONDS = 55;
const MORE = 60;
/** Kept to be played again. Past this every other one goes, and then every other one again. */
const KEPT = 420;
interface Machine { postMessage(message: ToSim): void; terminate(): void; onmessage: ((event: { data: FromSim }) => void) | null; onerror: ((event: { message?: string }) => void) | null }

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
  readonly #machine: Machine;
  readonly #heard = new Set<() => void>();
  readonly #finished: Array<(finding: Finding | null) => void> = [];
  #every = 1;
  #count = 0;

  constructor(plan: Plan, make: () => Machine = () => new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' }) as unknown as Machine) {
    this.plan = plan;
    this.#machine = make();
    this.#machine.onerror = (event) => this.#broken(event.message ?? 'Its thread stopped.');
    this.#machine.onmessage = ({ data }) => this.#hear(data);
    this.#machine.postMessage({ do: 'begin', world: plan.world, seconds: SECONDS });
  }
  readonly subscribe = (hear: () => void): (() => void) => { this.#heard.add(hear); return () => { this.#heard.delete(hear); }; };
  #tell(): void { for (const hear of this.#heard) hear(); }
  #broken(why: string): void {
    this.phase = 'failed';
    this.why = why;
    this.#machine.terminate();
    for (const done of this.#finished.splice(0)) done(null);
    this.#tell();
  }
  #hear(data: FromSim): void {
    if (data.is === 'broken') return this.#broken(data.why);
    if (data.is === 'settling') this.part = data.part;
    else if (data.is === 'frame') {
      this.phase = 'running';
      this.part = data.part;
      this.last = { at: data.at, box: data.box, seen: data.seen };
      this.seen.push(data.seen);
      if (this.#count % this.#every === 0) this.frames.push(this.last);
      this.#count += 1;
      if (this.frames.length > KEPT) { for (let i = this.frames.length - 1; i > 0; i -= 2) this.frames.splice(i, 1); this.#every *= 2; }
    } else {
      this.phase = 'done';
      this.part = 1;
      const { guest, medium, copies, world } = this.plan;
      const heavy = world.topology.symbols.slice(0, world.groups[world.guests - 1]?.[1]).filter((one) => one !== 'H').length;
      this.finding = findingOf(this.seen, { guest: midway(guest.name), medium: midway(medium.name), mediumState: medium.state, salt: guest.pieces.length > 1, guests: guest.pieces.length > 1 ? world.guests : copies.guest, heavy, places: new Watcher(world).places, ...(guest.wet === undefined ? {} : { wet: guest.wet }) });
      for (const done of this.#finished.splice(0)) done(this.finding);
    }
    this.#tell();
  }
  /** When it is over, whichever way. */
  finished(): Promise<Finding | null> {
    if (this.phase === 'done' || this.phase === 'failed') return Promise.resolve(this.finding);
    return new Promise((done) => { this.#finished.push(done); });
  }
  stop(): void { if (this.phase === 'running') this.#machine.postMessage({ do: 'stop' }); }
  more(): void { if (this.phase !== 'done') return; this.phase = 'running'; this.part = 0; this.#machine.postMessage({ do: 'more', seconds: MORE }); this.#tell(); }
  end(): void { this.#machine.terminate(); for (const done of this.#finished.splice(0)) done(null); }
}
