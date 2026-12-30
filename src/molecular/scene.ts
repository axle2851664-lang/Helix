import { bySymbol } from './elements.js';
import { formOf } from './crystals.js';
import { readSdf, type Atom, type Bond, type Molecule, type Source } from './molecule.js';
import type { Reaction, Term } from './reactions.js';
import { BUILT_IN } from './samples.js';
import type { Ion, Species } from './species.js';

/**
 * Before and after, as models, with the same atoms in both.
 *
 * Between the two is a way of showing which atom ends up where. It is not a
 * simulation: nobody has worked out the path here, and which of several alike
 * atoms goes where is chosen for being nearest.
 */
export interface Scene {
  readonly before: Molecule;
  readonly after: Molecule;
  /** What becomes of the bonds, over the whole reaction as balanced. */
  readonly broken: ReadonlyArray<readonly [string, number]>;
  readonly made: ReadonlyArray<readonly [string, number]>;
}
interface Piece { readonly atoms: readonly Atom[]; readonly bonds: readonly Bond[] }
const MOST = 180;
const PICTURE: Source = { origin: 'theory', name: 'a picture of which atom goes where', note: 'Not a simulation of the path. The molecules are spread out to be seen, and salts are shown as single ions and not as the crystal.' };

const atom = (symbol: string, x = 0, y = 0, z = 0, charge = 0, radius?: number): Atom => ({ symbol, x, y, z, charge, ...(radius === undefined ? {} : { radius }) });
const CORNERS = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map((one) => one.map((each) => each / Math.sqrt(3)) as unknown as readonly [number, number, number]);
const FLAT = [0, 1, 2].map((i) => [Math.cos((i * 2 * Math.PI) / 3), Math.sin((i * 2 * Math.PI) / 3), 0] as const);
const round = (centre: string, outer: string, far: number, spots: ReadonlyArray<readonly [number, number, number]>, doubles: number, charges: readonly number[], middle = 0): Piece => ({
  atoms: [atom(centre, 0, 0, 0, middle), ...spots.map(([x, y, z], i) => atom(outer, x * far, y * far, z * far, charges[i] ?? 0))], bonds: spots.map((_, i) => ({ a: 0, b: i + 1, order: i < doubles ? 2 : 1 })),
});
/** Ionic radii as in the crystals, for those that are one atom. */
const SIZES: Readonly<Record<string, number>> = { Li: 0.76, Na: 1.02, K: 1.38, Rb: 1.52, Cs: 1.67, Mg: 0.72, Ca: 1, Sr: 1.18, Ba: 1.35, Ag: 1.15, Zn: 0.74, Al: 0.54, Cu: 0.73, Fe: 0.7, Pb: 1.19, F: 1.33, Cl: 1.81, Br: 1.96, I: 2.2, O: 1.4, S: 1.84 };
/** Usual bond lengths of the ions made of several atoms. */
function ionPiece({ formula, charge }: Ion): Piece {
  switch (formula) {
    case 'OH': return { atoms: [atom('O', 0, 0, 0, -1), atom('H', 0.97)], bonds: [{ a: 0, b: 1, order: 1 }] };
    case 'O2': return { atoms: [atom('O', -0.74, 0, 0, -1), atom('O', 0.74, 0, 0, charge === -2 ? -1 : 0)], bonds: [{ a: 0, b: 1, order: 1 }] };
    case 'NO3': return round('N', 'O', 1.25, FLAT, 1, [0, -1, -1], 1);
    case 'CO3': return round('C', 'O', 1.28, FLAT, 1, [0, -1, -1]);
    case 'HCO3': { const it = round('C', 'O', 1.3, FLAT, 1, [0, -1, 0]); return { atoms: [...it.atoms, atom('H', -1.3 * 0.5 - 0.9, -1.3 * 0.866 + 0.25)], bonds: [...it.bonds, { a: 3, b: 4, order: 1 }] }; }
    case 'SO4': return round('S', 'O', 1.49, CORNERS, 2, [0, 0, -1, -1]);
    case 'PO4': return round('P', 'O', 1.54, CORNERS, 1, [0, -1, -1, -1]);
    case 'NH4': return round('N', 'H', 1.03, CORNERS, 0, [], 1);
    case 'CH3COO': return { atoms: [atom('C', -0.76), atom('C', 0.76), atom('O', 1.36, 1.1), atom('O', 1.4, -1.08, 0, -1), atom('H', -1.13, 1.02), atom('H', -1.13, -0.51, 0.89), atom('H', -1.13, -0.51, -0.89)], bonds: [{ a: 0, b: 1, order: 1 }, { a: 1, b: 2, order: 2 }, { a: 1, b: 3, order: 1 }, { a: 0, b: 4, order: 1 }, { a: 0, b: 5, order: 1 }, { a: 0, b: 6, order: 1 }] };
    default: return { atoms: [atom(formula, 0, 0, 0, charge, SIZES[formula])], bonds: [] };
  }
}
/** A solid's ions touch. In a row, turn about, which is one unit of it and not how the crystal is built. */
function together({ cation, cations, anion, anions }: NonNullable<Species['ions']>): Piece {
  const [few, more] = cations <= anions ? [[cation, cations], [anion, anions]] as const : [[anion, anions], [cation, cations]] as const;
  const row = Array.from({ length: cations + anions }, (_, i) => (i % 2 === 1 && (i - 1) / 2 < few[1] ? few[0] : more[0]));
  if (cations === anions) row.splice(0, row.length, ...Array.from({ length: cations * 2 }, (_, i) => (i % 2 === 0 ? cation : anion)));
  const wide = (one: Piece) => Math.max(...one.atoms.map((each) => Math.abs(each.x) + (each.radius ?? 0.9)));
  const atoms: Atom[] = [];
  const bonds: Bond[] = [];
  let x = 0;
  let last = -1;
  for (const one of row) {
    const piece = centred(ionPiece(one));
    const half = wide(piece) * 0.92;
    x += half;
    const from = atoms.length;
    atoms.push(...piece.atoms.map((each) => ({ ...each, x: each.x + x })));
    if (last !== -1) bonds.push({ a: last, b: from, order: 1, pull: true });
    last = from;
    bonds.push(...piece.bonds.map((bond) => ({ ...bond, a: bond.a + from, b: bond.b + from })));
    x += half;
  }
  return centred({ atoms, bonds });
}
const HALIDES: Readonly<Record<string, number>> = { HF: 0.917, HCl: 1.275, HBr: 1.414, HI: 1.609 };

