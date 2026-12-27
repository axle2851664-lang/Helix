import { hashUnit } from '../vault/layout.js';
import { colourOf, type Star } from './star.js';
import { SUN, type Universe } from './universe.js';

/**
 * Where everything is.
 *
 * Worked out once, and not by things pushing each other about until they
 * settle: that took longer the more there was, ended in a knot, and put a file
 * somewhere else each time one was added. Here a folder is a disc of what is in
 * it, a folder in a folder is a disc beside that, and all of them stand round
 * Victor as closely as there is room. The same things are always in the same place, so
 * where something is can be remembered.
 */
export interface Placed {
  readonly star: Star;
  readonly x: number;
  readonly y: number;
  /** Of the star itself. */
  readonly r: number;
  /** Of everything that belongs to it. Zero for one that has nothing. */
  readonly reach: number;
  /** The middle of that, which is not always the star. */
  readonly mx: number;
  readonly my: number;
  /** Of what is loose in it, which is what stands round the star itself. */
  readonly core: number;
  /** How many folders deep. One goes round Victor himself. */
  readonly depth: number;
  /** Its own, so that they do not all twinkle at once. Zero to one. */
  readonly phase: number;
  readonly colour: string;
}

export interface Arrangement {
  readonly placed: readonly Placed[];
  /** Those that have something in them. */
  readonly families: readonly Placed[];
  readonly at: ReadonlyMap<string, Placed>;
  readonly bounds: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number };
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const SUN_R = 46;
const SUN_CLEAR = 170;

export const sizeOf = (star: Star, under: number): number => {
  switch (star.kind) {
    case 'sun': return SUN_R;
    case 'folder': return Math.min(24, 8 + Math.sqrt(under) * 0.9);
    case 'google': return 13 + Math.min(5, Math.log10(1 + (star.visits ?? 0)) * 2);
    case 'site': return 6 + Math.min(10, Math.log10(1 + (star.visits ?? 0)) * 3.2);
    case 'bookmark': case 'tab': case 'extension': return 9;
    // A large file is a little larger. A thousand times is not a thousand times.
    default: return 3.6 + Math.min(3.4, Math.log10(1 + (star.sizeBytes ?? 0) / 50_000));
  }
};

interface Disc {
  readonly star: Star;
  readonly r: number;
  /** All of it, from its middle. */
  readonly reach: number;
  /** Where that is, from the star itself. */
  readonly middle: { readonly x: number; readonly y: number };
  readonly core: number;
  readonly inside: ReadonlyArray<{ readonly disc: Disc; readonly x: number; readonly y: number }>;
}

function disc(star: Star, universe: Universe): Disc {
  const under = universe.children.get(star.id) ?? [];
  const r = sizeOf(star, under.length);
  if (under.length === 0) return { star, r, reach: r, middle: { x: 0, y: 0 }, core: r, inside: [] };

  const inside: Array<{ disc: Disc; x: number; y: number }> = [];
  const turn = hashUnit(star.id, 1) * Math.PI * 2;
  const loose = under.filter((one) => (universe.children.get(one.id)?.length ?? 0) === 0).map((one) => disc(one, universe));
  // As the seeds of a sunflower: even all over, however many there are.
  const widest = loose.reduce((most, one) => Math.max(most, one.r), 0);
  // Room for its name under it, where a thing has one that is read.
  const apart = widest * 2 + (loose.some((one) => one.star.url !== undefined || one.star.tab !== undefined) ? 17 : 5);
  const first = r + widest + 8;
  let edge = r;
  loose.forEach((one, i) => {
    const out = Math.sqrt(first * first + (i * apart * apart) / 2.6);
    const angle = turn + i * GOLDEN;
    inside.push({ disc: one, x: Math.cos(angle) * out, y: Math.sin(angle) * out });
    edge = Math.max(edge, out + one.r);
  });

  const folders = under.filter((one) => (universe.children.get(one.id)?.length ?? 0) > 0).map((one) => disc(one, universe)).sort((a, b) => b.reach - a.reach || a.star.id.localeCompare(b.star.id));
  const put: Round[] = [{ x: 0, y: 0, reach: edge }];
  for (const one of folders) {
    const place = room(one.reach, put, { apart: 11, wide: 1, from: turn });
    put.push({ ...place, reach: one.reach });
    inside.push({ disc: one, ...place });
  }
  // The middle of all of it, which is not where the folder's own star is.
  const middle = around(put);
  return { star, r, reach: middle.reach + 6, middle, core: edge, inside };
}

export function arrange(universe: Universe): Arrangement {
  const placed: Placed[] = [];
  const sun = universe.byId.get(SUN);
  if (sun === undefined) return { placed, families: [], at: new Map(), bounds: { minX: -1, minY: -1, maxX: 1, maxY: 1 } };
  const set = (one: Disc, x: number, y: number, depth: number): void => {
    // Given the middle of all of it, as places are.
    const [sx, sy] = [x - one.middle.x, y - one.middle.y];
    placed.push({ star: one.star, x: sx, y: sy, r: one.r, reach: one.inside.length === 0 ? 0 : one.reach, mx: x, my: y, core: one.core, depth, phase: hashUnit(one.star.id, 8), colour: colourOf(one.star) });
    for (const { disc: next, x: dx, y: dy } of one.inside) set(next, sx + dx, sy + dy, depth + 1);
  };
  placed.push({ star: sun, x: 0, y: 0, r: SUN_R, reach: 0, mx: 0, my: 0, core: SUN_R, depth: 0, phase: 0, colour: colourOf(sun) });

  const systems = (universe.children.get(SUN) ?? []).map((star) => disc(star, universe)).sort((a, b) => b.reach - a.reach || a.star.id.localeCompare(b.star.id));
  const put: Round[] = [{ x: 0, y: 0, reach: SUN_CLEAR }];
  for (const one of systems) {
    const { x, y } = room(one.reach, put, { apart: 30, wide: WIDE, from: -0.45 });
    put.push({ x, y, reach: one.reach });
    set(one, x, y, 1);
  }

  const bounds = { minX: -SUN_CLEAR, minY: -SUN_CLEAR, maxX: SUN_CLEAR, maxY: SUN_CLEAR };
  for (const { x, y, reach } of put) {
    bounds.minX = Math.min(bounds.minX, x - reach);
    bounds.maxX = Math.max(bounds.maxX, x + reach);
    bounds.minY = Math.min(bounds.minY, y - reach);
    bounds.maxY = Math.max(bounds.maxY, y + reach);
  }
  return { placed, families: placed.filter((one) => one.reach > 0), at: new Map(placed.map((one) => [one.star.id, one])), bounds };
}

