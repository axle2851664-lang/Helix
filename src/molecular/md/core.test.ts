import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Resources } from 'openchemlib';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Molecule } from '../molecule.js';
import { builtMolecule, fromSmiles } from '../smiles.js';
import { Core, LEAST } from './Core.js';
import { FROM } from './core/made.js';
import { topologyOf } from './field.js';
import { oplsOf } from './opls.js';
import { fill, kept, massOfAll, ready } from './world.js';

beforeAll(() => Resources.registerFromNodejs());
const mol = async (smiles: string): Promise<Molecule> => builtMolecule((await fromSmiles(smiles)).molfile, smiles);
const waters = async (many = 332) => { const water = await mol('O'); return fill({ pieces: [water], copies: 1 }, { pieces: [water], copies: many - 1 }, Math.max(LEAST, Math.cbrt((many * 18.015) / 0.997 / 0.60221))); };
const dense = (it: Core, grams: number) => grams / 0.60221 / it.box ** 3;

describe('the compiled core', () => {
  it('is made from what is written there', () => expect(createHash('sha256').update(readFileSync(new URL('./core/src/lib.rs', import.meta.url), 'utf8').replace(/\r\n/g, '\n')).digest('hex').slice(0, 16), 'run node src/molecular/md/core/build.mjs').toBe(FROM));
  it('pushes the way that the energy falls, and holds what is rigid', async () => {
    const [aspirin, water] = [await mol('CC(=O)Oc1ccccc1C(=O)O'), await mol('O')];
    const world = fill({ pieces: [aspirin], copies: 1 }, { pieces: [water], copies: 290 }, LEAST);
    const it_ = ready(world);
    const h = 2e-3;
    let worst = 0;
    for (let i = 0; i < 40; i += 3) for (let k = 0; k < 3; k += 1) { it_.again(); const push = it_.pushOn(i)[k] as number; const was = it_.at[i * 3 + k] as number; it_.at[i * 3 + k] = was + h; const up = it_.again(); it_.at[i * 3 + k] = was - h; const down = it_.again(); it_.at[i * 3 + k] = was; worst = Math.max(worst, Math.abs(push + (up - down) / (2 * h)) / Math.max(8, Math.abs(push))); }
    expect(worst).toBeLessThan(0.06);
    it_.again(); it_.run(200);
    const { at } = it_; const far = (a: number, b: number) => Math.hypot(...[0, 1, 2].map((k) => (at[a * 3 + k] as number) - (at[b * 3 + k] as number)));
    for (const [from] of world.groups.slice(1, 40)) { expect(far(from, from + 1)).toBeCloseTo(1, 5); expect(far(from + 1, from + 2)).toBeCloseTo(1.633, 3); }
  }, 60_000);
  it('neither makes nor loses energy where no heat goes in or out, and goes nowhere as a whole', async () => {
    const it_ = ready(await waters());
    const from = it_.energy + it_.moving;
    it_.run(1_600, -1);
    expect(Math.abs(it_.energy + it_.moving - from) / it_.n).toBeLessThan(0.02);
    it_.run(200);
    const sum = [0, 0, 0]; const { speed } = it_; for (let i = 0; i < it_.n; i += 1) for (let k = 0; k < 3; k += 1) sum[k] = sum[k]! + (speed[i * 3 + k] as number) * (i % 3 === 0 ? 15.999 : 1.008);
    expect(Math.hypot(...sum)).toBeLessThan(1e-3);
  }, 60_000);
  it('makes water that is as dense, holds together as hard and lies as near as water does', async () => {
    const world = await waters();
    const it_ = ready(world, { atm: 1 });
    for (let i = 0; i < 60; i += 1) { it_.run(20); it_.breathe(1); }
    const bins = new Float64Array(80);
    let [density, energy, kelvin, many] = [0, 0, 0, 0];
    for (let f = 0; f < 110; f += 1) {
      it_.run(25); it_.breathe(1);
      density += dense(it_, 332 * 18.015); energy += it_.energy / 332; kelvin += it_.kelvin; many += 1;
      if (f % 5 !== 0) continue;
      const { at, box } = it_;
      for (let i = 0; i < it_.n; i += 3) for (let j = i + 3; j < it_.n; j += 3) { let d = 0; for (let k = 0; k < 3; k += 1) { let v = (at[i * 3 + k] as number) - (at[j * 3 + k] as number); v -= box * Math.round(v / box); d += v * v; } const bin = Math.floor(Math.sqrt(d) * 10); if (bin < 80) bins[bin] = bins[bin]! + 1; }
    }
    // Measured: 0.997, and 44.0 kJ/mol to boil away. 5.2 is what SPC/E is known to owe for the charges that it was given.
    expect(density / many).toBeGreaterThan(0.975); expect(density / many).toBeLessThan(1.015);
    const boil = -(energy / many) * 4.184 + 2.48 - 5.22; expect(boil).toBeGreaterThan(41); expect(boil).toBeLessThan(46);
    expect(Math.abs(kelvin / many - 298.15)).toBeLessThan(6);
    const height = [...bins].map((n, i) => n / (i + 0.5) ** 2); expect(height.indexOf(Math.max(...height.slice(0, 50))) / 10).toBeCloseTo(2.75, 0); expect([26, 27, 28]).toContain(height.indexOf(Math.max(...height.slice(0, 50))));
  }, 120_000);
  it('packs it closer where it is pressed hard, and turns it where there is a field', async () => {
    // More of it, since it is to have room to shrink.
    const deep = ready(await waters(440), { atm: 10_000 });
    for (let i = 0; i < 90; i += 1) { deep.run(10); deep.breathe(10_000); }
    // About a fifth more at ten thousand atmospheres, where it is ice before long.
    expect(dense(deep, 440 * 18.015)).toBeGreaterThan(1.12); expect(dense(deep, 440 * 18.015)).toBeLessThan(1.34);
    const world = await waters();
    const turned = new Core(world.topology, world.at, { box: Math.max(LEAST, world.box), groups: world.groups, field: 2 });
    for (let i = 0; i < 5; i += 1) turned.settle(20);
    turned.warm(); turned.run(800, 0.01);
    const { at } = turned; let up = 0; for (const [o] of world.groups) up += ((at[o * 3 + 5] as number) + (at[o * 3 + 8] as number)) / 2 - (at[o * 3 + 2] as number); expect(up / world.groups.length).toBeGreaterThan(0.25);
  }, 120_000);
  it('comes out the same from the same beginning, and not from another', async () => { const world = await waters(); const one = (seed: number) => { const it_ = new Core(world.topology, world.at, { box: Math.max(LEAST, world.box), groups: world.groups, seed }); it_.settle(40); it_.warm(); it_.run(60); return it_.at[30]; }; expect(one(5)).toBe(one(5)); expect(one(5)).not.toBe(one(6)); }, 30_000);
  it('will not take a box that a thing would meet itself in', async () => { const world = await waters(20); expect(() => new Core(world.topology, world.at, { box: 12, groups: world.groups })).toThrow(/too small/); });
});
describe('the numbers that it is given', () => {
  it('are those that were fitted to liquids, wherever there are any', async () => {
    const q = async (smiles: string) => { const one = await mol(smiles); const it_ = oplsOf(one); return it_ === null ? null : one.atoms.flatMap((atom, i) => (atom.symbol === 'H' ? [] : [`${atom.symbol}${it_.charge[i]!.toFixed(2)}`])).join(' '); };
    expect(await q('CO')).toMatch(/C0\.1[45] O-0\.68/); expect(await q('CC(C)=O')).toBe('C-0.18 C0.47 C-0.18 O-0.47'); expect(await q('Cc1ccccc1')).toMatch(/^C-0\.0[67] C-0\.1/); expect(await q('CCOC(C)=O')).toBe('C-0.18 C0.19 O-0.33 C0.51 C-0.18 O-0.43'); expect(await q('CC#N')).toBe('C-0.08 C0.46 N-0.56');
    // No part of these has numbers that I know, so the whole of it gets general ones.
    for (const smiles of ['Cn1cnc2c1c(=O)n(C)c(=O)n2C', 'OB(O)O', 'C[Si](C)(C)C']) expect(await q(smiles), smiles).toBeNull();
  });
  it('add up to what the whole carries, always', async () => { for (const smiles of ['CCO', 'OCC(O)CO', 'CC(=O)O', 'CC(=O)[O-]', 'C[NH3+]', 'c1ccccc1O', 'COc1ccccc1', 'CCN(CC)CC', 'CC(N)=O', 'CN(C)C=O', 'NC(N)=O', 'CS(C)=O', 'CSSC', 'ClC(Cl)Cl', 'c1ccncc1', 'O=C=O', '[O-][N+](=O)c1ccccc1', 'OCC1OC(O)C(O)C(O)C1O', 'N#Cc1ccccc1', 'CC(=O)Oc1ccccc1C(=O)O', 'C=CC=C', 'C#CC', 'CCCCCCCCCC', 'Cn1cnc2c1c(=O)n(C)c(=O)n2C']) { const one = await mol(smiles); const { charge } = topologyOf(one); expect(charge.reduce((a, b) => a + b, 0), smiles).toBeCloseTo(one.atoms.reduce((sum, atom) => sum + atom.charge, 0), 6); } });
  it('has acetone as dense as it is', async () => {
    const acetone = await mol('CC(C)=O'); const many = 90; const grams = many * massOfAll([acetone]);
    const it_ = ready(fill({ pieces: [acetone], copies: 1 }, { pieces: [acetone], copies: many - 1 }, Math.max(LEAST, Math.cbrt(grams / 0.784 / 0.60221))), { atm: 1 });
    for (let i = 0; i < 80; i += 1) { it_.run(20); it_.breathe(1); }
    let sum = 0; for (let i = 0; i < 90; i += 1) { it_.run(20); it_.breathe(1); sum += dense(it_, grams); }
    expect(sum / 90).toBeGreaterThan(0.74); expect(sum / 90).toBeLessThan(0.83);
  }, 120_000);
  it('keeps what is asked of a box to what can be done', () => { expect(kept({ celsius: 9_999, atm: -3, seconds: Number.NaN, beside: 40 })).toMatchObject({ celsius: 400, atm: 1, seconds: 55, beside: 3 }); expect(kept()).toMatchObject({ celsius: 25, atm: 1, much: 'some' }); });
});
