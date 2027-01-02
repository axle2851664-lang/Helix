import { groupsIn } from '../groups.js';
import { angle as angleOf, bondLength } from '../geometry.js';
import { bySymbol } from '../elements.js';
import { neighbours, type Molecule } from '../molecule.js';
import { oplsOf } from './opls.js';

/**
 * How atoms push and pull, written as numbers.
 *
 * A classical force field: bonds are springs, charges attract and repel, and
 * everything else clings a little and will not overlap. Water is SPC/E, the ions
 * are Joung and Cheatham's for it, and whatever OPLS-AA has numbers for gets those
 * (`opls.ts`): all of them were fitted to measurements. The rest has the sizes and
 * stickiness of GAFF and AMBER, and charges that follow MMFF94's bond increments. **Bonds cannot break or form in it**, so it
 * says how things mix, stick and move, and never what they turn into.
 */
export interface Topology {
  readonly symbols: readonly string[];
  readonly mass: Float64Array;
  readonly charge: Float64Array;
  /** Half the distance at which two of them are happiest, and how deep that is (kcal/mol, as a square root). */
  readonly half: Float64Array;
  readonly deep: Float64Array;
  /** 1 where the numbers are OPLS's, which puts two sizes together in a way of its own. */
  readonly rule?: Uint8Array;
  /** i, j | force constant, length. */
  readonly bonds: { readonly of: Int32Array; readonly k: Float64Array; readonly at: Float64Array; /** What it takes to part them (kcal/mol), where they can be. Otherwise they are springs, and never break. */ readonly part?: Float64Array };
  /** i, middle, k | force constant, cosine. */
  readonly angles: { readonly of: Int32Array; readonly k: Float64Array; readonly at: Float64Array };
  /** i, j, k, l | height, how many times round, sign. */
  readonly turns: { readonly of: Int32Array; readonly v: Float64Array; readonly n: Int32Array; readonly sign: Float64Array };
  /** Pairs one or two bonds apart, which the springs already look after. */
  readonly apart: ReadonlyArray<readonly [number, number]>;
  /** Pairs three bonds apart, which feel each other less. */
  readonly near: ReadonlyArray<readonly [number, number]>;
}

type Kind = 'CA' | 'CO' | 'C2' | 'C1' | 'C3' | string;
/** What sort of carbon, since they pull differently. Others go by their element. */
export function kindsOf(molecule: Molecule): Kind[] {
  const near = neighbours(molecule);
  const rings = new Set(groupsIn(molecule).filter((one) => one.name === 'aromatic ring').flatMap((one) => one.atoms));
  const order = (i: number, j: number) => molecule.bonds.find((bond) => (bond.a === i && bond.b === j) || (bond.a === j && bond.b === i))?.order ?? 1;
  return molecule.atoms.map((atom, i) => {
    // A nitrogen that lends its pair to a ring holds its hydrogen less one-sidedly.
    if (atom.symbol === 'N' && rings.has(i) && near[i]?.length === 3) return 'NP';
    if (atom.symbol !== 'C') return atom.symbol;
    const mine = near[i] ?? [];
    if (mine.some((j) => ['O', 'S', 'N'].includes(molecule.atoms[j]?.symbol ?? '') && order(i, j) === 2) && !(rings.has(i) && !mine.some((j) => molecule.atoms[j]?.symbol === 'O' && order(i, j) === 2))) return 'CO';
    if (rings.has(i)) return 'CA';
    if (mine.some((j) => order(i, j) === 3) || mine.length === 2) return 'C1';
    return mine.some((j) => order(i, j) === 2) ? 'C2' : 'C3';
  });
}
/** Added to the first and taken from the second. From the pattern of MMFF94's own charges. */
const INCREMENTS: Readonly<Record<string, number>> = {
  'C3-O': 0.28, 'CA-O': 0.0825, 'CO-O': 0.15, 'CO=O': 0.57, 'C2-O': 0.0825, 'H-O': 0.4, 'C3-N': 0.27, 'CA-N': 0.1, 'CO-N': 0.0601, 'CO=N': 0.35, 'C2-N': 0.1, 'H-N': 0.36,
  'H-C3': 0, 'H-NP': 0.27, 'CA-NP': 0.15, 'CO-NP': 0.06, 'C3-NP': 0.27,
  'H-CA': 0.15, 'H-C2': 0.15, 'H-C1': 0.177, 'H-CO': 0.06, 'C3-CA': 0.1435, 'C3-C2': 0.1382, 'C3-CO': 0.061, 'C3-C1': 0.2, 'CA-CO': 0.0862, 'C2-CO': 0.05, 'C1≡N': 0.557, 'C1=O': 0.39,
  'C3-F': 0.34, 'C3-Cl': 0.29, 'C3-Br': 0.23, 'C3-I': 0.17, 'CA-F': 0.19, 'CA-Cl': 0.177, 'CA-Br': 0.15, 'CA-I': 0.1, 'C2-Cl': 0.15, 'CO-Cl': 0.2, 'H-S': 0.18, 'C3-S': 0.23, 'CA-S': 0.1,
  'H-F': 0.42, 'H-Cl': 0.18, 'H-Br': 0.12, 'H-I': 0.05, 'S=O': 0.6, 'S-O': 0.3, 'P=O': 0.7, 'P-O': 0.35, 'N=O': 0.35, 'N-O': 0.3, 'Si-O': 0.35, 'Si-C3': 0.08, 'H-Si': -0.05, 'CA=N': 0.3, 'C1≡O': 0.02,
};
const MARK = ['', '-', '=', '≡'];

