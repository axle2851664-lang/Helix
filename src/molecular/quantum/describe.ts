import { bySymbol } from '../elements.js';
import type { Molecule } from '../molecule.js';
import { basisOf, hasBasis } from './basis.js';
import { oneElectron } from './integrals.js';
import type { Solved } from './scf.js';

export const EV = 27.211386;
/** More orbitals than this would take minutes, and more memory than is polite. */
export const MOST = 110;
/** Why it cannot be done, or null. Said before anything is begun. */
export function cannotSolve(molecule: Molecule): string | null {
  const name = molecule.name.toLowerCase();
  if (molecule.flat === true) return 'There is only a flat drawing of this one, and where its electrons are depends on its real shape.';
  if (molecule.lattice !== undefined) return 'This is a piece of a crystal. Its electrons are shared through all of it, and this works on one molecule by itself.';
  if (molecule.protein === true) return 'A protein is far too large for this.';
  const odd = molecule.atoms.find((one) => !hasBasis(one.symbol));
  if (odd !== undefined) return `This goes as far as argon, and ${name} has ${bySymbol(odd.symbol)?.name.toLowerCase() ?? odd.symbol} in it.`;
  if (molecule.atoms.length > MOST) return `${molecule.atoms.length} atoms are too many. It would take far longer than you would want to wait.`;
  const basis = basisOf(molecule);
  if (basis.size > MOST) return `It is too large: ${molecule.atoms.length} atoms with ${basis.electrons} electrons. About the size of caffeine or aspirin is as far as this goes.`;
  if (basis.electrons % 2 !== 0) return `${molecule.name} has an electron with no partner, and this only does molecules whose electrons are all in pairs.`;
  if (molecule.atoms.length === 2 && molecule.atoms.every((one) => one.symbol === 'O')) return 'Oxygen has two electrons that sit unpaired, which is why it is magnetic. This only does paired ones, and would get it wrong.';
  return null;
}
export interface Level {
  /** In electronvolts. */
  readonly energy: number;
  readonly filled: boolean;
  /** Where most of it is, in words. */
  readonly where: string;
}
export interface Answer {
  readonly levels: readonly Level[];
  readonly filled: number;
  readonly charges: readonly number[];
  /** Debye, all of it together. */
  readonly dipole: number;
  /** Hartrees. */
  readonly energy: number;
  readonly electrons: number;
  readonly orbitals: number;
  /** How far the push and pull go on the surface, and where the colours end. Atomic units. */
  readonly range: readonly [number, number];
  readonly most: number;
  /** The atoms by the most negative place and the most positive. */
  readonly by: readonly [number, number];
  readonly seconds: number;
}
/** Straight up from a flat molecule, or null when it is not flat, or is a straight line. */
function facing({ atoms }: Pick<Molecule, 'atoms'>): readonly [number, number, number] | null {
  const heavy = atoms.filter((one) => one.symbol !== 'H');
  const all = heavy.length > 2 ? heavy : atoms;
  const [first] = all;
  if (first === undefined) return null;
  let best: [number, number, number] = [0, 0, 0];
  for (const a of all) for (const b of all) {
    const [p, q] = [[a.x - first.x, a.y - first.y, a.z - first.z], [b.x - first.x, b.y - first.y, b.z - first.z]] as const;
    const c: [number, number, number] = [p[1]! * q[2]! - p[2]! * q[1]!, p[2]! * q[0]! - p[0]! * q[2]!, p[0]! * q[1]! - p[1]! * q[0]!];
    if (Math.hypot(...c) > Math.hypot(...best)) best = c;
  }
  const size = Math.hypot(...best);
  if (size < 0.5) return null;
  const up = best.map((one) => one / size) as [number, number, number];
  return all.every((one) => Math.abs((one.x - first.x) * up[0] + (one.y - first.y) * up[1] + (one.z - first.z) * up[2]) < 0.12) ? up : null;
}
/** Whose orbital each is, by Mulliken's shares. */
export function levelsOf(molecule: Pick<Molecule, 'atoms'>, solved: Solved): Level[] {
  const basis = basisOf(molecule);
  const n = basis.size;
  const s = oneElectron(basis).overlap;
  const up = facing(molecule);
  return [...solved.levels].map((energy, o) => {
    // Made only of what stands straight up from a flat molecule: chemists call it a pi orbital.
    let [lying, standing] = [0, 0];
    if (up !== null) for (const shell of basis.shells) { const c = Array.from({ length: shell.width }, (_, i) => solved.orbitals[(shell.from + i) * n + o]!); const all = c.reduce((sum, v) => sum + v * v, 0); const v = shell.width === 4 ? (c[1]! * up[0] + c[2]! * up[1] + c[3]! * up[2]) ** 2 : 0; standing += v; lying += all - v; }
    const pi = standing > 50 * lying ? ', above and below its flat side' : '';
    const share = molecule.atoms.map(() => 0);
    for (const shell of basis.shells) for (let i = shell.from; i < shell.from + shell.width; i += 1) {
      let sum = 0;
      for (let j = 0; j < n; j += 1) sum += s[i * n + j]! * solved.orbitals[j * n + o]!;
      share[shell.atom] = share[shell.atom]! + solved.orbitals[i * n + o]! * sum;
    }
    const byElement = new Map<string, number>();
    molecule.atoms.forEach((atom, i) => byElement.set(atom.symbol, (byElement.get(atom.symbol) ?? 0) + share[i]!));
    const name = (symbol: string) => bySymbol(symbol)?.name.toLowerCase() ?? symbol;
    const top = share.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0]);
    const [best, next] = [top[0]!, top[1]];
    const alone = (i: number) => molecule.atoms.filter((one) => one.symbol === molecule.atoms[i]!.symbol).length === 1;
    const [element, most] = [...byElement].sort((a, b) => b[1] - a[1])[0]!;
    const where = best[0] > 0.72 ? `on ${alone(best[1]) ? 'the' : 'one'} ${name(molecule.atoms[best[1]]!.symbol)}`
      : next !== undefined && best[0] + next[0] > 0.78 ? `between ${molecule.atoms[best[1]]!.symbol} and ${molecule.atoms[next[1]]!.symbol}`
        : most > 0.72 ? `over the ${name(element)}${/n$|r$|e$|s$|m$/.test(name(element)) ? ' atoms' : ''}` : 'over the whole molecule';
    return { energy: energy * EV, filled: o < solved.filled, where: `${where}${pi}` };
  });
}
/** What it shows, in a few sentences, from its own numbers. */
export function sayElectrons(molecule: Molecule, it: Answer): string[] {
  const name = (symbol: string) => bySymbol(symbol)?.name.toLowerCase() ?? symbol;
  const all = molecule.atoms;
  const one = (symbol: string) => {
    if (all.filter((other) => other.symbol === symbol).length === 1) return `the ${name(symbol)}`;
    return symbol === 'H' ? 'its hydrogens' : `one of its ${name(symbol)}s`;
  };
  const [low, high] = [all[it.by[0]]!, all[it.by[1]]!];
  const even = it.range[1] - it.range[0] < 0.035;
  const net = molecule.atoms.reduce((sum, one) => sum + one.charge, 0);
  const out: string[] = [];
  if (even) out.push('The electrons are spread evenly, with no part of it much richer in them than another.');
  else out.push(`The electrons are richest round ${one(low.symbol)} and thinnest round ${one(high.symbol)}.`);
  if (net === 0) out.push(it.dipole < 0.15 ? `${even ? 'It has' : 'It is balanced all round, so it has'} no positive end or negative end as a whole.` : `So it has a negative side and a positive side, with a dipole of ${it.dipole.toFixed(1)} debye.`);
  const [top, next] = [it.levels[it.filled - 1], it.levels[it.filled]];
  if (top !== undefined) out.push(`The electrons that are easiest to take, in its highest filled orbital, are ${top.where}.${next === undefined ? '' : ` A new electron would go ${next.where}.`}`);
  return out;
}
