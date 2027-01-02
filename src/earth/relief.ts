import { boundOf, latOf, lonOf, RADIUS, spotOn, type Square } from './camera.js';

/** How high the land is, over a square of it. */
export interface Relief {
  readonly square: Square;
  /** Metres over the sea, and less than nothing for its floor, row by row from the north. */
  readonly metres: Float32Array;
  /** For each: how steeply it rises to the east and to the north, how far it stands out of what is around it, and how high it is, in kilometres. */
  readonly slopes: Float32Array;
}
export const SIDE = 256;
const RAD = Math.PI / 180;
/** Heights that are written as colours (the "Terrarium" way): red times 256, and green, and blue as the part after the point, less 32768. */
export function reliefOf(pixels: ArrayLike<number>, square: Square): Relief {
  const metres = new Float32Array(SIDE * SIDE);
  for (let i = 0; i < metres.length; i += 1) { const high = pixels[i * 4]! * 256 + pixels[i * 4 + 1]! + pixels[i * 4 + 2]! / 256 - 32_768; metres[i] = high < -11_500 || high > 9_000 ? 0 : high; }
  const middle = (latOf(square.y, square.z) + latOf(square.y + 1, square.z)) / 2;
  const each = (2 * Math.PI * RADIUS * 1_000 * Math.cos(middle * RAD)) / 2 ** square.z / SIDE;
  const wide = blurred(metres, 10);
  const slopes = new Float32Array(SIDE * SIDE * 4);
  // The sea is flat, whatever its floor is like.
  const at = (x: number, y: number) => Math.max(0, metres[Math.max(0, Math.min(SIDE - 1, y)) * SIDE + Math.max(0, Math.min(SIDE - 1, x))]!);
  for (let y = 0; y < SIDE; y += 1) for (let x = 0; x < SIDE; x += 1) {
    const k = (y * SIDE + x) * 4;
    const [l, r, u, d] = [Math.max(0, x - 1), Math.min(SIDE - 1, x + 1), Math.max(0, y - 1), Math.min(SIDE - 1, y + 1)];
    slopes[k] = (at(r, y) - at(l, y)) / ((r - l) * each);
    slopes[k + 1] = (at(x, u) - at(x, d)) / ((d - u) * each);
    slopes[k + 2] = Math.max(-1, Math.min(1, (at(x, y) - wide[y * SIDE + x]!) / (each * 3)));
    slopes[k + 3] = metres[y * SIDE + x]! / 1_000;
  }
  return { square, metres, slopes };
}
/** Each the middle of those around it, `reach` to each side. */
function blurred(given: Float32Array, reach: number): Float32Array {
  const [half, out] = [new Float32Array(given.length), new Float32Array(given.length)];
  const run = (from: Float32Array, to: Float32Array, step: number, next: number) => {
    for (let line = 0; line < SIDE; line += 1) {
      const at = (i: number) => Math.max(0, from[line * next + Math.max(0, Math.min(SIDE - 1, i)) * step]!);
      let sum = 0;
      for (let i = -reach; i <= reach; i += 1) sum += at(i);
      for (let i = 0; i < SIDE; i += 1) { to[line * next + i * step] = sum / (reach * 2 + 1); sum += at(i + reach + 1) - at(i - reach); }
    }
  };
  run(given, half, 1, SIDE);
  run(half, out, SIDE, 1);
  return out;
}
/** Which part of a larger square a smaller one in it is. */
export function partOf(one: Square, of: Square): { readonly across: number; readonly down: number; readonly size: number } { const by = 2 ** (one.z - of.z); return { across: one.x / by - of.x, down: one.y / by - of.y, size: 1 / by }; }
/** Metres, at a part of its square across and down. In between the points it is in between their heights. */
export function highAt({ metres }: Pick<Relief, 'metres'>, across: number, down: number): number {
  const [x, y] = [Math.max(0, Math.min(SIDE - 1, across * SIDE - 0.5)), Math.max(0, Math.min(SIDE - 1, down * SIDE - 0.5))];
  const [x0, y0] = [Math.min(SIDE - 2, Math.floor(x)), Math.min(SIDE - 2, Math.floor(y))];
  const [u, v, k] = [x - x0, y - y0, y0 * SIDE + x0];
  return (metres[k]! * (1 - u) + metres[k + 1]! * u) * (1 - v) + (metres[k + SIDE]! * (1 - u) + metres[k + SIDE + 1]! * u) * v;
}
/** How many cells a square is made of, each way. Round its edge it has one more row, that hangs down and hides the gaps to those beside it. */
export const CELLS = 32;
const ROW = CELLS + 3;
/** Where each of its corners is in the square, and whether it hangs: the same for all of them. */
export function gridOf(): { readonly corners: Float32Array; readonly order: Uint16Array } {
  const corners = new Float32Array(ROW * ROW * 3);
  for (let j = 0; j < ROW; j += 1) for (let i = 0; i < ROW; i += 1) { const k = (j * ROW + i) * 3; corners[k] = Math.max(0, Math.min(1, (i - 1) / CELLS)); corners[k + 1] = Math.max(0, Math.min(1, (j - 1) / CELLS)); corners[k + 2] = i === 0 || j === 0 || i === ROW - 1 || j === ROW - 1 ? 1 : 0; }
  const order = new Uint16Array((ROW - 1) * (ROW - 1) * 6);
  let k = 0;
  for (let j = 0; j < ROW - 1; j += 1) for (let i = 0; i < ROW - 1; i += 1) { const a = j * ROW + i; order.set([a, a + ROW, a + 1, a + 1, a + ROW, a + ROW + 1], k); k += 6; }
  return { corners, order };
}
/** For each corner: kilometres from the middle of the square, and how high the land is there. The sea and the land's own curve are in it. */
export function shapeOf(square: Square, relief: Relief | null): Float32Array<ArrayBuffer> {
  const out = new Float32Array(ROW * ROW * 4);
  const { middle } = boundOf(square);
  const part = relief === null ? null : partOf(square, relief.square);
  const lons = Array.from({ length: CELLS + 1 }, (_, i) => lonOf(square.x + i / CELLS, square.z));
  for (let j = 0; j < ROW; j += 1) {
    const v = Math.max(0, Math.min(CELLS, j - 1));
    const lat = latOf(square.y + v / CELLS, square.z);
    for (let i = 0; i < ROW; i += 1) {
      const u = Math.max(0, Math.min(CELLS, i - 1));
      const p = spotOn(lat, lons[u]!);
      const k = (j * ROW + i) * 4;
      for (let c = 0; c < 3; c += 1) out[k + c] = (p[c]! - middle[c]!) * RADIUS;
      out[k + 3] = part === null ? 0 : highAt(relief!, part.across + (u / CELLS) * part.size, part.down + (v / CELLS) * part.size) / 1_000;
    }
  }
  return out;
}
