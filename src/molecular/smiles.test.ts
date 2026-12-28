import { describe, expect, it } from 'vitest';
import { builtMolecule, fromSmiles, inNode } from './smiles.js';
import { bondLength, pointGroup } from './geometry.js';
import { formulaOf, neighbours } from './molecule.js';
import { groupsIn } from './groups.js';

describe('a shape worked out from the letters', () => {
  it('has the right atoms, in three dimensions, and says it was computed', async () => {
    const built = await fromSmiles('Cn1c(=O)c2c(ncn2C)n(C)c1=O');
    const caffeine = builtMolecule(built.molfile, 'caffeine');
    expect(formulaOf(caffeine)).toBe('C8H10N4O2');
    expect(caffeine.shape.origin).toBe('computed');
    expect(caffeine.flat).toBeUndefined();
    expect(new Set(caffeine.atoms.map((one) => one.z.toFixed(2))).size).toBeGreaterThan(3);
    expect(groupsIn(caffeine).filter((one) => one.name === 'aromatic ring')).toHaveLength(2);
  }, 30_000);
  it('has bonds of the lengths bonds are', async () => {
    const glucose = builtMolecule((await fromSmiles('OC[C@H]1OC(O)[C@H](O)[C@@H](O)[C@@H]1O')).molfile, 'glucose');
    for (const bond of glucose.bonds) {
      const [a, b] = [glucose.atoms[bond.a]?.symbol, glucose.atoms[bond.b]?.symbol];
      const far = bondLength(glucose, bond);
      if (a === 'H' || b === 'H') expect(far, `${a}-${b}`).toBeGreaterThan(0.9);
      else expect(far, `${a}-${b}`).toBeGreaterThan(1.3);
      expect(far, `${a}-${b}`).toBeLessThan(1.8);
    }
    // Nothing sits on top of anything else.
    const near = neighbours(glucose);
    glucose.atoms.forEach((one, i) => glucose.atoms.slice(i + 1).forEach((other, k) => {
      if (near[i]?.includes(i + 1 + k) === true) return;
      expect(Math.hypot(one.x - other.x, one.y - other.y, one.z - other.z)).toBeGreaterThan(1.2);
    }));
  }, 30_000);
  it('finds the symmetry of something simple', async () => {
    expect(pointGroup(builtMolecule((await fromSmiles('C')).molfile, 'methane'))).toBe('Td');
  }, 30_000);
  it('says so rather than inventing something for nonsense', async () => {
    await expect(fromSmiles('this is not a molecule')).rejects.toThrow();
  }, 30_000);
});

describe('where it reads its tables from', () => {
  it('knows Node by its own name, and not by there being no window', () => {
    expect(inNode()).toBe(true);
    // A worker has no window either, so that question must not be the one asked.
    expect(typeof window).toBe('undefined');
  });
});
