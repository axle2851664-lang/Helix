import { describe, expect, it } from 'vitest';
import { acrossOf, boundOf, camOf, downOf, flightOf, latOf, LENS, lonOf, pitchOf, placeAt, RADIUS, seenAt, squaresFor, type Square } from './camera.js';

const ROOM = { left: 1.6, right: 1.6, top: 1, bottom: 1, half: 450 };
describe('looking at the Earth, from space down to a street', () => {
  it('has what it looks at in the middle, however near and however it leans', () => {
    for (const tall of [16_500, 3_000, 400, 30, 2, 0.2]) for (const lean of [0, 1, 1.35]) for (const heading of [0, 70, 200]) {
      const at = seenAt(camOf({ latitude: 48.2, longitude: 16.37, tall, lean, heading }), 48.2, 16.37)!;
      expect(Math.hypot(at[0], at[1]), `${tall} ${lean} ${heading}`).toBeLessThan(1e-4);
    }
  });
  it('shows as much ground as was asked for, from straight above', () => { for (const tall of [500, 20, 0.5]) { const cam = camOf({ latitude: 0, longitude: 10, tall }); const top = seenAt(cam, (tall / 2 / RADIUS) * (180 / Math.PI), 10)!; expect(top[1]).toBeCloseTo(1, 1); expect(top[0]).toBeCloseTo(0, 6); } });
  it('finds the place under a point of the picture again', () => {
    for (const tall of [9_000, 700, 12, 0.3]) for (const lean of [0, 1]) for (const [x, y] of [[0.3, -0.4], [-0.8, 0.1], [0, 0.3]] as const) {
      const cam = camOf({ latitude: -33.9, longitude: 151.2, tall, lean, heading: 40 });
      const place = placeAt(cam, x, y);
      if (place === null) continue;
      const back = seenAt(cam, place.latitude, place.longitude)!;
      expect(back[0]).toBeCloseTo(x, 5); expect(back[1]).toBeCloseTo(y, 5);
    }
  });
  it('does not lean over a globe, and leans over a town', () => { expect(pitchOf(12_000, 1)).toBe(0); expect(pitchOf(2_700, 1)).toBeCloseTo(0, 1); expect(pitchOf(15, 1)).toBeGreaterThan(55); expect(pitchOf(15, 0)).toBe(0); const all = [3_000, 2_000, 1_000, 400, 150, 50, 20].map((tall) => pitchOf(tall, 1)); expect([...all].sort((a, b) => a - b)).toEqual(all); });
  it('comes down into the street at the end, and looks along it', () => { expect(pitchOf(0.014, 1)).toBeGreaterThan(82); expect(pitchOf(0.014, 0)).toBe(0); const cam = camOf({ latitude: 48.86, longitude: 2.35, tall: 0.014, lean: 1 }); expect(cam.high * RADIUS * 1_000).toBeGreaterThan(1.2); expect(cam.high * RADIUS * 1_000).toBeLessThan(2.6); const level = seenAt(cam, 48.86 + 0.02, 2.35)!; expect(Math.abs(level[1])).toBeLessThan(0.25); });
  it('never jumps: a little nearer is a little different', () => { let last = camOf({ latitude: 40, longitude: 5, tall: 16_000, lean: 1, heading: 60 }); for (let tall = 16_000; tall > 0.2; tall *= 0.985) { const now = camOf({ latitude: 40, longitude: 5, tall, lean: 1, heading: 60 }); expect(Math.abs(now.pitch - last.pitch), String(tall)).toBeLessThan(1.1); expect(Math.hypot(...now.up.map((v, k) => v - last.up[k]!)), String(tall)).toBeLessThan(0.07); last = now; } });
  it('knows how high it is, to the centimetre, close to the ground', () => { const cam = camOf({ latitude: 51, longitude: 0, tall: 0.1, lean: 0 }); expect(cam.high * RADIUS * 1_000).toBeCloseTo((100 * LENS) / 2, 4); });
  it('what is round the other side is not seen', () => { const cam = camOf({ latitude: 0, longitude: 0, tall: 16_500 }); expect(seenAt(cam, 0, 180)).toBeNull(); expect(seenAt(cam, 0, 30)).not.toBeNull(); expect(placeAt(cam, 3, 3)).toBeNull(); });
});

