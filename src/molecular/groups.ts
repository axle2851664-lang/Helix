import { neighbours, type Molecule } from './molecule.js';

/** The parts of an organic molecule that do its chemistry. */
export interface Group {
  readonly name: string;
  readonly atoms: readonly number[];
  readonly what: string;
}
const WHAT: Readonly<Record<string, string>> = {
  'carboxylic acid': 'Gives up its hydrogen in water, which makes it a weak acid.', ester: 'Splits into an acid and an alcohol with water. Often sweet or fruity smelling.',
  amide: 'Strong and flat, and not basic, because nitrogen shares its lone pair. It is what joins amino acids into proteins.', aldehyde: 'Easily oxidised to a carboxylic acid.', ketone: 'A polar carbon and oxygen with carbon on both sides. Hard to oxidise further.',
  alcohol: 'Forms hydrogen bonds, which raises boiling points and helps it mix with water.', phenol: 'An OH on an aromatic ring. More acidic than an ordinary alcohol.', ether: 'An oxygen between two carbons. Fairly unreactive.',
  amine: 'Its lone pair takes up a hydrogen ion, which makes it a base.', nitro: 'Pulls electrons strongly.', nitrile: 'A carbon and nitrogen triple bond. Very polar.', thiol: 'Like an alcohol with sulfur. Strong smelling.',
  sulfide: 'A sulfur between two carbons.', halide: 'A carbon and halogen bond, where another group can take the halogen\u2019s place.', alkene: 'A double bond, which other things can add to. It cannot turn, so shapes on either side are fixed.',
  alkyne: 'A triple bond. Straight, and can be added to twice.', 'aromatic ring': 'Electrons shared all the way round a flat ring, which makes it unusually stable.', phosphate: 'Carries negative charge in water, and energy and information in living things.', sulfonyl: 'A sulfur with two double-bonded oxygens.', 'carboxylate': 'A carboxylic acid that has given up its hydrogen.',
};

/** Rings of five and six, found by walking. */
export function rings(molecule: Pick<Molecule, 'atoms' | 'bonds'>): number[][] {
  const near = neighbours(molecule);
  const found = new Map<string, number[]>();
  const walk = (path: number[]) => {
    const last = path.at(-1) as number;
    for (const next of near[last] ?? []) {
      if (next === path[0] && path.length >= 3) found.set([...path].sort((a, b) => a - b).join(), [...path]);
      else if (path.length < 6 && next > (path[0] as number) && !path.includes(next)) walk([...path, next]);
    }
  };
  molecule.atoms.forEach((_, i) => { if ((near[i]?.length ?? 0) > 1) walk([i]); });
  const all = [...found.values()].sort((a, b) => a.length - b.length);
  // One that is only two smaller ones together is not another ring.
  return all.filter((ring) => !all.some((other) => other.length < ring.length && other.filter((i) => ring.includes(i)).length >= other.length - 1 && ring.length >= 6 && other.length < 5));
}

