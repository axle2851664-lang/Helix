import { bySymbol } from '../elements.js';
import { Engine } from '../md/engine.js';
import { kindsOf, topologyOf, type Topology } from '../md/field.js';
import { neighbours, type Molecule } from '../molecule.js';

/**
 * A chain pulled by its two ends until it snaps.
 *
 * The bonds here are not springs. Each gives way as a real one does, by Morse's
 * curve: as stiff as the spring at first, and parted for good once as much has
 * been put into it as that kind of bond is known to take. What comes out is how
 * hard the chain itself can be pulled. **That is a ceiling**: in a real thread
 * most chains are crooked, short or slip past each other, and it breaks long
 * before they do.
 */
/** What it takes to part two atoms, in kcal/mol, from tables of bond energies (CRC Handbook; Luo). */
const PARTS: Readonly<Record<string, number>> = {
  'C3-C3': 87, 'C2-C3': 98, 'C3-CA': 102, 'C3-CO': 84, 'CA-CO': 98, 'CA-CA': 124, 'C2-C2': 116, 'C2=C2': 170, 'C1≡C1': 228, 'CO-CO': 72,
  'C3-N': 82, 'CO-N': 98, 'CA-N': 102, 'C3-O': 84, 'CO-O': 100, 'CA-O': 102, 'CO=O': 175, 'O-Si': 110, 'C3-Si': 89, 'C3-F': 116, 'C3-Cl': 83, 'C3-S': 73, 'S-S': 64, 'N-N': 60, 'O-O': 45,
};
const MARK = ['', '-', '=', '\u2261'];
export function partingOf(molecule: Molecule): Float64Array {
  const kinds = kindsOf(molecule);
  return Float64Array.from(molecule.bonds, ({ a, b, order }) => {
    const pair = [kinds[a] ?? '', kinds[b] ?? ''].map((one) => (one === 'NP' ? 'N' : one)).sort();
    // A bond to hydrogen has nothing pulling on it. It stays a spring.
    if (molecule.atoms[a]?.symbol === 'H' || molecule.atoms[b]?.symbol === 'H') return 0;
    return PARTS[pair.join(MARK[order])] ?? PARTS[pair.join('-')] ?? 80 * (order === 1 ? 1 : 1.9);
  });
}
/** The two that are the most bonds apart, which are its ends, and the way from the one to the other. */
export function endsOf(molecule: Molecule): { readonly a: number; readonly b: number; readonly way: readonly number[] } | null {
  const near = neighbours(molecule).map((mine, i) => (molecule.atoms[i]?.symbol === 'H' ? [] : mine.filter((j) => molecule.atoms[j]?.symbol !== 'H')));
  const walk = (from: number) => {
    const before = new Map<number, number>([[from, -1]]);
    const line = [from];
    for (let i = 0; i < line.length; i += 1) for (const next of near[line[i] as number] ?? []) if (!before.has(next)) { before.set(next, line[i] as number); line.push(next); }
    const last = line.at(-1) as number;
    const way: number[] = [];
    for (let at = last; at !== -1; at = before.get(at) as number) way.push(at);
    return { last, way };
  };
  const start = molecule.atoms.findIndex((atom) => atom.symbol !== 'H');
  if (start === -1) return null;
  const a = walk(start).last;
  const { last: b, way } = walk(a);
  return way.length < 6 ? null : { a, b, way };
}

/** Nanonewtons in a kcal/mol for an angstrom. */
export const NANO = 0.0694770;
const GRIP = 40;
const BOX_ROOM = 24;
/** Angstroms in a picosecond: out of its coil, and then slowly. */
const QUICK = 0.6;
const STRAIGHT = 0.15;

