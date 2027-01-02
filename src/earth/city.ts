import { latOf, lonOf, RADIUS, type Square } from './camera.js';
import { triangles } from './triangles.js';
import { layersOf, outlines, turnOf, type Feature } from './vector.js';

/**
 * A square of a town, about two kilometres wide, out of what OpenStreetMap's people have
 * written down of it: every house with its outline and its height, the streets with what
 * kind they are, and what things are called.
 *
 * Where nobody has written how high a house is, the map says five metres. That is not
 * believed: it is drawn as its neighbours are, which is nearer to the truth, and `guessed`
 * says how many there were of those.
 */
const RAD = Math.PI / 180;
/** A house: low and for one family, in a row in a town, a tower, or a hall. */
export const KINDS = { house: 0, block: 1, tower: 2, hall: 3, shed: 4 } as const;
/** Of a wall: a east, a north, b east, b north, the ground, its foot, its top, how far along the front it begins, how long the front is, which house. Metres. */
export const WALL = 10;
/** Of a corner of a roof: east, north, how high, the ground. */
export const ROOF = 4;
/** Of a tree: east, north, the ground, how high it is, and a number of its own. Metres. */
export const TREE = 5;
/** No more of them than this in one square, and no nearer to one another than this, in metres: in a wood, in a park, among graves. */
const MOST_TREES = 14_000;
const APART: Readonly<Partial<Record<Look, number>>> = { wood: 8.5, park: 21, grave: 24, wet: 30, grass: 34 };
export interface Name { readonly text: string; readonly what: 'street' | 'place' | 'sight' | 'water'; readonly east: number; readonly north: number; /** The smaller, the more it matters. */ readonly rank: number; readonly latitude: number; readonly longitude: number; /** The land there, in kilometres over the sea. */ readonly high: number }
/** What is painted on the ground, in the square's own units of one to 4096. */
export interface Stroke { readonly look: number; /** Metres. Nothing for an area. */ readonly wide: number; readonly parts: readonly Float32Array[]; readonly box: readonly [number, number, number, number]; /** What lies over what. */ readonly over: number }
export interface Road { /** Metres from the middle: east, north, and so on. */ readonly line: Float32Array; readonly wide: number; /** Cars go along it. */ readonly cars: boolean }
export interface City {
  readonly square: Square;
  readonly walls: Float32Array; /** Colour of each, and what kind of house it is of. */ readonly wallInk: Uint8Array;
  readonly roofs: Float32Array; /** Colour and kind, and which way it faces. */ readonly roofInk: Uint8Array; readonly roofOrder: Uint32Array;
  /** Where the map says that there is a wood or a park. Which tree stands where in it nobody has written down, and is from here. */ readonly trees: Float32Array;
  readonly strokes: readonly Stroke[];
  readonly roads: readonly Road[];
  readonly names: readonly Name[];
  readonly houses: number; readonly guessed: number;
  /** Of the highest of them, in metres over the sea. */
  readonly top: number;
}
/** What the ground can be painted as. The painter knows what each looks like. */
export const LOOKS = ['grass', 'wood', 'park', 'sand', 'rock', 'ice', 'farm', 'wet', 'yard', 'pitch', 'grave', 'parking', 'water', 'stream', 'foot', 'motorway', 'major', 'street', 'service', 'track', 'path', 'plaza', 'rail', 'runway', 'pier', 'paved'] as const;
export type Look = (typeof LOOKS)[number];
const look = (name: Look): number => LOOKS.indexOf(name);
const WIDE: Readonly<Record<string, readonly [Look, number, number]>> = {
  motorway: ['motorway', 13, 9], trunk: ['motorway', 11.5, 8], primary: ['major', 11, 7], secondary: ['major', 9, 6], tertiary: ['street', 7.6, 5], minor: ['street', 6, 4], service: ['service', 3.6, 2], track: ['track', 2.6, 1],
  path: ['path', 1.9, 0], raceway: ['major', 12, 4], busway: ['street', 6, 4], bus_guideway: ['street', 6, 4], rail: ['rail', 3.4, 10], transit: ['rail', 3, 10], pier: ['pier', 3, 11],
};
const GROUND: Readonly<Record<string, Look>> = {
  'landcover grass': 'grass', 'landcover wood': 'wood', 'landcover sand': 'sand', 'landcover rock': 'rock', 'landcover ice': 'ice', 'landcover farmland': 'farm', 'landcover wetland': 'wet',
  'landuse pitch': 'pitch', 'landuse playground': 'pitch', 'landuse track': 'pitch', 'landuse stadium': 'yard', 'landuse cemetery': 'grave', 'landuse railway': 'yard', 'landuse industrial': 'yard', 'landuse garages': 'yard', 'landuse quarry': 'rock', 'landuse zoo': 'park', 'landuse theme_park': 'yard',
};
const LAYERS = new Set(['building', 'transportation', 'transportation_name', 'water', 'waterway', 'landuse', 'landcover', 'park', 'poi', 'place', 'aeroway', 'water_name', 'mountain_peak', 'aerodrome_label']);
/** What a place is known by, and what is only useful to those who live there. */
const SIGHTS = new Set(['museum', 'monument', 'castle', 'attraction', 'theatre', 'stadium', 'railway', 'town_hall', 'zoo', 'park', 'garden', 'art_gallery', 'harbor', 'aerialway', 'cemetery', 'bridge', 'airport']);
const USEFUL = new Set(['hospital', 'college', 'library', 'place_of_worship', 'cinema', 'music', 'golf', 'school']);

