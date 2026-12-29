import type { Molecule } from '../molecule.js';
import type { Skin } from './cloud.js';
import type { Answer } from './describe.js';
import type { FromQuantum, ToQuantum } from './quantum.worker.js';

interface Machine { postMessage(message: ToQuantum): void; terminate(): void; onmessage: ((event: { data: FromQuantum }) => void) | null; onerror: ((event: { message?: string }) => void) | null }
/** The electrons of one molecule, from the asking to whichever orbital is being looked at. */
export class Electrons {
  readonly molecule: Molecule;
  phase: 'working' | 'ready' | 'failed' = 'working';
  part = 0;
  why: string | null = null;
  answer: Answer | null = null;
  /** All of them coloured by charge, or one orbital by its number. */
  showing: 'charge' | number = 'charge';
  /** What is drawn. The last one stays until the next is ready. */
  skin: Skin | null = null;
  version = 0;
  readonly #skins = new Map<'charge' | number, Skin>();
  readonly #machine: Machine;
  readonly #heard = new Set<() => void>();
  readonly #waiting: Array<() => void> = [];
  constructor(molecule: Molecule, make: () => Machine = () => new Worker(new URL('./quantum.worker.ts', import.meta.url), { type: 'module' }) as unknown as Machine) {
    this.molecule = molecule;
    this.#machine = make();
    this.#machine.onerror = (event) => this.#broken(event.message ?? 'Its thread stopped.');
    this.#machine.onmessage = ({ data }) => this.#hear(data);
    this.#machine.postMessage({ do: 'solve', atoms: molecule.atoms });
  }
  readonly subscribe = (hear: () => void): (() => void) => { this.#heard.add(hear); return () => { this.#heard.delete(hear); }; };
  #tell(): void { this.version += 1; for (const hear of this.#heard) hear(); }
  #broken(why: string): void { this.phase = 'failed'; this.why = why; this.end(); this.#tell(); }
  #hear(data: FromQuantum): void {
    if (data.is === 'broken') return this.#broken(data.why);
    if (data.is === 'working') this.part = data.part;
    else {
      const which = data.is === 'solved' ? 'charge' : data.at;
      this.#skins.set(which, data.skin);
      if (data.is === 'solved') { this.phase = 'ready'; this.part = 1; this.answer = data.answer; }
      if (this.showing === which) this.skin = data.skin;
      else if (data.is === 'solved') this.show(this.showing);
      if (data.is === 'solved') for (const done of this.#waiting.splice(0)) done();
    }
    this.#tell();
  }
  show(which: 'charge' | 'highest' | 'lowest' | number): void {
    const at = which === 'highest' ? (this.answer?.filled ?? 0) - 1 : which === 'lowest' ? this.answer?.filled ?? 0 : which;
    if (typeof at === 'number' && this.answer !== null && this.answer.levels[at] === undefined) return;
    this.showing = at;
    const had = this.#skins.get(at);
    if (had !== undefined) this.skin = had;
    else if (typeof at === 'number' && this.phase === 'ready') this.#machine.postMessage({ do: 'orbital', at });
    this.#tell();
  }
  /** When it is known, or is not going to be. */
  settled(): Promise<Answer | null> {
    if (this.phase !== 'working') return Promise.resolve(this.answer);
    return new Promise((done) => { this.#waiting.push(() => done(this.answer)); });
  }
  end(): void { this.#machine.terminate(); for (const done of this.#waiting.splice(0)) done(); }
}