/** The separate things that so many of it are, or null where I have no shape for it. */
function pieces({ n, of }: Term): Piece[] | null {
  const many = (one: Piece, times: number) => Array.from({ length: times }, () => one);
  if (of.ions !== null && of.state === 's') return many(together(of.ions), n);
  if (of.ions !== null) return [...many(ionPiece(of.ions.cation), n * of.ions.cations), ...many(ionPiece(of.ions.anion), n * of.ions.anions)];
  const far = HALIDES[of.formula];
  if (far !== undefined) return many({ atoms: [atom('H', -far / 2), atom(of.formula.slice(1), far / 2)], bonds: [{ a: 0, b: 1, order: 1 }] }, n);
  if (of.formula === 'NO') return many({ atoms: [atom('N', -0.575), atom('O', 0.575)], bonds: [{ a: 0, b: 1, order: 2 }] }, n);
  if (of.formula === 'NO2') return many({ atoms: [atom('N', 0, 0.3), atom('O', -1.1, -0.17), atom('O', 1.1, -0.17)], bonds: [{ a: 0, b: 1, order: 2 }, { a: 0, b: 2, order: 1 }] }, n);
  const sdf = BUILT_IN.get(of.formula);
  if (sdf !== undefined) return many(centred(readSdf(sdf, of.name, PICTURE)), n);
  if (of.counts.size !== 1) return null;
  const [[symbol, count]] = [...of.counts] as [[string, number]];
  if (count === 1) return many({ atoms: [atom(symbol)], bonds: [] }, n);
  const gas = formOf(symbol);
  return gas === null || gas.lattice !== undefined || gas.atoms.length !== count ? null : many(gas, n);
}
/** The things one unit of it is made of, each apart: the ions of a salt, or one molecule. Null where I have no shape. */
export const partsOf = (of: Species): Molecule[] | null => pieces({ n: 1, of: of.ions === null ? of : { ...of, state: 'aq' } })?.map((one) => ({ ...one, name: of.name, shape: PICTURE })) ?? null;
function centred({ atoms, bonds }: Piece): Piece {
  const mean = (k: 'x' | 'y' | 'z') => atoms.reduce((sum, one) => sum + one[k], 0) / atoms.length;
  const [x, y, z] = [mean('x'), mean('y'), mean('z')];
  return { atoms: atoms.map((one) => ({ ...one, x: one.x - x, y: one.y - y, z: one.z - z })), bonds };
}
/** One ion by itself is in water, and is given more room than ions that hold each other. */
const sizeOf = (one: Piece) => Math.max(...one.atoms.map((each) => Math.hypot(each.x, each.y) + 0.55), one.atoms.reduce((sum, each) => sum + each.charge, 0) === 0 ? 0 : 2.7);