/** Partial charges, adding up to what the whole carries. */
export function chargesOf(molecule: Molecule): number[] {
  const formal = molecule.atoms.reduce((sum, atom) => sum + atom.charge, 0);
  const given = molecule.atoms.map((atom) => atom.partial);
  if (molecule.atoms.length > 1 && given.every((one) => one !== undefined) && Math.abs((given as number[]).reduce((a, b) => a + b, 0) - formal) < 0.03) return given as number[];
  const kinds = kindsOf(molecule);
  const charge = molecule.atoms.map((atom) => atom.charge);
  for (const { a, b, order } of molecule.bonds) {
    const [p = '', q = ''] = [kinds[a], kinds[b]];
    const [x, y] = [molecule.atoms[a]?.symbol ?? '', molecule.atoms[b]?.symbol ?? ''];
    const there = INCREMENTS[`${p}${MARK[order]}${q}`] ?? (order > 1 && [p, q].includes('CA') ? INCREMENTS[`${p}-${q}`] : undefined);
    const back = INCREMENTS[`${q}${MARK[order]}${p}`] ?? (order > 1 && [p, q].includes('CA') ? INCREMENTS[`${q}-${p}`] : undefined);
    // One nobody gave me goes by how unevenly the two pull.
    const by = p === q ? 0 : there ?? (back === undefined ? ((bySymbol(y)?.en ?? 2.2) - (bySymbol(x)?.en ?? 2.2)) * 0.22 * (x === 'C' && y === 'C' ? 0 : 1) : -back);
    charge[a] = (charge[a] ?? 0) + by;
    charge[b] = (charge[b] ?? 0) - by;
  }
  // A charge on one of several alike oxygens belongs to all of them.
  const near = neighbours(molecule);
  molecule.atoms.forEach((_, i) => {
    const ends = (near[i] ?? []).filter((j) => molecule.atoms[j]?.symbol === 'O' && (near[j]?.length ?? 0) === 1);
    if (ends.length < 2 || !ends.some((j) => molecule.atoms[j]?.charge !== 0)) return;
    const each = ends.reduce((sum, j) => sum + (charge[j] ?? 0), 0) / ends.length;
    for (const j of ends) charge[j] = each;
  });
  return charge;
}