/** The same number for the same place, whichever square it is in. */
export const chance = (a: number, b: number): number => { const n = Math.sin(a * 127.1 + b * 311.7) * 43_758.5453; return n - Math.floor(n); };
/** What walls are made of, where nobody has said: cut stone, plaster, brick and concrete. */
const STONE = [[222, 208, 184], [212, 198, 176], [228, 218, 200], [205, 192, 172], [216, 204, 188]] as const;
const PLASTER = [[232, 226, 214], [226, 210, 186], [214, 200, 186], [236, 232, 226], [220, 196, 168], [204, 206, 204], [228, 214, 196]] as const;
const BRICK = [[150, 92, 74], [166, 108, 86], [138, 90, 78], [176, 126, 100], [128, 84, 74]] as const;
const GLASS = [[92, 112, 130], [110, 128, 142], [78, 98, 112], [132, 142, 150], [98, 110, 118]] as const;
const HALL = [[176, 180, 182], [196, 196, 192], [158, 166, 172], [186, 178, 168]] as const;
/** A stall, a shelter or a shed. */
const STALL = [[66, 84, 76], [92, 96, 98], [112, 92, 72], [74, 78, 84], [104, 110, 104]] as const;
const TILES = [[132, 78, 60], [112, 74, 64], [96, 92, 92], [140, 92, 70], [84, 82, 84]] as const;
const FLAT = [[122, 122, 122], [138, 136, 132], [106, 110, 116], [150, 146, 140], [116, 112, 108]] as const;
const pick = (all: ReadonlyArray<readonly number[]>, seed: number): readonly number[] => all[Math.floor(seed * all.length) % all.length]!;
function inkOf(text: unknown): readonly number[] | null {
  if (typeof text !== 'string') return null;
  const hex = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(text.trim());
  if (hex === null) return ({ white: [232, 230, 226], beige: [222, 208, 184], grey: [150, 150, 150], gray: [150, 150, 150], brown: [124, 92, 70], red: [150, 76, 66], yellow: [222, 196, 130], black: [56, 56, 60], brick: [150, 92, 74], lightgrey: [190, 190, 190], silver: [186, 190, 194], blue: [96, 120, 156], green: [110, 134, 104], orange: [200, 134, 84], tan: [204, 182, 148], cream: [234, 226, 204], pink: [220, 176, 168] } as Readonly<Record<string, readonly number[]>>)[text.trim().toLowerCase()] ?? null;
  const long = hex[1]!.length === 3 ? [...hex[1]!].map((one) => one + one).join('') : hex[1]!;
  return [0, 2, 4].map((i) => Number.parseInt(long.slice(i, i + 2), 16));
}
/** Cut off at the edge of the square, since the next one has the rest. */
export function within(ring: Float32Array, extent: number): Float32Array {
  let out: number[] = Array.from(ring);
  for (const [axis, edge, keep] of [[0, 0, 1], [0, extent, -1], [1, 0, 1], [1, extent, -1]] as const) {
    const given = out;
    if (!given.some((one, i) => i % 2 === axis && (one - edge) * keep < 0)) continue;
    out = [];
    for (let i = 0, j = given.length - 2; i < given.length; j = i, i += 2) {
      const [a, b] = [(given[j + axis]! - edge) * keep, (given[i + axis]! - edge) * keep];
      if (a >= 0 !== b >= 0) { const t = a / (a - b); out.push(given[j]! + (given[i]! - given[j]!) * t, given[j + 1]! + (given[i + 1]! - given[j + 1]!) * t); }
      if (b >= 0) out.push(given[i]!, given[i + 1]!);
    }
  }
  return Float32Array.from(out);
}
/** Of the heights around it that somebody did write down. */
const middle = (all: number[]): number => { all.sort((a, b) => a - b); return all[all.length >> 1]!; };
const GRID = 10;

