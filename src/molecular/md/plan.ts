import { profileKept } from '../outdoors/stuffs.js';
import { boilsAt } from './ways.js';
import { concern } from '../safety.js';
import { countAtoms, hill, type Molecule, type Source } from '../molecule.js';
import { LEAST } from './Core.js';
import { across, fill, kept, massOfAll, type How, type World } from './world.js';

/** Something that can be put in the box: its shape, what state it is in, and how sure that is. */
export type State = 's' | 'l' | 'g';
export interface Substance {
  readonly name: string;
  /** One unit of it, with each separate thing by itself: the ions of a salt, or one molecule. */
  readonly pieces: readonly Molecule[];
  readonly state: State;
  /** Grams in a cubic centimetre, when a liquid. */
  readonly density: number | null;
  /** What was taken for granted about it, to be said. */
  readonly notes: readonly string[];
  readonly source: Source;
  /** What all of it does in water, where that is known and a piece cannot show it. */
  readonly wet?: string;
}
export interface Plan {
  readonly guest: Substance;
  readonly medium: Substance;
  readonly world: World;
  readonly copies: { readonly guest: number; readonly medium: number };
  readonly notes: readonly string[];
  /** How warm, how hard pressed, and how long it is watched. */
  readonly how: How;
}
/** In the middle of a sentence. PTFE and PVC are letters and stay large. */
export const midway = (name: string): string => (/^[A-Z]{2,}\b/.test(name) ? name : name.toLowerCase());
export class CannotSimulate extends Error {}

const LIQUIDS: Readonly<Record<string, number>> = { water: 0.997, ethanol: 0.789, methanol: 0.792, octane: 0.703, benzene: 0.877, 'acetic acid': 1.049, 'hydrogen peroxide': 1.45, glycerol: 1.261, acetone: 0.784, toluene: 0.867, 'lactic acid': 1.206, nicotine: 1.01, 'vegetable oil': 0.915, silicone: 0.97, bromine: 3.1 };
const GASES = /^(?:hydrogen|oxygen|nitrogen|helium|neon|argon|krypton|xenon|fluorine|chlorine|methane|ethane|propane|butane|ethene|ethylene|ethyne|acetylene|ammonia|carbon dioxide|carbon monoxide|sulfur dioxide|nitric oxide|nitrogen dioxide)$/;
/** What it is at room temperature. By name where that is known, and otherwise by how large it is, which is said. */
export function stateOf(name: string, pieces: readonly Molecule[], told: State | null): { state: State; density: number | null; guessed: boolean } {
  const words = name.toLowerCase();
  const density = LIQUIDS[words] ?? null;
  if (density !== null) return { state: 'l', density, guessed: false };
  if (GASES.test(words)) return { state: 'g', density: null, guessed: false };
  if (told !== null) return { state: told, density: null, guessed: false };
  const charged = pieces.some((one) => one.atoms.some((atom) => atom.charge !== 0));
  return { state: charged || massOfAll(pieces) > 130 ? 's' : 'l', density: null, guessed: true };
}
/** A drawing with several things in it, such as a salt, as those things. */
export function parted(molecule: Molecule): Molecule[] {
  const group = molecule.atoms.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i] as number)));
  for (const { a, b } of molecule.bonds) group[root(a)] = root(b);
  const roots = [...new Set(group.map((_, i) => root(i)))];
  if (roots.length === 1) return [molecule];
  return roots.map((r) => {
    const mine = molecule.atoms.flatMap((_, i) => (root(i) === r ? [i] : []));
    const place = new Map(mine.map((i, k) => [i, k]));
    return { ...molecule, atoms: mine.map((i) => molecule.atoms[i]!), bonds: molecule.bonds.flatMap((bond) => (place.has(bond.a) ? [{ ...bond, a: place.get(bond.a)!, b: place.get(bond.b)! }] : [])) };
  });
}

const PER_ANGSTROM = 0.60221;
const MOST_ATOMS = 2_100;
const atomsIn = (one: Substance) => one.pieces.reduce((sum, each) => sum + each.atoms.length, 0);
const STRONG = /^(?:HCl|HBr|HI|HNO3|H2SO4)$/;
const formula = (one: Substance) => hill(countAtoms(one.pieces.flatMap((each) => each.atoms.map((atom) => atom.symbol))));

