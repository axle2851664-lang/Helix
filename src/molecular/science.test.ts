import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bySymbol, configurationOf, ELEMENTS, placeOf, shells, valence, whyDifferent, type Element } from './elements.js';
import { ELEMENT_NOTES } from './elementNotes.js';
import { bondLength, centreOf, dipole, kindOfBond, pointGroup, polarity, shapeAt } from './geometry.js';
import { groupsIn } from './groups.js';
import { formulaOf, countAtoms, massOf, readFormula, readPdb, readSdf, type Molecule } from './molecule.js';
import { asksHowToMake, concern } from './safety.js';

const file = (name: string) => readFileSync(new URL(`./${name.endsWith('.sdf') ? 'samples' : 'fixtures'}/${name}`, import.meta.url), 'utf8');
const load = (cid: number, name: string): Molecule => readSdf(file(`c${cid}.sdf`), name, { origin: 'computed', name: 'PubChem' });
const props = (JSON.parse(file('props.json')) as { PropertyTable: { Properties: Array<{ CID: number; MolecularFormula: string; MolecularWeight: string }> } }).PropertyTable.Properties;
const e = (symbol: string) => bySymbol(symbol) as Element;

describe('the elements', () => {
  it('are all 118, in order, each with notes', () => {
    expect(ELEMENTS).toHaveLength(118);
    ELEMENTS.forEach((one, i) => {
      expect(one.z).toBe(i + 1);
      expect(ELEMENT_NOTES.get(one.symbol)?.uses, one.symbol).toBeTruthy();
    });
    expect(ELEMENT_NOTES.size).toBe(118);
  });
  it('have as many electrons in their shells as protons', () => {
    for (const one of ELEMENTS) expect(shells(one).reduce((a, b) => a + b, 0), one.symbol).toBe(one.z);
  });
  it('have natural isotopes that add up to all of it, and to its mass', () => {
    for (const one of ELEMENTS.filter((each) => each.isotopes.length > 0)) {
      expect(one.isotopes.reduce((sum, [, , share]) => sum + share, 0), one.symbol).toBeCloseTo(1, 2);
      expect(Math.abs(one.isotopes.reduce((sum, [, mass, share]) => sum + mass * share, 0) - one.mass), one.symbol).toBeLessThan(0.08);
    }
  });
  it('stand where the table puts them', () => {
    const at = (symbol: string) => Object.values(placeOf(e(symbol)));
    expect([at('H'), at('He'), at('Na'), at('Cl'), at('Fe'), at('Xe'), at('La'), at('Lu'), at('Hf'), at('Au'), at('Og')]).toEqual([[1, 1], [1, 18], [3, 1], [3, 17], [4, 8], [5, 18], [6, null], [6, null], [6, 4], [6, 11], [7, 18]]);
  });
  it('lose and gain electrons in the right order', () => {
    expect(configurationOf(e('Na'), 1)).toBe('1s2 2s2 2p6');
    expect(configurationOf(e('Cl'), -1)).toBe('1s2 2s2 2p6 3s2 3p6');
    expect(configurationOf(e('Fe'), 2)).toBe('1s2 2s2 2p6 3s2 3p6 3d6');
    expect(configurationOf(e('Fe'), 3)).toBe('1s2 2s2 2p6 3s2 3p6 3d5');
    expect(configurationOf(e('H'), -1)).toBe('1s2');
  });
  it('know how many take part', () => expect(['Na', 'Ne', 'C', 'Cl', 'Fe', 'Al', 'Pb'].map((one) => valence(e(one)))).toEqual([1, 8, 4, 7, null, 3, 4]));
  it('explain sodium against neon by their shells', () => {
    const said = whyDifferent(e('Na'), e('Ne'));
    expect(said).toContain('Na+');
    expect(said).toContain('outer shell is full');
    expect(said).toMatch(/4\.2 times/);
  });
});

describe('formulas', () => {
  it('are read as chemists write them', () => {
    const read = (text: string) => { const got = readFormula(text); return got === null ? null : [Object.fromEntries(got.counts), got.charge]; };
    expect(read('Ca(OH)2')).toEqual([{ Ca: 1, O: 2, H: 2 }, 0]);
    expect(read('CuSO4.5H2O')).toEqual([{ Cu: 1, S: 1, O: 9, H: 10 }, 0]);
    expect(read('H₂O')).toEqual([{ H: 2, O: 1 }, 0]);
    expect(read('NH4+')).toEqual([{ N: 1, H: 4 }, 1]);
    expect(read('SO4^2-')).toEqual([{ S: 1, O: 4 }, -2]);
    expect(read('[Cu(NH3)4]2+')).toEqual([{ Cu: 1, N: 4, H: 12 }, 2]);
    expect([read('Hello'), read('Xy2'), read(''), read('Ca(OH'), read('water')]).toEqual([null, null, null, null, null]);
  });
});

