import { bySymbol } from './elements.js';
import { neighbours, type Atom, type Bond, type Molecule } from './molecule.js';

/** What can be measured off a structure, and what shape it makes. */
type V = readonly [number, number, number];
const v = (a: Atom): V => [a.x, a.y, a.z];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V, b: V, by = 1): V => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const long = (a: V) => Math.sqrt(dot(a, a));
const unit = (a: V): V => { const l = long(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export const bondLength = (molecule: Molecule, bond: Bond): number => long(sub(v(molecule.atoms[bond.a] as Atom), v(molecule.atoms[bond.b] as Atom)));
/** In degrees, at `middle`. */
export function angle(molecule: Molecule, a: number, middle: number, b: number): number {
  const at = v(molecule.atoms[middle] as Atom);
  const [p, q] = [unit(sub(v(molecule.atoms[a] as Atom), at)), unit(sub(v(molecule.atoms[b] as Atom), at))];
  return (Math.acos(Math.max(-1, Math.min(1, dot(p, q)))) * 180) / Math.PI;
}

export type BondKind = 'ionic' | 'polar covalent' | 'covalent' | 'metallic' | 'coordinate or ionic';
/** By what the two are, and how unequally they pull. A rule of thumb and not a law. */
export function kindOfBond(a: string, b: string): { kind: BondKind; difference: number | null; why: string } {
  const [one, two] = [bySymbol(a), bySymbol(b)];
  const metal = (kind = '') => /metal(?!loid)/i.test(kind) && kind !== 'Nonmetal' || /Lanthanide|Actinide/.test(kind);
  if (one === undefined || two === undefined) return { kind: 'covalent', difference: null, why: '' };
  const difference = one.en === null || two.en === null ? null : Math.abs(one.en - two.en);
  if (metal(one.kind) && metal(two.kind)) return { kind: 'metallic', difference, why: 'Both are metals. Their outer electrons are shared by all the atoms at once and not held between two.' };
  if (difference === null) return { kind: 'covalent', difference, why: 'The electronegativity of one of them has not been measured, so this is only the usual case.' };
  const apart = difference.toFixed(2);
  const greedy = (one.en ?? 0) > (two.en ?? 0) ? one : two;
  if (metal(one.kind) !== metal(two.kind)) {
    return difference >= 1.7
      ? { kind: 'ionic', difference, why: `A metal and a non-metal, ${apart} apart in electronegativity. ${greedy.name} takes the electron almost entirely, and the two are held by opposite charge.` }
      : { kind: 'coordinate or ionic', difference, why: `A metal and a non-metal, but only ${apart} apart, so the electrons are partly shared and not simply handed over.` };
  }
  if (difference < 0.4) return { kind: 'covalent', difference, why: `The two pull almost equally (${apart} apart), so the electrons are shared evenly.` };
  return { kind: 'polar covalent', difference, why: `The electrons are shared, but ${greedy.name} pulls harder (${apart} apart), so its end is slightly negative.` };
}

/** Pairs of electrons on an atom that are not in a bond. Null where counting them so makes no sense. */
export function lonePairs(molecule: Molecule, at: number): number | null {
  const atom = molecule.atoms[at] as Atom;
  const element = bySymbol(atom.symbol);
  if (element === undefined || /transition|Lanthanide|Actinide|Alkal/i.test(element.kind)) return null;
  const outer: Record<string, number> = { H: 1, B: 3, C: 4, N: 5, O: 6, F: 7, Al: 3, Si: 4, P: 5, S: 6, Cl: 7, Ge: 4, As: 5, Se: 6, Br: 7, Sn: 4, Sb: 5, Te: 6, I: 7, Xe: 8, Kr: 8 };
  const has = outer[atom.symbol];
  if (has === undefined) return null;
  const used = molecule.bonds.reduce((sum, bond) => sum + (bond.a === at || bond.b === at ? bond.order : 0), 0);
  const left = has - atom.charge - used;
  return left < 0 || left % 2 !== 0 ? null : left / 2;
}

const SHAPES: Readonly<Record<string, readonly [string, string]>> = {
  '2,0': ['linear', '180'], '3,0': ['trigonal planar', '120'], '2,1': ['bent', 'a little under 120'], '4,0': ['tetrahedral', '109.5'],
  '3,1': ['trigonal pyramidal', 'a little under 109.5'], '2,2': ['bent', 'under 109.5'], '5,0': ['trigonal bipyramidal', '90 and 120'], '4,1': ['seesaw', 'under 90 and 120'],
  '3,2': ['T-shaped', 'a little under 90'], '2,3': ['linear', '180'], '6,0': ['octahedral', '90'], '5,1': ['square pyramidal', 'a little under 90'], '4,2': ['square planar', '90'],
};
export interface AtomShape {
  readonly shape: string;
  readonly ideal: string;
  readonly pairs: number;
  readonly around: number;
  /** As they are in this structure, smallest first. */
  readonly angles: readonly number[];
  readonly hybrid: string;
}
/** The shape round one atom, by how the pairs of electrons keep apart. */
export function shapeAt(molecule: Molecule, at: number): AtomShape | null {
  const near = neighbours(molecule)[at] ?? [];
  const pairs = lonePairs(molecule, at);
  if (near.length < 2 || pairs === null || molecule.lattice !== undefined) return null;
  const found = SHAPES[`${near.length},${pairs}`];
  if (found === undefined) return null;
  let [shape, ideal] = found;
  const angles = near.flatMap((a, i) => near.slice(i + 1).map((b) => angle(molecule, a, at, b))).sort((a, b) => a - b);
  // Next to a double bond, a nitrogen's or oxygen's pair is drawn in and it lies flat.
  const joined = near.length === 3 && pairs === 1 && angles.reduce((sum, one) => sum + one, 0) > 353 && molecule.flat !== true;
  if (joined) [shape, ideal] = ['trigonal planar', '120, since its lone pair is shared with the bonds beside it'];
  const domains = near.length + (joined ? 0 : pairs);
  return { shape, ideal, pairs, around: near.length, angles: molecule.flat === true ? [] : angles, hybrid: ({ 2: 'sp', 3: 'sp2', 4: 'sp3' } as Record<number, string>)[domains] ?? 'more than four pairs, which hybrid orbitals describe badly' };
}
/** The atom a small molecule is named for: most neighbours, and not hydrogen. */
export function centreOf(molecule: Molecule): number | null {
  const near = neighbours(molecule);
  const heavy = molecule.atoms.map((_, i) => i).filter((i) => (near[i]?.length ?? 0) > 1);
  return heavy.sort((a, b) => (near[b]?.length ?? 0) - (near[a]?.length ?? 0))[0] ?? null;
}

/** From partial charges and where they are, in debye. An estimate, and only for something neutral. */
export function dipole(molecule: Molecule): { debye: number; along: V } | null {
  if (molecule.flat === true || molecule.lattice !== undefined || molecule.atoms.length < 2 || molecule.atoms.some((atom) => atom.partial === undefined)) return null;
  const total = molecule.atoms.reduce((sum, atom) => sum + (atom.partial ?? 0), 0);
  if (Math.abs(total) > 0.1) return null;
  const sum = molecule.atoms.reduce<V>((all, atom) => add(all, v(atom), atom.partial ?? 0), [0, 0, 0]);
  return { debye: long(sum) * 4.80320, along: unit(sum) };
}

/**
 * Its point group, found by trying the turns and mirrors it could have and
 * seeing which leave it as it was. Coordinates are never perfect, so there is
 * some give. Null for what is too large, or flat on paper.
 */
export function pointGroup(molecule: Molecule, give = 0.13): string | null {
  const all = molecule.atoms;
  if (molecule.flat === true || molecule.lattice !== undefined || molecule.protein === true || all.length > 90) return null;
  if (all.length === 1) return 'Kh (a sphere)';
  const total = all.reduce((sum, atom) => sum + (bySymbol(atom.symbol)?.mass ?? 1), 0);
  const middle = all.reduce<V>((sum, atom) => add(sum, v(atom), (bySymbol(atom.symbol)?.mass ?? 1) / total), [0, 0, 0]);
  const at = all.map((atom) => ({ symbol: atom.symbol, p: sub(v(atom), middle) }));
  const size = Math.max(...at.map((one) => long(one.p)));
  const slack = Math.max(give, size * 0.045);
  const same = (move: (p: V) => V) => at.every((one) => { const to = move(one.p); return at.some((other) => other.symbol === one.symbol && long(sub(other.p, to)) < slack); });
  const turned = (axis: V, by: number) => (p: V): V => {
    const [c, s] = [Math.cos(by), Math.sin(by)];
    return add(add([p[0] * c, p[1] * c, p[2] * c], cross(axis, p), s), axis, dot(axis, p) * (1 - c));
  };
  const mirrored = (n: V) => (p: V): V => add(p, n, -2 * dot(n, p));
  const inverted = same((p) => [-p[0], -p[1], -p[2]]);

  const far = at.reduce((most, one) => (long(one.p) > long(most.p) ? one : most));
  const line = unit(far.p);
  if (at.every((one) => long(cross(line, one.p)) < slack)) return inverted ? 'D\u221eh' : 'C\u221ev';

  const tries: V[] = [];
  const offer = (axis: V) => {
    if (long(axis) < 0.25) return;
    const one = unit(axis);
    if (!tries.some((other) => Math.abs(dot(other, one)) > 0.9985)) tries.push(one);
  };
  // An axis goes through an atom, between two alike, or square to three alike.
  const alike = new Map<string, V[]>();
  for (const one of at) {
    const key = `${one.symbol}${Math.round(long(one.p) / (slack * 1.5))}`;
    alike.set(key, [...(alike.get(key) ?? []), one.p]);
  }
  for (const one of at) offer(one.p);
  for (const set of alike.values()) {
    const some = set.slice(0, 16);
    some.forEach((a, i) => some.slice(i + 1).forEach((b, j) => {
      offer(add(a, b));
      offer(cross(a, b));
      if (tries.length < 500) for (const c of some.slice(i + j + 2)) offer(cross(sub(b, a), sub(c, a)));
    }));
  }
  const turns = tries.map((axis) => ({ axis, n: [8, 7, 6, 5, 4, 3, 2].find((n) => same(turned(axis, (2 * Math.PI) / n))) ?? 1 })).filter((one) => one.n > 1).sort((a, b) => b.n - a.n);
  const planes: V[] = [];
  const mirror = (n: V) => {
    if (long(n) < 0.2) return;
    const one = unit(n);
    if (!planes.some((other) => Math.abs(dot(other, one)) > 0.997) && same(mirrored(one))) planes.push(one);
  };
  for (const axis of tries) mirror(axis);
  for (const set of alike.values()) set.slice(0, 16).forEach((a, i) => set.slice(i + 1, 16).forEach((b) => mirror(sub(a, b))));

  const threes = turns.filter((one) => one.n === 3).length;
  if (turns.filter((one) => one.n === 5).length >= 6) return inverted ? 'Ih' : 'I';
  if (threes >= 4) return turns.some((one) => one.n === 4) ? (inverted ? 'Oh' : 'O') : inverted ? 'Th' : planes.length >= 6 ? 'Td' : 'T';
  const main = turns[0];
  if (main === undefined) return planes.length > 0 ? 'Cs' : inverted ? 'Ci' : 'C1';
  const across = planes.some((n) => Math.abs(dot(n, main.axis)) > 0.99);
  const beside = planes.filter((n) => Math.abs(dot(n, main.axis)) < 0.1).length;
  const twos = turns.filter((one) => one !== main && Math.abs(dot(one.axis, main.axis)) < 0.1 && one.n % 2 === 0).length;
  if (twos >= main.n || (main.n === 2 && twos >= 2)) return across ? `D${main.n}h` : beside >= main.n ? `D${main.n}d` : `D${main.n}`;
  return across ? `C${main.n}h` : beside >= main.n ? `C${main.n}v` : `C${main.n}`;
}

/**
 * Whether one end is more negative than the other. Symmetry settles it when it
 * says no: with a centre, or more than one axis, every pull is cancelled by
 * another. Where it allows one, the size is only an estimate.
 */
export function polarity(molecule: Molecule): { polar: boolean; why: string; debye: number | null } | null {
  const group = pointGroup(molecule);
  if (group === null || molecule.atoms.length < 2 || molecule.atoms.some((atom) => atom.charge !== 0)) return null;
  if (!/^(?:C\d+v?|C\u221ev|Cs)$/.test(group)) return { polar: false, why: `Its symmetry (${group}) makes the pulls of its bonds cancel exactly.`, debye: 0 };
  const uneven = molecule.bonds.some(({ a, b }) => (kindOfBond(molecule.atoms[a]?.symbol ?? '', molecule.atoms[b]?.symbol ?? '').difference ?? 0) >= 0.4);
  const debye = dipole(molecule)?.debye ?? null;
  if (!uneven && (debye ?? 0) < 0.4) return { polar: false, why: `Its symmetry (${group}) would allow it, but none of its bonds pulls unevenly enough to matter.`, debye };
  return { polar: true, why: `Its symmetry (${group}) does not cancel the uneven pull of its bonds, so one side is slightly negative.`, debye };
}
