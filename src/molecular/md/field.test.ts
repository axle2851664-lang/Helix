import { describe, expect, it } from 'vitest';
import { MORE, SAMPLES } from '../samples.js';
import { readSdf, type Molecule } from '../molecule.js';
import { chargesOf, topologyOf } from './field.js';

const read = (sdf: string, name: string) => readSdf(sdf, name, { origin: 'computed', name: 'PubChem' });
const bare = (it: Molecule): Molecule => ({ ...it, atoms: it.atoms.map(({ partial: _, ...atom }) => atom) });

describe('charges', () => {
  it('come out as PubChem works them out, near enough, for all that are kept here', () => {
    const worst: Array<[string, number]> = [];
    let sum = 0;
    let many = 0;
    for (const { sdf, name } of [...SAMPLES, ...MORE]) {
      const it = read(sdf, name);
      if (it.atoms.some((atom) => atom.partial === undefined) || Math.abs(it.atoms.reduce((all, atom) => all + (atom.partial ?? 0), 0)) > 0.03) continue;
      const mine = chargesOf(bare(it));
      expect(mine.reduce((a, b) => a + b, 0), name).toBeCloseTo(0, 6);
      const off = it.atoms.map((atom, i) => Math.abs((atom.partial ?? 0) - (mine[i] ?? 0)));
      worst.push([name, Math.max(...off)]);
      sum += off.reduce((a, b) => a + b * b, 0);
      many += off.length;
    }
    if (process.env.SHOW) console.error(worst.sort((a, b) => b[1] - a[1]).slice(0, 14), Math.sqrt(sum / many), worst.length);
    expect(worst.length).toBeGreaterThan(30);
    expect(Math.sqrt(sum / many)).toBeLessThan(0.1);
  });
  it('are not made up for metals', () => expect(() => topologyOf({ name: 'iron', atoms: [{ symbol: 'Fe', x: 0, y: 0, z: 0, charge: 0 }], bonds: [], shape: { origin: 'theory', name: '' } })).toThrow(/no good numbers.*iron/));
});
