import type { Atom, Bond, Molecule } from '../molecule.js';
import { bySymbol } from '../elements.js';
import { Core, LEAST } from './Core.js';
import { dice } from './engine.js';
import { joined, topologyOf, type Topology } from './field.js';

/** What goes in the box: something, and what it is put into. */
export interface Lot { readonly pieces: readonly Molecule[]; readonly copies: number }
export interface World {
  readonly topology: Topology;
  readonly at: Float64Array;
  /** The box to begin in, and the one to end in. A liquid is let in loosely and then closed up. */
  readonly box: number;
  readonly final: number;
  /** Each separate thing, from one atom to another. */
  readonly groups: ReadonlyArray<readonly [number, number]>;
  /** How many of those, from the front, are the thing that was put in. */
  readonly guests: number;
  readonly bonds: readonly Bond[];
  /** To be drawn by. Where they are is in `at`. */
  readonly atoms: readonly Atom[];
}
const span = (one: Molecule) => {
  const mean = (k: 'x' | 'y' | 'z') => one.atoms.reduce((sum, atom) => sum + atom[k], 0) / one.atoms.length;
  const [x, y, z] = [mean('x'), mean('y'), mean('z')];
  return { x, y, z, reach: Math.max(...one.atoms.map((atom) => Math.hypot(atom.x - x, atom.y - y, atom.z - z))) };
};
export const across = (pieces: readonly Molecule[]): number => Math.max(...pieces.map((one) => 2 * span(one).reach)) + 3;
export const massOfAll = (pieces: readonly Molecule[]): number => pieces.reduce((sum, one) => sum + one.atoms.reduce((all, atom) => all + (bySymbol(atom.symbol)?.mass ?? 0), 0), 0);

type Turn = readonly number[];
function turned(random: () => number): Turn {
  const [u, v, w] = [random(), random() * 2 * Math.PI, random() * 2 * Math.PI];
  const [a, b, c, d] = [Math.sqrt(1 - u) * Math.sin(v), Math.sqrt(1 - u) * Math.cos(v), Math.sqrt(u) * Math.sin(w), Math.sqrt(u) * Math.cos(w)];
  return [1 - 2 * (b * b + c * c), 2 * (a * b - c * d), 2 * (a * c + b * d), 2 * (a * b + c * d), 1 - 2 * (a * a + c * c), 2 * (b * c - a * d), 2 * (a * c - b * d), 2 * (b * c + a * d), 1 - 2 * (a * a + b * b)];
}

/**
 * The guest in the middle and the other all round it, none of them overlapping.
 * `size` is how wide the box is to end up.
 */
export function fill(guest: Lot, medium: Lot, size: number, seed = 7): World {
  const random = dice(seed);
  const kinds = new Map<Molecule, Topology>();
  const top = (one: Molecule) => { const had = kinds.get(one); if (had !== undefined) return had; const made = topologyOf(one); kinds.set(one, made); return made; };
  const topologies: Topology[] = [];
  const at: number[] = [];
  const groups: Array<readonly [number, number]> = [];
  const bonds: Bond[] = [];
  const atoms: Atom[] = [];
  const put = (one: Molecule, where: readonly number[], turn: Turn | null) => {
    const { x, y, z } = span(one);
    const from = at.length / 3;
    for (const atom of one.atoms) {
      const v = [atom.x - x, atom.y - y, atom.z - z];
      for (let k = 0; k < 3; k += 1) at.push((where[k] as number) + (turn === null ? (v[k] as number) : (turn[k * 3] as number) * (v[0] as number) + (turn[k * 3 + 1] as number) * (v[1] as number) + (turn[k * 3 + 2] as number) * (v[2] as number)));
    }
    atoms.push(...one.atoms);
    topologies.push(top(one));
    bonds.push(...one.bonds.map((bond) => ({ ...bond, a: bond.a + from, b: bond.b + from })));
    groups.push([from, at.length / 3]);
  };

  /* ---- the guest: a salt as a lump of its crystal, others with room between ---- */
  const ions = guest.pieces.length > 1;
  const units = Array.from({ length: guest.copies }, () => guest.pieces).flat();
  const wide = ions ? Math.max(2.6, ...guest.pieces.map((one) => (one.atoms.length === 1 ? 2.75 : span(one).reach * 2 + 2.6))) : across(guest.pieces) + 0.6;
  const side = Math.ceil(Math.cbrt(units.length));
  // Turn about, so that every ion has the other sort beside it.
  const sorts = guest.pieces.reduce<Molecule[][]>((all, one) => { const same = all.find((each) => each[0] === one); if (same === undefined) all.push([one]); else same.push(one); return all; }, []);
  const left = sorts.map((each) => Array.from({ length: guest.copies * each.length }, () => each[0] as Molecule));
  let filled = 0;
  for (let i = 0; i < side && filled < units.length; i += 1) for (let j = 0; j < side && filled < units.length; j += 1) for (let k = 0; k < side && filled < units.length; k += 1) {
    const want = left[(i + j + k) % left.length] as Molecule[];
    const one = (want.length > 0 ? want : (left.find((each) => each.length > 0) as Molecule[])).pop() as Molecule;
    put(one, [i, j, k].map((v) => (v - (side - 1) / 2) * wide), units.length === 1 || one.atoms.length === 1 ? null : turned(random));
    filled += 1;
  }
  const guests = groups.length;
  const taken = at.length;

  /* ---- and what it is in ---- */
  const only = medium.pieces[0] as Molecule;
  const each = across([only]) - (only.atoms.length < 4 ? 1.4 : 0.4);
  const needs = medium.copies * medium.pieces.length;
  const guestReach = Math.max(0, ...at.map(Math.abs));
  let box = Math.max(size, guestReach * 2 + 4);
  let spots: number[][] = [];
  const clear = (where: number[]) => {
    const least = (each / 2 + 0.6) ** 2;
    for (let i = 0; i < taken; i += 3) { let d = 0; for (let k = 0; k < 3; k += 1) { let v = (at[i + k] as number) - (where[k] as number); v -= box * Math.round(v / box); d += v * v; } if (d < Math.max(least, 8)) return false; }
    return true;
  };
  for (let tries = 0; tries < 60; tries += 1) {
    const many = Math.max(1, Math.floor(box / each));
    // A gas has room to spare, and is not to stand in rows.
    const step = box / many;
    spots = [];
    for (let i = 0; i < many; i += 1) for (let j = 0; j < many; j += 1) for (let k = 0; k < many; k += 1) { const where = [i, j, k].map((v) => (v + 0.5) * step - box / 2); if (clear(where)) spots.push(where); }
    if (spots.length >= needs) break;
    box *= 1.04;
  }
  for (let i = spots.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [spots[i], spots[j]] = [spots[j] as number[], spots[i] as number[]]; }
  for (let i = 0; i < Math.min(needs, spots.length); i += 1) put(medium.pieces[i % medium.pieces.length] as Molecule, spots[i] as number[], turned(random));
  return { topology: joined(topologies), at: Float64Array.from(at), box, final: size, groups, guests, bonds, atoms };
}

