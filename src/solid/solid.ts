/** What something is made of, as far as it is to be seen. Colours are as light is, and not as a screen shows them. */
export interface Skin { /** Which pattern is drawn into it, and how far light goes in. See surface.ts. */ readonly kind?: number; readonly soft?: number; readonly name: string; readonly tint: readonly [number, number, number]; readonly metal: number; readonly rough: number; readonly through: number; /** A picture wrapped round it. */ readonly picture?: Blob; readonly glow?: readonly [number, number, number] }
/** One piece, drawn in one go. Three numbers for each corner, and three corners for each face. */
export interface Piece { /** How much of the sky each corner sees, 0 to 1: what is in a crease sees little of it. */ readonly open?: Float32Array<ArrayBuffer>; readonly name: string; readonly at: Float32Array<ArrayBuffer>; readonly out: Float32Array<ArrayBuffer>; readonly wrap: Float32Array<ArrayBuffer> | null; readonly faces: Uint32Array<ArrayBuffer>; readonly skin: Skin; /** Which part of the thing it goes with, when those move. */ readonly node: number }
export interface Node { readonly name: string; readonly parent: number; readonly move: readonly number[]; readonly turn: readonly number[]; readonly size: readonly number[] }
export interface Track { /** It has a time of its own, and goes round after so many seconds. */ readonly every?: number; readonly node: number; readonly what: 'move' | 'turn' | 'size'; readonly times: Float32Array; readonly values: Float32Array; readonly jumps: boolean }
export interface Motion { readonly name: string; readonly long: number; readonly tracks: readonly Track[] }
export interface Solid {
  readonly name: string;
  readonly pieces: readonly Piece[];
  readonly nodes: readonly Node[];
  readonly motions: readonly Motion[];
  /** Millimetres in one of its own units, where the kind of file says. Null is for somebody to say. */
  readonly mm: number | null;
  /** Worth telling whoever opened it. */
  readonly notes: readonly string[];
}
export class CannotOpen extends Error {}
export const PLAIN: Skin = { name: 'Plain', tint: [0.60, 0.57, 0.58], metal: 0, rough: 0.48, through: 0 };
export const STILL: Node = { name: '', parent: -1, move: [0, 0, 0], turn: [0, 0, 0, 1], size: [1, 1, 1] };
/** More than this and a screen stops answering while it is read. */
export const MOST_FACES = 4_000_000;

/** Which way each corner faces, from the faces that meet there. Sharp where they turn by more than `crease` degrees. */
export function facing(at: Float32Array<ArrayBuffer>, faces: Uint32Array<ArrayBuffer>, crease = 38): { readonly at: Float32Array<ArrayBuffer>; readonly out: Float32Array<ArrayBuffer>; readonly faces: Uint32Array<ArrayBuffer>; readonly from: Uint32Array<ArrayBuffer> } {
  const many = faces.length / 3;
  const flat = new Float32Array(faces.length);
  for (let f = 0; f < many; f += 1) {
    const [a, b, c] = [faces[f * 3]! * 3, faces[f * 3 + 1]! * 3, faces[f * 3 + 2]! * 3];
    const [ux, uy, uz] = [at[b]! - at[a]!, at[b + 1]! - at[a + 1]!, at[b + 2]! - at[a + 2]!];
    const [vx, vy, vz] = [at[c]! - at[a]!, at[c + 1]! - at[a + 1]!, at[c + 2]! - at[a + 2]!];
    flat[f * 3] = uy * vz - uz * vy; flat[f * 3 + 1] = uz * vx - ux * vz; flat[f * 3 + 2] = ux * vy - uy * vx;
  }
  // Corners in the same place are the same corner, whatever the file calls them.
  const same = welded(at);
  const first = new Int32Array(same.count).fill(-1);
  const next = new Int32Array(faces.length);
  for (let i = 0; i < faces.length; i += 1) { const w = same.of[faces[i]!]!; next[i] = first[w]!; first[w] = i; }
  const cos = Math.cos((crease * Math.PI) / 180);
  const size = (f: number) => Math.hypot(flat[f * 3]!, flat[f * 3 + 1]!, flat[f * 3 + 2]!) || 1;
  const [outAt, outN, from] = [new Float32Array(faces.length * 3), new Float32Array(faces.length * 3), new Uint32Array(faces.length)];
  for (let i = 0; i < faces.length; i += 1) {
    const f = (i / 3) | 0;
    const s = size(f);
    let [x, y, z] = [0, 0, 0];
    for (let j = first[same.of[faces[i]!]!]!; j >= 0; j = next[j]!) {
      const g = (j / 3) | 0;
      if ((flat[f * 3]! * flat[g * 3]! + flat[f * 3 + 1]! * flat[g * 3 + 1]! + flat[f * 3 + 2]! * flat[g * 3 + 2]!) / s / size(g) < cos) continue;
      x += flat[g * 3]!; y += flat[g * 3 + 1]!; z += flat[g * 3 + 2]!;
    }
    const n = Math.hypot(x, y, z) || 1;
    outN[i * 3] = x / n; outN[i * 3 + 1] = y / n; outN[i * 3 + 2] = z / n;
    const a = faces[i]! * 3;
    outAt[i * 3] = at[a]!; outAt[i * 3 + 1] = at[a + 1]!; outAt[i * 3 + 2] = at[a + 2]!;
    from[i] = faces[i]!;
  }
  return { at: outAt, out: outN, faces: Uint32Array.from({ length: faces.length }, (_, i) => i), from };
}
/** Which corners are in the same place. Nearer than a hundred-thousandth of how large it is counts. */
export function welded(at: Float32Array): { readonly of: Uint32Array<ArrayBuffer>; readonly count: number } {
  let most = 0;
  for (const one of at) most = Math.max(most, Math.abs(one));
  const fine = 1 / Math.max(most * 1e-5, 1e-9);
  const seen = new Map<string, number>();
  const of = new Uint32Array(at.length / 3);
  for (let i = 0; i < of.length; i += 1) { const key = `${Math.round(at[i * 3]! * fine)},${Math.round(at[i * 3 + 1]! * fine)},${Math.round(at[i * 3 + 2]! * fine)}`; let w = seen.get(key); if (w === undefined) { w = seen.size; seen.set(key, w); } of[i] = w; }
  return { of, count: seen.size };
}

