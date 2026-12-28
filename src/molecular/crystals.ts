import { bySymbol } from './elements.js';
import { countAtoms, hill, type Atom, type Bond, type Molecule } from './molecule.js';

/**
 * Salts and metals. They are not molecules: the pattern goes on in every
 * direction, so a piece is shown and said to be a piece. The edge of each cell,
 * in angstroms, was measured by X-ray diffraction near room temperature.
 */
type Spot = readonly [string, number, number, number];
const FACES: ReadonlyArray<readonly [number, number, number]> = [[0, 0, 0], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5]];
const at = (symbol: string, by: number) => FACES.map(([x, y, z]): Spot => [symbol, x + by, y + by, z + by]);

interface Crystal { readonly pattern: string; readonly edge: number; readonly spots: readonly Spot[]; readonly charge: Readonly<Record<string, number>> }
const CRYSTALS: Crystal[] = [];
const put = (pattern: string, edge: number, spots: readonly Spot[], charge: Record<string, number> = {}) => CRYSTALS.push({ pattern, edge, spots, charge });

for (const [m, x, edge, charge] of [
  ['Na', 'Cl', 5.640, 1], ['K', 'Cl', 6.293, 1], ['Li', 'F', 4.026, 1], ['Na', 'F', 4.634, 1], ['K', 'Br', 6.600, 1], ['Li', 'Cl', 5.130, 1], ['Na', 'Br', 5.973, 1],
  ['Ag', 'Cl', 5.549, 1], ['Ag', 'Br', 5.775, 1], ['Mg', 'O', 4.212, 2], ['Ca', 'O', 4.811, 2],
] as const) put('rock salt', edge, [...at(m, 0), ...at(x, 0.5)], { [m]: charge, [x]: -charge });
put('caesium chloride', 4.123, [['Cs', 0, 0, 0], ['Cl', 0.5, 0.5, 0.5]], { Cs: 1, Cl: -1 });
put('zinc blende', 5.409, [...at('Zn', 0), ...at('S', 0.25)], { Zn: 2, S: -2 });
put('fluorite', 5.463, [...at('Ca', 0), ...at('F', 0.25), ...at('F', 0.75)], { Ca: 2, F: -1 });
for (const [symbol, edge] of [['C', 3.567], ['Si', 5.431], ['Ge', 5.658]] as const) put('diamond', edge, [...at(symbol, 0), ...at(symbol, 0.25)]);
for (const [symbol, edge] of Object.entries({ Al: 4.050, Cu: 3.615, Ag: 4.085, Au: 4.078, Ni: 3.524, Pt: 3.924, Pd: 3.891, Pb: 4.951, Ca: 5.588, Sr: 6.085, Ir: 3.839, Rh: 3.803 })) put('face-centred cubic', edge, at(symbol, 0));
for (const [symbol, edge] of Object.entries({ Fe: 2.866, Cr: 2.885, V: 3.027, W: 3.165, Mo: 3.147, Ta: 3.301, Nb: 3.300, Li: 3.510, Na: 4.291, K: 5.328, Rb: 5.585, Cs: 6.141, Ba: 5.028 })) put('body-centred cubic', edge, [[symbol, 0, 0, 0], [symbol, 0.5, 0.5, 0.5]]);

/** Of ions, by Shannon, with six round them unless said. An ion is not the size of its atom: sodium's is half. */
const IONS: Readonly<Record<string, number>> = { Li: 0.76, Na: 1.02, K: 1.38, Cs: 1.74, Mg: 0.72, Ca: 1.0, Ag: 1.15, Zn: 0.6, F: 1.33, Cl: 1.81, Br: 1.96, O: 1.4, S: 1.84 };

/** By the smallest whole-number formula, whichever way round it was written. */
function simplest(counts: ReadonlyMap<string, number>): string {
  const split = (a: number, b: number): number => (b === 0 ? a : split(b, a % b));
  const by = [...counts.values()].reduce(split);
  return hill(new Map([...counts].map(([symbol, count]) => [symbol, count / by])));
}
const BY_SIMPLEST = new Map(CRYSTALS.map((one) => [simplest(countAtoms(one.spots.map(([symbol]) => symbol))), one]));