export interface PullFrame { readonly at: Float32Array<ArrayBuffer>; /** Angstroms between the ends. */ readonly apart: number; /** In nanonewtons. */ readonly force: number; readonly ps: number; /** The bond that has gone, or null. */ readonly gone: number | null }
export interface Pulled {
  /** Of `molecule.bonds`. */
  readonly bond: number;
  /** The hardest it was pulled, in nanonewtons, and as steady as that can be told. */
  readonly force: number;
  /** As long as it is once it is only just tight. */
  readonly length: number;
  /** How much longer than that when it went. */
  readonly stretch: number;
  /** How hard it is to stretch, in nanonewtons for the whole of its length again. */
  readonly stiff: number;
  readonly curve: ReadonlyArray<readonly [stretch: number, force: number]>;
}
/** Without the bond that went, and everything that hung on it. */
function without(of: Topology, i: number, j: number): Topology {
  const both = (ids: Int32Array, from: number, many: number) => { let n = 0; for (let k = from; k < from + many; k += 1) if (ids[k] === i || ids[k] === j) n += 1; return n === 2; };
  const keep = (ids: Int32Array, many: number) => Array.from({ length: ids.length / many }, (_, k) => k).filter((k) => !both(ids, k * many, many));
  const [b, a, t] = [keep(of.bonds.of, 2), keep(of.angles.of, 3), keep(of.turns.of, 4)];
  const ids = (all: Int32Array, kept: number[], many: number) => Int32Array.from(kept.flatMap((k) => [...all.slice(k * many, k * many + many)]));
  const pick = (all: Float64Array, kept: number[]) => Float64Array.from(kept, (k) => all[k] as number);
  return { ...of, bonds: { of: ids(of.bonds.of, b, 2), k: pick(of.bonds.k, b), at: pick(of.bonds.at, b), ...(of.bonds.part === undefined ? {} : { part: pick(of.bonds.part, b) }) }, angles: { of: ids(of.angles.of, a, 3), k: pick(of.angles.k, a), at: pick(of.angles.at, a) }, turns: { of: ids(of.turns.of, t, 4), v: pick(of.turns.v, t), n: Int32Array.from(t, (k) => of.turns.n[k] as number), sign: pick(of.turns.sign, t) } };
}

export interface PullOptions { readonly kelvin?: number; readonly seed?: number; /** Angstroms in a picosecond, while it is tight. */ readonly speed?: number }
export function* pulling(molecule: Molecule, { kelvin = 298, seed = 7, speed = 0.03 }: PullOptions = {}): Generator<PullFrame, Pulled> {
  const ends = endsOf(molecule);
  if (ends === null) throw new Error('There is no chain in it to take hold of.');
  const plain = topologyOf(molecule);
  // What is held stands for the rest of the chain. It is not where a real one ends, so it cannot go there.
  const part = partingOf(molecule).map((one, i) => { const { a, b } = molecule.bonds[i]!; return [ends.a, ends.b].some((end) => end === a || end === b) ? 0 : one; });
  const topology: Topology = { ...plain, bonds: { ...plain.bonds, part } };
  const at = Float64Array.from(molecule.atoms.flatMap((atom) => [atom.x, atom.y, atom.z]));
  const wide = ends.way.length * 1.75 + BOX_ROOM;
  const begin = (of: Topology, from: Float64Array) => new Engine(of, from, { box: wide, kelvin, seed, step: 1, rub: 0.005 });
  let engine = begin(topology, at);
  const gap = () => Math.hypot(...[0, 1, 2].map((k) => (engine.at[ends.a * 3 + k] as number) - (engine.at[ends.b * 3 + k] as number)));
  const grip = { a: ends.a, b: ends.b, apart: gap(), k: GRIP };
  engine.grip = grip;
  engine.settle(60);
  engine.warm();
  let gone: number | null = null;
  let ps = 0;
  const frame = (force: number): PullFrame => ({ at: Float32Array.from(engine.at), apart: gap(), force, ps, gone });
  const broken = () => { for (let b = 0; b < molecule.bonds.length; b += 1) { if ((topology.bonds.part?.[b] ?? 0) === 0) continue; const { a, b: z } = molecule.bonds[b]!; const r = Math.hypot(...[0, 1, 2].map((k) => (engine.at[a * 3 + k] as number) - (engine.at[z * 3 + k] as number))); if (r > (topology.bonds.at[b] as number) + 1.1) return b; } return null; };

  /* ---- a fifth of a picosecond at a time, and how hard it pulled over that ---- */
  const STEPS = 200;
  const seen: Array<readonly [apart: number, force: number]> = [];
  for (let turn = 0; turn < 60_000; turn += 1) {
    let sum = 0;
    const recent = seen.slice(-8).reduce((all, [, one]) => all + one, 0) / Math.max(1, Math.min(8, seen.length));
    const by = recent < 0.12 ? QUICK : recent < 0.45 ? STRAIGHT : speed;
    for (let s = 0; s < STEPS; s += 10) { grip.apart += (by * 10) / 1_000; engine.run(10); sum += engine.tension; }
    ps += STEPS / 1_000;
    const force = (sum / (STEPS / 10)) * NANO;
    seen.push([gap(), force]);
    gone = broken();
    if (gone !== null) break;
    if (turn % 4 === 0) yield frame(force);
  }
  if (gone === null) throw new Error('It was pulled as far as I would go, and nothing in it had broken.');

  /* ---- and then it springs back ---- */
  const { a, b } = molecule.bonds[gone]!;
  const speedNow = Float64Array.from(engine.speed);
  engine = begin(without(topology, a, b), Float64Array.from(engine.at));
  engine.speed.set(speedNow);
  for (let i = 0; i < 30; i += 1) { engine.run(50); ps += 0.05; yield frame(0); }

  return { bond: gone, ...readOff(seen) };
}
function readOff(seen: ReadonlyArray<readonly [number, number]>): Omit<Pulled, 'bond'> {
  // It shakes, so each is taken with those beside it.
  const WIDE = 6;
  const even = seen.map((_, i) => { const mine = seen.slice(Math.max(0, i - WIDE), i + WIDE + 1); return [mine.reduce((s, [x]) => s + x, 0) / mine.length, mine.reduce((s, [, y]) => s + y, 0) / mine.length] as const; });
  const force = Math.max(...even.map(([, y]) => y));
  const top = even.findIndex(([, y]) => y === force);
  // Where it is straight, by the line through what it did between a tenth and four tenths of the way.
  const firm = even.slice(0, top + 1).filter(([, y]) => y > force * 0.12 && y < force * 0.45);
  const mean = (k: 0 | 1) => firm.reduce((s, one) => s + one[k], 0) / firm.length;
  const [mx, my] = [mean(0), mean(1)];
  const slope = firm.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / firm.reduce((s, [x]) => s + (x - mx) ** 2, 0);
  const length = mx - my / slope;
  return { force, length, stiff: slope * length, stretch: (even[top]?.[0] ?? length) / length - 1, curve: even.slice(0, top + 1).filter(([x]) => x > length * 0.97).filter((_, i, all) => i % Math.max(1, Math.floor(all.length / 60)) === 0).map(([x, y]) => [x / length - 1, y] as const) };
}