/** In rows, with room between, as wide as they are high and half as much again. */
function laidOut(all: readonly Piece[]): Piece {
  const wide = Math.sqrt(all.reduce((sum, one) => sum + (sizeOf(one) * 2 + 1) ** 2, 0)) * 1.35;
  const rows: Piece[][] = [[]];
  let at = 0;
  for (const one of all) {
    const size = sizeOf(one) * 2 + 1;
    if (at + size > wide && at > 0) { rows.push([]); at = 0; }
    rows.at(-1)?.push(one);
    at += size;
  }
  const atoms: Atom[] = [];
  const bonds: Bond[] = [];
  let down = 0;
  rows.forEach((row) => {
    const high = Math.max(...row.map(sizeOf));
    let x = -row.reduce((sum, one) => sum + sizeOf(one) * 2 + 1, 0) / 2;
    down -= high + 0.5;
    for (const one of row) {
      const size = sizeOf(one) + 0.5;
      x += size;
      const from = atoms.length;
      atoms.push(...one.atoms.map((each) => ({ ...each, x: each.x + x, y: each.y + down })));
      bonds.push(...one.bonds.map((bond) => ({ ...bond, a: bond.a + from, b: bond.b + from })));
      x += size;
    }
    down -= high + 0.5;
  });
  return centred({ atoms, bonds });
}
const bondsOf = ({ atoms, bonds }: Piece) => {
  const all = new Map<string, number>();
  for (const { a, b, order, pull } of bonds) {
    if (pull === true) continue;
    // Carbon first and then by letter, as they are usually said.
    const [p, q] = [atoms[a]?.symbol ?? '', atoms[b]?.symbol ?? ''].sort((x, y) => (x === 'C' ? -1 : y === 'C' ? 1 : x === 'H' ? 1 : y === 'H' ? -1 : x.localeCompare(y)));
    const name = `${p}${['\u2013', '=', '\u2261'][order - 1]}${q}`;
    all.set(name, (all.get(name) ?? 0) + 1);
  }
  return all;
};

export function sceneOf({ reactants, products }: Pick<Reaction, 'reactants' | 'products'>): Scene | null {
  if (products.length === 0) return null;
  const side = (terms: readonly Term[]) => { const all = terms.map(pieces); return all.some((one) => one === null) ? null : (all as Piece[][]).flat(); };
  const [left, right] = [side(reactants), side(products)];
  if (left === null || right === null || left.reduce((sum, one) => sum + one.atoms.length, 0) > MOST) return null;
  const [from, to] = [laidOut(left), laidOut(right)];
  if (from.atoms.length !== to.atoms.length) return null;
  // Each atom to the nearest free place for one of its kind.
  const free = new Set(to.atoms.map((_, i) => i));
  const goes = from.atoms.map((one) => {
    let best = -1;
    let least = Infinity;
    for (const i of free) {
      const other = to.atoms[i] as Atom;
      const away = Math.hypot(one.x - other.x, one.y - other.y, one.z - other.z);
      if (other.symbol === one.symbol && away < least) [best, least] = [i, away];
    }
    free.delete(best);
    return best;
  });
  if (goes.includes(-1)) return null;
  const back = new Map(goes.map((end, start) => [end, start]));
  const [had, has] = [bondsOf(from), bondsOf(to)];
  const change = (a: Map<string, number>, b: Map<string, number>) => [...a].map(([name, many]) => [name, many - (b.get(name) ?? 0)] as const).filter(([, many]) => many > 0);
  return {
    before: { name: 'Before', ...from, shape: PICTURE },
    after: { name: 'After', atoms: goes.map((end) => to.atoms[end] as Atom), bonds: to.bonds.map((bond) => ({ ...bond, a: back.get(bond.a) ?? 0, b: back.get(bond.b) ?? 0 })), shape: PICTURE },
    broken: change(had, has), made: change(has, had),
  };
}

/** Until here the old bonds are drawn, and from here the new. Between them, none. */
export const OLD_BONDS = 0.28;
export const NEW_BONDS = 0.72;
/** Part of the way. Old bonds go in the first part, new ones come in the last, and between there are none. */
export function between({ before, after }: Scene, at: number): Molecule {
  if (at <= 0) return before;
  if (at >= 1) return after;
  const by = at * at * (3 - 2 * at);
  // Drawn in to meet in the middle, or they would pass one another by.
  const close = 1 - 0.3 * Math.sin(Math.PI * by);
  return {
    name: 'Between', shape: PICTURE, bonds: at < OLD_BONDS ? before.bonds : at > NEW_BONDS ? after.bonds : [],
    atoms: before.atoms.map((one, i) => {
      const end = after.atoms[i] as Atom;
      const mix = (a: number, b: number) => (a + (b - a) * by) * close;
      const radius = one.radius === undefined && end.radius === undefined ? undefined : (one.radius ?? usual(one)) + ((end.radius ?? usual(end)) - (one.radius ?? usual(one))) * by;
      const { radius: _, ...rest } = at < 0.5 ? one : end;
      return { ...rest, x: mix(one.x, end.x), y: mix(one.y, end.y), z: mix(one.z, end.z), ...(radius === undefined ? {} : { radius }) };
    }),
  };
}
const usual = (one: Atom) => (bySymbol(one.symbol)?.vdw ?? 200) / 100;
export const canDraw = (one: Species): boolean => pieces({ n: 1, of: one }) !== null;
