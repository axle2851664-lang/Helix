import { describe, expect, it } from 'vitest';
import { readSdf, type Molecule } from '../molecule.js';
import { SAMPLES } from '../samples.js';
import { crystalOf } from '../crystals.js';
import { basisOf, BOHR } from './basis.js';
import { chargeSkin, gridFor, onGrid, orbitalSkin, potential, surface } from './cloud.js';
import { cannotSolve, levelsOf, sayElectrons, type Answer } from './describe.js';
import { solved } from './scf.js';

const kept = (name: string) => readSdf(SAMPLES.find((one) => one.name === name)?.sdf ?? '', name, { origin: 'computed', name: '' });
const done = (molecule: Molecule) => { const basis = basisOf(molecule); return { molecule, basis, it: solved(basis) }; };
const water = done(kept('Water'));
const benzene = done(kept('Benzene'));

describe('where the electrons are', () => {
  it('adds up to as many as there are, and an orbital to one', () => {
    // Hydrogen by itself, which has no sharp core for a grid to miss.
    const h2 = basisOf({ atoms: [0, 1.4 / BOHR].map((z) => ({ symbol: 'H', x: 0, y: 0, z, charge: 0 })) });
    const it = solved(h2);
    const grid = gridFor(h2, 0.2);
    const sum = (field: Float32Array, by: (v: number) => number) => field.reduce((all, v) => all + by(v), 0) * grid.step ** 3;
    expect(sum(onGrid(h2, it, grid, null), (v) => v)).toBeCloseTo(2, 1);
    expect(sum(onGrid(h2, it, grid, 0), (v) => v * v)).toBeCloseTo(1, 1);
    expect(sum(onGrid(h2, it, grid, 1), (v) => v * v)).toBeCloseTo(1, 1);
  });
  it('feels like a dipole from far away', () => {
    const { basis, it } = water;
    const [dx, dy, dz] = it.dipole.map((one) => one / 2.541746) as [number, number, number];
    const centre = [0, 1, 2].map((k) => basis.nuclei.reduce((sum, one) => sum + one.z * one.at[k]!, 0) / 10);
    const size = Math.hypot(dx, dy, dz);
    const r = 60;
    const [there, back] = [1, -1].map((way) => potential(basis, it.density, [dx, dy, dz].map((one, k) => centre[k]! + (way * r * one) / size))[0]!);
    expect(there! / (size / r ** 2)).toBeGreaterThan(0.93);
    expect(there! / (size / r ** 2)).toBeLessThan(1.07);
    expect(back!).toBeLessThan(0);
  });
  it('makes a closed surface that faces outwards, at about the size of the molecule', () => {
    const { basis, it, molecule } = water;
    const grid = gridFor(basis);
    const made = surface(onGrid(basis, it, grid, null), grid, 0.002);
    // Closed: every edge belongs to two faces, once each way.
    const edges = new Map<string, number>();
    let volume = 0;
    for (let f = 0; f < made.faces.length; f += 3) {
      const t = [0, 1, 2].map((k) => made.faces[f + k]!);
      t.forEach((a, k) => { const b = t[(k + 1) % 3]!; edges.set(`${a}>${b}`, (edges.get(`${a}>${b}`) ?? 0) + 1); });
      const [a, b, c] = t.map((i) => [0, 1, 2].map((k) => made.at[i * 3 + k]!));
      volume += (a![0]! * (b![1]! * c![2]! - b![2]! * c![1]!) - a![1]! * (b![0]! * c![2]! - b![2]! * c![0]!) + a![2]! * (b![0]! * c![1]! - b![1]! * c![0]!)) / 6;
    }
    for (const [edge, count] of edges) { expect(count).toBe(1); expect(edges.has(edge.split('>').reverse().join('>'))).toBe(true); }
    // Published volumes for water inside this level are near 20 to 25 cubic angstroms.
    expect(Math.abs(volume)).toBeGreaterThan(15);
    expect(Math.abs(volume)).toBeLessThan(28);
    const o = molecule.atoms[0]!;
    let facing = 0;
    for (let i = 0; i < made.at.length; i += 3) if ((made.at[i]! - o.x) * made.out[i]! + (made.at[i + 1]! - o.y) * made.out[i + 1]! + (made.at[i + 2]! - o.z) * made.out[i + 2]! > 0) facing += 1;
    expect(facing / (made.at.length / 3)).toBeGreaterThan(0.97);
  });
  it('is red on water\u2019s oxygen and blue on its hydrogens', () => {
    const { basis, it, molecule } = water;
    const { skin, range } = chargeSkin(basis, it);
    expect(range[0]).toBeLessThan(-0.03);
    expect(range[1]).toBeGreaterThan(0.03);
    const [red, blue] = [[0, 0], [0, 0]];
    for (let i = 0; i < skin.corners.length; i += 9) {
      const nearest = molecule.atoms.map((a, k) => [Math.hypot(a.x - skin.corners[i]!, a.y - skin.corners[i + 1]!, a.z - skin.corners[i + 2]!), k] as const).sort((a, b) => a[0] - b[0])[0]![1];
      const side = molecule.atoms[nearest]!.symbol === 'O' ? 0 : 1;
      if (skin.corners[i + 6]! > skin.corners[i + 8]!) red[side] = red[side]! + 1; else blue[side] = blue[side]! + 1;
    }
    expect(red[0]! / (red[0]! + blue[0]!)).toBeGreaterThan(0.6);
    expect(blue[1]! / (red[1]! + blue[1]!)).toBeGreaterThan(0.8);
  }, 30_000);
  it('draws benzene\u2019s highest orbital on both faces of the ring and not in its plane', () => {
    const { basis, it } = benzene;
    // Two of them, equally high, as symmetry says.
    expect(Math.abs(it.levels[20]! - it.levels[19]!)).toBeLessThan(0.001);
    const skin = orbitalSkin(basis, it, 20);
    const height = [...Array(skin.corners.length / 9).keys()].map((i) => skin.corners[i * 9 + 2]!);
    expect(Math.min(...height)).toBeLessThan(-0.8);
    expect(Math.max(...height)).toBeGreaterThan(0.8);
    // Nothing of it in the plane, and one face the other's mirror image.
    expect(Math.min(...height.map(Math.abs))).toBeGreaterThan(0.01);
    expect(Math.max(...height) + Math.min(...height)).toBeCloseTo(0, 1);
  }, 30_000);
});
describe('what is said of it', () => {
  const answer = ({ basis, it, molecule }: typeof water): Answer => ({ levels: levelsOf(molecule, it), filled: it.filled, charges: it.charges, dipole: Math.hypot(...it.dipole), energy: it.energy, electrons: basis.electrons, orbitals: basis.size, seconds: 1, ...chargeSkin(basis, it) });
  it('is water\u2019s: towards the oxygen, whose lone pair is the easiest to take', () => {
    const said = sayElectrons(water.molecule, answer(water)).join(' ');
    expect(said).toContain('richest round the oxygen and thinnest round its hydrogens');
    expect(said).toMatch(/dipole of 1\.\d debye/);
    expect(said).toContain('highest filled orbital, are on the oxygen, above and below its flat side');
  });
  it('is benzene\u2019s: even, with no ends', () => {
    const said = sayElectrons(benzene.molecule, answer(benzene)).join(' ');
    expect(said).toMatch(/no positive end/);
    expect(said).toContain('over the carbon atoms, above and below its flat side');
  });
  it('refuses what it would get wrong', () => {
    expect(cannotSolve(kept('Water'))).toBeNull();
    expect(cannotSolve(kept('Caffeine'))).toBeNull();
    expect(cannotSolve(crystalOf(new Map([['Na', 1], ['Cl', 1]]), 'salt')!)).toContain('crystal');
    const of = (name: string, ...symbols: string[]): Molecule => ({ name, shape: { origin: 'computed', name: '' }, bonds: [], atoms: symbols.map((symbol, i) => ({ symbol, x: i * 1.2, y: 0, z: 0, charge: 0 })) });
    expect(cannotSolve(of('Oxygen', 'O', 'O'))).toContain('magnetic');
    expect(cannotSolve(of('Nitric oxide', 'N', 'O'))).toContain('no partner');
    expect(cannotSolve(of('Hydrogen bromide', 'H', 'Br'))).toContain('bromine');
  });
});
