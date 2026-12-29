import { describe, expect, it } from 'vitest';
import { formOf } from '../crystals.js';
import { readSdf, type Molecule } from '../molecule.js';
import { chainNamed } from '../polymers.js';
import { SAMPLES } from '../samples.js';
import { builtMolecule, fromSmiles } from '../smiles.js';
import { Engine } from './engine.js';
import { joined, topologyOf } from './field.js';
import { fill, ready } from './world.js';

const kept = (name: string): Molecule => readSdf(SAMPLES.find((one) => one.name === name)?.sdf ?? '', name, { origin: 'computed', name: 'PubChem' });
const places = (...all: Molecule[]) => Float64Array.from(all.flatMap((one) => one.atoms.flatMap((atom) => [atom.x, atom.y, atom.z])));
const moved = (one: Molecule, x: number, y = 0, z = 0): Molecule => ({ ...one, atoms: one.atoms.map((atom) => ({ ...atom, x: atom.x + x, y: atom.y + y, z: atom.z + z })) });

describe('the physics', () => {
  it('pushes the way the energy falls, on every part of a gum', async () => {
    const gum = builtMolecule((await fromSmiles(chainNamed('xanthan')?.smiles ?? '')).molfile, 'xanthan');
    const water = moved(kept('Water'), 0, 0, 14);
    const at = places(gum, water);
    // Out of its happiest shape, or there would be nothing to push.
    for (let i = 0; i < at.length; i += 1) at[i] = (at[i] as number) + 0.05 * Math.sin(i * 12.9);
    const topology = joined([topologyOf(gum), topologyOf(water)]);
    const it = new Engine(topology, at, { box: 60 });
    const h = 1e-4;
    let worst = 0;
    for (let i = 0; i < it.n; i += 5) for (let k = 0; k < 3; k += 1) {
      const push = it.pushOn(i)[k] as number;
      const was = it.at[i * 3 + k] as number;
      it.at[i * 3 + k] = was + h;
      const up = it.again();
      it.at[i * 3 + k] = was - h;
      const down = it.again();
      it.at[i * 3 + k] = was;
      it.again();
      worst = Math.max(worst, Math.abs(push + (up - down) / (2 * h)) / Math.max(5, Math.abs(push)));
    }
    expect(worst).toBeLessThan(0.02);
  }, 60_000);

  it('neither makes nor loses energy when nothing is rubbing', () => {
    const engine = ready(fill({ pieces: [kept('Methane')], copies: 1 }, { pieces: [kept('Water')], copies: 220 }, 19.7));
    engine.run(300, 0.01);
    const from = engine.energy + engine.moving;
    engine.run(2_000, 0);
    // Three picoseconds. In kcal/mol for each atom.
    expect(Math.abs(engine.energy + engine.moving - from) / engine.n).toBeLessThan(0.03);
  }, 60_000);

  it('makes water as water is: how far apart, how hot, and how hard it holds on', () => {
    // 216 of them at the density of water.
    const world = fill({ pieces: [kept('Water')], copies: 1 }, { pieces: [kept('Water')], copies: 255 }, 19.72);
    const engine = ready(world);
    /*
      By how fast whole molecules travel. The stretching of a bond is so quick
      that at this step its speed is read a little low, though its place is not.
    */
    const heat = () => { let sum = 0; for (const [from, to] of world.groups) { let m = 0; const p = [0, 0, 0]; for (let i = from; i < to; i += 1) { const mass = world.topology.mass[i] ?? 0; m += mass; for (let k = 0; k < 3; k += 1) p[k] = (p[k] ?? 0) + mass * (engine.speed[i * 3 + k] ?? 0); } sum += p.reduce((all, one) => all + one * one, 0) / m; } return sum / 4.184e-4 / (3 * world.groups.length * 0.0019872041); };
    engine.run(1_500, 0.01);
    const bins = new Float64Array(100);
    let [energy, kelvin, frames] = [0, 0, 0];
    for (let f = 0; f < 40; f += 1) {
      engine.run(40, 0.002);
      energy += engine.energy;
      kelvin += heat();
      frames += 1;
      for (let i = 0; i < engine.n; i += 3) for (let j = i + 3; j < engine.n; j += 3) {
        let d = 0;
        for (let k = 0; k < 3; k += 1) { let v = (engine.at[i * 3 + k] as number) - (engine.at[j * 3 + k] as number); v -= engine.box * Math.round(v / engine.box); d += v * v; }
        const bin = Math.floor(Math.sqrt(d) * 10);
        if (bin < 90) bins[bin] = (bins[bin] as number) + 2;
      }
    }
    const many = engine.n / 3;
    const g = [...bins].map((count, i) => count / frames / many / ((4 / 3) * Math.PI * (((i + 1) / 10) ** 3 - (i / 10) ** 3) * (many / engine.box ** 3)));
    const peak = g.indexOf(Math.max(...g.slice(0, 60))) / 10;
    if (process.env.SHOW) console.error({ peak, height: Math.max(...g), each: energy / frames / many, kelvin: kelvin / frames });
    // Measured by X-ray and neutron: the nearest are 2.8 apart. TIP3P's own energy is about -9.5 to -10.
    expect(peak).toBeGreaterThan(2.6);
    expect(peak).toBeLessThan(3.0);
    expect(Math.max(...g)).toBeGreaterThan(2.2);
    expect(energy / frames / many).toBeLessThan(-7);
    expect(energy / frames / many).toBeGreaterThan(-12);
    expect(Math.abs(kelvin / frames - 298)).toBeLessThan(15);
  }, 90_000);

  it('makes hydrogen a gas, as squashed as a gas should be', () => {
    const h2 = formOf('H') as Molecule;
    const engine = ready(fill({ pieces: [h2], copies: 1 }, { pieces: [h2], copies: 60 }, 30));
    engine.run(4_000, 0.005);
    expect(Math.abs(engine.kelvin - 298)).toBeLessThan(90);
    // Barely any pull between them, or it would be a liquid.
    expect(Math.abs(engine.energy) / 61).toBeLessThan(1);
  }, 60_000);
});
