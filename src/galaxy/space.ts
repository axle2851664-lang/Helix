import { hashUnit } from '../vault/layout.js';
import { sizeOf } from './arrange.js';
import { colourOf, type Star } from './star.js';
import { SUN, type Universe } from './universe.js';

/**
 * Where everything is, in three dimensions.
 *
 * The same idea as the flat one: a folder is a ball of what is in it, a folder
 * in a folder is a ball beside that, and all of them lie about Victor in one
 * broad disc, as a galaxy's do. The same things are always in the same place.
 */
export interface Point {
  readonly x: number;
  readonly y: number;
  /** Out of the disc. */
  readonly z: number;
}
export interface Body extends Point {
  readonly star: Star;
  readonly r: number;
  /** Of everything that belongs to it. Zero for one that has nothing. */
  readonly reach: number;
  /** The middle of all of that. */
  readonly middle: Point;
  readonly depth: number;
  readonly phase: number;
  readonly colour: string;
}
export interface Space {
  readonly bodies: readonly Body[];
  readonly families: readonly Body[];
  readonly at: ReadonlyMap<string, Body>;
  /** From the middle to the furthest edge. */
  readonly reach: number;
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const SUN_CLEAR = 150;
const SPREAD = 1.25;

interface Round extends Point {
  readonly reach: number;
}
interface Ball {
  readonly star: Star;
  readonly r: number;
  readonly reach: number;
  readonly middle: Point;
  readonly inside: ReadonlyArray<{ readonly ball: Ball; readonly at: Point }>;
}

/** Evenly over a sphere, the `i`th of `n`. */
function around(i: number, n: number, turn: number): Point {
  const z = 1 - (2 * i + 1) / n;
  const out = Math.sqrt(Math.max(0, 1 - z * z));
  return { x: Math.cos(turn + i * GOLDEN) * out, y: Math.sin(turn + i * GOLDEN) * out, z };
}

/** The nearest place there is room, on the lighter side. */
function room(reach: number, put: readonly Round[], ways: readonly Point[], apart: number, cost: (at: Point) => number): Point {
  let best = { at: { x: 0, y: 0, z: 0 }, cost: Infinity };
  const first = (put[0]?.reach ?? 0) + reach + apart;
  for (const way of ways) {
    let out = first;
    for (let again = true; again; ) {
      again = false;
      for (const other of put) {
        const need = other.reach + reach + apart;
        const along = other.x * way.x + other.y * way.y + other.z * way.z;
        const aside = other.x ** 2 + other.y ** 2 + other.z ** 2 - along ** 2;
        if (aside >= need ** 2) continue;
        const half = Math.sqrt(need ** 2 - aside);
        if (out > along - half + 0.01 && out < along + half - 0.01) {
          out = along + half;
          again = true;
        }
      }
    }
    const at = { x: way.x * out, y: way.y * out, z: way.z * out };
    const now = cost(at);
    if (now < best.cost - 0.01) best = { at, cost: now };
  }
  return best.at;
}

/** The smallest ball round all of these, near enough. */
function enclosing(all: readonly Round[]): Round {
  let [x, y, z] = [0, 0, 0];
  const furthest = () => all.reduce((most, one) => {
    const away = Math.hypot(one.x - x, one.y - y, one.z - z) + one.reach;
    return away > most.away ? { one, away } : most;
  }, { one: all[0] ?? { x: 0, y: 0, z: 0, reach: 0 }, away: 0 });
  for (let step = 0.25; step > 0.002; step *= 0.93) {
    const { one } = furthest();
    x += (one.x - x) * step;
    y += (one.y - y) * step;
    z += (one.z - z) * step;
  }
  return { x, y, z, reach: furthest().away };
}

function ball(star: Star, universe: Universe): Ball {
  const under = universe.children.get(star.id) ?? [];
  const r = sizeOf(star, under.length);
  if (under.length === 0) return { star, r, reach: r, middle: { x: 0, y: 0, z: 0 }, inside: [] };
  const inside: Array<{ ball: Ball; at: Point }> = [];
  const turn = hashUnit(star.id, 1) * Math.PI * 2;
  const has = (one: Star) => (universe.children.get(one.id)?.length ?? 0) > 0;
  const loose = under.filter((one) => !has(one)).map((one) => ball(one, universe));

  // Shells, one round another, each with as many on it as there is room for.
  const widest = loose.reduce((most, one) => Math.max(most, one.r), 0);
  const apart = widest * 2 + (loose.some((one) => one.star.url !== undefined || one.star.tab !== undefined) ? 14 : 6);
  let edge = r;
  let out = r + widest + 9;
  for (let from = 0, shell = 0; from < loose.length; shell += 1) {
    const holds = Math.min(loose.length - from, Math.max(4, Math.floor((4 * Math.PI * out * out) / (apart * apart * 1.05))));
    for (let i = 0; i < holds; i += 1) {
      const way = around(i, holds, turn + shell * 1.7);
      inside.push({ ball: loose[from + i] as Ball, at: { x: way.x * out, y: way.y * out, z: way.z * out } });
    }
    edge = out + widest;
    from += holds;
    out += apart * 0.92;
  }

  const folders = under.filter(has).map((one) => ball(one, universe)).sort((a, b) => b.reach - a.reach || a.star.id.localeCompare(b.star.id));
  const put: Round[] = [{ x: 0, y: 0, z: 0, reach: edge }];
  const ways = Array.from({ length: folders.length > 100 ? 40 : 90 }, (_, i) => around(i, folders.length > 100 ? 40 : 90, turn));
  for (const one of folders) {
    const mass = put.slice(1).reduce((sum, other) => ({ x: sum.x + other.x * other.reach ** 3, y: sum.y + other.y * other.reach ** 3, z: sum.z + other.z * other.reach ** 3, all: sum.all + other.reach ** 3 }), { x: 0, y: 0, z: 0, all: one.reach ** 3 });
    const at = room(one.reach, put, ways, 12, (to) =>
      Math.hypot(to.x, to.y, to.z * 1.5) + 0.8 * Math.hypot(mass.x + to.x * one.reach ** 3, mass.y + to.y * one.reach ** 3, mass.z + to.z * one.reach ** 3) / mass.all);
    put.push({ ...at, reach: one.reach });
    inside.push({ ball: one, at });
  }
  const { reach, ...middle } = enclosing(put);
  return { star, r, reach: reach + 6, middle, inside };
}

export function inSpace(universe: Universe): Space {
  const bodies: Body[] = [];
  const sun = universe.byId.get(SUN);
  if (sun === undefined) return { bodies, families: [], at: new Map(), reach: 1 };
  const nowhere = { x: 0, y: 0, z: 0 };
  bodies.push({ star: sun, ...nowhere, middle: nowhere, r: sizeOf(sun, 0), reach: 0, depth: 0, phase: 0, colour: colourOf(sun) });
  const set = (one: Ball, to: Point, depth: number): void => {
    const at = { x: to.x - one.middle.x, y: to.y - one.middle.y, z: to.z - one.middle.z };
    bodies.push({ star: one.star, ...at, middle: to, r: one.r, reach: one.inside.length === 0 ? 0 : one.reach, depth, phase: hashUnit(one.star.id, 8), colour: colourOf(one.star) });
    for (const next of one.inside) {
      const way = { x: at.x + next.at.x, y: at.y + next.at.y, z: at.z + next.at.z };
      set(next.ball, way, depth + 1);
    }
  };
  const systems = (universe.children.get(SUN) ?? []).map((star) => ball(star, universe)).sort((a, b) => b.reach - a.reach || a.star.id.localeCompare(b.star.id));
  const put: Round[] = [{ ...nowhere, reach: SUN_CLEAR }];
  const ways = Array.from({ length: 90 }, (_, i) => ({ x: Math.cos(i * 0.0698 - 0.45), y: Math.sin(i * 0.0698 - 0.45), z: 0 }));
  for (const one of systems) {
    const weight = one.reach ** 2;
    const mass = put.slice(1).reduce((sum, other) => ({ x: sum.x + other.x * other.reach ** 2, y: sum.y + other.y * other.reach ** 2, all: sum.all + other.reach ** 2 }), { x: 0, y: 0, all: weight });
    const at = room(one.reach, put, ways, 34, (to) =>
      Math.hypot(Math.abs(to.x) + one.reach * 0.8, (Math.abs(to.y) + one.reach * 0.8) * SPREAD) + 0.7 * Math.hypot(mass.x + to.x * weight, (mass.y + to.y * weight) * SPREAD) / mass.all);
    put.push({ ...at, reach: one.reach });
    // Some a little above the disc and some below. It only takes them further apart.
    set(one, { ...at, z: (hashUnit(one.star.id, 12) - 0.5) * Math.min(150, one.reach * 1.1) }, 1);
  }
  return {
    bodies, families: bodies.filter((one) => one.reach > 0), at: new Map(bodies.map((one) => [one.star.id, one])),
    reach: Math.max(...put.map((one) => Math.hypot(one.x, one.y) + one.reach)),
  };
}

/** The point it is looked at, from how far, and from which side and height. */
export interface Camera {
  readonly target: Point;
  readonly away: number;
  readonly yaw: number;
  /** Zero is from the edge of the disc, and a quarter turn from above it. */
  readonly pitch: number;
}
export interface Lens {
  readonly eye: Point;
  readonly right: Point;
  readonly up: Point;
  readonly ahead: Point;
}
/** Half of what is seen from top to bottom is this at a distance of one. */
export const HALF = Math.tan((46 / 2) * (Math.PI / 180));

export function lens({ target, away, yaw, pitch }: Camera): Lens {
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  // At no turn at all, x is to the right and y is away from you.
  const ahead = { x: sy * cp, y: cy * cp, z: -sp };
  return {
    eye: { x: target.x - ahead.x * away, y: target.y - ahead.y * away, z: target.z - ahead.z * away },
    right: { x: cy, y: -sy, z: 0 }, up: { x: sy * sp, y: cy * sp, z: cp }, ahead,
  };
}
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y + a.z * b.z;

/** Where it is on the screen, from its middle, and how much a unit is there. Null when behind. */
export function seen(at: Point, { eye, right, up, ahead }: Lens, focal: number): { x: number; y: number; scale: number; deep: number } | null {
  const from = { x: at.x - eye.x, y: at.y - eye.y, z: at.z - eye.z };
  const deep = dot(from, ahead);
  if (deep < 4) return null;
  const scale = focal / deep;
  return { x: dot(from, right) * scale, y: -dot(from, up) * scale, scale, deep };
}

/** From where all of these can be seen, in a space this wide and tall. */
export function frame(all: readonly Round[], width: number, height: number, focal: number, yaw: number, pitch: number): Camera {
  let camera: Camera = { target: { x: 0, y: 0, z: 0 }, away: 3000, yaw, pitch };
  for (let i = 0; i < 24; i += 1) {
    const through = lens(camera);
    let [left, right, top, bottom] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const one of all) {
      const on = seen(one, through, focal);
      if (on === null) continue;
      const r = one.reach * on.scale;
      [left, right, top, bottom] = [Math.min(left, on.x - r), Math.max(right, on.x + r), Math.min(top, on.y - r), Math.max(bottom, on.y + r)];
    }
    if (left === Infinity) return camera;
    const unit = camera.away / focal;
    const [dx, dy] = [((left + right) / 2) * unit * 0.8, (-(top + bottom) / 2) * unit * 0.8];
    const by = Math.max((right - left) / width, (bottom - top) / height);
    camera = {
      ...camera, away: Math.max(60, camera.away * (1 + (by - 1) * 0.8)),
      target: { x: camera.target.x + through.right.x * dx + through.up.x * dy, y: camera.target.y + through.right.y * dx + through.up.y * dy, z: camera.target.z + through.right.z * dx + through.up.z * dy },
    };
  }
  return camera;
}
