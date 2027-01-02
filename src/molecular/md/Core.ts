import { CODE } from './core/made.js';
import type { Topology } from './field.js';

/** How far atoms feel each other, and how much further they are kept an eye on. Angstroms. */
export const REACH = 9;
const SKIN = 1.4;
/** How soon a charge's pull is let fade, for each angstrom. */
const DAMP = 0.15;
/** No box is smaller than this, or a thing would meet itself coming round the other side. */
export const LEAST = 2 * (REACH + SKIN) + 0.05;
/** Femtoseconds in a step. Nothing that shakes faster than this can follow is left free to. */
export const STEP = 2.5;
const KB = 0.0019872041;

interface Made {
  readonly memory: WebAssembly.Memory;
  room(bytes: number): number; make(f: number, fl: number, i: number, il: number): void;
  places(): number; speeds(): number; pushes(): number; again(): number; energy(): number; moving(): number; free(): number; width(): number;
  warm(kelvin: number): void; run(steps: number, dt: number, kelvin: number, rub: number): number; settle(steps: number): void; resize(to: number): void;
  breathe(kelvin: number, atm: number): void; field(kcal: number): void; charge_across(edge: number): number; cling_across(edge: number): number;
}
let compiled: WebAssembly.Module | null = null;
const module_ = (): WebAssembly.Module => {
  if (compiled !== null) return compiled;
  const text = atob(CODE);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
  return (compiled = new WebAssembly.Module(bytes));
};

