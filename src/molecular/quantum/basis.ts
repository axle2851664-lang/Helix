import { bySymbol } from '../elements.js';
import type { Molecule } from '../molecule.js';

/**
 * What the electrons are allowed to look like: STO-3G.
 *
 * Every orbital of every atom is three Gaussians fitted to one Slater orbital
 * (Hehre, Stewart and Pople, 1969). It is the smallest set there is that means
 * anything, and quick enough to be worked out here. Shapes and orderings come
 * out right, energies only roughly.
 */
export const BOHR = 1.8897259886;
const FITS: ReadonlyArray<{ readonly a: readonly number[]; readonly s: readonly number[]; readonly p: readonly number[] }> = [
  { a: [2.227660584, 0.4057711562, 0.1098175104], s: [0.1543289673, 0.5353281423, 0.4446345422], p: [] },
  { a: [0.9942027296, 0.2310313333, 0.0751385616], s: [-0.09996722919, 0.3995128261, 0.7001154689], p: [0.155916275, 0.6076837186, 0.3919573931] },
  { a: [0.4828540806, 0.1347150629, 0.05272656258], s: [-0.219620369, 0.2255954336, 0.900398426], p: [0.01058760429, 0.5951670053, 0.462001012] },
];
/** How tightly each shell is held, for an atom that is in a molecule. */
const TIGHT: Readonly<Record<string, readonly number[]>> = {
  H: [1.24], He: [1.69], Li: [2.69, 0.8], Be: [3.68, 1.15], B: [4.68, 1.5], C: [5.67, 1.72], N: [6.67, 1.95], O: [7.66, 2.25], F: [8.65, 2.55], Ne: [9.64, 2.88],
  Na: [10.61, 3.48, 1.75], Mg: [11.59, 3.9, 1.7], Al: [12.56, 4.36, 1.7], Si: [13.53, 4.83, 1.75], P: [14.5, 5.31, 1.9], S: [15.47, 5.79, 2.05], Cl: [16.43, 6.26, 2.1], Ar: [17.4, 6.74, 2.33],
};
export const hasBasis = (symbol: string): boolean => TIGHT[symbol] !== undefined;

export interface Shell {
  readonly atom: number;
  readonly at: readonly [number, number, number];
  /** An s by itself, or an s with the three p that share its Gaussians. */
  readonly width: 1 | 4;
  readonly a: readonly number[];
  /** With each Gaussian's own size already in it. */
  readonly s: readonly number[];
  readonly p: readonly number[];
  /** The number of its first orbital. */
  readonly from: number;
}
export interface Basis { readonly shells: readonly Shell[]; readonly size: number; readonly nuclei: ReadonlyArray<{ readonly z: number; readonly at: readonly [number, number, number] }>; readonly electrons: number }
export function basisOf(molecule: Pick<Molecule, 'atoms'>): Basis {
  const shells: Shell[] = [];
  let from = 0;
  const nuclei = molecule.atoms.map((atom, i) => {
    const at = [atom.x * BOHR, atom.y * BOHR, atom.z * BOHR] as const;
    const tight = TIGHT[atom.symbol];
    if (tight === undefined) throw new Error(`There is no ${bySymbol(atom.symbol)?.name.toLowerCase() ?? atom.symbol} in this basis set.`);
    tight.forEach((zeta, n) => {
      const fit = FITS[n]!;
      const a = fit.a.map((one) => one * zeta * zeta);
      const width = n === 0 ? 1 : 4;
      shells.push({ atom: i, at, width, a, s: fit.s.map((c, k) => c * ((2 * a[k]!) / Math.PI) ** 0.75), p: fit.p.map((c, k) => c * ((128 * a[k]! ** 5) / Math.PI ** 3) ** 0.25), from });
      from += width;
    });
    return { z: bySymbol(atom.symbol)!.z, at };
  });
  return { shells, size: from, nuclei, electrons: nuclei.reduce((sum, one) => sum + one.z, 0) - molecule.atoms.reduce((sum, atom) => sum + atom.charge, 0) };
}
