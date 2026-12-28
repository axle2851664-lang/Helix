import { describe, expect, it } from 'vitest';
import { crystalOf } from '../../molecular/crystals.js';
import type { Molecule } from '../../molecular/molecule.js';
import { BUILDS, type Eye } from './painter.js';
import { extentOf, facing, farEnough, hitAt, seenAt, spin, STILL, times, trued } from './turning.js';

const atom = (symbol: string, x: number, y: number, z = 0) => ({ symbol, x, y, z, charge: 0 });
const two: Molecule = { name: 'two', atoms: [atom('C', -1, 0), atom('O', 1, 0)], bonds: [{ a: 0, b: 1, order: 2 }], shape: { origin: 'theory', name: '' } };
const eye: Eye = { turn: STILL, target: [0, 0, 0], away: 10 };

describe('turning a molecule', () => {
  it('stays square however often it is turned', () => {
    let turn: readonly number[] = STILL;
    for (let i = 0; i < 5_000; i += 1) turn = trued(times(spin((i % 3) as 0 | 1 | 2, 0.07), turn));
    const t = times(turn, [0, 3, 6, 1, 4, 7, 2, 5, 8].map((i) => turn[i] ?? 0));
    t.forEach((one, i) => expect(one).toBeCloseTo(i % 4 === 0 ? 1 : 0, 6));
  });
  it('brings the near side the way it is dragged', () => {
    const near = { x: 0, y: 0, z: 2 };
    expect(seenAt(near, { ...eye, turn: spin(1, 0.3) }, 800)?.x).toBeGreaterThan(0);
    expect(seenAt(near, { ...eye, turn: spin(0, 0.3) }, 800)?.y).toBeGreaterThan(0);
  });
  it('fits all of it in, at any size of window', () => {
    const salt = crystalOf(new Map([['Na', 1], ['Cl', 1]]), 'salt') as Molecule;
    const extent = extentOf(salt);
    for (const [width, height] of [[1080, 900], [500, 900], [2400, 900]] as const) {
      const from: Eye = { turn: facing(salt, extent), target: extent.middle, away: farEnough(extent, width, height) };
      for (const one of salt.atoms) { const at = seenAt(one, from, height); expect(Math.abs(at?.x ?? 9e9)).toBeLessThan(width / 2); expect(Math.abs(at?.y ?? 9e9)).toBeLessThan(height / 2); }
    }
  });
  it('finds the atom, the bond, or nothing', () => {
    const [a, b] = [seenAt(two.atoms[0] as never, eye, 800), seenAt(two.atoms[1] as never, eye, 800)];
    expect(hitAt(two, eye, BUILDS.ball, 800, a?.x ?? 0, a?.y ?? 0)).toEqual({ atom: 0 });
    expect(hitAt(two, eye, BUILDS.ball, 800, b?.x ?? 0, b?.y ?? 0)).toEqual({ atom: 1 });
    expect(hitAt(two, eye, BUILDS.ball, 800, 0, 0)).toEqual({ bond: 0 });
    expect(hitAt(two, eye, BUILDS.ball, 800, 0, 200)).toBeNull();
    // From the end, the one in front.
    expect(hitAt(two, { ...eye, turn: spin(1, -Math.PI / 2) }, BUILDS.space, 800, 0, 0)).toEqual({ atom: 1 });
  });
});