export interface CoreOptions { readonly box: number; readonly kelvin?: number; readonly seed?: number; readonly groups: ReadonlyArray<readonly [number, number]>; /** Volts for each nanometre, along z. */ readonly field?: number }
/** A box of atoms in the compiled core. See core/src/lib.rs for how they are moved. */
export class Core {
  readonly n: number;
  kelvinWanted: number;
  /** Femtoseconds since it began. */
  time = 0;
  readonly #it: Made;
  constructor(of: Topology, at: ArrayLike<number>, { box, kelvin = 298.15, seed = 7, groups, field = 0 }: CoreOptions) {
    this.n = of.symbols.length;
    this.kelvinWanted = kelvin;
    if (box < LEAST) throw new Error('The box is too small for how far they reach.');
    this.#it = new WebAssembly.Instance(module_()).exports as unknown as Made;
    const { floats, ints } = written(of, at, groups, box, seed);
    const [f, i] = [this.#it.room(floats.length * 8), this.#it.room(ints.length * 4)];
    new Float64Array(this.#it.memory.buffer, f, floats.length).set(floats);
    new Int32Array(this.#it.memory.buffer, i, ints.length).set(ints);
    this.#it.make(f, floats.length, i, ints.length);
    // An electron through a volt is 23.06 kcal/mol, and a nanometre is ten angstroms.
    if (field !== 0) this.#it.field((field * 23.0605) / 10);
  }
  // Asked for each time, since what they are in may have had to be made larger.
  get at(): Float64Array { return new Float64Array(this.#it.memory.buffer, this.#it.places(), this.n * 3); }
  get speed(): Float64Array { return new Float64Array(this.#it.memory.buffer, this.#it.speeds(), this.n * 3); }
  pushOn(i: number): readonly [number, number, number] { const all = new Float64Array(this.#it.memory.buffer, this.#it.pushes(), this.n * 3); return [all[i * 3] as number, all[i * 3 + 1] as number, all[i * 3 + 2] as number]; }
  get box(): number { return this.#it.width(); }
  get energy(): number { return this.#it.energy(); }
  get moving(): number { return this.#it.moving(); }
  get kelvin(): number { return (2 * this.moving) / (this.#it.free() * KB); }
  again(): number { return this.#it.again(); }
  warm(kelvin = this.kelvinWanted): void { this.#it.warm(kelvin); }
  settle(steps: number): void { this.#it.settle(steps); }
  resize(box: number): void { this.#it.resize(box); }
  /** `rub` is for settling in. Without it they wander as freely as they would, and below nought no heat goes in or out. */
  run(steps: number, rub = 0): void {
    if (this.#it.run(steps, STEP, this.kelvinWanted, rub) !== 0) throw new Error('It came apart: the numbers ran away.');
    this.time += steps * STEP;
  }
  /** One try at a larger or smaller box. */
  breathe(atm: number): void { this.#it.breathe(this.kelvinWanted, atm); }
  /** Between the first so many atoms and the rest, in kcal/mol: by their charges, and by clinging. */
  across(edge: number): { readonly charge: number; readonly cling: number } { return { charge: this.#it.charge_across(edge), cling: this.#it.cling_across(edge) }; }
}

/** What goes across, in the order that `make` reads it in. */
function written(of: Topology, at: ArrayLike<number>, groups: ReadonlyArray<readonly [number, number]>, box: number, seed: number): { floats: number[]; ints: number[] } {
  const n = of.symbols.length;
  /* ---- kinds of atom, and how each gets on with each ---- */
  const names = new Map<string, number>();
  const kind = Array.from({ length: n }, (_, i) => { const key = `${of.half[i]},${of.deep[i]},${of.rule?.[i] ?? 0}`; const had = names.get(key); if (had !== undefined) return had; names.set(key, names.size); return names.size - 1; });
  const kinds = [...names.keys()].map((key) => key.split(',').map(Number) as [number, number, number]);
  const pairs = kinds.flatMap(([h1, d1, r1]) => kinds.flatMap(([h2, d2, r2]) => clings(h1, d1, r1, h2, d2, r2)));
  const thing = new Array<number>(n).fill(0);
  groups.forEach(([from, to], g) => thing.fill(g, from, to));

  /* ---- what is rigid: a water, and every bond to a hydrogen ---- */
  const isH = (i: number) => of.symbols[i] === 'H';
  const fixed: number[] = [];
  const lengths: number[] = [];
  const held: number[] = [];
  const stiff = new Set<number>();
  const waters = new Set<number>();
  const ofGroup = new Map<number, number[]>();
  for (let b = 0; b < of.bonds.k.length; b += 1) { const g = thing[of.bonds.of[b * 2] as number] as number; (ofGroup.get(g) ?? ofGroup.set(g, []).get(g)!).push(b); }
  groups.forEach(([from, to], g) => {
    const mine = ofGroup.get(g) ?? [];
    const heavy = [from, from + 1, from + 2].find((i) => i < to && !isH(i));
    if (to - from === 3 && mine.length === 2 && heavy !== undefined && of.symbols[heavy] === 'O' && mine.every((b) => isH(of.bonds.of[b * 2] as number) !== isH(of.bonds.of[b * 2 + 1] as number))) {
      const [p, q] = [from, from + 1, from + 2].filter((i) => i !== heavy) as [number, number];
      const long = of.bonds.at[mine[0] as number] as number;
      const a = angleAt(of, heavy);
      held.push(fixed.length / 2, fixed.length / 2 + 3, 1);
      fixed.push(heavy, p, heavy, q, p, q);
      lengths.push(long, long, 2 * long * Math.sqrt((1 - a) / 2));
      mine.forEach((b) => stiff.add(b));
      waters.add(heavy);
      return;
    }
    const on = new Map<number, number[]>();
    for (const b of mine) { const [i, j] = [of.bonds.of[b * 2] as number, of.bonds.of[b * 2 + 1] as number]; if (isH(i) === isH(j) && !(isH(i) && to - from === 2)) continue; const middle = isH(i) ? j : i; (on.get(middle) ?? on.set(middle, []).get(middle)!).push(b); stiff.add(b); }
    for (const all of on.values()) { const start = fixed.length / 2; for (const b of all) { fixed.push(of.bonds.of[b * 2] as number, of.bonds.of[b * 2 + 1] as number); lengths.push(of.bonds.at[b] as number); } held.push(start, fixed.length / 2, 0); }
  });
  const springs = [...of.bonds.k.keys()].filter((b) => !stiff.has(b));
  const corners = [...of.angles.k.keys()].filter((a) => !waters.has(of.angles.of[a * 3 + 1] as number));
  const near = of.near.map(([i, j]) => { const [soft, charge] = of.rule?.[i] === 1 && of.rule[j] === 1 ? [0.5, 0.5] : [0.5, 1 / 1.2]; const [up, down] = clings(of.half[i] as number, of.deep[i] as number, of.rule?.[i] ?? 0, of.half[j] as number, of.deep[j] as number, of.rule?.[j] ?? 0); return { i, j, up: up! * soft, down: down! * soft, charge: (of.charge[i] as number) * (of.charge[j] as number) * charge }; });
  return {
    ints: [n, kinds.length, groups.length, springs.length, corners.length, of.turns.v.length, of.apart.length, near.length, fixed.length / 2, held.length / 3,
      ...kind, ...thing, ...springs.flatMap((b) => [of.bonds.of[b * 2] as number, of.bonds.of[b * 2 + 1] as number]), ...corners.flatMap((a) => [0, 1, 2].map((k) => of.angles.of[a * 3 + k] as number)), ...of.turns.of, ...of.apart.flat(), ...near.flatMap(({ i, j }) => [i, j]), ...fixed, ...held],
    floats: [box, REACH, SKIN, seed, DAMP, ...Array.from(at), ...of.mass, ...of.charge, ...pairs, ...springs.flatMap((b) => [of.bonds.k[b] as number, of.bonds.at[b] as number]), ...corners.flatMap((a) => [of.angles.k[a] as number, of.angles.at[a] as number]),
      ...[...of.turns.v.keys()].flatMap((t) => [of.turns.v[t] as number, of.turns.n[t] as number, of.turns.sign[t] as number]), ...near.flatMap(({ up, down, charge }) => [up, down, charge]), ...lengths],
  };
}
const angleAt = (of: Topology, middle: number): number => { for (let a = 0; a < of.angles.k.length; a += 1) if (of.angles.of[a * 3 + 1] === middle) return of.angles.at[a] as number; return -1 / 3; };
/** r^-12 and r^-6. Two that were fitted with OPLS are put together as OPLS does, and others by Lorentz and Berthelot. */
function clings(h1: number, d1: number, r1: number, h2: number, d2: number, r2: number): [number, number] {
  const e = d1 * d2;
  const s6 = (r1 === 1 && r2 === 1 ? 2 * Math.sqrt(h1 * h2) : h1 + h2) ** 6;
  return [e * s6 * s6, 2 * e * s6];
}
