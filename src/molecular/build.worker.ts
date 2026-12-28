/// <reference lib="webworker" />
import { fromSmiles, type Built } from './smiles.js';

/** Working a shape out takes seconds, so it is done here and not on the window's thread. */
export interface ToBuilder { readonly id: number; readonly smiles: string }
export type FromBuilder = { readonly id: number; readonly molfile: string; readonly energy: number | null } | { readonly id: number; readonly error: string };

self.onmessage = (event: MessageEvent<ToBuilder>) => {
  const { id, smiles } = event.data;
  void fromSmiles(smiles).then(
    (built: Built) => { (self as unknown as Worker).postMessage({ id, ...built } satisfies FromBuilder); },
    (error: unknown) => { (self as unknown as Worker).postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies FromBuilder); },
  );
};