/** Radius (half the happiest distance, in angstroms) and depth (kcal/mol). */
const SIZES: Readonly<Record<string, readonly [number, number]>> = {
  C3: [1.908, 0.1094], CA: [1.908, 0.086], C2: [1.908, 0.086], CO: [1.908, 0.086], C1: [1.908, 0.21], N: [1.824, 0.17], O: [1.6612, 0.21], OH: [1.721, 0.2104], OE: [1.6837, 0.17], F: [1.75, 0.061], Cl: [1.948, 0.265], Br: [2.22, 0.32], I: [2.35, 0.4], S: [2.0, 0.25], P: [2.1, 0.2], Si: [2.1, 0.3], B: [1.9, 0.1],
  H: [1.487, 0.0157], 'H-CA': [1.459, 0.015], 'H-O': [0.3, 0.001], 'H-N': [0.6, 0.0157],
  He: [1.434, 0.0203], Ne: [1.57, 0.0688], Ar: [1.91, 0.238], Kr: [2.04, 0.33], Xe: [2.27, 0.45],
};
const IONS: Readonly<Record<string, readonly [number, number]>> = {
  'Li+': [0.791, 0.3367], 'Na+': [1.212, 0.3526], 'K+': [1.593, 0.4297], 'Rb+': [1.737, 0.4451], 'Cs+': [2.021, 0.0899], 'F-': [2.257, 0.0074], 'Cl-': [2.711, 0.0128], 'Br-': [2.751, 0.027], 'I-': [2.919, 0.0428], 'Mg2+': [0.7926, 0.8947], 'Ca2+': [1.7131, 0.45979], 'Zn2+': [1.1, 0.0125],
};
/** The gases, each fitted to how the gas itself behaves. */
const GASES: Readonly<Record<string, readonly [number, number]>> = { H: [1.35, 0.0157], N: [1.858, 0.0715], O: [1.695, 0.0974], F: [1.6, 0.105], Cl: [1.9, 0.345], Br: [2.05, 0.5], I: [2.3, 0.75] };

export class NoNumbers extends Error {}
const isWater = (molecule: Molecule) => molecule.atoms.length === 3 && molecule.atoms.filter((atom) => atom.symbol === 'H').length === 2 && molecule.atoms.some((atom) => atom.symbol === 'O');

