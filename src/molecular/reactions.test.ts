import { describe, expect, it } from 'vitest';
import { atomsOfSide, massOfSide, react, readsAsReaction, sidesOf, writeReaction, writeSide, type Reaction } from './reactions.js';
import { readSpecies, type Species } from './species.js';

const ask = (text: string): Reaction => { const [left, right] = sidesOf(text).map((side) => side.map((one) => { const it = readSpecies(one); if (it === null) throw new Error(`cannot read ${one}`); return it; })) as [Species[], Species[]]; return react(text, left, right); };
const said = (text: string) => { const got = ask(text); return got.verdict === 'established' || got.verdict === 'given' ? writeReaction(got) : got.verdict; };

describe('reactions', () => {
  it.each([
    ['hydrogen + oxygen', '2 H2(g) + O2(g) → 2 H2O(l)', -571.6],
    ['methane + oxygen', 'CH4(g) + 2 O2(g) → CO2(g) + 2 H2O(l)', -890.5],
    ['propane and oxygen', 'C3H8(g) + 5 O2(g) → 3 CO2(g) + 4 H2O(l)', -2219.9],
    ['glucose + oxygen', 'C6H12O6(s) + 6 O2(g) → 6 CO2(g) + 6 H2O(l)', -2802.5],
    ['sodium + chlorine', '2 Na(s) + Cl2(g) → 2 NaCl(s)', -822.4],
    ['sodium + water', '2 Na(s) + 2 H2O(l) → 2 NaOH(aq) + H2(g)', -368.6],
    ['hydrochloric acid + sodium hydroxide', 'HCl(aq) + NaOH(aq) → NaCl(aq) + H2O(l)', -55.8],
    ['vinegar + baking soda', 'CH3COOH(aq) + NaHCO3(aq) → CH3COONa(aq) + H2O(l) + CO2(g)', 12.5],
    ['H2SO4 + Ca(OH)2', null, null],
    ['zinc + HCl', 'Zn(s) + 2 HCl(aq) → ZnCl2(aq) + H2(g)', -153.9],
    ['iron + copper(II) sulfate', 'Fe(s) + CuSO4(aq) → FeSO4(aq) + Cu(s)', -153.9],
    ['silver nitrate + sodium chloride', 'AgNO3(aq) + NaCl(aq) → AgCl(s) + NaNO3(aq)', -65.4],
    ['Pb(NO3)2 + KI', 'Pb(NO3)2(aq) + 2 KI(aq) → PbI2(s) + 2 KNO3(aq)', -63.4],
    ['iron + oxygen', '4 Fe(s) + 3 O2(g) → 2 Fe2O3(s)', -1648.4],
    ['potassium + oxygen', 'K(s) + O2(g) → KO2(s)', -284.9],
    ['aluminium + hydrochloric acid', '2 Al(s) + 6 HCl(aq) → 2 AlCl3(aq) + 3 H2(g)', -1062],
    ['nitrogen + hydrogen', 'N2(g) + 3 H2(g) ⇌ 2 NH3(g)', -91.8],
    ['limestone', 'CaCO3(s) ⇌ CaO(s) + CO2(g)', 179.2],
    ['chlorine + potassium iodide', 'Cl2(g) + 2 KI(aq) → 2 KCl(aq) + I2(aq)', null],
    ['ammonium chloride + sodium hydroxide', 'NH4Cl(aq) + NaOH(aq) → NaCl(aq) + NH3(g) + H2O(l)', null],
  ])('%s', (text, equation, heat) => {
    if (equation === null) { expect(ask(text).verdict).toBe('established'); return; }
    expect(said(text)).toBe(equation);
    const got = ask(text);
    if (heat !== null) expect(got.heat).toBeCloseTo(heat, 0);
    expect(massOfSide(got.reactants)).toBeCloseTo(massOfSide(got.products), 6);
    expect(atomsOfSide(got.reactants)).toEqual(new Map([...atomsOfSide(got.reactants).keys()].map((one) => [one, atomsOfSide(got.products).get(one)])));
  });
  it('says when nothing happens, and why', () => {
    expect(['neon + sodium', 'copper + hydrochloric acid', 'copper + zinc sulfate', 'gold + oxygen', 'sodium chloride + potassium nitrate', 'iodine + sodium chloride', 'copper + zinc', 'iron + water'].map(said)).toEqual(Array(8).fill('none'));
  });
  it('tells dissolving from reacting', () => {
    expect(['salt + water', 'sugar + water', 'AgCl + water', 'ethanol + water'].map((text) => [said(text), ask(text).kind])).toEqual([['none', 'dissolving'], ['none', 'dissolving'], ['none', 'no reaction'], ['none', 'dissolving']]);
  });
  it('says when it does not know, and makes nothing up', () => {
    expect(['copper + nitric acid', 'xenon + water', 'iron + bromine', 'benzene + chlorine', 'manganese + oxygen'].map(said)).toEqual(Array(5).fill('unknown'));
  });
  it('checks what somebody wrote, without vouching for it', () => {
    expect(said('H2 + O2 -> H2O')).toBe('2 H2(g) + O2(g) → 2 H2O(l)');
    expect(ask('H2 + O2 -> H2O').verdict).toBe('established');
    expect(ask('H2 + O2 -> H2O2').verdict).toBe('given');
    expect(ask('H2 + O2 -> H2O2').why).toContain('gives water instead');
    expect(ask('H2 + O2 -> CO2').why).toContain('Hydrogen is only on the left');
    expect(said('KMnO4 + HCl -> KCl + MnCl2 + H2O + Cl2')).toMatch(/^2 KMnO4 \+ 16 HCl\(aq\) → 2 KCl \+ 2 MnCl2 \+ 8 H2O\(l\) \+ 5 Cl2\(g\)$/);
  });
  it('follows the electrons', () => {
    const of = (text: string) => ask(text).electrons.map(({ symbol, from, to }) => `${symbol} ${from.join()}>${to.join()}`);
    expect(of('sodium + chlorine')).toEqual(['Na 0>1', 'Cl 0>-1']);
    expect(of('KMnO4 + HCl -> KCl + MnCl2 + H2O + Cl2')).toEqual(['Mn 7>2', 'Cl -1>-1,0']);
    expect(ask('KMnO4 + HCl -> KCl + MnCl2 + H2O + Cl2').electronsWhole).toBe(true);
    expect(of('H2O2')).toEqual(['O -1>-2,0']);
    expect(of('hydrochloric acid + sodium hydroxide')).toEqual([]);
    expect(of('silver nitrate + sodium chloride')).toEqual([]);
  });
  it('leaves out the ions that only watch', () => {
    const net = (text: string) => { const got = ask(text).net; return got === null ? null : `${writeSide(got.reactants)} > ${writeSide(got.products)} | ${got.watching.join()}`; };
    expect(net('silver nitrate + sodium chloride')).toBe('Ag^+(aq) + Cl^-(aq) > AgCl(s) | NO3^-,Na^+');
    expect(net('HCl + NaOH')).toBe('H^+(aq) + OH^-(aq) > H2O(l) | Cl^-,Na^+');
    expect(net('methane + oxygen')).toBeNull();
  });
  it('does not go into what is dangerous to make', () => {
    expect(['ammonium nitrate', 'potassium nitrate + sulfur', 'aluminium + iron(III) oxide', 'hydrogen peroxide + ethanol'].map(said)).toEqual(Array(4).fill('refused'));
  });
  it('knows a reaction from a name', () => {
    expect(['H2 + O2', 'Na+Cl2', 'sodium + water', 'A -> B'].map(readsAsReaction)).toEqual([true, true, true, true]);
    expect(['caffeine', 'Na+', 'NH4+', 'vitamin C', 'pdb 1CRN'].map(readsAsReaction)).toEqual([false, false, false, false, false]);
  });
});