/** `ground` is how high the land is, in metres, at a part of the square across and down. */
export function cityOf(bytes: Uint8Array, square: Square, ground: (across: number, down: number) => number = () => 0): City {
  const layers = layersOf(bytes, LAYERS);
  const { x, y, z } = square;
  const [lon0, lat0] = [lonOf(x + 0.5, z), latOf(y + 0.5, z)];
  const wide = (360 / 2 ** z) * RAD * RADIUS * 1_000;
  /** From the square's own units to metres from its middle. */
  const metres = (extent: number) => (px: number, py: number): readonly [number, number] => { const lat = latOf(y + py / extent, z); return [(px / extent - 0.5) * wide * Math.cos(lat * RAD), (lat - lat0) * RAD * RADIUS * 1_000]; };
  const placeOf = (east: number, north: number) => { const latitude = lat0 + north / (RADIUS * 1_000) / RAD; return { latitude, longitude: lon0 + east / (RADIUS * 1_000 * Math.cos(latitude * RAD)) / RAD }; };

  /* ------------------------------------------------ houses ------------------------------------------------ */
  const houses = layers.get('building');
  interface One { readonly rings: readonly Float32Array[]; readonly area: number; readonly box: readonly [number, number, number, number]; high: number; readonly foot: number; readonly ink: readonly number[] | null; readonly unknown: boolean }
  const all: One[] = [];
  const known: number[][] = Array.from({ length: GRID * GRID }, () => []);
  const extent = houses?.extent ?? 4_096;
  const to = metres(extent);
  const scale = (wide * Math.cos(lat0 * RAD)) / extent;
  for (const one of houses?.features ?? []) {
    if (one.type !== 3 || one.about['hide_3d'] === true) continue;
    const high = Number(one.about['render_height'] ?? 5);
    const foot = Math.max(0, Number(one.about['render_min_height'] ?? 0));
    if (!Number.isFinite(high) || !Number.isFinite(foot) || high <= foot || high > 1_200) continue;
    for (const shape of outlines(one.parts)) {
      const rings = shape.map((ring) => within(ring, extent)).filter((ring) => ring.length >= 6);
      const outer = rings[0];
      if (outer === undefined) continue;
      const area = Math.abs(turnOf(outer)) * scale * scale;
      if (area < 3) continue;
      const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < outer.length; i += 2) { box[0] = Math.min(box[0], outer[i]!); box[1] = Math.min(box[1], outer[i + 1]!); box[2] = Math.max(box[2], outer[i]!); box[3] = Math.max(box[3], outer[i + 1]!); }
      const unknown = high === 5 && foot === 0;
      const cell = Math.min(GRID - 1, Math.floor(((box[0] + box[2]) / 2 / extent) * GRID)) + GRID * Math.min(GRID - 1, Math.floor(((box[1] + box[3]) / 2 / extent) * GRID));
      // Small things say nothing of how high a house is there.
      if (!unknown && foot === 0 && area > 35) known[cell]?.push(high);
      all.push({ rings, area, box, high, foot, ink: inkOf(one.about['colour']), unknown });
    }
  }
  let guessed = 0;
  const usual = known.map((_, cell) => {
    for (let reach = 1; reach <= 3; reach += 1) { const near: number[] = []; for (let dy = -reach; dy <= reach; dy += 1) for (let dx = -reach; dx <= reach; dx += 1) { const [cx, cy] = [(cell % GRID) + dx, Math.floor(cell / GRID) + dy]; if (cx >= 0 && cy >= 0 && cx < GRID && cy < GRID) near.push(...known[cx + cy * GRID]!); } if (near.length >= 8) return middle(near); }
    return 0;
  });
  for (const one of all) {
    if (!one.unknown) continue;
    guessed += 1;
    const [mx, my] = [(one.box[0] + one.box[2]) / 2, (one.box[1] + one.box[3]) / 2];
    const like = usual[Math.min(GRID - 1, Math.max(0, Math.floor((mx / extent) * GRID))) + GRID * Math.min(GRID - 1, Math.max(0, Math.floor((my / extent) * GRID)))] ?? 0;
    const seed = chance(Math.round(one.box[0]) + x * 7, Math.round(one.box[1]) + y * 13);
    one.high = one.area < 32 ? 2.6 + seed * 0.8 : like > 0 ? Math.max(3.4, like * (one.area < 90 ? 0.62 : 0.86 + 0.22 * seed)) : one.area < 260 ? 5.6 + seed * 2.6 : one.area < 1_500 ? 7.5 + seed * 4 : 8.5;
  }
  /** How much of the land is built on, round each house. Where that is a good part of it there is stone between them and not grass. */
  const built = new Float32Array(GRID * GRID);
  const cellOf = (one: One) => Math.min(GRID - 1, Math.max(0, Math.floor(((one.box[0] + one.box[2]) / 2 / extent) * GRID))) + GRID * Math.min(GRID - 1, Math.max(0, Math.floor(((one.box[1] + one.box[3]) / 2 / extent) * GRID)));
  for (const one of all) if (one.foot === 0) built[cellOf(one)]! += one.area / ((extent * scale) / GRID) ** 2;
  const walls: number[] = [];
  const wallInk: number[] = [];
  const roofs: number[] = [];
  const roofInk: number[] = [];
  const roofOrder: number[] = [];
  let top = 0;
  for (const one of all) {
    const [mx, my] = [(one.box[0] + one.box[2]) / 2, (one.box[1] + one.box[3]) / 2];
    // On a slope a house stands on its lowest corner, and reaches as high as if it stood on the middle.
    const at = ground(mx / extent, my / extent);
    let low = at;
    for (const [px, py] of [[one.box[0], one.box[1]], [one.box[2], one.box[1]], [one.box[2], one.box[3]], [one.box[0], one.box[3]]] as const) low = Math.min(low, ground(px / extent, py / extent));
    const seed = chance(Math.round(one.box[0]) + x * 7, Math.round(one.box[1]) + y * 13);
    const other = chance(Math.round(one.box[3]) + x * 3, Math.round(one.box[0]) + y * 5);
    const rise = one.high - one.foot;
    const kind = one.area < 32 && one.high < 5 ? KINDS.shed : one.high > 42 ? KINDS.tower : one.area > 1_800 && one.high < 17 ? KINDS.hall : one.high < 11.5 && one.area < 420 ? KINDS.house : KINDS.block;
    const ink = one.ink ?? pick(kind === KINDS.shed ? STALL : kind === KINDS.tower ? (other < 0.66 ? GLASS : PLASTER) : kind === KINDS.hall ? HALL : kind === KINDS.house ? (other < 0.28 ? BRICK : PLASTER) : other < 0.5 ? STONE : other < 0.84 ? PLASTER : BRICK, seed);
    top = Math.max(top, at + one.high);
    const foot = one.foot > 0 ? at + one.foot : low - 4;
    // A flat roof has a rim round it.
    const rim = kind === KINDS.block || kind === KINDS.tower || kind === KINDS.hall ? (rise > 6 ? 0.55 : 0.25) : 0;
    const id = Math.floor(seed * 65_535);
    const points: number[] = [];
    for (const ring of one.rings) {
      const many = ring.length / 2;
      const line: Array<readonly [number, number]> = [];
      for (let i = 0; i < many; i += 1) line.push(to(ring[i * 2]!, ring[i * 2 + 1]!));
      for (const p of line) points.push(p[0], p[1]);
      // Outlines go round with the house on their left here and holes with it on their right, which is the same side of the wall.
      const edge = (v: number) => v <= 0.01 || v >= extent - 0.01;
      const sides: Array<{ readonly a: readonly [number, number]; readonly b: readonly [number, number]; readonly long: number; readonly turn: number }> = [];
      for (let i = 0; i < many; i += 1) {
        const j = (i + 1) % many;
        const [ax, ay, bx, by] = [ring[i * 2]!, ring[i * 2 + 1]!, ring[j * 2]!, ring[j * 2 + 1]!];
        // Where it was cut at the edge of the square there is no wall. The house goes on in the next.
        if ((edge(ax) && ax === bx) || (edge(ay) && ay === by)) continue;
        const [a, b] = [line[i]!, line[j]!];
        const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (long < 0.06) continue;
        sides.push({ a, b, long, turn: Math.atan2(b[1] - a[1], b[0] - a[0]) });
      }
      // A round front is many short walls, and its windows go on round it.
      for (let i = 0; i < sides.length;) {
        let [j, long] = [i + 1, sides[i]!.long];
        while (j < sides.length) { const d = Math.abs(((sides[j]!.turn - sides[j - 1]!.turn + 9.42478) % 6.283185) - 3.14159265); if (d > 0.42) break; long += sides[j]!.long; j += 1; }
        let along = 0;
        for (; i < j; i += 1) { const { a, b, long: l } = sides[i]!; walls.push(a[0], a[1], b[0], b[1], at, foot, at + one.high + rim, along, long, id); wallInk.push(ink[0]!, ink[1]!, ink[2]!, kind); along += l; }
      }
    }
    const from = roofs.length / ROOF;
    const many = points.length / 2;
    const slate = pick(kind === KINDS.house || kind === KINDS.shed ? TILES : FLAT, other);
    const [outer] = one.rings;
    if (kind === KINDS.house && one.rings.length === 1 && outer!.length === 8 && rise > 3) {
      // Four corners and not high: a roof with a ridge along the longer way, as most such houses have.
      const p = [0, 1, 2, 3].map((i) => [points[i * 2]!, points[i * 2 + 1]!] as const);
      const long = (i: number) => Math.hypot(p[(i + 1) % 4]![0] - p[i]![0], p[(i + 1) % 4]![1] - p[i]![1]);
      const turned = long(0) + long(2) < long(1) + long(3) ? 1 : 0;
      const c = [0, 1, 2, 3].map((i) => p[(i + turned) % 4]!);
      const short = (Math.hypot(c[2]![0] - c[1]![0], c[2]![1] - c[1]![1]) + Math.hypot(c[3]![0] - c[0]![0], c[3]![1] - c[0]![1])) / 2;
      const up = Math.min(3.4, short * 0.34);
      const eaves = at + one.high - up * 0.55;
      const ridge = eaves + up;
      const r0 = [(c[1]![0] + c[2]![0]) / 2, (c[1]![1] + c[2]![1]) / 2] as const;
      const r1 = [(c[3]![0] + c[0]![0]) / 2, (c[3]![1] + c[0]![1]) / 2] as const;
      const face = (corners: ReadonlyArray<readonly [number, number, number]>, colour: readonly number[], what: number) => {
        const k = roofs.length / ROOF;
        const [a, b, d] = [corners[0]!, corners[1]!, corners[2]!];
        const [u, v] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]]];
        let n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
        const size = Math.hypot(...n) || 1;
        n = n.map((w) => w / size);
        if (what === 8 && n[2]! < 0) n = n.map((w) => -w);
        // The end of a house looks away from its middle.
        if (what !== 8) { const [cx, cy] = [(r0[0] + r1[0]) / 2, (r0[1] + r1[1]) / 2]; if (n[0]! * (a[0] - cx) + n[1]! * (a[1] - cy) < 0) n = n.map((w) => -w); }
        for (const q of corners) { roofs.push(q[0], q[1], q[2], at); roofInk.push(colour[0]!, colour[1]!, colour[2]!, what, Math.round(n[0]! * 127) & 255, Math.round(n[1]! * 127) & 255, Math.round(n[2]! * 127) & 255, 0); }
        for (let t = 1; t + 1 < corners.length; t += 1) roofOrder.push(k, k + t, k + t + 1);
      };
      const e = (q: readonly [number, number]): readonly [number, number, number] => [q[0], q[1], eaves];
      const r = (q: readonly [number, number]): readonly [number, number, number] => [q[0], q[1], ridge];
      face([e(c[0]!), e(c[1]!), r(r0), r(r1)], slate, 8);
      face([e(c[2]!), e(c[3]!), r(r1), r(r0)], slate, 8);
      face([e(c[1]!), e(c[2]!), r(r0)], ink, 9);
      face([e(c[3]!), e(c[0]!), r(r1)], ink, 9);
      // Its walls end where the roof begins.
      for (let i = walls.length - WALL; i >= 0 && walls[i + 9] === id && walls[i + 6] === at + one.high; i -= WALL) walls[i + 6] = eaves;
      continue;
    }
    for (let i = 0; i < many; i += 1) { roofs.push(points[i * 2]!, points[i * 2 + 1]!, at + one.high, at); roofInk.push(slate[0]!, slate[1]!, slate[2]!, kind, 0, 0, 127, 0); }
    const holes: number[][] = [];
    let k = one.rings[0]!.length;
    for (const ring of one.rings.slice(1)) { holes.push(points.slice(k, k + ring.length)); k += ring.length; }
    for (const i of triangles(points.slice(0, one.rings[0]!.length), holes)) roofOrder.push(from + i);
  }

  /* ------------------------------------------------ the ground ------------------------------------------------ */
  const strokes: Stroke[] = [];
  const roads: Road[] = [];
  const boxOf = (parts: readonly Float32Array[]): [number, number, number, number] => { const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]; for (const part of parts) for (let i = 0; i < part.length; i += 2) { box[0] = Math.min(box[0], part[i]!); box[1] = Math.min(box[1], part[i + 1]!); box[2] = Math.max(box[2], part[i]!); box[3] = Math.max(box[3], part[i + 1]!); } return box; };
  const put = (what: Look, metresWide: number, one: Feature, over: number, size: number) => { const parts = size === 4_096 ? one.parts : one.parts.map((part) => part.map((v) => (v / size) * 4_096)); strokes.push({ look: look(what), wide: metresWide, parts, box: boxOf(parts), over }); };
  for (const [name, layer] of layers) {
    const size = layer.extent;
    if (name === 'landcover' || name === 'landuse') { for (const one of layer.features) { const what = GROUND[`${name} ${String(one.about['class'])}`]; if (one.type === 3 && what !== undefined) put(one.about['subclass'] === 'park' || one.about['subclass'] === 'garden' ? 'park' : what, 0, one, name === 'landuse' ? 1 : 2, size); } } else if (name === 'park') { for (const one of layer.features) if (one.type === 3 && one.about['class'] !== 'national_park') put('park', 0, one, 0, size); } else if (name === 'water') { for (const one of layer.features) if (one.type === 3 && one.about['brunnel'] !== 'tunnel') put('water', 0, one, 3, size); } else if (name === 'waterway') { for (const one of layer.features) if (one.type === 2 && one.about['brunnel'] !== 'tunnel') put('stream', one.about['class'] === 'river' ? 12 : one.about['class'] === 'canal' ? 8 : 2, one, 3, size); } else if (name === 'aeroway') { for (const one of layer.features) if (one.type === 3) put('runway', 0, one, 4, size); else if (one.type === 2) put('runway', one.about['class'] === 'runway' ? 45 : 18, one, 4, size); } else if (name === 'transportation') {
      const metre = metres(size);
      for (const one of layer.features) {
        if (one.about['brunnel'] === 'tunnel' || one.about['indoor'] === 1 || one.about['indoor'] === true) continue;
        const kind = String(one.about['class']).replace(/_construction$/, '');
        const how = WIDE[kind];
        if (how === undefined || one.about['subclass'] === 'subway' || one.about['subclass'] === 'corridor') continue;
        const walked = one.about['subclass'] === 'pedestrian' || one.about['subclass'] === 'platform';
        const over = 10 + how[2] + 20 * Math.max(-1, Math.min(5, Number(one.about['layer'] ?? 0) || 0)) + (one.about['brunnel'] === 'bridge' ? 12 : 0);
        if (one.type === 3) { put(kind === 'pier' ? 'pier' : 'plaza', 0, one, 5, size); continue; }
        const across = how[1] * (one.about['ramp'] === 1 && kind !== 'path' ? 0.55 : 1) * (one.about['service'] === 'alley' || one.about['service'] === 'driveway' || one.about['service'] === 'parking_aisle' ? 0.8 : 1);
        put(walked ? 'plaza' : how[0], walked ? 5 : across, one, over, size);
        if (kind === 'rail' || kind === 'transit' || kind === 'pier') continue;
        for (const part of one.parts) { const line = new Float32Array(part.length); for (let i = 0; i < part.length; i += 2) { const p = metre(part[i]!, part[i + 1]!); line[i] = p[0]; line[i + 1] = p[1]; } roads.push({ line, wide: walked ? 5 : across, cars: kind !== 'path' && kind !== 'track' }); }
      }
    }
  }
  const close = all.filter((one) => one.foot === 0 && one.area > 40 && built[cellOf(one)]! > 0.2);
  if (close.length > 0) put('paved', 11, { type: 3, about: {}, parts: close.map((one) => one.rings[0]!) }, -5, extent);
  if (houses !== undefined) put('foot', 0, { type: 3, about: {}, parts: all.flatMap((one) => one.rings) }, 6, extent);
  strokes.sort((a, b) => a.over - b.over);

  const trees = treesOf(strokes, square, scale * (extent / 4_096), ground, metres(4_096));

  /* ------------------------------------------------ what it is called ------------------------------------------------ */
  const names: Name[] = [];
  const said = new Set<string>();
  const call = (text: unknown, what: Name['what'], east: number, north: number, rank: number, high: number) => { if (typeof text !== 'string' || text.trim() === '' || text.length > 60) return; const key = what === 'street' ? `${text} ${Math.round(east / 260)} ${Math.round(north / 260)}` : `${text} ${Math.round(east / 80)} ${Math.round(north / 80)}`; if (said.has(key)) return; said.add(key); names.push({ text: text.trim(), what, east, north, rank, high: high / 1_000, ...placeOf(east, north) }); };
  /** In English where somebody has written that, and otherwise as it is called there. What the map makes of Japanese by itself is Chinese, and wrong. */
  const english = (about: Feature['about']) => about['name_en'] ?? about['name:en'] ?? about['name'];
  for (const [name, layer] of layers) {
    const metre = metres(layer.extent);
    const inTile = (px: number, py: number) => px >= 0 && py >= 0 && px < layer.extent && py < layer.extent;
    if (name === 'transportation_name') for (const one of layer.features) {
      if (one.type !== 2 || one.about['brunnel'] === 'tunnel') continue;
      let [best, long] = [one.parts[0]!, 0];
      for (const part of one.parts) { let sum = 0; for (let i = 2; i < part.length; i += 2) sum += Math.hypot(part[i]! - part[i - 2]!, part[i + 1]! - part[i - 1]!); if (sum > long) { long = sum; best = part; } }
      let left = long / 2;
      for (let i = 2; i < best.length; i += 2) { const step = Math.hypot(best[i]! - best[i - 2]!, best[i + 1]! - best[i - 1]!); if (left > step) { left -= step; continue; } const t = step === 0 ? 0 : left / step; const [px, py] = [best[i - 2]! + (best[i]! - best[i - 2]!) * t, best[i - 1]! + (best[i + 1]! - best[i - 1]!) * t]; if (inTile(px, py)) { const p = metre(px, py); const sort = WIDE[String(one.about['class'])]; call(english(one.about), 'street', p[0], p[1], 40 - (sort?.[2] ?? 0) * 3, ground(px / layer.extent, py / layer.extent)); } break; }
    }
    if (name === 'poi' || name === 'place' || name === 'water_name' || name === 'mountain_peak' || name === 'aerodrome_label') for (const one of layer.features) {
      if (one.type !== 1) continue;
      const [px, py] = [one.parts[0]![0]!, one.parts[0]![1]!];
      if (!inTile(px, py)) continue;
      const rank = Number(one.about['rank'] ?? 50);
      const kind = String(one.about['class']);
      if (name === 'poi' && !(SIGHTS.has(kind) ? rank < 160 : USEFUL.has(kind) ? rank < 60 : rank <= 12)) continue;
      const p = metre(px, py);
      call(english(one.about), name === 'place' ? 'place' : name === 'water_name' ? 'water' : 'sight', p[0], p[1], name === 'place' ? 2 : name === 'poi' ? (SIGHTS.has(kind) ? 12 + rank * 0.25 : USEFUL.has(kind) ? 26 + rank * 0.5 : 34 + rank) : 8, ground(px / layer.extent, py / layer.extent));
    }
  }
  names.sort((a, b) => a.rank - b.rank);
  return {
    square, walls: Float32Array.from(walls), wallInk: Uint8Array.from(wallInk), roofs: Float32Array.from(roofs), roofInk: Uint8Array.from(roofInk), roofOrder: Uint32Array.from(roofOrder), trees,
    strokes, roads, names: names.slice(0, 700), houses: all.length, guessed, top,
  };
}
/** The square in cells of a few metres, and which of them something is on already. */
class Ground {
  static readonly SIDE = 700;
  readonly #on = new Uint8Array(Ground.SIDE * Ground.SIDE);
  readonly #each = 4_096 / Ground.SIDE;
  free(x: number, y: number): boolean { const [i, j] = [Math.floor(x / this.#each), Math.floor(y / this.#each)]; return i >= 0 && j >= 0 && i < Ground.SIDE && j < Ground.SIDE && this.#on[j * Ground.SIDE + i] === 0; }
  take(x: number, y: number, round: number): void { const r = Math.max(0, round / this.#each); const [ci, cj] = [x / this.#each, y / this.#each]; for (let j = Math.max(0, Math.floor(cj - r)); j <= Math.min(Ground.SIDE - 1, Math.floor(cj + r)); j += 1) for (let i = Math.max(0, Math.floor(ci - r)); i <= Math.min(Ground.SIDE - 1, Math.floor(ci + r)); i += 1) this.#on[j * Ground.SIDE + i] = 1; }
  line(part: Float32Array, wide: number): void { for (let i = 2; i < part.length; i += 2) { const [ax, ay, bx, by] = [part[i - 2]!, part[i - 1]!, part[i]!, part[i + 1]!]; const many = Math.min(4_000, Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / this.#each))); for (let k = 0; k <= many; k += 1) this.take(ax + ((bx - ax) * k) / many, ay + ((by - ay) * k) / many, wide / 2); } }
  /** All that is inside a shape, row by row, holes and all. */
  area(parts: readonly Float32Array[]): void {
    const rows = new Map<number, number[]>();
    for (const part of parts) for (let i = 0, j = part.length - 2; i < part.length; j = i, i += 2) {
      const [ax, ay, bx, by] = [part[j]!, part[j + 1]!, part[i]!, part[i + 1]!];
      if (ay === by) continue;
      const [low, high] = [Math.min(ay, by), Math.max(ay, by)];
      for (let row = Math.max(0, Math.ceil(low / this.#each - 0.5)); row < Ground.SIDE && (row + 0.5) * this.#each < high; row += 1) { const at = ax + (((row + 0.5) * this.#each - ay) / (by - ay)) * (bx - ax); const had = rows.get(row); if (had === undefined) rows.set(row, [at]); else had.push(at); }
    }
    for (const [row, all] of rows) { all.sort((a, b) => a - b); for (let k = 0; k + 1 < all.length; k += 2) for (let i = Math.max(0, Math.round(all[k]! / this.#each)); i < Math.min(Ground.SIDE, Math.round(all[k + 1]! / this.#each)); i += 1) this.#on[row * Ground.SIDE + i] = 1; }
  }
}
const inShape = (parts: readonly Float32Array[], x: number, y: number): boolean => { let inside = false; for (const part of parts) for (let i = 0, j = part.length - 2; i < part.length; j = i, i += 2) { const [ay, by] = [part[i + 1]!, part[j + 1]!]; if (ay > y !== by > y && x < ((part[j]! - part[i]!) * (y - ay)) / (by - ay) + part[i]!) inside = !inside; } return inside; };
/** `unit` is how many metres one of the square's own units is. */
function treesOf(strokes: readonly Stroke[], { x, y }: Square, unit: number, ground: (across: number, down: number) => number, metre: (px: number, py: number) => readonly [number, number]): Float32Array {
  const green = strokes.filter((one) => one.wide === 0 && APART[LOOKS[one.look]!] !== undefined);
  if (green.length === 0) return new Float32Array(0);
  // Nothing grows in a street, in the water, or through a roof.
  const taken = new Ground();
  for (const one of strokes) { const name = LOOKS[one.look]!; if (name === 'paved') continue; if (one.wide > 0) for (const part of one.parts) taken.line(part, (one.wide + 2.4) / unit); else if (name === 'water' || name === 'foot' || name === 'plaza' || name === 'pitch' || name === 'runway' || name === 'sand' || name === 'ice') { if (name === 'foot') for (const part of one.parts) { taken.area([part]); taken.line(part, 3 / unit); } else taken.area(one.parts); } }
  const out: number[] = [];
  // Woods first, if there is not room for all of them.
  for (const one of [...green].sort((a, b) => APART[LOOKS[a.look]!]! - APART[LOOKS[b.look]!]!)) {
    const name = LOOKS[one.look]!;
    const apart = APART[name]! / unit;
    const [x0, y0, x1, y1] = [Math.max(0, one.box[0]), Math.max(0, one.box[1]), Math.min(4_096, one.box[2]), Math.min(4_096, one.box[3])];
    for (let j = Math.floor(y0 / apart); j * apart < y1; j += 1) for (let i = Math.floor(x0 / apart); i * apart < x1; i += 1) {
      if (out.length / TREE >= MOST_TREES) return Float32Array.from(out);
      const [a, b, c] = [chance(i + x * 31, j + y * 17), chance(j * 3 + x, i * 7 + y), chance(i * 5 + y, j * 11 + x)];
      // On a lawn they stand in twos and threes, with room between.
      if (name !== 'wood' && chance(Math.floor(i / 4) + x, Math.floor(j / 4) + y * 3) < 0.38) continue;
      const [px, py] = [(i + 0.1 + a * 0.8) * apart, (j + 0.1 + b * 0.8) * apart];
      if (px < 0 || py < 0 || px >= 4_096 || py >= 4_096 || !taken.free(px, py) || !inShape(one.parts, px, py)) continue;
      const p = metre(px, py);
      out.push(p[0], p[1], ground(px / 4_096, py / 4_096), (name === 'wood' ? 10 : 7.5) + c * (name === 'wood' ? 9 : 6.5), Math.floor(a * 97) + b);
      if (name !== 'wood') taken.take(px, py, 3.5 / unit);
    }
  }
  return Float32Array.from(out);
}
/** How far one can see from there along a street before there is a house in the way, in metres. */
export function openView(walls: Float32Array, east: number, north: number, heading: number, most = 400): number {
  const [dx, dy] = [Math.sin(heading * RAD), Math.cos(heading * RAD)];
  let near = most;
  for (let i = 0; i < walls.length; i += WALL) {
    // Above one's head there may be a house over the street.
    if (walls[i + 5]! - walls[i + 4]! > 3 || walls[i + 6]! - walls[i + 4]! < 1.6) continue;
    const [ax, ay] = [walls[i]! - east, walls[i + 1]! - north];
    const [ex, ey] = [walls[i + 2]! - walls[i]!, walls[i + 3]! - walls[i + 1]!];
    const turn = dx * ey - dy * ex;
    if (Math.abs(turn) < 1e-9) continue;
    const t = (ax * ey - ay * ex) / turn;
    if (t <= 0 || t >= near) continue;
    const u = (ax * dy - ay * dx) / turn;
    if (u >= 0 && u <= 1) near = t;
  }
  return near;
}
/** Whether there is a house round a place, or over it. */
export function indoors(walls: Float32Array, east: number, north: number): boolean {
  let inside = false;
  for (let i = 0; i < walls.length; i += WALL) {
    if (walls[i + 6]! - walls[i + 4]! < 1.6) continue;
    const [ay, by] = [walls[i + 1]!, walls[i + 3]!];
    if (ay > north === by > north) continue;
    if (walls[i]! + ((north - ay) / (by - ay)) * (walls[i + 2]! - walls[i]!) > east) inside = !inside;
  }
  return inside;
}
export interface Standing { readonly east: number; readonly north: number; /** Degrees from north, along the street. */ readonly heading: number; readonly off: number; readonly wide: number }
/** The nearest street to a place in metres from the middle, where on it, and which way it goes. A wide one is worth a few steps more than a lane. */
export function nearestRoad(roads: readonly Road[], east: number, north: number, cars = true, most = Infinity): Standing | null { return roadsNear(roads, east, north, cars, most, false)[0]?.at ?? null; }
function roadsNear(roads: readonly Road[], east: number, north: number, cars: boolean, most: number, along: boolean): Array<{ readonly at: Standing; readonly cost: number }> {
  const out: Array<{ at: Standing; cost: number }> = [];
  let least = Infinity;
  for (const road of roads) {
    if (cars && !road.cars) continue;
    const { line } = road;
    for (let i = 2; i < line.length; i += 2) {
      const [ax, ay, bx, by] = [line[i - 2]!, line[i - 1]!, line[i]!, line[i + 1]!];
      const [dx, dy] = [bx - ax, by - ay];
      const size = dx * dx + dy * dy;
      if (size < 1) continue;
      const t = Math.max(0, Math.min(1, ((east - ax) * dx + (north - ay) * dy) / size));
      const long = Math.sqrt(size);
      // For one who looks for somewhere to stand, a few steps on along it will do as well.
      for (const s of along ? [0, -14, 14, -30, 30, -52, 52] : [0]) {
        const u = t + s / long;
        if (u < 0 || u > 1) continue;
        const [px, py] = [ax + dx * u, ay + dy * u];
        const off = Math.hypot(east - px, north - py);
        const cost = off - road.wide * 2.2;
        if (off > most || (!along && cost >= least)) continue;
        least = Math.min(least, cost);
        out.push({ cost, at: { east: px, north: py, off, wide: road.wide, heading: ((Math.atan2(dx, dy) / RAD) + 360) % 360 } });
      }
    }
  }
  return out.sort((a, b) => a.cost - b.cost);
}
/** Where in a street to stand, and which way to look: outdoors, not in a corner, and along it as far as can be seen. `facing` is which way one looks already. */
export function standIn({ roads, walls }: Pick<City, 'roads' | 'walls'>, east: number, north: number, facing: number | null = null): Standing | null {
  for (const cars of [true, false]) {
    const near: Array<{ readonly at: Standing; readonly cost: number }> = [];
    for (const one of roadsNear(roads, east, north, cars, 220, true)) { if (near.every(({ at }) => Math.hypot(at.east - one.at.east, at.north - one.at.north) > 9)) near.push(one); if (near.length >= 22) break; }
    let best: Standing | null = null;
    let least = Infinity;
    for (const { at, cost } of near) {
      if (cost > least) break;
      if (indoors(walls, at.east, at.north)) continue;
      const ways = [at.heading, (at.heading + 180) % 360].map((heading) => ({ heading, open: openView(walls, at.east, at.north, heading, 160) })).sort((a, b) => b.open - a.open);
      const liked = facing === null ? ways[0]! : ways.find(({ heading, open }) => Math.abs(((heading - facing + 540) % 360) - 180) >= 90 === false && open > 34) ?? ways[0]!;
      const sum = cost + (160 - liked.open) * 0.5;
      if (sum < least) { least = sum; best = { ...at, heading: liked.heading }; }
    }
    if (best !== null) return best;
  }
  return null;
}
/** From metres from the middle of a square to where that is. */
export function placeIn({ x, y, z }: Square, east: number, north: number): { readonly latitude: number; readonly longitude: number } { const latitude = latOf(y + 0.5, z) + north / (RADIUS * 1_000) / RAD; return { latitude, longitude: lonOf(x + 0.5, z) + east / (RADIUS * 1_000 * Math.cos(latitude * RAD)) / RAD }; }
export function metresIn({ x, y, z }: Square, latitude: number, longitude: number): readonly [number, number] { return [(longitude - lonOf(x + 0.5, z)) * RAD * RADIUS * 1_000 * Math.cos(latitude * RAD), (latitude - latOf(y + 0.5, z)) * RAD * RADIUS * 1_000]; }