/** Everything one molecule needs. Throws `NoNumbers` for what nobody has good numbers for. */
export function topologyOf(molecule: Molecule): Topology {
  const { atoms, bonds } = molecule;
  const near = neighbours(molecule);
  const kinds = kindsOf(molecule);
  const water = isWater(molecule);
  const fitted = water ? null : oplsOf(molecule);
  const charge = water ? atoms.map((atom) => (atom.symbol === 'O' ? -0.8476 : 0.4238)) : fitted?.charge ?? chargesOf(molecule);
  const size = atoms.map((atom, i): readonly [number, number] => {
    if (fitted !== null) return fitted.size[i] as readonly [number, number];
    const mine = near[i] ?? [];
    if (mine.length === 0) {
      const found = atom.charge === 0 ? SIZES[atom.symbol] : IONS[`${atom.symbol}${Math.abs(atom.charge) > 1 ? Math.abs(atom.charge) : ''}${atom.charge > 0 ? '+' : '-'}`];
      if (found !== undefined && (atom.charge !== 0 || /^(?:He|Ne|Ar|Kr|Xe)$/.test(atom.symbol))) return found;
      throw new NoNumbers(`I have no good numbers for how ${bySymbol(atom.symbol)?.name.toLowerCase() ?? atom.symbol}${atom.charge === 0 ? ' metal' : ' ions'} push and pull.`);
    }
    if (water) return atom.symbol === 'O' ? [1.7767, 0.1553] : [0.2, 0];
    if (atoms.length === 2 && atoms[0]?.symbol === atoms[1]?.symbol) { const gas = GASES[atom.symbol]; if (gas !== undefined) return gas; }
    if (atom.symbol === 'H') { const on = kinds[mine[0] ?? 0] ?? 'C3'; return SIZES[`H-${on === 'NP' ? 'N' : on}`] ?? (SIZES.H as readonly [number, number]); }
    if (atom.symbol === 'O') return SIZES[mine.some((j) => atoms[j]?.symbol === 'H') ? 'OH' : mine.length === 2 ? 'OE' : 'O'] as readonly [number, number];
    const found = SIZES[kinds[i] === 'NP' ? 'N' : kinds[i] ?? ''];
    if (found === undefined) throw new NoNumbers(`I have no good numbers for how ${bySymbol(atom.symbol)?.name.toLowerCase() ?? atom.symbol} pushes and pulls.`);
    return found;
  });
  const mass = atoms.map((atom) => bySymbol(atom.symbol)?.mass ?? 12);
  // Hydrogens borrow weight from what they are on, so they do not shake so fast
  // that every step has to be tiny. It changes nothing about where things settle.
  atoms.forEach((atom, i) => {
    const on = near[i]?.[0];
    if (atom.symbol !== 'H' || on === undefined || atoms[on]?.symbol === 'H') return;
    if (water) return;
    mass[i] = 3.024;
    mass[on] = (mass[on] ?? 12) - 2.016;
  });

  const springs = bonds.map((bond) => {
    const [x, y] = [atoms[bond.a]?.symbol, atoms[bond.b]?.symbol];
    // Two hydrogens alone shake faster than a step can follow. Slowed, they meet things just the same.
    const k = water ? 450 : x === 'H' && y === 'H' ? 60 : x === 'H' || y === 'H' ? 350 : kinds[bond.a] === 'CA' && kinds[bond.b] === 'CA' ? 460 : [310, 560, 800][bond.order - 1] ?? 310;
    return { of: [bond.a, bond.b], k, at: water ? 1 : bondLength(molecule, bond) };
  });
  const corners = near.flatMap((mine, middle) => mine.flatMap((a, n) => mine.slice(n + 1).map((b) => {
    const wide = water ? 109.47 : angleOf(molecule, a, middle, b);
    const cos = Math.cos((wide * Math.PI) / 180);
    const stiff = water ? 55 : atoms[a]?.symbol === 'H' && atoms[b]?.symbol === 'H' ? 35 : atoms[a]?.symbol === 'H' || atoms[b]?.symbol === 'H' ? 50 : 65;
    // In the cosine, which does not go wrong when the three are in a line.
    return { of: [a, middle, b], k: stiff / Math.max(0.12, 1 - cos * cos), at: cos };
  })));
  const planar = (i: number) => near[i]?.length === 3 && (['CA', 'CO', 'C2'].includes(kinds[i] ?? '') || (atoms[i]?.symbol === 'N' && (near[i] ?? []).some((j) => ['CO', 'CA', 'C2'].includes(kinds[j] ?? ''))));
  const turns: Array<{ of: number[]; v: number; n: number; sign: number }> = [];
  for (const { a, b, order } of bonds) {
    const [left, right] = [(near[a] ?? []).filter((i) => i !== b), (near[b] ?? []).filter((i) => i !== a)];
    if (left.length === 0 || right.length === 0 || (near[a]?.length ?? 0) > 4 || (near[b]?.length ?? 0) > 4) continue;
    const [p, q] = [kinds[a] ?? '', kinds[b] ?? ''];
    const amide = [p, q].includes('CO') && (p.startsWith('N') || q.startsWith('N'));
    const flat = p === 'CA' && q === 'CA' ? 14 : order === 2 ? 26 : ['CA', 'C2', 'CO'].includes(p) && ['CA', 'C2', 'CO'].includes(q) ? 8 : amide ? 10 : [p, q].includes('CO') && [p, q].includes('O') ? 7 : ['CA', 'C2'].includes(p) && ['N', 'O'].includes(q) || ['CA', 'C2'].includes(q) && ['N', 'O'].includes(p) ? 4 : 0;
    const many = left.length * right.length;
    for (const i of left) for (const l of right) {
      if (i === l) continue;
      if (flat > 0) turns.push({ of: [i, a, b, l], v: flat / 2 / many, n: 2, sign: -1 });
      else if (fitted === null && order === 1 && !['CA', 'CO', 'C2', 'C1'].includes(p) && !['CA', 'CO', 'C2', 'C1'].includes(q)) turns.push({ of: [i, a, b, l], v: 1.4 / many, n: 3, sign: 1 });
    }
  }
  for (const one of fitted?.turns ?? []) turns.push({ ...one, of: [...one.of] });
  near.forEach((mine, i) => { if (planar(i)) turns.push({ of: [mine[0] ?? 0, mine[1] ?? 0, i, mine[2] ?? 0], v: 4, n: 2, sign: -1 }); });

  const close = new Set<string>();
  const key = (i: number, j: number) => (i < j ? `${i},${j}` : `${j},${i}`);
  for (const { a, b } of bonds) close.add(key(a, b));
  for (const { of } of corners) close.add(key(of[0] as number, of[2] as number));
  const third = new Set<string>();
  for (const { a, b } of bonds) for (const i of near[a] ?? []) for (const l of near[b] ?? []) if (i !== b && l !== a && i !== l && !close.has(key(i, l))) third.add(key(i, l));
  const pairs = (set: Set<string>) => [...set].map((one) => one.split(',').map(Number) as unknown as readonly [number, number]);
  return {
    symbols: atoms.map((atom) => atom.symbol), mass: Float64Array.from(mass), charge: Float64Array.from(charge), half: Float64Array.from(size, ([half]) => half), deep: Float64Array.from(size, ([, deep]) => Math.sqrt(deep)), rule: new Uint8Array(atoms.length).fill(fitted === null && !water ? 0 : 1),
    bonds: { of: Int32Array.from(springs.flatMap((one) => one.of)), k: Float64Array.from(springs, (one) => one.k), at: Float64Array.from(springs, (one) => one.at) },
    angles: { of: Int32Array.from(corners.flatMap((one) => one.of)), k: Float64Array.from(corners, (one) => one.k), at: Float64Array.from(corners, (one) => one.at) },
    turns: { of: Int32Array.from(turns.flatMap((one) => one.of)), v: Float64Array.from(turns, (one) => one.v), n: Int32Array.from(turns, (one) => one.n), sign: Float64Array.from(turns, (one) => one.sign) },
    apart: pairs(close), near: pairs(third),
  };
}