export function groupsIn(molecule: Molecule): Group[] {
  if (molecule.protein === true || molecule.lattice !== undefined || molecule.atoms.length > 400) return [];
  const near = neighbours(molecule);
  const s = (i: number) => molecule.atoms[i]?.symbol ?? '';
  const order = new Map(molecule.bonds.flatMap(({ a, b, order: o }) => [[`${a},${b}`, o], [`${b},${a}`, o]] as const));
  const bond = (a: number, b: number) => order.get(`${a},${b}`) ?? 0;
  const of = (i: number, symbol: string, o?: number) => (near[i] ?? []).filter((j) => s(j) === symbol && (o === undefined || bond(i, j) === o));
  const groups: Group[] = [];
  const taken = new Set<number>();
  const add = (name: string, atoms: number[]) => {
    groups.push({ name, atoms, what: WHAT[name] ?? '' });
    for (const i of atoms) if (s(i) !== 'C') taken.add(i);
  };
  const aromatic = new Set<number>();
  const pi = (i: number) => (near[i] ?? []).some((j) => bond(i, j) === 2);
  for (const ring of rings(molecule)) {
    if (ring.length !== 5 && ring.length !== 6) continue;
    // Each atom gives one electron, by a double bond in the ring, or two, by a
    // lone pair. A carbon whose double bond points out of it gives none, and is
    // counted with those that lend one, as in caffeine.
    let count = 0;
    const fits = ring.every((i, k) => {
      const [before, after] = [ring.at(k - 1) as number, ring[(k + 1) % ring.length] as number];
      const inside = bond(i, before) === 2 || bond(i, after) === 2;
      if (inside) { count += 1; return true; }
      const shared = (near[i] ?? []).find((j) => bond(i, j) === 2);
      if (shared !== undefined) { if (['O', 'S', 'N'].includes(s(shared))) return true; count += 1; return true; }
      if (['N', 'O', 'S'].includes(s(i)) && (near[i]?.length ?? 0) <= 3) { count += 2; return true; }
      return false;
    });
    if (fits && count === 6) { groups.push({ name: 'aromatic ring', atoms: ring, what: WHAT['aromatic ring'] ?? '' }); ring.forEach((i) => aromatic.add(i)); }
  }
  molecule.atoms.forEach((atom, i) => {
    if (atom.symbol === 'P' && of(i, 'O').length >= 3) add('phosphate', [i, ...of(i, 'O')]);
    if (atom.symbol === 'S' && of(i, 'O', 2).length === 2 && of(i, 'C').length > 0) add('sulfonyl', [i, ...of(i, 'O', 2)]);
    if (atom.symbol === 'N' && of(i, 'O').length === 2 && of(i, 'C').length === 1) add('nitro', [i, ...of(i, 'O')]);
    if (atom.symbol !== 'C') return;
    const [carbonyl] = of(i, 'O', 2);
    if (carbonyl !== undefined) {
      const [single] = of(i, 'O', 1);
      const [nitrogen] = of(i, 'N', 1);
      if (single !== undefined && of(single, 'H').length > 0) add('carboxylic acid', [i, carbonyl, single, ...of(single, 'H')]);
      else if (single !== undefined && (near[single]?.length ?? 0) === 1) add('carboxylate', [i, carbonyl, single]);
      else if (single !== undefined) add('ester', [i, carbonyl, single]);
      else if (nitrogen !== undefined) add('amide', [i, carbonyl, nitrogen]);
      else if (of(i, 'H').length > 0) add('aldehyde', [i, carbonyl, ...of(i, 'H')]);
      else if (of(i, 'C').length === 2) add('ketone', [i, carbonyl]);
    }
    for (const n of of(i, 'N', 3)) add('nitrile', [i, n]);
    for (const j of of(i, 'C', 2)) if (j > i && !(aromatic.has(i) && aromatic.has(j))) add('alkene', [i, j]);
    for (const j of of(i, 'C', 3)) if (j > i) add('alkyne', [i, j]);
    for (const x of ['F', 'Cl', 'Br', 'I'].flatMap((halogen) => of(i, halogen))) add('halide', [i, x]);
  });
  molecule.atoms.forEach((atom, i) => {
    if (taken.has(i)) return;
    const carbons = of(i, 'C');
    if (atom.symbol === 'O' && carbons.length === 1 && of(i, 'H').length === 1) add(aromatic.has(carbons[0] as number) ? 'phenol' : 'alcohol', [i, ...of(i, 'H')]);
    else if (atom.symbol === 'O' && carbons.length === 2 && !aromatic.has(i)) add('ether', [i]);
    else if (atom.symbol === 'S' && carbons.length === 1 && of(i, 'H').length === 1) add('thiol', [i, ...of(i, 'H')]);
    else if (atom.symbol === 'S' && carbons.length === 2 && !aromatic.has(i)) add('sulfide', [i]);
    else if (atom.symbol === 'N' && carbons.length > 0 && !pi(i) && !aromatic.has(i)) add('amine', [i, ...of(i, 'H')]);
  });
  return groups;
}
