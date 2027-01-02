import { CannotOpen, facing, STILL, type Piece, type Skin, type Solid } from './solid.js';

/**
 * A thing, described in simple shapes that are added together and cut out of one another.
 *
 * It is data and never a program: a model writes it, and everything in it is checked. All
 * lengths are millimetres, and up is y.
 */
export type Shape = 'box' | 'ball' | 'can' | 'cone' | 'ring' | 'pill' | 'prism';
export interface Part {
  readonly shape: Shape;
  /** Box: across, up, through. Ball: across. Can and prism: across, up. Cone: across below, up, across above. Ring: across, how thick. Pill: across, long. */
  readonly size: readonly number[];
  readonly at: readonly [number, number, number];
  /** Degrees about x, then y, then z. */
  readonly turn: readonly [number, number, number];
  /** How rounded its edges are. */
  readonly round: number;
  /** Taken away from what is there, and not added to it. */
  readonly cut: boolean;
  /** How softly it runs into what it touches. */
  readonly blend: number;
  readonly colour: string;
  /** For a prism: how many sides. */
  readonly sides: number;
  /** So many of it, going round the upright through the middle. */
  readonly times: number;
}
export interface Recipe { readonly name: string; readonly parts: readonly Part[] }
export const MOST_PARTS = 60;
const SHAPES: ReadonlyArray<Shape> = ['box', 'ball', 'can', 'cone', 'ring', 'pill', 'prism'];
const NEEDS: Readonly<Record<Shape, number>> = { box: 3, ball: 1, can: 2, cone: 3, ring: 2, pill: 2, prism: 2 };
/** As it was written by a model, if there is sense in it. Words where there is not. */
export function readRecipe(said: string): Recipe | string {
  const from = said.indexOf('{');
  const to = said.lastIndexOf('}');
  if (from < 0 || to <= from) return 'There was no shape in what came back.';
  let it: unknown;
  try { it = JSON.parse(said.slice(from, to + 1)); } catch { return 'What came back was not written as it should be.'; }
  const { name, parts } = (it ?? {}) as { name?: unknown; parts?: unknown };
  if (!Array.isArray(parts) || parts.length === 0) return 'There was no shape in what came back.';
  if (parts.length > MOST_PARTS) return `It was in ${parts.length} parts, which is more than I can put together.`;
  const out: Part[] = [];
  for (const one of parts as unknown[]) {
    const p = (one ?? {}) as Record<string, unknown>;
    const shape = SHAPES.find((each) => each === p['shape']);
    const numbers = (key: string, many: number): number[] | null => { const all = p[key]; return Array.isArray(all) && all.length >= many && all.slice(0, Math.max(many, 3)).every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 5_000) ? (all as number[]).slice(0, 3) : null; };
    if (shape === undefined) return `One of its parts was a ${String(p['shape']).slice(0, 20)}, which I do not know how to make.`;
    const size = numbers('size', NEEDS[shape]);
    if (size === null || size.slice(0, NEEDS[shape]).some((v) => v < 0) || size[0]! <= 0) return `The size of its ${shape} made no sense.`;
    const n = (key: string, usual: number, least: number, most: number) => { const v = p[key]; return typeof v === 'number' && Number.isFinite(v) ? Math.max(least, Math.min(most, v)) : usual; };
    out.push({ shape, size, at: (numbers('at', 3) ?? [0, 0, 0]) as [number, number, number], turn: (numbers('turn', 3) ?? [0, 0, 0]) as [number, number, number], round: n('round', 0, 0, 500), blend: n('blend', 0, 0, 500), sides: Math.round(n('sides', 6, 3, 24)), times: Math.round(n('times', 1, 1, 48)), cut: p['cut'] === true, colour: /^#[0-9a-f]{6}$/i.test(String(p['colour'])) ? String(p['colour']) : '#b9b2b5' });
  }
  if (out.every((one) => one.cut)) return 'It was all holes, with nothing for them to be in.';
  return { name: typeof name === 'string' && name.trim() !== '' ? name.trim().slice(0, 60) : 'Something made', parts: out };
}

type Far = (x: number, y: number, z: number) => number;
const RAD = Math.PI / 180;
/** How far outside of a part a point is. Less than nought is inside. */
function farFrom(part: Part): Far {
  const [a = 1, b = 1, c = 1] = part.size;
  const { shape, sides } = part;
  const r = Math.min(part.round, ...(shape === 'box' ? [a / 2, b / 2, c / 2] : shape === 'can' || shape === 'prism' ? [a / 2, b / 2] : [Infinity]).map((v) => v * 0.98));
  const flat: Far = shape === 'box' ? (x, y, z) => { const [p, q, s] = [Math.abs(x) - a / 2 + r, Math.abs(y) - b / 2 + r, Math.abs(z) - c / 2 + r]; return Math.hypot(Math.max(p, 0), Math.max(q, 0), Math.max(s, 0)) + Math.min(Math.max(p, q, s), 0) - r; }
    : shape === 'ball' ? (x, y, z) => Math.hypot(x, y, z) - a / 2
      : shape === 'can' ? (x, y, z) => { const [p, q] = [Math.hypot(x, z) - a / 2 + r, Math.abs(y) - b / 2 + r]; return Math.min(Math.max(p, q), 0) + Math.hypot(Math.max(p, 0), Math.max(q, 0)) - r; }
        : shape === 'cone' ? (x, y, z) => { const [r1, r2, h] = [a / 2, c / 2, b / 2]; const q = Math.hypot(x, z); const [kx, ky] = [r2 - r1, 2 * h]; const cx = q - Math.min(q, y < 0 ? r1 : r2); const cy = Math.abs(y) - h; const t = Math.max(0, Math.min(1, ((r2 - q) * kx + (h - y) * ky) / (kx * kx + ky * ky))); const [dx, dy] = [q - r2 + kx * t, y - h + ky * t]; const s = dx < 0 && cy < 0 ? -1 : 1; return s * Math.sqrt(Math.min(cx * cx + cy * cy, dx * dx + dy * dy)); }
          : shape === 'ring' ? (x, y, z) => Math.hypot(Math.hypot(x, z) - (a - b) / 2, y) - b / 2
            : shape === 'pill' ? (x, y, z) => Math.hypot(x, y - Math.max(-Math.max(0, b - a) / 2, Math.min(Math.max(0, b - a) / 2, y)), z) - a / 2
              : (x, y, z) => { const step = Math.PI / sides; const by = Math.atan2(z, x); const k = Math.round(by / (2 * step)) * 2 * step; const [u, v] = [x * Math.cos(k) + z * Math.sin(k), z * Math.cos(k) - x * Math.sin(k)]; const inner = (a / 2) * Math.cos(step); const half = (a / 2) * Math.sin(step); const edge = Math.hypot(u - inner + r, Math.max(0, Math.abs(v) - half + r)) * Math.sign(u - inner + r); const q = Math.abs(y) - b / 2 + r; return Math.min(Math.max(edge, q), 0) + Math.hypot(Math.max(edge, 0), Math.max(q, 0)) - r; };
  const [rx, ry, rz] = part.turn.map((v) => v * RAD) as [number, number, number];
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
  const [ox, oy, oz] = part.at;
  // Undone the other way about: z, then y, then x.
  const one: Far = (x0, y0, z0) => { let [x, y, z] = [x0 - ox, y0 - oy, z0 - oz]; [x, y] = [x * cz + y * sz, y * cz - x * sz]; [x, z] = [x * cy - z * sy, z * cy + x * sy]; [y, z] = [y * cx + z * sx, z * cx - y * sx]; return flat(x, y, z); };
  if (part.times <= 1) return one;
  const all = Array.from({ length: part.times }, (_, i) => { const w = (i / part.times) * 2 * Math.PI; return [Math.cos(w), Math.sin(w)] as const; });
  return (x, y, z) => { let least = Infinity; for (const [c_, s_] of all) least = Math.min(least, one(x * c_ + z * s_, y, z * c_ - x * s_)); return least; };
}
const soft = (a: number, b: number, k: number) => { if (k <= 0) return Math.min(a, b); const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k)); return b * (1 - h) + a * h - k * h * (1 - h); };
/** Parts of one colour, with every later hole cut out of them. */
function fieldOf(parts: readonly Part[], colour: string): { readonly far: Far; readonly low: number[]; readonly high: number[] } {
  const all = parts.map((one) => ({ one, far: farFrom(one) })).filter(({ one }) => one.cut || one.colour === colour);
  const [low, high] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (const { one } of all) if (!one.cut) { const reach = Math.hypot(one.size[0]!, one.size[1] ?? 0, one.shape === 'box' || one.shape === 'cone' ? one.size[2] ?? 0 : one.size[0]!) / 2 + one.blend; const round = one.times > 1 ? Math.hypot(one.at[0], one.at[2]) : 0; [0, 1, 2].forEach((k) => { const at = one.times > 1 && k !== 1 ? 0 : one.at[k]!; const r = reach + (k === 1 ? 0 : round); low[k] = Math.min(low[k]!, at - r); high[k] = Math.max(high[k]!, at + r); }); }
  const far: Far = (x, y, z) => { let d = 1e9; for (const { one, far: f } of all) { const v = f(x, y, z); d = one.cut ? -soft(-d, v, one.blend) : soft(d, v, one.blend); } return d; };
  return { far, low, high };
}
/**
 * The skin of a field, with its edges sharp (dual contouring, Ju and others 2002): a
 * corner goes in each cell that the skin passes through, where the slopes that cross it
 * agree, and not merely in the middle.
 */
