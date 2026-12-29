import { describe, expect, it } from 'vitest';
import type { Molecule } from '../molecule.js';
import { readSdf } from '../molecule.js';
import { SAMPLES } from '../samples.js';
import { basisOf, BOHR } from './basis.js';
import { boys } from './integrals.js';
import { NotPaired, solved } from './scf.js';

/** Places in bohr, as the published ones are given. */
const at = (...atoms: Array<[string, number, number, number]>): Pick<Molecule, 'atoms'> => ({ atoms: atoms.map(([symbol, x, y, z]) => ({ symbol, x: x / BOHR, y: y / BOHR, z: z / BOHR, charge: 0 })) });
const kept = (name: string) => readSdf(SAMPLES.find((one) => one.name === name)?.sdf ?? '', name, { origin: 'computed', name: '' });

describe('the quantum mechanics, against published figures', () => {
  it('has Boys right near and far', () => {
    const out = new Float64Array(6);
    // F0 is the error function in disguise.
    for (const [t, f] of [[0, 1], [1, 0.7468241328124271], [10, 0.28024739050664], [50, 0.12533141373155]] as const) { boys(4, t, out); expect(out[0]).toBeCloseTo(f, 10); }
  });
  it('gives hydrogen what Szabo and Ostlund give it', () => {
    const got = solved(basisOf(at(['H', 0, 0, 0], ['H', 0, 0, 1.4])));
    expect(got.energy).toBeCloseTo(-1.1167, 4);
    expect(got.levels[0]).toBeCloseTo(-0.578, 3);
  });
  it('gives water and methane what the Crawford group publish, to a millionth', () => {
    const water = solved(basisOf(at(['O', 0, -0.143225816552, 0], ['H', 1.638036840407, 1.136548822547, 0], ['H', -1.638036840407, 1.136548822547, 0])));
    expect(water.energy).toBeCloseTo(-74.942079928192, 6);
    const m = 1.183771681898;
    expect(solved(basisOf(at(['C', 0, 0, 0], ['H', m, m, m], ['H', -m, -m, m], ['H', -m, m, -m], ['H', m, -m, -m]))).energy).toBeCloseTo(-39.726850324347, 6);
  });
  it('puts the charge at the right ends, and none where symmetry forbids it', () => {
    const water = solved(basisOf(kept('Water')));
    expect(Math.hypot(...water.dipole)).toBeGreaterThan(1.4);
    expect(Math.hypot(...water.dipole)).toBeLessThan(2.1);
    expect(water.charges[0]).toBeLessThan(-0.25);
    expect(water.charges.reduce((a, b) => a + b, 0)).toBeCloseTo(0, 6);
    expect(Math.hypot(...solved(basisOf(kept('Methane'))).dipole)).toBeLessThan(0.02);
    expect(Math.hypot(...solved(basisOf(kept('Carbon dioxide'))).dipole)).toBeLessThan(0.02);
  });
  it('will not pretend with an electron left over', () => expect(() => solved(basisOf(at(['N', 0, 0, 0], ['O', 0, 0, 2.17])))).toThrow(NotPaired));
});