describe('real molecules, against what is known of them', () => {
  const known = new Map(props.map((one) => [one.CID, one]));
  it.each([[962, 'water'], [297, 'methane'], [280, 'carbon dioxide'], [222, 'ammonia'], [241, 'benzene'], [702, 'ethanol'], [5793, 'glucose'], [2519, 'caffeine'], [176, 'acetic acid']])('%i %s has the atoms and mass PubChem says', (cid, name) => {
    const molecule = load(cid, name);
    expect(formulaOf(molecule)).toBe(known.get(cid)?.MolecularFormula);
    expect(massOf(countAtoms(molecule.atoms.map((atom) => atom.symbol)))).toBeCloseTo(Number(known.get(cid)?.MolecularWeight), 1);
  });
  it('have the symmetry the textbooks give', () => {
    expect([[962, 'water'], [297, 'methane'], [280, 'co2'], [222, 'ammonia'], [241, 'benzene'], [5793, 'glucose']].map(([cid, name]) => pointGroup(load(cid as number, name as string)))).toEqual(['C2v', 'Td', 'D∞h', 'C3v', 'D6h', 'C1']);
  });
  it('have the shapes and angles', () => {
    const shape = (cid: number) => { const m = load(cid, ''); return shapeAt(m, centreOf(m) as number); };
    expect(shape(962)).toMatchObject({ shape: 'bent', pairs: 2, hybrid: 'sp3' });
    expect(shape(962)?.angles[0]).toBeGreaterThan(102);
    expect(shape(962)?.angles[0]).toBeLessThan(107);
    expect(shape(297)?.angles[0]).toBeCloseTo(109.5, 0);
    expect(shape(280)).toMatchObject({ shape: 'linear', hybrid: 'sp' });
    expect(shape(280)?.angles[0]).toBeCloseTo(180, 0);
    expect(shape(222)).toMatchObject({ shape: 'trigonal pyramidal', pairs: 1 });
  });
  it('are polar or not', () => {
    expect(dipole(load(962, ''))?.debye).toBeGreaterThan(1.4);
    const polar = (cid: number) => polarity(load(cid, ''))?.polar;
    expect([962, 222, 702, 280, 297, 241].map(polar)).toEqual([true, true, true, false, false, false]);
  });
  it('have bonds as long as they are', () => {
    const benzene = load(241, '');
    for (const bond of benzene.bonds.filter(({ a, b }) => benzene.atoms[a]?.symbol === 'C' && benzene.atoms[b]?.symbol === 'C')) expect(bondLength(benzene, bond)).toBeCloseTo(1.39, 1);
  });
  it('have the groups they are named for', () => {
    const groups = (cid: number) => groupsIn(load(cid, '')).map((one) => one.name).sort();
    expect(groups(702)).toEqual(['alcohol']);
    expect(groups(176)).toEqual(['carboxylic acid']);
    expect(groups(241)).toEqual(['aromatic ring']);
    expect(groups(2519).filter((one) => one === 'aromatic ring')).toHaveLength(2);
    expect(groups(5793)).toEqual(['alcohol', 'alcohol', 'alcohol', 'alcohol', 'alcohol', 'ether']);
  });
  it('and a protein, with its folds', () => {
    const crambin = readPdb(file('1crn.pdb'), 'crambin', { origin: 'experiment', name: 'RCSB' });
    expect(crambin.atoms).toHaveLength(327);
    expect(crambin.bonds.length).toBeGreaterThan(320);
    expect(crambin.bonds.length).toBeLessThan(350);
    expect(new Set(crambin.atoms.map((atom) => atom.fold))).toEqual(new Set(['helix', 'sheet', 'coil']));
  });
});

describe('bonds', () => {
  it.each([['Na', 'Cl', 'ionic'], ['O', 'H', 'polar covalent'], ['C', 'H', 'covalent'], ['O', 'O', 'covalent'], ['Cu', 'Zn', 'metallic'], ['Mg', 'O', 'ionic'], ['H', 'F', 'polar covalent'], ['Si', 'O', 'polar covalent']])('%s and %s: %s', (a, b, kind) => expect(kindOfBond(a, b).kind).toBe(kind));
});

describe('what is not helped with', () => {
  it('is known by name and by formula', () => {
    expect([concern('sarin'), concern('TNT'), concern('C3H6N6O6'), concern('chlorine and mustard gas')].every((one) => one !== null)).toBe(true);
    expect([concern('water'), concern('caffeine'), concern('glucose', 'C6H12O6'), concern('sodium chloride'), concern('mustard seed')]).toEqual([null, null, null, null, null]);
  });
  it('and making is told from asking about', () => {
    expect([asksHowToMake('how do I make TNT'), asksHowToMake('synthesis of sarin route to'), asksHowToMake('what is TNT'), asksHowToMake('show me TNT')]).toEqual([true, true, false, false]);
  });
});