/** How a box is kept, and for how long it is watched. */
export interface How {
  readonly celsius: number;
  /** Ordinary air is 1. Under ten metres of water it is 2. */
  readonly atm: number;
  /** Of computing, and not of what is computed. */
  readonly seconds: number;
  /** How many others like it are run beside it, each begun differently. */
  readonly beside: number;
  /** How much of what is put in. */
  readonly much: 'one' | 'some' | 'lots';
  /** Volts on each nanometre, from one side to the other. */
  readonly field: number;
}
export const USUAL: How = { celsius: 25, atm: 1, seconds: 55, beside: 2, much: 'some', field: 0 };
export const LIMITS = { celsius: [-100, 400], atm: [1, 20_000], seconds: [10, 170], beside: [0, 3], field: [0, 2] } as const;
export const kept = (given: Partial<How> = {}): How => {
  const held = (key: keyof typeof LIMITS) => { const [least, most] = LIMITS[key]; const it = given[key] ?? USUAL[key]; return Number.isFinite(it) ? Math.min(most, Math.max(least, it)) : USUAL[key]; };
  return { celsius: held('celsius'), atm: held('atm'), seconds: held('seconds'), beside: Math.round(held('beside')), much: given.much ?? 'some', field: held('field') };
};

/** Parted where they overlap, warmed, and closed up to the size it should be. `tick` is told how far on it is, 0 to 1. */
export function* prepared(world: World, options: { kelvin?: number; seed?: number; /** It may find its own size, at this pressure. */ atm?: number; field?: number } = {}): Generator<number, Core> {
  const final = Math.max(LEAST, world.final);
  const it = new Core(world.topology, world.at, { box: Math.max(LEAST, world.box), groups: world.groups, ...options });
  for (let i = 0; i < 6; i += 1) { it.settle(25); yield 0.04 * (i + 1); }
  it.warm();
  for (let i = 0; i < 4; i += 1) { it.run(20, 0.05); yield 0.24 + 0.03 * i; }
  const from = it.box;
  const many = Math.ceil(Math.max(0, from / final - 1) / 0.01);
  for (let i = 1; i <= many; i += 1) { it.resize(from * (final / from) ** (i / many)); it.settle(4); it.run(12, 0.05); yield 0.36 + (0.34 * i) / many; }
  it.settle(10);
  it.warm();
  for (let i = 0; i < 8; i += 1) { it.run(30, 0.01); yield 0.7 + 0.02 * i; }
  if (options.atm !== undefined) for (let i = 0; i < 60; i += 1) { it.run(10, 0.005); it.breathe(options.atm); if (i % 5 === 4) yield 0.86 + 0.0023 * i; }
  it.time = 0;
  return it;
}
export function ready(world: World, options: { kelvin?: number; seed?: number; atm?: number } = {}): Core {
  const steps = prepared(world, options);
  for (;;) { const next = steps.next(); if (next.done === true) return next.value; }
}
