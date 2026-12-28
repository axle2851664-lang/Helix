import type { FromBuilder, ToBuilder } from './build.worker.js';
import { builtMolecule, fromSmiles, type Built } from './smiles.js';
import type { Molecule } from './molecule.js';

/**
 * Shapes worked out, off the window's thread.
 *
 * Finding one takes between half a second and several, and the tables it needs
 * are a megabyte, so none of it may happen where the window is drawn. Where
 * there are no workers, as in a test, it is done here instead.
 */
type Make = () => { postMessage(to: ToBuilder): void; onmessage: ((event: { data: FromBuilder }) => void) | null; terminate(): void };
export class Builder {
  readonly #make: Make | null;
  #worker: ReturnType<Make> | null = null;
  #waiting = new Map<number, { done: (built: Built) => void; fail: (error: Error) => void }>();
  #next = 1;
  readonly #known = new Map<string, Promise<Built>>();

  constructor(make?: Make) {
    this.#make =
      make
      ?? (typeof Worker === 'undefined'
        ? null
        : () => new Worker(new URL('./build.worker.ts', import.meta.url), { type: 'module' }) as unknown as ReturnType<Make>);
  }
  /** The same letters give the same shape, so it is worked out once. */
  shape(smiles: string): Promise<Built> {
    const known = this.#known.get(smiles);
    if (known !== undefined) return known;
    const asked = this.#ask(smiles);
    this.#known.set(smiles, asked);
    asked.catch(() => this.#known.delete(smiles));
    if (this.#known.size > 40) this.#known.delete(this.#known.keys().next().value as string);
    return asked;
  }
  async molecule(smiles: string, name: string, url?: string): Promise<Molecule> {
    return builtMolecule((await this.shape(smiles)).molfile, name, url);
  }
  #ask(smiles: string): Promise<Built> {
    if (this.#make === null) return fromSmiles(smiles);
    const worker = (this.#worker ??= this.#start());
    const id = this.#next;
    this.#next += 1;
    return new Promise<Built>((done, fail) => {
      this.#waiting.set(id, { done, fail: (error) => fail(error) });
      worker.postMessage({ id, smiles });
    });
  }
  #start(): ReturnType<Make> {
    const worker = (this.#make as Make)();
    worker.onmessage = ({ data }) => {
      const waiting = this.#waiting.get(data.id);
      this.#waiting.delete(data.id);
      if (waiting === undefined) return;
      if ('error' in data) waiting.fail(new Error(data.error));
      else waiting.done(data);
    };
    return worker;
  }
  stop(): void {
    this.#worker?.terminate();
    this.#worker = null;
    for (const one of this.#waiting.values()) one.fail(new Error('The shape was not worked out.'));
    this.#waiting.clear();
  }
}