export function skinOf(far: Far, low: readonly number[], high: readonly number[], fine: number): { readonly at: Float32Array<ArrayBuffer>; readonly faces: Uint32Array<ArrayBuffer> } {
  const step = Math.max(high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!) / fine;
  // A little off, so that a flat side never lies exactly on the grid.
  const from = [0, 1, 2].map((k) => low[k]! - step * 2.137);
  const [nx, ny, nz] = [0, 1, 2].map((k) => Math.ceil((high[k]! - low[k]!) / step) + 5) as [number, number, number];
  const value = new Float32Array(nx * ny * nz);
  const id = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  for (let k = 0; k < nz; k += 1) for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1) value[id(i, j, k)] = far(from[0]! + i * step, from[1]! + j * step, from[2]! + k * step);
  const at: number[] = [];
  const cell = new Int32Array(nx * ny * nz).fill(-1);
  const e = step * 1e-3;
  const slope = (x: number, y: number, z: number) => { const g = [far(x + e, y, z) - far(x - e, y, z), far(x, y + e, z) - far(x, y - e, z), far(x, y, z + e) - far(x, y, z - e)]; const n = Math.hypot(...g) || 1; return [g[0]! / n, g[1]! / n, g[2]! / n] as const; };
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const;
  for (let k = 0; k + 1 < nz; k += 1) for (let j = 0; j + 1 < ny; j += 1) for (let i = 0; i + 1 < nx; i += 1) {
    const v = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => value[id(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]!);
    const inn = v.reduce((sum, one) => sum + (one < 0 ? 1 : 0), 0);
    if (inn === 0 || inn === 8) continue;
    const hits: Array<readonly [readonly number[], readonly number[]]> = [];
    for (const [a, b] of EDGES) {
      if (v[a]! < 0 === v[b]! < 0) continue;
      let [s, t] = [0, 1];
      const P = (c: number, w: number) => from[w]! + ([i, j, k][w]! + ((c >> w) & 1)) * step;
      const point = (m: number) => [0, 1, 2].map((w) => P(a, w) * (1 - m) + P(b, w) * m);
      for (let turn = 0; turn < 12; turn += 1) { const m = (s + t) / 2; const q = point(m); if (far(q[0]!, q[1]!, q[2]!) < 0 === v[a]! < 0) s = m; else t = m; }
      const q = point((s + t) / 2);
      hits.push([q, slope(q[0]!, q[1]!, q[2]!)]);
    }
    const mean = [0, 1, 2].map((w) => hits.reduce((sum, [q]) => sum + q[w]!, 0) / hits.length);
    // Where all the flats that meet here meet, as nearly as can be, and near to their middle.
    const A = [0.07, 0, 0, 0.07, 0, 0.07];
    const B = [0, 0, 0];
    for (const [q, n] of hits) { const d = n[0]! * (q[0]! - mean[0]!) + n[1]! * (q[1]! - mean[1]!) + n[2]! * (q[2]! - mean[2]!); A[0]! += n[0]! * n[0]!; A[1]! += n[0]! * n[1]!; A[2]! += n[0]! * n[2]!; A[3]! += n[1]! * n[1]!; A[4]! += n[1]! * n[2]!; A[5]! += n[2]! * n[2]!; B[0]! += n[0]! * d; B[1]! += n[1]! * d; B[2]! += n[2]! * d; }
    const [a, b, c, d, f, g] = A as [number, number, number, number, number, number];
    const det = a * (d * g - f * f) - b * (b * g - f * c) + c * (b * f - d * c);
    const X = [((d * g - f * f) * B[0]! + (c * f - b * g) * B[1]! + (b * f - c * d) * B[2]!) / det, ((f * c - b * g) * B[0]! + (a * g - c * c) * B[1]! + (b * c - a * f) * B[2]!) / det, ((b * f - d * c) * B[0]! + (b * c - a * f) * B[1]! + (a * d - b * b) * B[2]!) / det];
    cell[id(i, j, k)] = at.length / 3;
    at.push(...[0, 1, 2].map((w) => { const base = from[w]! + [i, j, k][w]! * step; return Math.max(base, Math.min(base + step, mean[w]! + X[w]!)); }));
  }
  const faces: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) faces.push(a, c, b, a, d, c); else faces.push(a, b, c, a, c, d); };
  for (let k = 1; k + 1 < nz; k += 1) for (let j = 1; j + 1 < ny; j += 1) for (let i = 1; i + 1 < nx; i += 1) {
    const here = value[id(i, j, k)]! < 0;
    if (here !== value[id(i + 1, j, k)]! < 0) quad(cell[id(i, j - 1, k - 1)]!, cell[id(i, j, k - 1)]!, cell[id(i, j, k)]!, cell[id(i, j - 1, k)]!, !here);
    if (here !== value[id(i, j + 1, k)]! < 0) quad(cell[id(i - 1, j, k - 1)]!, cell[id(i - 1, j, k)]!, cell[id(i, j, k)]!, cell[id(i, j, k - 1)]!, !here);
    if (here !== value[id(i, j, k + 1)]! < 0) quad(cell[id(i - 1, j - 1, k)]!, cell[id(i, j - 1, k)]!, cell[id(i, j, k)]!, cell[id(i - 1, j, k)]!, !here);
  }
  return { at: Float32Array.from(at), faces: Uint32Array.from(faces) };
}
const tintOf = (hex: string): [number, number, number] => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2) as [number, number, number];
export function build(recipe: Recipe, fine = 110): Solid {
  const colours = [...new Set(recipe.parts.filter((one) => !one.cut).map((one) => one.colour))];
  const pieces: Piece[] = colours.flatMap((colour) => {
    const { far, low, high } = fieldOf(recipe.parts, colour);
    const { at, faces } = skinOf(far, low, high, colours.length > 4 ? Math.min(80, fine) : fine);
    if (faces.length === 0) return [];
    const it = facing(at, faces, 32);
    const skin: Skin = { name: colour, tint: tintOf(colour), metal: 0, rough: 0.42, through: 0 };
    return [{ name: recipe.name, at: it.at, out: it.out, wrap: null, faces: it.faces, skin, node: 0 }];
  });
  if (pieces.length === 0) throw new CannotOpen('Nothing was left of it once the holes were cut.');
  return { name: recipe.name, pieces, nodes: [STILL], motions: [], mm: 1, notes: ['Victor made this from simple shapes. Look it over before you print it or count on it: nothing has tested how strong it is.'] };
}
/** What a model is told, so that what it writes can be made. */
export const HOW = `You design small physical objects out of simple shapes. Answer with one JSON object and nothing else:
{"name": string, "parts": [{"shape": "box"|"ball"|"can"|"cone"|"ring"|"pill"|"prism", "size": [numbers], "at": [x,y,z], "turn": [degrees about x, y, z], "round": number, "blend": number, "cut": boolean, "colour": "#rrggbb", "sides": number, "times": number}]}
All lengths are millimetres. y is up, and the object stands on y = 0, centred on x = z = 0. "at" is the middle of the shape.
Sizes: box [across x, up y, through z]; ball [diameter]; can [diameter, height] (upright); cone [diameter below, height, diameter above] (upright); ring [outer diameter, thickness] (lies flat); pill [diameter, whole length] (upright); prism [diameter across corners, height] with "sides".
"cut": true takes the shape away from everything listed before it, so list holes after what they are cut from, and make them stick out past the surface. "round" rounds edges. "blend" melts a shape softly into what it touches. "times" repeats a shape evenly round the upright axis.
Parts that belong together must overlap by at least 0.5. Use real sizes. Walls of hollow things are 2 to 4 thick. Use at most 40 parts, and few colours.
Example, a mug: {"name":"Mug","parts":[{"shape":"can","size":[84,95],"at":[0,47.5,0],"round":4,"colour":"#b3202c"},{"shape":"ring","size":[58,11],"at":[50,48,0],"turn":[90,0,0],"blend":4,"colour":"#b3202c"},{"shape":"can","size":[76,95],"at":[0,52,0],"round":6,"cut":true}]}`;
