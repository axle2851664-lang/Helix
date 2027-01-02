import { describe, expect, it } from 'vitest';
import { boundOf, latOf, lonOf, RADIUS, spotOn } from './camera.js';
import { CELLS, gridOf, highAt, partOf, reliefOf, shapeOf, SIDE } from './relief.js';

const written = (high: (x: number, y: number) => number): Uint8ClampedArray => { const out = new Uint8ClampedArray(SIDE * SIDE * 4); for (let y = 0; y < SIDE; y += 1) for (let x = 0; x < SIDE; x += 1) { const v = high(x, y) + 32_768; out.set([Math.floor(v / 256), Math.floor(v % 256), Math.floor((v % 1) * 256), 255], (y * SIDE + x) * 4); } return out; };
const SQUARE = { z: 11, x: 1070, y: 720 };
describe('how high the land is', () => {
  it('reads the example that its makers give', () => { const pixels = new Uint8ClampedArray(SIDE * SIDE * 4); pixels.set([137, 219, 68, 255]); expect(reliefOf(pixels, SQUARE).metres[0]).toBeCloseTo(2_523.265625, 5); });
  it('gives the heights back, and what is between two of them', () => { const it2 = reliefOf(written((x) => x * 4), SQUARE); expect(highAt(it2, 0.5 / SIDE, 0.5)).toBeCloseTo(0, 3); expect(highAt(it2, 100.5 / SIDE, 0.5)).toBeCloseTo(400, 3); expect(highAt(it2, 101 / SIDE, 0.3)).toBeCloseTo(402, 3); });
  it('knows which way it rises, and how steeply', () => { const each = (2 * Math.PI * RADIUS * 1_000 * Math.cos(((latOf(720, 11) + latOf(721, 11)) / 2) * (Math.PI / 180))) / 2 ** 11 / SIDE; const it2 = reliefOf(written((x, y) => 500 + x * each * 0.5 - y * each * 0.25), SQUARE); const k = (100 * SIDE + 100) * 4; expect(it2.slopes[k]).toBeCloseTo(0.5, 1); expect(it2.slopes[k + 1]).toBeCloseTo(0.25, 1); expect(Math.abs(it2.slopes[k + 2]!)).toBeLessThan(0.02); });
  it('a hill stands out and a valley does not', () => { const it2 = reliefOf(written((x, y) => 200 + 300 * Math.exp(-((x - 128) ** 2 + (y - 128) ** 2) / 60)), SQUARE); expect(it2.slopes[(128 * SIDE + 128) * 4 + 2]).toBeGreaterThan(0.3); expect(it2.slopes[(128 * SIDE + 142) * 4 + 2]).toBeLessThan(0); });
  it('a height that cannot be is none', () => { expect(reliefOf(new Uint8ClampedArray(SIDE * SIDE * 4), SQUARE).metres[5]).toBe(0); });
  it('knows which part of a larger square a smaller one is', () => { expect(partOf({ z: 13, x: 5, y: 7 }, { z: 11, x: 1, y: 1 })).toEqual({ across: 0.25, down: 0.75, size: 0.25 }); });
});
describe('a piece of ground to draw', () => {
  it('its corners are where they are on the Earth, and as high', () => {
    const relief = reliefOf(written(() => 1_200), SQUARE);
    const shape = shapeOf(SQUARE, relief);
    const row = CELLS + 3;
    const k = (1 * row + 1) * 4; // the north-west corner
    const [p, { middle }] = [spotOn(latOf(720, 11), lonOf(1070, 11)), boundOf(SQUARE)];
    for (const c of [0, 1, 2]) expect(shape[k + c]).toBeCloseTo((p[c]! - middle[c]!) * RADIUS, 4);
    expect(shape[k + 3]).toBeCloseTo(1.2, 3);
  });
  it('hangs down all round its edge, and every corner is there', () => { const { corners, order } = gridOf(); expect(corners.length / 3).toBe((CELLS + 3) ** 2); expect(Math.max(...order)).toBe(corners.length / 3 - 1); let hanging = 0; for (let i = 2; i < corners.length; i += 3) hanging += corners[i]!; expect(hanging).toBe((CELLS + 2) * 4); });
});
describe('a tree', () => {
  it.each([[0, 20, 4], [1, 80, 6]])('of %i has its crown over its trunk, and every corner it names', async (fine, faces, sides) => { const { treeShape } = await import('../ui/earth/tree.js'); const { corners, order } = treeShape(fine); expect(order.length / 3).toBe(faces + sides * 2); expect(Math.max(...order)).toBe(corners.length / 4 - 1); let [low, high] = [9, -9]; for (let i = 0; i < corners.length; i += 4) if (corners[i + 3] === 1) { low = Math.min(low, corners[i + 2]!); high = Math.max(high, corners[i + 2]!); } expect(low).toBeGreaterThan(0.3); expect(high).toBeGreaterThan(0.9); expect(high).toBeLessThanOrEqual(1.0001); });
});
