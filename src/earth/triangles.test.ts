import { describe, expect, it } from 'vitest';
import { triangles } from './triangles.js';
import { turnOf } from './vector.js';

const areaOf = (points: readonly number[], all: readonly number[]): number => { let sum = 0; for (let i = 0; i < all.length; i += 3) { const [a, b, c] = [all[i]! * 2, all[i + 1]! * 2, all[i + 2]! * 2]; sum += Math.abs((points[b]! - points[a]!) * (points[c + 1]! - points[a + 1]!) - (points[c]! - points[a]!) * (points[b + 1]! - points[a + 1]!)) / 2; } return sum; };
const covers = (outline: readonly number[], holes: ReadonlyArray<readonly number[]> = []) => { const all = triangles(outline, holes); const points = [...outline, ...holes.flat()]; expect(areaOf(points, all)).toBeCloseTo(Math.abs(turnOf(outline)) - holes.reduce((sum, one) => sum + Math.abs(turnOf(one)), 0), 6); return all.length / 3; };
describe('a shape cut into triangles', () => {
  it('a square is two, whichever way round it goes', () => { expect(covers([0, 0, 10, 0, 10, 10, 0, 10])).toBe(2); expect(covers([0, 10, 10, 10, 10, 0, 0, 0])).toBe(2); });
  it('one with a bite out of it', () => { expect(covers([0, 0, 10, 0, 10, 10, 6, 10, 6, 4, 4, 4, 4, 10, 0, 10])).toBe(6); });
  it('a yard in the middle stays open', () => { covers([0, 0, 20, 0, 20, 20, 0, 20], [[5, 5, 5, 15, 15, 15, 15, 5]]); covers([0, 0, 40, 0, 40, 20, 0, 20], [[5, 5, 5, 15, 15, 15, 15, 5], [22, 4, 35, 4, 35, 16, 22, 16]]); });
  it('a wheel with many sides', () => { const round = Array.from({ length: 200 }, (_, i) => [Math.cos((i / 200) * 6.28318) * 50, Math.sin((i / 200) * 6.28318) * 50]).flat(); const hole = Array.from({ length: 60 }, (_, i) => [Math.cos((i / 60) * 6.28318) * 20, Math.sin((i / 60) * 6.28318) * 20]).flat(); covers(round, [hole]); });
  it('corners that are none do no harm, and nothing is no triangles', () => { expect(covers([0, 0, 5, 0, 10, 0, 10, 10, 10, 10, 0, 10])).toBeLessThan(4); expect(triangles([0, 0, 1, 1])).toEqual([]); expect(triangles([])).toEqual([]); });
  it('one that crosses over itself comes to an end', () => { expect(triangles([0, 0, 10, 10, 10, 0, 0, 10]).length).toBeGreaterThan(0); });
});
