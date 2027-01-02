import { describe, expect, it } from 'vitest';
import { cityOf, indoors, KINDS, LOOKS, metresIn, nearestRoad, openView, placeIn, standIn, TREE, ROOF, WALL, within } from './city.js';
import { BrokenSquare, layersOf, outlines, turnOf, unpacked } from './vector.js';
import { written } from './written.test-help.js';

const SQUARE = { z: 14, x: 8298, y: 5635 };
const house = (x: number, y: number, size: number, about: Readonly<Record<string, string | number | boolean>> = { render_height: 20, render_min_height: 0 }) => ({ type: 3 as const, about, parts: [[x, y, x + size, y, x + size, y + size, x, y + size]] });
const city = (buildings: Parameters<typeof written>[0][number]['features'], more: Parameters<typeof written>[0] = []) => cityOf(written([{ name: 'building', features: buildings }, ...more]), SQUARE);
const tops = (it2: ReturnType<typeof cityOf>) => { const out: number[] = []; for (let i = 0; i < it2.walls.length; i += WALL) out.push(it2.walls[i + 6]! - it2.walls[i + 4]!); return out; };

describe('a piece of a map that is written as shapes', () => {
  it('is read as it was written', () => {
    const bytes = written([{ name: 'building', features: [house(10, 20, 30, { render_height: 12.5, colour: '#aabbcc', hide_3d: true, rank: -4, render_min_height: 300 })] }, { name: 'poi', features: [{ type: 1, about: { name: 'Caf\u00e9' }, parts: [[5, 6]] }] }]);
    const all = layersOf(bytes, new Set(['building', 'poi']));
    expect(all.get('building')!.features[0]!.about).toEqual({ render_height: 12.5, colour: '#aabbcc', hide_3d: true, rank: -4, render_min_height: 300 });
    expect([...all.get('building')!.features[0]!.parts[0]!]).toEqual([10, 20, 40, 20, 40, 50, 10, 50]);
    expect(all.get('poi')!.features[0]!.about['name']).toBe('Caf\u00e9');
    expect(layersOf(bytes, new Set(['poi'])).has('building')).toBe(false);
  });
  it('one that is cut off or is something else is no map, and is not read past its end', () => {
    const bytes = written([{ name: 'building', features: [house(10, 20, 30)] }]);
    for (let cut = 1; cut < bytes.length; cut += 3) expect(() => layersOf(bytes.slice(0, cut), new Set(['building'])), String(cut)).toThrow(BrokenSquare);
    expect(() => layersOf(new TextEncoder().encode('<html>Sorry</html>'), new Set(['building']))).toThrow(BrokenSquare);
    expect(() => layersOf(new Uint8Array(40).fill(0xff), new Set(['building']))).toThrow(BrokenSquare);
  });
  it('a hole goes with the outline that it is in', () => { const [a, b] = outlines([Float32Array.from([0, 0, 10, 0, 10, 10, 0, 10]), Float32Array.from([2, 2, 2, 4, 4, 4, 4, 2]), Float32Array.from([20, 0, 30, 0, 30, 10, 20, 10])]); expect(a).toHaveLength(2); expect(b).toHaveLength(1); });
  it('comes packed or not', async () => { const plain = written([{ name: 'building', features: [house(1, 2, 3)] }]); expect([...await unpacked(plain.slice().buffer)]).toEqual([...plain]); const packed = await new Response(new Blob([plain.slice().buffer]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(); expect([...await unpacked(packed)]).toEqual([...plain]); });
});
describe('a town', () => {
  it('a house has four walls that look outwards, as high as it is, and a roof', () => {
    const it2 = city([house(2000, 2000, 400)]);
    expect(it2.walls.length / WALL).toBe(4);
    for (const top of tops(it2)) expect(top).toBeCloseTo(20.55, 4); // with the rim of its roof
    const [cx, cy] = [0, 1].map((k) => { let sum = 0; for (let i = 0; i < it2.walls.length; i += WALL) sum += it2.walls[i + k]!; return sum / 4; });
    for (let i = 0; i < it2.walls.length; i += WALL) { const [ax, ay, bx, by] = [it2.walls[i]!, it2.walls[i + 1]!, it2.walls[i + 2]!, it2.walls[i + 3]!]; expect(-(by - ay) * ((ax + bx) / 2 - cx!) + (bx - ax) * ((ay + by) / 2 - cy!)).toBeGreaterThan(0); }
    expect(it2.roofOrder.length).toBe(6);
    expect(it2.roofs[2]).toBe(20);
    expect(it2.roofs.length / ROOF).toBe(it2.roofInk.length / 8);
  });
  it('is in metres, the right way round', () => { const it2 = city([house(0, 0, 2048)]); const size = Math.abs(it2.walls[0]! - it2.walls[2]!) + Math.abs(it2.walls[1]! - it2.walls[3]!); expect(size).toBeGreaterThan(790); expect(size).toBeLessThan(815); const east = Math.max(it2.walls[0]!, it2.walls[2]!); const north = Math.max(it2.walls[1]!, it2.walls[3]!); expect(east).toBeLessThan(1); expect(north).toBeGreaterThan(0); });
  it('one that nobody has measured is as high as those around it, and it says how many those were', () => {
    const known = Array.from({ length: 12 }, (_, i) => house(1000 + i * 70, 1000, 60, { render_height: 24, render_min_height: 0 }));
    const it2 = city([...known, house(1100, 1100, 60, { render_height: 5, render_min_height: 0 })]);
    expect(it2.guessed).toBe(1);
    expect(tops(it2).at(-1)).toBeGreaterThan(18);
    expect(tops(it2).at(-1)).toBeLessThan(28);
    const alone = city([house(1100, 1100, 60, { render_height: 5, render_min_height: 0 })]);
    expect(tops(alone)[0]).toBeLessThan(13);
  });
  it('between houses that stand close there is stone, and grass where they do not', () => { const row = Array.from({ length: 24 }, (_, i) => house(1000 + (i % 6) * 62, 1000 + Math.floor(i / 6) * 62, 52)); expect(city(row).strokes.map((one) => LOOKS[one.look])).toContain('paved'); expect(city([house(1000, 1000, 52)]).strokes.map((one) => LOOKS[one.look])).not.toContain('paved'); });
  it('what is to be left out of 3D is', () => expect(city([house(100, 100, 50, { render_height: 20, hide_3d: true })]).houses).toBe(0));
  it('a small house has a ridge, and its walls stop under it', () => { const it2 = city([house(2000, 2000, 28, { render_height: 8, render_min_height: 0 })]); expect(it2.wallInk[3]).toBe(KINDS.house); const high: number[] = []; for (let i = 2; i < it2.roofs.length; i += ROOF) high.push(it2.roofs[i]!); expect(Math.max(...high)).toBeGreaterThan(Math.max(...tops(it2))); });
  it('a tower is a tower and a hall is a hall', () => { expect(city([house(2000, 2000, 100, { render_height: 120 })]).wallInk[3]).toBe(KINDS.tower); expect(city([house(2000, 2000, 300, { render_height: 9 })]).wallInk[3]).toBe(KINDS.hall); });
  it('a house over the edge is cut there, with no wall across it', () => { const it2 = city([house(4046, 2000, 100)]); expect(it2.walls.length / WALL).toBe(3); expect([...within(Float32Array.from([-10, 0, 10, 0, 10, 10, -10, 10]), 100)].filter((_, i) => i % 2 === 0).every((x) => x >= 0)).toBe(true); });
  it('stands on the ground that is there', () => { const it2 = cityOf(written([{ name: 'building', features: [house(2000, 2000, 400)] }]), SQUARE, (across) => 100 + across * 10); expect(it2.walls[4]).toBeGreaterThan(104); expect(it2.walls[6]! - it2.walls[4]!).toBeCloseTo(20.55, 3); expect(it2.walls[5]).toBeLessThan(it2.walls[4]!); });
  it('has streets to stand in, and names', () => {
    const it2 = city([], [
      { name: 'transportation', features: [{ type: 2, about: { class: 'minor' }, parts: [[0, 2048, 4096, 2048]] }, { type: 2, about: { class: 'path', subclass: 'footway' }, parts: [[2048, 2040, 2048, 2050]] }, { type: 2, about: { class: 'transit', subclass: 'subway', brunnel: 'tunnel' }, parts: [[0, 0, 4096, 4096]] }] },
      { name: 'transportation_name', features: [{ type: 2, about: { class: 'minor', name: 'Rue de Rivoli' }, parts: [[0, 2048, 4096, 2048]] }] },
      { name: 'poi', features: [{ type: 1, about: { class: 'museum', name: 'Louvre', rank: 3 }, parts: [[100, 100]] }, { type: 1, about: { class: 'bench', name: 'A bench', rank: 400 }, parts: [[100, 130]] }] },
    ]);
    expect(it2.names.map((one) => one.text).sort()).toEqual(['Louvre', 'Rue de Rivoli']);
    expect(it2.strokes.map((one) => LOOKS[one.look])).not.toContain('rail');
    const near = nearestRoad(it2.roads, 30, 40)!;
    expect(near.off).toBeCloseTo(40, 0);
    expect(near.heading).toBeCloseTo(90, 0);
  });
  it('knows how far one can see before there is a house in the way', () => { const it2 = city([house(2048, 1800, 60)]); const [cx, cy] = [0, 1].map((k) => { let sum = 0; for (let i = 0; i < it2.walls.length; i += WALL) sum += it2.walls[i + k]!; return sum / 4; }); expect(openView(it2.walls, cx!, cy! - 60, 0)).toBeCloseTo(60 - (30 / 4096) * 1607, 0); expect(openView(it2.walls, cx!, cy! - 60, 180)).toBe(400); });
  it('finds somewhere to stand that is outdoors, and looks the open way', () => {
    // A lane that ends at a house, and a wider street a little further on.
    const roads = { name: 'transportation', features: [{ type: 2 as const, about: { class: 'service' }, parts: [[2048, 2000, 2048, 2060]] }, { type: 2 as const, about: { class: 'secondary' }, parts: [[0, 2110, 4096, 2110]] }] };
    const it2 = cityOf(written([{ name: 'building', features: [house(2000, 1900, 96), house(2010, 2010, 76)] }, roads]), SQUARE);
    const [x, y] = [(0 * 1607) / 4096, 0];
    expect(indoors(it2.walls, x, y)).toBe(true);
    const at = standIn(it2, x, y)!;
    expect(indoors(it2.walls, at.east, at.north)).toBe(false);
    expect(at.wide).toBeGreaterThan(8);
    expect(openView(it2.walls, at.east, at.north, at.heading)).toBeGreaterThan(100);
    expect(Math.abs(((standIn(it2, x, y, 80)!.heading - 90 + 540) % 360) - 180)).toBeLessThan(5);
    expect(Math.abs(((standIn(it2, x, y, 280)!.heading - 270 + 540) % 360) - 180)).toBeLessThan(5);
  });
  it('trees grow in a wood, closer than in a park, and not in the street, the pond or the house', () => {
    const area = (x: number, y: number, size: number) => [[x, y, x + size, y, x + size, y + size, x, y + size]];
    const it2 = cityOf(written([
      { name: 'landcover', features: [{ type: 3, about: { class: 'wood' }, parts: area(0, 0, 1000) }, { type: 3, about: { class: 'grass', subclass: 'park' }, parts: area(2000, 2000, 1000) }] },
      { name: 'water', features: [{ type: 3, about: { class: 'lake' }, parts: area(200, 200, 200) }] },
      { name: 'transportation', features: [{ type: 2, about: { class: 'primary' }, parts: [[0, 600, 1000, 600]] }] },
      { name: 'building', features: [house(700, 700, 150)] },
    ]), SQUARE, () => 40);
    const all = Array.from({ length: it2.trees.length / TREE }, (_, i) => [...it2.trees.subarray(i * TREE, i * TREE + TREE)]);
    const unit = 1607 / 4096;
    const at = (x: number, y: number) => [(x - 2048) * unit, (2048 - y) * unit] as const;
    const within_ = (x: number, y: number, size: number, more = 0) => { const [a, b] = [at(x, y), at(x + size, y + size)]; return all.filter(([e, n]) => e! > a[0] - more && e! < b[0] + more && n! < a[1] + more && n! > b[1] - more).length; };
    expect(within_(0, 0, 1000)).toBeGreaterThan(600);
    expect(within_(2000, 2000, 1000)).toBeGreaterThan(40);
    expect(within_(2000, 2000, 1000)).toBeLessThan(within_(0, 0, 1000) / 3);
    expect(within_(1200, 1200, 700)).toBe(0);
    expect(within_(215, 215, 170)).toBe(0);
    expect(within_(705, 705, 140)).toBe(0);
    expect(within_(0, 592, 16)).toBe(0);
    for (const [, , land, high] of all) { expect(land).toBe(40); expect(high).toBeGreaterThan(5); expect(high).toBeLessThan(21); }
    // They stand where they stood the last time.
    expect(city([]).trees.length).toBe(0);
  });
  it('a name is as it is called there, where nobody has written it in English', () => { const it2 = city([], [{ name: 'poi', features: [{ type: 1, about: { class: 'museum', name: '\u7267\u7530\u5546\u5e97', name_en: '\u7267\u7530\u5546\u5e97', 'name:latin': 'mu tian shang dian', rank: 3 }, parts: [[100, 100]] }] }]); expect(it2.names[0]!.text).toBe('\u7267\u7530\u5546\u5e97'); });
  it('a place and where in the square it is are turned into one another', () => { const at = placeIn(SQUARE, 321, -210); const back = metresIn(SQUARE, at.latitude, at.longitude); expect(back[0]).toBeCloseTo(321, 6); expect(back[1]).toBeCloseTo(-210, 6); expect(turnOf([0, 0, 1, 0, 1, 1, 0, 1])).toBe(1); });
});
