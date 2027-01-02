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

  it('makes hydrogen a gas, as squashed as a gas should be', () => {
    const h2 = formOf('H') as Molecule;
    const engine = ready(fill({ pieces: [h2], copies: 1 }, { pieces: [h2], copies: 60 }, 30));
    engine.run(4_000, 0.005);
    expect(Math.abs(engine.kelvin - 298)).toBeLessThan(90);
    // Barely any pull between them, or it would be a liquid.
    expect(Math.abs(engine.energy) / 61).toBeLessThan(1);
  }, 60_000);
});
