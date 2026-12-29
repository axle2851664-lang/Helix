/// <reference lib="webworker" />
import type { Molecule } from '../molecule.js';
import { basisOf, type Basis } from './basis.js';
import { chargeSkin, orbitalSkin, type Skin } from './cloud.js';
import { levelsOf, type Answer } from './describe.js';
import { solve, type Solved } from './scf.js';

export type ToQuantum = { readonly do: 'solve'; readonly atoms: Molecule['atoms'] } | { readonly do: 'orbital'; readonly at: number };
export type FromQuantum =
  | { readonly is: 'working'; readonly part: number }
  | { readonly is: 'solved'; readonly answer: Answer; readonly skin: Skin }
  | { readonly is: 'orbital'; readonly at: number; readonly skin: Skin }
  | { readonly is: 'broken'; readonly why: string };
const tell = (message: FromQuantum, give: Transferable[] = []) => (self as unknown as Worker).postMessage(message, give);
let kept: { basis: Basis; solved: Solved } | null = null;
self.onmessage = ({ data }: MessageEvent<ToQuantum>) => {
  try {
    if (data.do === 'orbital') {
      if (kept === null) return;
      const skin = orbitalSkin(kept.basis, kept.solved, data.at);
      tell({ is: 'orbital', at: data.at, skin }, [skin.corners.buffer, skin.faces.buffer]);
      return;
    }
    const began = performance.now();
    const basis = basisOf({ atoms: data.atoms });
    const steps = solve(basis);
    let next = steps.next();
    let said = 0;
    while (next.done !== true) { const now = performance.now(); if (now - said > 60) { said = now; tell({ is: 'working', part: next.value * 0.85 }); } next = steps.next(); }
    const solved = next.value;
    kept = { basis, solved };
    tell({ is: 'working', part: 0.88 });
    const { skin, most, range, by } = chargeSkin(basis, solved);
    const answer: Answer = { levels: levelsOf({ atoms: data.atoms }, solved), filled: solved.filled, charges: solved.charges, dipole: Math.hypot(...solved.dipole), energy: solved.energy, electrons: basis.electrons, orbitals: basis.size, range, most, by, seconds: (performance.now() - began) / 1000 };
    tell({ is: 'solved', answer, skin }, [skin.corners.buffer, skin.faces.buffer]);
  } catch (error) {
    tell({ is: 'broken', why: error instanceof Error ? error.message : String(error) });
  }
};