export function crystalOf(counts: ReadonlyMap<string, number>, name: string): Molecule | null {
  const one = BY_SIMPLEST.get(simplest(counts));
  if (one === undefined) return null;
  const cells = one.pattern === 'body-centred cubic' || one.pattern === 'caesium chloride' ? 3 : 2;
  const atoms: Atom[] = [];
  const middle = (cells * one.edge) / 2;
  for (let i = -1; i <= cells; i += 1) for (let j = -1; j <= cells; j += 1) for (let k = -1; k <= cells; k += 1) {
    for (const [symbol, x, y, z] of one.spots) {
      const [u, v, w] = [i + x, j + y, k + z];
      if (Math.min(u, v, w) > -1e-6 && Math.max(u, v, w) <= cells + 1e-6) atoms.push({ symbol, x: u * one.edge - middle, y: v * one.edge - middle, z: w * one.edge - middle, charge: one.charge[symbol] ?? 0 });
    }
  }
  // Joined to its nearest, which in a salt or a metal is a pull and not a pair.
  let least = Infinity;
  const away = (a: Atom, b: Atom) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  atoms.forEach((a, i) => atoms.slice(i + 1).forEach((b) => { least = Math.min(least, away(a, b)); }));
  // Atoms of one kind touch, so each is half of the way to the next.
  const sized = atoms.map((atom) => ({ ...atom, radius: atom.charge === 0 ? least / 2 : IONS[atom.symbol] ?? least / 2 }));
  const inCell = countAtoms(one.spots.map(([symbol]) => symbol));
  const fewest = Math.min(...inCell.values());
  // The metal first, which is how the spots are listed.
  const formula = [...inCell].map(([symbol, count]) => `${symbol}${count === fewest ? '' : count / fewest}`).join('');
  const bonds: Bond[] = [];
  atoms.forEach((a, i) => atoms.forEach((b, j) => { if (j > i && away(a, b) < least * 1.02) bonds.push({ a: i, b: j, order: 1 }); }));
  return {
    name, formula, atoms: sized, bonds, lattice: `${one.pattern} pattern, ${one.edge.toFixed(3)} \u00c5 along each cell`,
    shape: { origin: 'experiment', name: 'Crystal structure by X-ray diffraction, standard reference value', note: `A piece of a crystal, ${cells} cells each way. The real thing goes on, and there is no separate molecule in it.` },
  };
}

/** Bond lengths of the gases, from spectroscopy. */
const PAIRS: Readonly<Record<string, readonly [number, 1 | 2 | 3]>> = { H: [0.741, 1], N: [1.098, 3], O: [1.208, 2], F: [1.412, 1], Cl: [1.988, 1], Br: [2.281, 1], I: [2.666, 1] };
/** How an element is usually found. Null where I have no measured structure to show. */
export function formOf(symbol: string): Molecule | null {
  const element = bySymbol(symbol);
  if (element === undefined) return null;
  const pair = PAIRS[symbol];
  const one = (x: number): Atom => ({ symbol, x, y: 0, z: 0, charge: 0 });
  if (pair !== undefined) return { name: `${element.name} (${symbol}\u2082)`, atoms: [one(-pair[0] / 2), one(pair[0] / 2)], bonds: [{ a: 0, b: 1, order: pair[1] }], shape: { origin: 'experiment', name: 'Bond length by spectroscopy, standard reference value' } };
  if (element.kind === 'Noble gas' && symbol !== 'Og') return { name: element.name, atoms: [one(0)], bonds: [], shape: { origin: 'theory', name: 'Single atoms', note: 'A noble gas is separate atoms.' } };
  return crystalOf(new Map([[symbol, 1]]), symbol === 'C' ? 'Carbon, as diamond' : element.name);
}