/* ---- four by four, down the columns ---- */
export type Mat = Float64Array;
export const ONE = (): Mat => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
export function times(a: Mat, b: Mat): Mat { const o = new Float64Array(16); for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) for (let k = 0; k < 4; k += 1) o[c * 4 + r] = o[c * 4 + r]! + a[k * 4 + r]! * b[c * 4 + k]!; return o; }
export function placed(move: readonly number[], turn: readonly number[], size: readonly number[]): Mat {
  const [x = 0, y = 0, z = 0, w = 1] = turn;
  const [a = 1, b = 1, c = 1] = size;
  return Float64Array.of((1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, move[0] ?? 0, move[1] ?? 0, move[2] ?? 0, 1);
}
export const through = (m: Mat, x: number, y: number, z: number): readonly [number, number, number] => [m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!];
/** Where every part is, so many seconds into a motion. */
export function posed(solid: Solid, motion: Motion | null, seconds: number): readonly Mat[] {
  const own = solid.nodes.map((one) => ({ move: [...one.move], turn: [...one.turn], size: [...one.size] }));
  if (motion !== null) {
    const whole = motion.long <= 0 ? 0 : seconds % motion.long;
    for (const { node, what, times: at, values, jumps, every } of motion.tracks) {
      const t = every !== undefined && every > 0 ? seconds % every : whole;
      const many = what === 'turn' ? 4 : 3;
      let k = 0;
      while (k + 1 < at.length && at[k + 1]! <= t) k += 1;
      const n = Math.min(k + 1, at.length - 1);
      const by = jumps || n === k ? 0 : Math.max(0, Math.min(1, (t - at[k]!) / (at[n]! - at[k]!)));
      const [p, q] = [values.subarray(k * many, k * many + many), values.subarray(n * many, n * many + many)];
      const it = own[node]?.[what];
      if (it === undefined) continue;
      // The short way round, or it would spin nearly all the way about.
      const sign = what === 'turn' && p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]! + p[3]! * q[3]! < 0 ? -1 : 1;
      for (let i = 0; i < many; i += 1) it[i] = p[i]! * (1 - by) + sign * q[i]! * by;
      if (what === 'turn') { const size = Math.hypot(...it) || 1; for (let i = 0; i < 4; i += 1) it[i] = it[i]! / size; }
    }
  }
  const done: Array<Mat | undefined> = [];
  const of = (i: number, deep = 0): Mat => { const had = done[i]; if (had !== undefined) return had; const it = own[i]!; const mine = placed(it.move, it.turn, it.size); const up = solid.nodes[i]!.parent; return (done[i] = up < 0 || deep > 200 ? mine : times(of(up, deep + 1), mine)); };
  return own.map((_, i) => of(i));
}