/** Several of them as one, numbered on. */
export function joined(all: readonly Topology[]): Topology {
  let from = 0;
  const starts = all.map((one) => { const at = from; from += one.symbols.length; return at; });
  const floats = (get: (one: Topology) => Float64Array) => Float64Array.from(all.flatMap((one) => [...get(one)]));
  const ints = (get: (one: Topology) => Int32Array) => Int32Array.from(all.flatMap((one, n) => [...get(one)].map((i) => i + (starts[n] ?? 0))));
  const pairs = (get: (one: Topology) => ReadonlyArray<readonly [number, number]>) => all.flatMap((one, n) => get(one).map(([i, j]) => [i + (starts[n] ?? 0), j + (starts[n] ?? 0)] as const));
  return {
    symbols: all.flatMap((one) => one.symbols), mass: floats((one) => one.mass), charge: floats((one) => one.charge), half: floats((one) => one.half), deep: floats((one) => one.deep), rule: Uint8Array.from(all.flatMap((one) => [...(one.rule ?? new Uint8Array(one.symbols.length))])),
    bonds: { of: ints((one) => one.bonds.of), k: floats((one) => one.bonds.k), at: floats((one) => one.bonds.at) }, angles: { of: ints((one) => one.angles.of), k: floats((one) => one.angles.k), at: floats((one) => one.angles.at) },
    turns: { of: ints((one) => one.turns.of), v: floats((one) => one.turns.v), n: Int32Array.from(all.flatMap((one) => [...one.turns.n])), sign: floats((one) => one.turns.sign) },
    apart: pairs((one) => one.apart), near: pairs((one) => one.near),
  };
}
