import { describe, expect, it } from 'vitest';
import { frame, HALF, inSpace, lens, seen } from './space.js';
import { buildUniverse } from './universe.js';

const DOCS = 'C:\\Me\\Documents';
const universe = (many = 900) => buildUniverse({
  files: Array.from({ length: many }, (_, i) => { const path = `${DOCS}\\${['', 'School\\', 'School\\Maths\\', 'Work\\', 'Work\\Finch\\'][i % 5]}f${i}.pdf`; return { path, fileName: `f${i}.pdf`, extension: 'pdf', sizeBytes: 1000 * i, modifiedMs: i }; }),
  roots: [DOCS, 'C:\\Me\\Music'], chrome: null, tabs: ['Inbox', 'News'], hidden: new Set(), realms: new Set(['files', 'chrome', 'google']),
});

describe('the galaxy in three dimensions', () => {
  it('has everything in it, once, and always in the same place', () => {
    const [first, again] = [inSpace(universe()), inSpace(universe())];
    expect(first.bodies).toHaveLength(universe().stars.length);
    expect(again.bodies).toEqual(first.bodies);
    expect(first.bodies.every((one) => [one.x, one.y, one.z].every(Number.isFinite))).toBe(true);
  });

  it('nothing is inside anything else', () => {
    const { bodies, families } = inSpace(universe());
    const top = families.filter((one) => one.depth === 1);
    for (const a of top) for (const b of top) if (a !== b) expect(Math.hypot(a.middle.x - b.middle.x, a.middle.y - b.middle.y, a.middle.z - b.middle.z)).toBeGreaterThanOrEqual(a.reach + b.reach);
    const things = bodies.filter((one) => one.reach === 0);
    let closest = Infinity;
    for (let i = 0; i < things.length; i += 1) for (let j = i + 1; j < things.length; j += 1) closest = Math.min(closest, Math.hypot(things[i]!.x - things[j]!.x, things[i]!.y - things[j]!.y, things[i]!.z - things[j]!.z) - things[i]!.r - things[j]!.r);
    expect(closest).toBeGreaterThan(0);
  });

  it('what is in a folder is inside its ball, and really in depth', () => {
    const all = universe();
    const { at, families } = inSpace(all);
    for (const family of families) for (const star of all.children.get(family.star.id) ?? []) {
      const one = at.get(star.id)!;
      const [middle, reach] = one.reach > 0 ? [one.middle, one.reach] : [one, one.r];
      expect(Math.hypot(middle.x - family.middle.x, middle.y - family.middle.y, middle.z - family.middle.z) + reach).toBeLessThanOrEqual(family.reach + 1);
    }
    const files = [...at.values()].filter((one) => one.star.kind === 'document');
    const wide = (of: 'x' | 'z') => Math.max(...files.map((one) => one[of])) - Math.min(...files.map((one) => one[of]));
    expect(wide('z')).toBeGreaterThan(wide('x') * 0.15);
  });

  it('is all in view to begin with, in a wide window and in a small one', () => {
    const { families } = inSpace(universe());
    for (const [width, height] of [[1100, 700], [620, 450], [1900, 850]] as const) {
      const focal = height / 2 / HALF;
      const camera = frame(families.filter((one) => one.depth === 1).map((one) => ({ ...one.middle, reach: one.reach })), width, height, focal, 0, 0.86);
      for (const one of families) {
        const on = seen(one.middle, lens(camera), focal)!;
        expect(Math.abs(on.x)).toBeLessThanOrEqual(width / 2 + 12);
        expect(Math.abs(on.y)).toBeLessThanOrEqual(height / 2 + 12);
      }
    }
  });

  it('what is nearer is larger, and what is behind is not seen', () => {
    const through = lens({ target: { x: 0, y: 0, z: 0 }, away: 100, yaw: 0, pitch: 0 });
    const [near, far] = [seen({ x: 10, y: -50, z: 0 }, through, 500)!, seen({ x: 10, y: 50, z: 0 }, through, 500)!];
    expect(near.scale).toBeGreaterThan(far.scale);
    expect(near.x).toBeGreaterThan(0);
    expect(seen({ x: 0, y: 0, z: 10 }, through, 500)!.y).toBeLessThan(0);
    expect(seen({ x: 0, y: -200, z: 0 }, through, 500)).toBeNull();
  });

  it('is worked out quickly for six thousand files', () => {
    const all = universe(6_000);
    const from = performance.now();
    inSpace(all);
    expect(performance.now() - from).toBeLessThan(600);
  });
});
