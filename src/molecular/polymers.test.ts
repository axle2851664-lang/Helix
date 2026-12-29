import { beforeAll, describe, expect, it } from 'vitest';
import { Molecule, Resources } from 'openchemlib';
import { CHAINS, chainNamed, sugar } from './polymers.js';

beforeAll(() => Resources.registerFromNodejs());
/** The same molecule gives the same letters, however it was written. */
const id = (smiles: string) => Molecule.fromSmiles(smiles).getIDCode();
/** As ChEBI has them. */
const CHEBI = {
  bGlc: 'OC[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@@H]1O', aGlc: 'OC[C@H]1O[C@H](O)[C@H](O)[C@@H](O)[C@@H]1O', bMan: 'OC[C@H]1O[C@@H](O)[C@@H](O)[C@@H](O)[C@@H]1O', aMan: 'OC[C@H]1O[C@H](O)[C@@H](O)[C@@H](O)[C@@H]1O',
  aGal: 'OC[C@H]1O[C@H](O)[C@H](O)[C@@H](O)[C@H]1O', bGlcA: 'O=C(O)[C@H]1O[C@@H](O)[C@H](O)[C@@H](O)[C@@H]1O', aGalA: 'O=C(O)[C@H]1O[C@H](O)[C@H](O)[C@@H](O)[C@H]1O', pro: 'O=C(O)[C@@H]1CCCN1', hyp: 'O=C(O)[C@@H]1C[C@@H](O)CN1', ala: 'C[C@H](N)C(=O)O', gly: 'NCC(=O)O', acetic: 'CC(=O)O', methanol: 'CO',
} as const;
const names = new Map<string, string>();
beforeAll(() => { for (const [name, smiles] of Object.entries(CHEBI)) names.set(id(smiles), name); });

/** Taken apart with water: each link between two parts is cut, and an OH put on the one side and an H on the other. */
function apart(smiles: string): string[] {
  const it = Molecule.fromSmiles(smiles);
  it.ensureHelperArrays(Molecule.cHelperRings);
  const cuts: Array<[number, number, number]> = [];
  const oxygens = (c: number) => Array.from({ length: it.getConnAtoms(c) }, (_, i) => it.getConnAtom(c, i)).filter((n) => it.getAtomicNo(n) === 8).length;
  for (let bond = 0; bond < it.getAllBonds(); bond += 1) {
    if (it.isRingBond(bond)) continue;
    for (const [c, x] of [[0, 1], [1, 0]].map(([p, q]) => [it.getBondAtom(p as 0 | 1, bond), it.getBondAtom(q as 0 | 1, bond)] as [number, number])) {
      if (it.getAtomicNo(c) !== 6 || it.getConnAtoms(x) < 2) continue;
      const acetal = it.getAtomicNo(x) === 8 && it.isRingAtom(c) && oxygens(c) === 2;
      const acyl = [7, 8].includes(it.getAtomicNo(x)) && !it.isRingAtom(c) && Array.from({ length: it.getConnAtoms(c) }, (_, i) => i).some((i) => it.getConnBondOrder(c, i) === 2 && it.getAtomicNo(it.getConnAtom(c, i)) === 8);
      if (acetal || acyl) { cuts.push([c, x, bond]); break; }
    }
  }
  for (const [c, x, bond] of cuts) {
    // The cut end keeps its place, so which way it faces is kept too.
    const o = it.addAtom(8);
    it.setBondAtom(0, bond, c);
    it.setBondAtom(1, bond, o);
    void x;
  }
  it.ensureHelperArrays(Molecule.cHelperNeighbours);
  return it.getFragments().map((one) => { one.ensureHelperArrays(Molecule.cHelperCIP); return names.get(one.getIDCode()) ?? one.toIsomericSmiles(); }).sort();
}

describe('pieces of chains', () => {
  it('are made from sugars that are what ChEBI says they are', () => {
    expect(names.get(id(sugar({ kind: 'Glc' })))).toBe('bGlc');
    expect(names.get(id(sugar({ kind: 'Glc', alpha: true })))).toBe('aGlc');
    expect(names.get(id(sugar({ kind: 'Man' })))).toBe('bMan');
    expect(names.get(id(sugar({ kind: 'Man', alpha: true })))).toBe('aMan');
    expect(names.get(id(sugar({ kind: 'Gal', alpha: true })))).toBe('aGal');
    expect(names.get(id(sugar({ kind: 'GlcA' })))).toBe('bGlcA');
    expect(names.get(id(sugar({ kind: 'GalA', alpha: true })))).toBe('aGalA');
  });
  it.each([
    ['xanthan gum', ['aMan', 'acetic', 'bGlc', 'bGlc', 'bGlcA', 'bMan']], ['guar', ['aGal', 'bMan', 'bMan', 'bMan']], ['cellulose', ['bGlc', 'bGlc', 'bGlc', 'bGlc']], ['cornstarch', ['aGlc', 'aGlc', 'aGlc', 'aGlc']],
    ['pectin', ['aGalA', 'aGalA', 'aGalA', 'aGalA', 'methanol', 'methanol']], ['gelatin', ['ala', 'gly', 'gly', 'hyp', 'pro', 'pro']],
  ])('%s comes apart into what it is made of', (name, parts) => expect(apart(chainNamed(name)?.smiles ?? '')).toEqual(parts));
  it('can all be read, and are one piece, or a salt', () => {
    for (const one of CHAINS) { const it = Molecule.fromSmiles(one.smiles); expect(it.getFragments().length, one.name).toBe(one.name === 'Soap' ? 2 : 1); expect(it.getAllAtoms(), one.name).toBeLessThan(80); }
  });
});
