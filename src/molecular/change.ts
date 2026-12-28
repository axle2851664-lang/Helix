import { bySymbol, colourOfElement, findElement, type Element } from './elements.js';
import { centreOf, pointGroup, polarity, shapeAt } from './geometry.js';
import { groupsIn } from './groups.js';
import { countAtoms, formulaOf, massOf, neighbours, type Atom, type Molecule, type Source } from './molecule.js';
import { readSpecies } from './species.js';

/**
 * One atom swapped for another: what it would be, and what would follow.
 *
 * The result is a drawing and not a measurement. Nobody has made this molecule
 * here, and its shape is the old one with an atom exchanged, so it is said to
 * be so wherever it is shown. What can be worked out from the structure is
 * worked out afresh; what would have to be measured is not guessed at.
 */
export interface Change {
  readonly from: Molecule;
  readonly to: Molecule | null;
  readonly at: number;
  readonly was: string;
  readonly now: string;
  /** Hydrogens the new atom must gain or lose to have its usual bonds. */
  readonly hydrogens: number;
  /** Atoms of the new molecule to bring out: the swapped one and its hydrogens. */
  readonly lit: ReadonlySet<number>;
  /** Null when it can be drawn. */
  readonly refused: string | null;
  readonly follows: readonly string[];
  readonly source: Source;
}
/** The bonds each makes when it is uncharged and content, commonest first. */
const USUAL: Readonly<Record<string, readonly number[]>> = {
  H: [1], B: [3], C: [4], N: [3], O: [2], F: [1], Si: [4], P: [3, 5], S: [2, 4, 6], Cl: [1], Ge: [4], As: [3, 5], Se: [2, 4, 6], Br: [1], Te: [2], I: [1, 3, 5, 7], Sn: [4], Sb: [3, 5],
};
/** What a swap is usually for: the same column, or a neighbour. */
const LIKE: Readonly<Record<string, readonly string[]>> = {
  H: ['F', 'Cl', 'Br', 'I', 'C', 'N', 'O'], C: ['Si', 'N', 'O', 'S'], N: ['P', 'C', 'O', 'As'], O: ['S', 'Se', 'N', 'C'], F: ['Cl', 'Br', 'I', 'H'], Cl: ['F', 'Br', 'I', 'H'], Br: ['Cl', 'F', 'I', 'H'], I: ['Cl', 'Br', 'F', 'H'],
  S: ['O', 'Se', 'Te', 'N'], P: ['N', 'As', 'Sb'], Si: ['C', 'Ge'], Se: ['S', 'O', 'Te'],
};
export const swapsFor = (symbol: string): readonly string[] => LIKE[symbol] ?? ['C', 'N', 'O', 'S'].filter((one) => one !== symbol);
export const SWAPPED: Source = { origin: 'theory', name: 'a molecule I changed, not one anybody has measured', note: 'The shape is the old one with an atom exchanged, and its bond lengths and angles are not right for the new atom. Nothing here says that this substance exists or is stable.' };

/** Where another atom could go, as far as it can be from those already there. */
function roomAt(middle: Atom, taken: ReadonlyArray<readonly [number, number, number]>, far: number): readonly [number, number, number] {
  let best: readonly [number, number, number] = [far, 0, 0];
  let most = -Infinity;
  // Spread evenly over a sphere, which beats guessing an arrangement.
  for (let i = 0; i < 600; i += 1) {
    const y = 1 - (2 * (i + 0.5)) / 600;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const by = Math.PI * (3 - Math.sqrt(5)) * i;
    const spot = [Math.cos(by) * r, y, Math.sin(by) * r] as const;
    const room = Math.min(...taken.map((one) => Math.hypot(spot[0] - one[0], spot[1] - one[1], spot[2] - one[2])), 9);
    if (room > most) { most = room; best = [middle.x + spot[0] * far, middle.y + spot[1] * far, middle.z + spot[2] * far]; }
  }
  return best;
}
const radius = (symbol: string) => (bySymbol(symbol)?.covalent ?? 77) / 100;