/** Who goes into what, how many of each, and how big a box. */
export function planFor(put: Substance, into: Substance, given: Partial<How> = {}, seed = 7): Plan {
  const how = kept(given);
  for (const one of [put, into]) {
    const what = concern(one.name, formula(one));
    if (what !== null) throw new CannotSimulate(`${one.name} is ${what}, so I will not simulate mixing it. I can tell you what it is and how people are kept safe from it.`);
    if (STRONG.test(formula(one).replace(/^ClH$/, 'HCl').replace(/^BrH$/, 'HBr').replace(/^HNO3$/, 'HNO3').replace(/^H2O4S$/, 'H2SO4'))) throw new CannotSimulate(`${one.name} works by giving its hydrogen away, which breaks a bond, and this kind of simulation cannot break bonds. Ask me what happens when it reacts instead.`);
  }
  const notes: string[] = [];
  const warmth = (one: Substance) => {
    const it = profileKept(one.name);
    if (one.state !== 'l' || it === null || typeof it === 'string' || it.kind !== 'liquid') return;
    const boils = it.boils === null ? Infinity : boilsAt(it.boils, how.atm);
    if (how.celsius > boils + 3) notes.push(`At ${Math.round(how.celsius)} \u00b0C and this pressure ${one.name.toLowerCase()} would boil, which takes longer to begin than anything here is watched for. What is seen is the liquid, hotter than it would stay.`);
    else if (it.melts !== null && how.celsius < it.melts - 3) notes.push(`At ${Math.round(how.celsius)} \u00b0C ${one.name.toLowerCase()} would freeze, which takes far longer than anything here is watched for. What is seen is the liquid, colder than it would stay.`);
  };
  warmth(into.state === 'l' ? into : put);
  // A solid is not something to be put into. Whatever flows goes round the other.
  const [guest, medium] = into.state === 's' && put.state !== 's' ? [into, put] : put.state === 'l' && into.state === 'g' ? [put, into] : [put, into];
  const guestAtoms = atomsIn(guest);
  const wide = across(guest.pieces);
  const salt = guest.pieces.length > 1;
  if (guestAtoms > 260 || atomsIn(medium) > 260) throw new CannotSimulate(`${guestAtoms > 260 ? guest.name : medium.name} is too large a molecule for this.`);

  if (medium.state === 'l') {
    const density = medium.density ?? 1;
    if (medium.density === null) notes.push(`I do not have the density of ${medium.name.toLowerCase()}, so I took it as water\u2019s.`);
    // Pressed hard it takes up less room, and it has to be let.
    const size = Math.min(29, Math.max((LEAST + 0.3) * (1 + Math.min(0.12, how.atm / 60_000)), wide + 2.5));
    const most = (usual: number) => (how.much === 'one' ? 1 : how.much === 'some' ? usual : Math.max(usual + 1, Math.min(Math.round(usual * 2.5), Math.floor(420 / guestAtoms))));
    const copies = most(salt ? Math.max(2, Math.min(9, Math.floor(60 / guestAtoms))) : guest.state === 'g' ? 6 : guestAtoms <= 20 ? 10 : Math.max(1, Math.min(4, Math.floor(110 / guestAtoms))));
    const room = size ** 3 - (massOfAll(guest.pieces) * copies) / PER_ANGSTROM / 1.3;
    const many = Math.floor((density * room * PER_ANGSTROM) / massOfAll(medium.pieces));
    const fits = Math.max(4, Math.min(many, Math.floor(((atomsIn(medium) > 40 ? 1_500 : MOST_ATOMS) - guestAtoms * copies) / atomsIn(medium))));
    // As dense as it is, whatever came of rounding.
    const final = Math.max(LEAST, Math.cbrt((fits * massOfAll(medium.pieces)) / density / PER_ANGSTROM + size ** 3 - room));
    return { guest, medium, how, copies: { guest: copies, medium: fits }, notes, world: fill({ pieces: guest.pieces, copies }, { pieces: medium.pieces, copies: fits }, final, seed) };
  }
  if (medium.state === 'g') {
    const size = Math.min(38, Math.max(30, wide + 9));
    const copies = guest.state === 'g' ? 35 : salt ? 9 : Math.max(1, Math.min(4, Math.floor(110 / guestAtoms)));
    const many = guest.state === 'g' ? 35 : Math.round((70 * size ** 3) / 30 ** 3);
    const bars = Math.round((((many * 1e30) / size ** 3) * 4.114e-21) / 1e5);
    notes.push(`At ordinary pressure a box this small would hold about one molecule of gas, so it is squeezed to roughly ${Math.round(bars / 10) * 10} times that, to have something to watch.`);
    return { guest, medium, how, copies: { guest: copies, medium: many }, notes, world: fill({ pieces: guest.pieces, copies }, { pieces: medium.pieces, copies: many }, size, seed) };
  }
  notes.push('Both are solids. Real grains only touch at their surfaces, so this lets a few molecules of each meet, with nothing else there.');
  const [a, b] = [guest, medium].map((one) => Math.max(1, Math.min(one.pieces.length > 1 ? 6 : 4, Math.floor(130 / atomsIn(one)))));
  return { guest, medium, how, copies: { guest: a ?? 1, medium: b ?? 1 }, notes, world: fill({ pieces: guest.pieces, copies: a ?? 1 }, { pieces: medium.pieces, copies: b ?? 1 }, Math.max(26, Math.min(40, across(medium.pieces) + wide + 4)), seed) };
}
