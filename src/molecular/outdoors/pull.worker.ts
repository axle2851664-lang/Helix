/// <reference lib="webworker" />
import type { Molecule } from '../molecule.js';
import { pulling, type Pulled, type PullFrame } from './pull.js';

export interface ToPull { readonly molecule: Molecule; readonly kelvin: number }
export type FromPull = { readonly is: 'frame'; readonly run: number; readonly frame: PullFrame } | { readonly is: 'pulled'; readonly one: Pulled } | { readonly is: 'done' } | { readonly is: 'broken'; readonly why: string };
const tell = (message: FromPull, give: Transferable[] = []) => (self as unknown as Worker).postMessage(message, give);
/** All of them together. Another is only begun when there is time for it. */
const MOST_MS = 55_000;
const SEEDS = [7, 11, 23];
/** Atoms that can be pulled at the slowest in a quarter of a minute. More of them are pulled faster, so that it is over in time. */
const USUAL = 60;

self.onmessage = ({ data: { molecule, kelvin } }: MessageEvent<ToPull>) => {
  const began = performance.now();
  let pulled = 0;
  for (const [run, seed] of SEEDS.entries()) {
    const from = performance.now();
    if (run > 0 && from - began + (from - began) / run > MOST_MS) break;
    try {
      const steps = pulling(molecule, { kelvin, seed, speed: 0.03 * Math.max(1, molecule.atoms.length / USUAL) ** 2 });
      let next = steps.next();
      while (next.done !== true) { tell({ is: 'frame', run, frame: next.value }, [next.value.at.buffer]); next = steps.next(); }
      tell({ is: 'pulled', one: next.value });
      pulled += 1;
    } catch (error) {
      // One that ran away says nothing about the others.
      if (pulled === 0 && run === SEEDS.length - 1) { tell({ is: 'broken', why: error instanceof Error ? error.message : String(error) }); return; }
    }
  }
  tell(pulled > 0 ? { is: 'done' } : { is: 'broken', why: 'None of the pulls came to an end.' });
};