/** What changes when the atom at `at` becomes `symbol`. */
export function swap(molecule: Molecule, at: number, symbol: string): Change {
  const atom = molecule.atoms[at];
  const element = bySymbol(symbol);
  const was = atom?.symbol ?? '';
  const no = (refused: string): Change => ({ from: molecule, to: null, at, was, now: symbol, hydrogens: 0, lit: new Set(), refused, follows: [], source: SWAPPED });
  if (atom === undefined || element === undefined) return no('I do not know that element.');
  if (molecule.lattice !== undefined) return no('That is a crystal and not a molecule. Changing one atom of it is another substance altogether, and not a change I can draw.');
  if (molecule.protein === true) return no('A protein is too large for this.');
  if (molecule.flat === true) return no('This is a flat drawing, so there is no shape to change.');
  if (was === symbol) return no(`It is already ${element.name.toLowerCase()}.`);
  const near = neighbours(molecule);
  const mine = near[at] ?? [];
  const hydrogens = mine.filter((i) => molecule.atoms[i]?.symbol === 'H');
  const used = molecule.bonds.reduce((sum, bond) => sum + ((bond.a === at || bond.b === at) && molecule.atoms[bond.a === at ? bond.b : bond.a]?.symbol !== 'H' ? bond.order : 0), 0);
  const can = USUAL[symbol];
  if (can === undefined) return no(`${element.name} does not make a set number of ordinary bonds, so I cannot say what this would be.`);
  const fits = can.find((one) => one >= used);
  if (fits === undefined) return no(`${element.name} makes ${can.join(' or ')} bond${can.at(-1) === 1 ? '' : 's'}, and that atom has ${used} to things other than hydrogen. It cannot hold them all.`);
  const wanted = fits - used;
  const change = wanted - hydrogens.length;

  const gone = new Set(hydrogens.slice(wanted));
  const kept = molecule.atoms.flatMap((one, i) => (gone.has(i) ? [] : [{ one, i }]));
  const place = new Map(kept.map(({ i }, k) => [i, k]));
  const atoms: Atom[] = kept.map(({ one, i }) => (i === at ? { ...one, symbol, ...(one.radius === undefined ? {} : { radius: radius(symbol) }) } : one));
  const bonds = molecule.bonds.flatMap((bond) => (gone.has(bond.a) || gone.has(bond.b) ? [] : [{ ...bond, a: place.get(bond.a) as number, b: place.get(bond.b) as number }]));
  const here = place.get(at) as number;
  const middle = atoms[here] as Atom;
  const lit = new Set([here, ...hydrogens.flatMap((i) => (gone.has(i) ? [] : [place.get(i) as number]))]);
  // Its hydrogens are set at the right distance for the new atom, and any more are put where there is room.
  const far = radius(symbol) + radius('H');
  for (const i of hydrogens.slice(0, wanted).map((one) => place.get(one) as number)) {
    const one = atoms[i] as Atom;
    const away = Math.hypot(one.x - middle.x, one.y - middle.y, one.z - middle.z) || 1;
    atoms[i] = { ...one, x: middle.x + ((one.x - middle.x) / away) * far, y: middle.y + ((one.y - middle.y) / away) * far, z: middle.z + ((one.z - middle.z) / away) * far };
  }
  for (let more = change; more > 0; more -= 1) {
    const taken = bonds.flatMap(({ a, b }) => (a === here || b === here ? [atoms[a === here ? b : a] as Atom] : [])).map((one) => { const away = Math.hypot(one.x - middle.x, one.y - middle.y, one.z - middle.z) || 1; return [(one.x - middle.x) / away, (one.y - middle.y) / away, (one.z - middle.z) / away] as const; });
    const [x, y, z] = roomAt(middle, taken, far);
    atoms.push({ symbol: 'H', x, y, z, charge: 0 });
    bonds.push({ a: here, b: atoms.length - 1, order: 1 });
    lit.add(atoms.length - 1);
  }
  const to: Molecule = { name: `${molecule.name}, with one ${bySymbol(was)?.name.toLowerCase()} changed to ${element.name.toLowerCase()}`, atoms, bonds, shape: SWAPPED };
  return { from: molecule, to, at: here, was, now: symbol, hydrogens: change, lit, refused: null, follows: followsFrom(molecule, to, at, here, change), source: SWAPPED };
}

