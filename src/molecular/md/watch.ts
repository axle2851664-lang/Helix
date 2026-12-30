import type { Engine } from './engine.js';
import { motionOf } from '../aware/motion.js';
import type { World } from './world.js';

/** What can be counted while they move. Every figure in the answer comes from here. */
export interface Measure {
  /** Picoseconds since it began. */
  readonly ps: number;
  readonly kelvin: number;
  /** Between what was put in and what it is in, in kJ/mol. Less than nothing is a pull. */
  readonly pull: number;
  /** Hydrogen bonds from the one to the other. */
  readonly links: number;
  /** How many of the surroundings are touching. */
  readonly touching: number;
  /** Of what was put in, how many of each other they touch, on average. Null for one by itself. */
  readonly together: number | null;
  /** Of what was put in, how many are touching none of the others. Null for one by itself. */
  readonly lone: number | null;
  /** How far its atoms are from the shape it began in, once turning and moving are taken away. Angstroms. */
  readonly bend: number;
}
export class Watcher {
  readonly #world: World;
  readonly #donors: Array<readonly [number, number]> = [];
  readonly #takers: number[] = [];
  readonly #group: Int32Array;
  readonly #light: readonly boolean[];
  constructor(world: World) {
    this.#world = world;
    const { symbols, charge } = world.topology;
    this.#light = symbols.map((one) => one === 'H');
    this.#group = new Int32Array(symbols.length);
    world.groups.forEach(([from, to], g) => this.#group.fill(g, from, to));
    // Fluorine on carbon keeps its electrons too close to share, which is why
    // nothing sticks to Teflon. By itself, as an ion, it does share.
    const joined = new Set(world.bonds.flatMap(({ a, b }) => (symbols[a] === 'C' || symbols[b] === 'C' ? [a, b] : [])));
    const hungry = (i: number) => ['N', 'O'].includes(symbols[i] ?? '') || (symbols[i] === 'F' && !joined.has(i));
    for (const { a, b } of world.bonds) for (const [h, d] of [[a, b], [b, a]] as const) if (symbols[h] === 'H' && hungry(d)) this.#donors.push([d, h]);
    // One whose charge is not much has no pair to spare.
    symbols.forEach((_, i) => { if (hungry(i) && (charge[i] ?? 0) < -0.3) this.#takers.push(i); });
  }
  /** Places for a hydrogen bond, given or taken, on what was put in and on one of the others. */
  get places(): { guest: number; medium: number } {
    const edge = this.#world.groups[this.#world.guests - 1]?.[1] ?? 0;
    const count = (from: number, to: number) => this.#donors.filter(([, h]) => h >= from && h < to).length + this.#takers.filter((t) => t >= from && t < to).length;
    const [start, end] = this.#world.groups[this.#world.guests] ?? [0, 0];
    return { guest: count(0, edge), medium: this.#donors.some(([, h]) => h >= start && h < end) ? count(start, end) : 0 };
  }
  #gap(at: ArrayLike<number>, box: number, i: number, j: number): { d: number; out: number[] } {
    let d = 0;
    const out = [0, 0, 0];
    for (let k = 0; k < 3; k += 1) { let v = (at[i * 3 + k] as number) - (at[j * 3 + k] as number); v -= box * Math.round(v / box); out[k] = v; d += v * v; }
    return { d, out };
  }
  /** Each hydrogen bond between the one and the other: who gives, the hydrogen, and who takes. Of any frame, not only the newest. */
  bonds(at: ArrayLike<number>, box: number): Array<readonly [number, number, number]> {
    const { guests, groups } = this.#world;
    const edge = groups[guests - 1]?.[1] ?? 0;
    const all: Array<readonly [number, number, number]> = [];
    for (const [d, h] of this.#donors) for (const t of this.#takers) {
      if ((h < edge) === (t < edge)) continue;
      const near = this.#gap(at, box, h, t);
      if (near.d > 6.25) continue;
      const back = this.#gap(at, box, h, d);
      // Nearly in a line, or it is only passing by.
      if ((near.out[0]! * back.out[0]! + near.out[1]! * back.out[1]! + near.out[2]! * back.out[2]!) / Math.sqrt(near.d * back.d) < -0.5) all.push([d, h, t]);
    }
    return all;
  }
  #first: Float64Array | null = null;
  look(engine: Engine): Measure {
    const { at, box } = engine;
    const { guests, groups } = this.#world;
    const edge = groups[guests - 1]?.[1] ?? 0;
    const gap = (i: number, j: number) => this.#gap(at, box, i, j);
    const links = this.bonds(at, box).length;
    this.#first ??= Float64Array.from(at.subarray(0, edge * 3));
    const touching = new Set<number>();
    const pairs = new Set<number>();
    for (let i = 0; i < edge; i += 1) {
      if (this.#light[i] === true && (groups[this.#group[i] as number]?.[1] ?? 0) - (groups[this.#group[i] as number]?.[0] ?? 0) > 2) continue;
      for (let j = i + 1; j < engine.n; j += 1) {
        const g = this.#group[j] as number;
        if (g === this.#group[i] || (touching.has(g) && g >= guests)) continue;
        if (this.#light[j] === true && (groups[g]?.[1] ?? 0) - (groups[g]?.[0] ?? 0) > 2) continue;
        if (gap(i, j).d > 16) continue;
        if (g >= guests) touching.add(g);
        else pairs.add((this.#group[i] as number) * 10_000 + g);
      }
    }
    const held = new Set<number>();
    for (const pair of pairs) { held.add(Math.floor(pair / 10_000)); held.add(pair % 10_000); }
    const large = groups.slice(0, guests).filter(([from, to]) => to - from > 2);
    const bend = large.length === 0 ? 0 : large.reduce((sum, [from, to]) => sum + motionOf(this.#first as Float64Array, at, from, to, box).bend, 0) / large.length;
    return { ps: engine.time / 1000, kelvin: engine.kelvin, pull: engine.between((i) => i < edge) * 4.184, links, touching: touching.size, together: guests > 1 ? (2 * pairs.size) / guests : null, lone: guests > 1 ? guests - held.size : null, bend };
  }
}
/** Where everything is, each thing whole, and all of it round the middle of what was put in. */
export function frameOf(engine: Engine, world: World): Float32Array<ArrayBuffer> {
  const { at, box } = engine;
  const out = new Float32Array(engine.n * 3);
  const middleOf = ([from, to]: readonly [number, number]) => [0, 1, 2].map((k) => { let sum = 0; for (let i = from; i < to; i += 1) sum += at[i * 3 + k] as number; return sum / (to - from); });
  const centre = middleOf(world.groups[0] ?? [0, 1]);
  for (const group of world.groups) {
    const middle = middleOf(group);
    const shift = middle.map((v, k) => -centre[k]! - box * Math.round((v - centre[k]!) / box));
    for (let i = group[0]; i < group[1]; i += 1) for (let k = 0; k < 3; k += 1) out[i * 3 + k] = (at[i * 3 + k] as number) + shift[k]!;
  }
  return out;
}

const mean = (all: readonly number[]) => all.reduce((a, b) => a + b, 0) / Math.max(1, all.length);
export interface Finding {
  /** How they get on, in a word. */
  readonly how: 'clings' | 'mixes' | 'partly' | 'left alone' | 'takes no notice' | 'pushed together' | 'comes apart' | 'holds together';
  readonly headline: string;
  readonly reasons: readonly string[];
  readonly figures: { readonly pull: number; readonly links: number; readonly touching: number; readonly ps: number };
}
/** What it came to, from the later part, when the start has been forgotten. */
export function findingOf(seen: readonly Measure[], names: { guest: string; medium: string; mediumState: 's' | 'l' | 'g'; salt: boolean; guests: number; heavy: number; wet?: string; places: { guest: number; medium: number } }): Finding | null {
  if (seen.length < 4) return null;
  const late = seen.slice(Math.floor(seen.length * 0.4));
  const early = seen.slice(0, Math.max(1, Math.floor(seen.length * 0.1)));
  const [pull, links, touching] = [mean(late.map((one) => one.pull)), mean(late.map((one) => one.links)), mean(late.map((one) => one.touching))];
  const [before, after] = [early, late.slice(-Math.ceil(late.length / 3))].map((part) => mean(part.map((one) => one.together ?? 0)));
  const each = -pull / names.heavy;
  const { guest, medium } = names;
  const ps = seen.at(-1)?.ps ?? 0;
  const n = (value: number) => (value >= 10 ? Math.round(value).toString() : value.toFixed(1).replace(/\.0$/, ''));
  const figures = { pull, links, touching, ps };
  const held = `On average ${n(touching)} ${medium} molecules were ${names.mediumState === 'g' ? 'within reach' : 'touching it'}${links >= 0.5 ? `, with ${n(links)} hydrogen bonds between them at any moment` : ', and there were no hydrogen bonds between them to speak of'}.`;
  const hard = `The pull between them came to ${n(Math.abs(pull))} kJ/mol in all, or ${n(Math.max(0, each))} for each atom of ${guest} that is not hydrogen. Heat jostles them with about 2.5.`;
  const out = (how: Finding['how'], headline: string, ...more: string[]): Finding => ({ how, headline, reasons: [held, hard, ...more.filter((one) => one !== '')], figures });
  const whole = names.wet !== undefined && medium === 'water' ? `This was only a few millionths of a millimetre of it. When a real amount goes into water, ${names.wet}.` : '';
  if (names.mediumState === 'g') return each < 1
    ? out('takes no notice', `Next to nothing happens. The ${medium} bounces off the ${guest} and drifts away again.`, `${medium.charAt(0).toUpperCase()}${medium.slice(1)} has no charged ends for anything to hold on to, so it stays a gas around it.`)
    : out('partly', `The ${medium} settles on the surface of the ${guest} for a while and lets go again.`);
  if (names.mediumState === 's') return out(each > 2 ? 'clings' : 'partly', `They ${each > 2 ? 'stick to' : 'only lightly touch'} each other where they meet.`);
  if (names.salt) {
    const apart = before! > 0.5 && after! < before! * 0.75;
    return apart ? out('comes apart', `The ${guest} begins to come apart. ${medium.charAt(0).toUpperCase()}${medium.slice(1)} gets between its ions and carries them off.`, `Each ion was touching ${n(before!)} others at the start and ${n(after!)} by the end.`, whole)
      : out('holds together', `The ${guest} held together for the time I could watch, with ${medium} pulling at its outside.`, `That is ${n(ps)} trillionths of a second. Real dissolving takes far longer than I can compute, so this does not show that it never dissolves.`, whole);
  }
  /*
    In a liquid everything touches something, so a large pull says little: oil
    has one in water too. What tells them apart is whether the liquid can give
    it the hydrogen bonds that the liquid gives itself.
  */
  const Medium = `${medium.charAt(0).toUpperCase()}${medium.slice(1)}`;
  const share = links / names.heavy;
  const crowd = names.guests > 2 && after! > before! + 0.4;
  if (names.places.medium === 0) {
    return names.places.guest / names.heavy > 0.3
      ? out('left alone', `The ${medium} lies against the ${guest} without taking hold of it.`, `The ${guest} is full of places that want a hydrogen bond, and ${medium} has none to give, so it would sooner stay with its own kind.`)
      : out('mixes', `They slip in among each other easily.`, 'Neither has much charge on it, so neither has anything better to hold on to. Like mixes with like.');
  }
  if (share >= 0.25) return out('clings', `${Medium} closes in round the ${guest} and holds on to it.`, 'Hydrogen bonds form, break and form again with new neighbours the whole time, which is what mixing looks like up close.', whole);
  const own = `${Medium} molecules cling to each other with hydrogen bonds, and most of the ${guest} gives them nothing to bond to. The pull that is left is only what everything in a liquid has.`;
  if (crowd) return out('pushed together', `The ${guest} is pushed into a huddle. What ${medium} cannot hold, it closes up behind.`, own, whole);
  if (share >= 0.12) return out('partly', `${Medium} holds on to some parts of the ${guest} and leaves the rest.`, own, whole);
  return out('left alone', `${Medium} closes up round the ${guest} but does not take hold of it.`, own, whole);
}