describe('the way from one view to another', () => {
  it('begins and ends where it should', () => { const it2 = flightOf(20, 8, 9_500); expect(it2.at(0)).toEqual({ part: expect.closeTo(0, 6), tall: expect.closeTo(20, 6) }); expect(it2.at(1)).toEqual({ part: 1, tall: 8 }); });
  it('goes up on the way when it is far, and never backwards', () => { const it2 = flightOf(20, 8, 9_500); const all = Array.from({ length: 101 }, (_, i) => it2.at(i / 100)); expect(Math.max(...all.map((one) => one.tall))).toBeGreaterThan(3_000); for (let i = 1; i < all.length; i += 1) expect(all[i]!.part).toBeGreaterThanOrEqual(all[i - 1]!.part); });
  it('only comes nearer when it is there already', () => { const it2 = flightOf(16_500, 5, 0); const all = Array.from({ length: 51 }, (_, i) => it2.at(i / 50).tall); expect([...all].sort((a, b) => b - a)).toEqual(all); });
  it('takes a few seconds and not longer', () => { for (const [a, b, km] of [[16_500, 0.3, 19_000], [5, 5, 3], [16_500, 16_000, 0]] as const) { const { seconds } = flightOf(a, b, km); expect(seconds).toBeGreaterThan(0.5); expect(seconds).toBeLessThanOrEqual(4.8); } });
  it('has no jolts in it', () => { const it2 = flightOf(30, 30, 6_000); let last = it2.at(0); let most = 0; for (let i = 1; i <= 300; i += 1) { const now = it2.at(i / 300); most = Math.max(most, Math.abs(Math.log(now.tall / last.tall))); last = now; } expect(most).toBeLessThan(0.16); });
});

describe('which squares of a map are wanted', () => {
  const over = (all: readonly Square[], latitude: number, longitude: number) => all.filter(({ z, x, y }) => lonOf(x, z) <= longitude && lonOf(x + 1, z) > longitude && latOf(y, z) >= latitude && latOf(y + 1, z) < latitude);
  it('the place in the middle is in exactly one of them, and as fine as there is', () => { const all = squaresFor(camOf({ latitude: 48.85, longitude: 2.35, tall: 4, lean: 1 }), ROOM, { most: 14 }); const mine = over(all, 48.85, 2.35); expect(mine).toHaveLength(1); expect(mine[0]!.z).toBe(14); });
  it('coarse towards the horizon and fine close by, and never too many', () => { const all = squaresFor(camOf({ latitude: 46.5, longitude: 8, tall: 6, lean: 1.2, heading: 30 }), ROOM, { most: 14 }); expect(all.length).toBeGreaterThan(8); expect(all.length).toBeLessThan(200); const levels = new Set(all.map((one) => one.z)); expect(levels.size).toBeGreaterThan(3); expect(all[0]!.z).toBeGreaterThanOrEqual(all.at(-1)!.z); });
  it('everything that is on the picture is in one of them', () => {
    for (const [tall, lean] of [[2_000, 0], [300, 1], [20, 1], [3, 0], [3, 1.3]] as const) {
      const cam = camOf({ latitude: 35.7, longitude: 139.7, tall, lean, heading: 15 });
      const all = squaresFor(cam, ROOM, { most: 14 });
      for (let x = -1.5; x <= 1.5; x += 0.5) for (let y = -0.95; y <= 0.95; y += 0.38) { const place = placeAt(cam, x, y); if (place !== null && Math.abs(place.latitude) < 85) expect(over(all, place.latitude, place.longitude).length, `${tall} ${lean} ${x} ${y}`).toBe(1); }
    }
  });
  it('a globe needs few of them', () => expect(squaresFor(camOf({ latitude: 20, longitude: 0, tall: 16_500 }), ROOM, { most: 9 }).length).toBeLessThan(90));
  it('squares and places are turned into one another', () => { expect(acrossOf(lonOf(5, 4)) * 16).toBeCloseTo(5, 9); expect(downOf(latOf(5, 4)) * 16).toBeCloseTo(5, 9); const { middle, reach } = boundOf({ z: 10, x: 500, y: 400 }); expect(Math.hypot(...middle)).toBeCloseTo(1, 9); expect(reach * RADIUS).toBeLessThan(40); });
});