const pull = (one: Element | undefined) => one?.en ?? null;
/** What can be said from the structure alone, and nothing that would have to be measured. */
function followsFrom(before: Molecule, after: Molecule, was: number, now: number, hydrogens: number): string[] {
  const [a, b] = [before.atoms[was] as Atom, after.atoms[now] as Atom];
  const [first, second] = [bySymbol(a.symbol), bySymbol(b.symbol)];
  const out: string[] = [];
  const mass = massOf(countAtoms(after.atoms.map((one) => one.symbol))) - massOf(countAtoms(before.atoms.map((one) => one.symbol)));
  out.push(`${formulaOf(before)} becomes ${formulaOf(after)}${hydrogens === 0 ? '' : `: ${Math.abs(hydrogens)} hydrogen${Math.abs(hydrogens) === 1 ? '' : 's'} ${hydrogens > 0 ? 'more, because the new atom makes more bonds' : 'fewer, because the new atom makes fewer bonds'}`}. It weighs ${Math.abs(mass).toFixed(2)} g/mol ${mass > 0 ? 'more' : 'less'}.`);
  const [pa, pb] = [pull(first), pull(second)];
  if (pa !== null && pb !== null && Math.abs(pa - pb) >= 0.25) out.push(`${second?.name} pulls on electrons ${pb > pa ? 'harder' : 'less hard'} than ${first?.name.toLowerCase()} (${pb} against ${pa}), so the bonds there are ${pb > pa ? 'more' : 'less'} one-sided.`);
  if ((first?.vdw ?? 0) > 0 && (second?.vdw ?? 0) > 0 && Math.abs((second?.vdw ?? 0) - (first?.vdw ?? 0)) > 15) out.push(`The atom is ${(second?.vdw ?? 0) > (first?.vdw ?? 0) ? 'larger' : 'smaller'}, so its bonds would be ${(second?.vdw ?? 0) > (first?.vdw ?? 0) ? 'longer and weaker' : 'shorter'}. I have not worked the new shape out, only exchanged the atom.`);
  const [wet, dry] = [before, after].map((one) => { const to = one === before ? was : now; return (neighbours(one)[to] ?? []).some((i) => one.atoms[i]?.symbol === 'H') && ['N', 'O', 'F'].includes(one.atoms[to]?.symbol ?? ''); });
  if (wet !== dry) out.push(`${dry ? 'It gains' : 'It loses'} a hydrogen bond at that place, which usually ${dry ? 'raises' : 'lowers'} the boiling point and ${dry ? 'helps it mix with water' : 'makes it mix with water less readily'}.`);
  const [one = null, two = null] = [before, after].map(polarity);
  if (one !== null && two !== null && one.polar !== two.polar) out.push(`It would go from ${one.polar ? 'polar to not polar' : 'not polar to polar'}. ${two.why}`);
  const [ga = new Map<string, number>(), gb = new Map<string, number>()] = [before, after].map((it) => countAtoms(groupsIn(it).map((group) => group.name)));
  for (const [name, many] of gb) if ((ga.get(name) ?? 0) < many) out.push(`It gains ${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name}.`);
  for (const [name, many] of ga) if ((gb.get(name) ?? 0) < many) out.push(`It loses ${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name}.`);
  const shapes = [[before, was], [after, now]].map(([it, i]) => shapeAt(it as Molecule, i as number));
  if (shapes[0]?.shape !== undefined && shapes[1]?.shape !== undefined && shapes[0].shape !== shapes[1].shape) out.push(`Around that atom the shape would go from ${shapes[0].shape} to ${shapes[1].shape}, because it has ${shapes[1].pairs} lone pair${shapes[1].pairs === 1 ? '' : 's'} where the old one had ${shapes[0].pairs}.`);
  const [sa, sb] = [before, after].map((it) => pointGroup(it));
  if (sa !== null && sb !== null && sa !== sb) out.push(`Its symmetry would go from ${sa} to ${sb}.`);
  out.push('Whether this substance can be made, and what it would really be like, is not something I can tell you from the structure. Nobody has measured this one here.');
  return out;
}

/** "Change the oxygen in water to sulfur", or "what if the chlorine were fluorine". */
const FORMS: readonly RegExp[] = [
  /^(?:what (?:if|would happen if) (?:i |you |we )?(?:i )?)(?:changed?|swapped?|replaced?|made|turn(?:ed)?) (?:the |an? )?(\w+)(?: atom)?(?: in (?:the )?(.+?))? (?:to|into|for|with|were|was|a) (?:an? )?(\w+)$/i,
  /^(?:change|swap|replace|turn) (?:the |an? )?(\w+)(?: atom)?(?: in (?:the )?(.+?))? (?:to|into|for|with) (?:an? )?(\w+)$/i,
  /^what (?:if|would happen if|happens if) (?:the |an? )?(\w+)(?: atom)?(?: in (?:the )?(.+?))? (?:were|was|became|turned into) (?:an? )?(\w+)$/i,
];
export interface Asked { readonly was: string; readonly now: string; readonly molecule: string | null }
export function askedToChange(text: string): Asked | null {
  const said = text.trim().replace(/[?.!]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |can you |could you )+/i, '').replace(/^(?:explain |tell me |show me )(?=what)/i, '');
  for (const form of FORMS) {
    const [, was, molecule, now] = form.exec(said) ?? [];
    const [one, two] = [findElement(was ?? ''), findElement(now ?? '')];
    if (one === undefined || two === undefined) continue;
    // "Water to sulfur" is a molecule and not an atom, and is a different question.
    if (molecule !== undefined && readSpecies(molecule) === null && findElement(molecule) === undefined) return null;
    return { was: one.symbol, now: two.symbol, molecule: molecule ?? null };
  }
  return null;
}
/** The one to change: of those of that kind, the one with the fewest bonds, and then the first. */
export function whichAtom(molecule: Molecule, symbol: string): number | null {
  const near = neighbours(molecule);
  const all = molecule.atoms.flatMap((one, i) => (one.symbol === symbol ? [i] : []));
  return all.sort((a, b) => (near[a]?.length ?? 0) - (near[b]?.length ?? 0))[0] ?? null;
}
export const colourOf = colourOfElement;
export const centreOfMolecule = centreOf;
