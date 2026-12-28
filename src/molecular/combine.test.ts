import { describe, expect, it } from 'vitest';
import { combine, elementsOf } from './combine.js';
import { findElement, type Element } from './elements.js';

const e = (name: string) => findElement(name) as Element;
const of = (a: string, b: string) => combine(e(a), e(b));
const formulas = (a: string, b: string) => of(a, b).candidates.map((one) => one.formula);
const names = (a: string, b: string) => of(a, b).candidates.map((one) => one.name);

describe('what two elements can make', () => {
  it('balances the charges of a metal and a non-metal', () => {
    expect(formulas('sodium', 'chlorine')).toEqual(['NaCl']);
    expect(formulas('calcium', 'fluorine')).toEqual(['CaF2']);
    expect(formulas('aluminium', 'oxygen')).toEqual(['Al2O3']);
    expect(formulas('magnesium', 'nitrogen')).toEqual(['Mg3N2']);
  });
  it('gives every charge a metal takes', () => {
    expect(formulas('iron', 'oxygen')).toEqual(['Fe2O3', 'FeO']);
    expect(names('iron', 'oxygen')).toEqual(['iron(III) oxide', 'iron(II) oxide']);
    expect(formulas('copper', 'chlorine')).toEqual(['CuCl2', 'CuCl']);
  });
  it('knows that sodium and oxygen also make a peroxide', () => {
    expect(formulas('sodium', 'oxygen')).toContain('Na2O');
    expect(formulas('sodium', 'oxygen').some((one) => /O2/.test(one))).toBe(true);
    expect(of('sodium', 'oxygen').notes.join(' ')).toContain('superoxide');
  });
  it('gives the covalent ones their several formulas', () => {
    expect(formulas('carbon', 'oxygen')).toEqual(['CO2', 'CO']);
    expect(formulas('sulfur', 'oxygen')).toContain('SO2');
    expect(formulas('sulfur', 'oxygen')).toContain('SO3');
    expect(formulas('hydrogen', 'oxygen')).toEqual(['H2O']);
    // Written as chemists write them: NH3 and PH3, but H2O and HCl.
    expect(formulas('nitrogen', 'hydrogen')[0]).toBe('NH3');
    expect(formulas('chlorine', 'hydrogen')[0]).toBe('HCl');
    expect(formulas('carbon', 'hydrogen')[0]).toBe('CH4');
  });
  it('says plainly when nothing comes of it', () => {
    expect(of('neon', 'sodium').kind).toBe('no compound');
    expect(of('helium', 'oxygen').why).toContain('full outer shell');
    expect(of('copper', 'zinc').kind).toContain('alloy');
    expect(of('iron', 'iron').kind).toBe('the same element');
    expect(of('xenon', 'fluorine').candidates.length).toBeGreaterThan(1);
  });
  it('never says a thing exists, only that it balances', () => {
    for (const one of of('iron', 'oxygen').candidates) expect(one.standing).toBe('not looked for');
    expect(of('iron', 'oxygen').source.origin).toBe('theory');
    expect(of('iron', 'oxygen').source.note).toContain('not what exists');
  });
  it('reads two elements out of what was typed', () => {
    expect(elementsOf('sodium and chlorine')?.map((one) => one.symbol)).toEqual(['Na', 'Cl']);
    expect(elementsOf('Fe + O')?.map((one) => one.symbol)).toEqual(['Fe', 'O']);
    expect(elementsOf('iron, oxygen')?.map((one) => one.symbol)).toEqual(['Fe', 'O']);
    expect(elementsOf('water and methane')).toBeNull();
    expect(elementsOf('sodium')).toBeNull();
  });
});

describe('asked for and checked', () => {
  const off = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
  it('is read out of a question, when both are elements', async () => {
    const { combining } = await import('./ask.js');
    expect(combining('what compounds do iron and oxygen make')).toEqual(['Fe', 'O']);
    expect(combining('what can sodium and chlorine form')).toEqual(['Na', 'Cl']);
    expect(combining('what are the compounds of carbon and oxygen')).toEqual(['C', 'O']);
    // Not elements, so it is some other question.
    expect(combining('what compounds do water and vinegar make')).toBeNull();
    expect(combining('what can my files and folders make')).toBeNull();
    expect(combining('explain what iron and oxygen make')).toEqual(['Fe', 'O']);
  });
  it('is on the bench at once, before anything is looked up', async () => {
    const { Lab } = await import('./Lab.js');
    const lab = new Lab(off);
    const from = performance.now();
    const made = lab.combineElements(e('iron'), e('oxygen'));
    expect(performance.now() - from).toBeLessThan(50);
    expect(lab.state.combination?.candidates.map((one) => one.formula)).toEqual(['Fe2O3', 'FeO']);
    expect(made.candidates.every((one) => one.standing === 'not looked for')).toBe(true);
  });
  it('marks what PubChem has, and what it has not', async () => {
    const { Lab } = await import('./Lab.js');
    const { PubChem } = await import('./pubchem.js');
    const asked: string[] = [];
    const transport = {
      unavailableReason: () => null,
      fetch: async (url: string) => {
        asked.push(url);
        const formula = /fastformula\/([^/]+)\//.exec(url)?.[1];
        if (formula === 'Fe2O3') return { url, status: 200, body: JSON.stringify({ IdentifierList: { CID: [14833] } }) };
        if (url.includes('cid/14833')) return { url, status: 200, body: JSON.stringify({ PropertyTable: { Properties: [{ CID: 14833, Title: 'Ferric oxide', MolecularFormula: 'Fe2O3', MolecularWeight: '159.69' }] } }) };
        return { url, status: 404, body: '' };
      },
    };
    const lab = new Lab(transport, { pubchem: new PubChem(transport, async () => undefined) });
    lab.combineElements(e('iron'), e('oxygen'));
    await new Promise((done) => { setTimeout(done, 60); });
    const got = lab.state.combination?.candidates ?? [];
    expect(got.map((one) => `${one.formula} ${one.standing}`)).toEqual(['Fe2O3 found', 'FeO not in PubChem']);
    expect(got[0]?.title).toBe('Ferric oxide');
  });
});