/** kcal/mol: how high the bump is that is left when a bond is pulled with this share of all that it can take (Morse, tilted). */
const bump = (share: number): number => { const s = Math.sqrt(1 - share); return s + (share / 2) * Math.log((1 - s) / (1 + s)); };
/**
 * The pull is over in a billionth of a second, and a thread is pulled for seconds
 * or years. Heat has longer then to do the last of it, so it breaks sooner. By
 * how much, for a bond of that strength (Eyring and Zhurkov).
 */
export function slower(parting: number, seconds: number, kelvin = 298, pulled = 1e-10): number {
  const RT = 0.0019872041 * kelvin;
  const share = (time: number) => { const want = (RT * Math.log(Math.max(2, 1e13 * time))) / parting; if (want >= 1) return 0; let [low, high] = [1e-9, 1 - 1e-9]; for (let i = 0; i < 60; i += 1) { const m = (low + high) / 2; if (bump(m) > want) low = m; else high = m; } return low; };
  return share(seconds) / share(pulled);
}
/** Square angstroms that one chain takes up in the solid, from how heavy it is for its length. */
export function roomOf(molecule: Molecule, length: number, density: number): number {
  const mass = molecule.atoms.reduce((sum, atom) => sum + (bySymbol(atom.symbol)?.mass ?? 0), 0);
  // The ends are held at the middle of an atom, and the chain goes on for about half a bond beyond each.
  return mass / (density * 0.60221 * (length + 1.3));
}
export interface Ceiling { /** Billions of pascals. */ readonly strength: number; readonly stiffness: number; readonly stretch: number }
/** What a thread would stand if every chain in it lay straight, went from end to end, and was pulled for a second. */
export function ceilingOf(molecule: Molecule, one: Pulled, density: number): Ceiling {
  const room = roomOf(molecule, one.length, density);
  const held = slower(partingOf(molecule)[one.bond] ?? 85, 1);
  // A nanonewton on a square angstrom is a hundred billion pascals.
  return { strength: (one.force / room) * 100 * held, stiffness: (one.stiff / room) * 100, stretch: one.stretch * held };
}