/** A screen is this much wider than it is tall, less what floats over it. */
const WIDE = 1.55;
const WAYS = 90;

interface Round {
  readonly x: number;
  readonly y: number;
  readonly reach: number;
}

/**
 * Where the next one goes: as near to the first as there is room, and on the
 * lighter side, so that the first stays in the middle of it all.
 */
function room(reach: number, put: readonly Round[], { apart, wide, from }: { apart: number; wide: number; from: number }): { x: number; y: number } {
  const mass = put.slice(1).reduce((sum, one) => ({ x: sum.x + one.x * one.reach ** 2, y: sum.y + one.y * one.reach ** 2, all: sum.all + one.reach ** 2 }), { x: 0, y: 0, all: 0 });
  const first = (put[0]?.reach ?? 0) + reach + apart;
  // With hundreds of them, a good place will do as well as the best.
  const ways = put.length > 120 ? 40 : WAYS;
  let best = { x: 0, y: 0, cost: Infinity };
  for (let way = 0; way < ways; way += 1) {
    const angle = from + (way * Math.PI * 2) / ways;
    const [ax, ay] = [Math.cos(angle), Math.sin(angle)];
    let out = first;
    // Past whatever is in the way, one after another, until nothing is.
    for (let again = true; again; ) {
      again = false;
      for (const other of put) {
        const need = other.reach + reach + apart;
        const along = other.x * ax + other.y * ay;
        const aside = other.x ** 2 + other.y ** 2 - along ** 2;
        if (aside >= need ** 2) continue;
        const half = Math.sqrt(need ** 2 - aside);
        if (out > along - half + 0.01 && out < along + half - 0.01) {
          out = along + half;
          again = true;
        }
      }
    }
    const [x, y] = [ax * out, ay * out];
    const far = Math.hypot(Math.abs(x) + reach * 0.8, (Math.abs(y) + reach * 0.8) * wide);
    const lean = Math.hypot(mass.x + x * reach ** 2, (mass.y + y * reach ** 2) * wide) / (mass.all + reach ** 2);
    const cost = far + lean * 0.7;
    if (cost < best.cost - 0.01) best = { x, y, cost };
  }
  return { x: best.x, y: best.y };
}

/** The smallest circle round all of these, near enough. */
function around(all: readonly Round[]): Round {
  let [x, y] = [0, 0];
  const furthest = () => all.reduce((most, one) => {
    const away = Math.hypot(one.x - x, one.y - y) + one.reach;
    return away > most.away ? { one, away } : most;
  }, { one: all[0] ?? { x: 0, y: 0, reach: 0 }, away: 0 });
  // Towards whichever sticks out most, by less each time.
  for (let step = 0.5; step > 0.004; step *= 0.94) {
    const { one } = furthest();
    x += (one.x - x) * step * 0.5;
    y += (one.y - y) * step * 0.5;
  }
  return { x, y, reach: furthest().away };
}

/** A point along one of the two arms of dust behind it all. */
export function onArm(arm: number, turn: number): { x: number; y: number } {
  const out = 210 * Math.exp(0.2 * turn);
  const angle = turn + arm * Math.PI - 0.5;
  return { x: Math.cos(angle) * out * 1.3, y: Math.sin(angle) * out * 0.82 };
}

/** For finding what is under the pointer without asking all of them. */
export class Nearby {
  readonly #cells = new Map<string, Placed[]>();
  static readonly SIZE = 80;

  constructor(placed: readonly Placed[]) {
    for (const one of placed) {
      const id = `${Math.floor(one.x / Nearby.SIZE)},${Math.floor(one.y / Nearby.SIZE)}`;
      const cell = this.#cells.get(id);
      if (cell === undefined) this.#cells.set(id, [one]);
      else cell.push(one);
    }
  }

  /** The nearest whose edge is within `slack`. */
  at(x: number, y: number, slack: number): Placed | null {
    const reach = Math.ceil((slack + SUN_R) / Nearby.SIZE);
    const [cx, cy] = [Math.floor(x / Nearby.SIZE), Math.floor(y / Nearby.SIZE)];
    let best: Placed | null = null;
    let nearest = Infinity;
    // Zoomed far out a finger's width is many cells, and one is as good as another.
    const wide = Math.min(6, reach);
    for (let i = -wide; i <= wide; i += 1) {
      for (let j = -wide; j <= wide; j += 1) {
        for (const one of this.#cells.get(`${cx + i},${cy + j}`) ?? []) {
          const away = Math.hypot(one.x - x, one.y - y) - one.r;
          if (away <= slack && away < nearest) [best, nearest] = [one, away];
        }
      }
    }
    return best;
  }
}
