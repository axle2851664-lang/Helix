import { describe, expect, it } from 'vitest';
import { askedToChange, swap, swapsFor, whichAtom } from './change.js';
import { EventBus } from '../core/EventBus.js';
import { conversation } from '../core/talkHarness.js';
import { ChemistryDesk } from './ask.js';
import { Lab } from './Lab.js';
import { countAtoms, formulaOf, neighbours, type Molecule } from './molecule.js';

const off = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
const lab = new Lab(off);
const mol = (name: string) => (lab.here(name)?.molecule ?? null) as Molecule;
const made = (name: string, symbol: string, to: string) => { const it = mol(name); return swap(it, whichAtom(it, symbol) ?? -1, to); };
const bonded = (molecule: Molecule, at: number) => (neighbours(molecule)[at] ?? []).map((i) => molecule.atoms[i]?.symbol ?? '').sort().join('');

describe('changing one atom', () => {
  it('turns water into hydrogen sulfide, with the same two hydrogens', () => {
    const got = made('water', 'O', 'S');
    expect(formulaOf(got.to as Molecule)).toBe('H2S');
    expect(got.hydrogens).toBe(0);
    expect(got.follows.join(' ')).toContain('loses a hydrogen bond');
    expect(got.follows.join(' ')).toContain('larger');
    expect(got.to?.shape.origin).toBe('theory');
  });
  it('adds the hydrogens the new atom needs, and takes away those it cannot hold', () => {
    const toN = made('methane', 'C', 'N');
    expect(formulaOf(toN.to as Molecule)).toBe('H3N');
    expect(toN.hydrogens).toBe(-1);
    const toC = made('ammonia', 'N', 'C');
    expect(formulaOf(toC.to as Molecule)).toBe('CH4');
    expect(toC.hydrogens).toBe(1);
    expect(bonded(toC.to as Molecule, toC.at)).toBe('HHHH');
  });
  it('puts a new hydrogen where there is room, not on top of another atom', () => {
    const got = made('ammonia', 'N', 'C').to as Molecule;
    const middle = got.atoms[0];
    const far = got.atoms.filter((one) => one.symbol === 'H').map((one) => Math.hypot(one.x - (middle?.x ?? 0), one.y - (middle?.y ?? 0), one.z - (middle?.z ?? 0)));
    for (const one of far) expect(one).toBeCloseTo(1.08, 1);
    for (const [i, a] of got.atoms.entries()) for (const b of got.atoms.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeGreaterThan(1);
  });
  it('refuses what cannot hold its bonds, and says why', () => {
    const it = mol('benzene');
    const carbon = it.atoms.findIndex((one) => one.symbol === 'C');
    expect(swap(it, carbon, 'O').refused).toContain('It cannot hold them all');
    expect(swap(it, carbon, 'N').refused).toBeNull();
    expect(swap(mol('table salt'), 0, 'K').refused).toContain('crystal');
    expect(swap(it, carbon, 'Fe').refused).toContain('set number of ordinary bonds');
    expect(swap(it, carbon, 'C').refused).toContain('already');
  });
  it('says what follows, and what it cannot say', () => {
    const toF = made('methanol', 'O', 'S');
    expect(toF.follows.at(-1)).toContain('Nobody has measured this one here');
    const ethanol = made('ethanol', 'O', 'F');
    expect(formulaOf(ethanol.to as Molecule)).toBe('C2H5F');
    expect(ethanol.follows.join(' ')).toContain('loses an alcohol');
    expect(ethanol.follows.join(' ')).toContain('pulls on electrons harder');
  });
  it('keeps every other atom where it was', () => {
    const before = mol('caffeine');
    const got = swap(before, whichAtom(before, 'N') ?? -1, 'P');
    const place = (molecule: Molecule, skip: number) => molecule.atoms.flatMap((one, i) => (i === skip || one.symbol === 'H' ? [] : [`${one.symbol}${one.x.toFixed(4)},${one.y.toFixed(4)},${one.z.toFixed(4)}`]));
    expect(place(got.to as Molecule, got.at)).toEqual(place(before, whichAtom(before, 'N') ?? -1));
    expect(countAtoms((got.to as Molecule).atoms.map((one) => one.symbol)).get('N')).toBe(3);
  });
  it('is asked for in words', () => {
    const said = (text: string) => { const got = askedToChange(text); return got === null ? null : `${got.was}>${got.now}${got.molecule === null ? '' : ` in ${got.molecule}`}`; };
    expect(said('what if I changed the oxygen in water to sulfur')).toBe('O>S in water');
    expect(said('change the nitrogen to phosphorus')).toBe('N>P');
    expect(said('what would happen if the chlorine were fluorine')).toBe('Cl>F');
    expect(said('swap the carbon for silicon')).toBe('C>Si');
    expect([said('change my notes to a list'), said('what if I changed the water to juice'), said('replace the file with a new one')]).toEqual([null, null, null]);
  });
  it('offers swaps of the same kind first', () => {
    expect(swapsFor('O').slice(0, 2)).toEqual(['S', 'Se']);
    expect(swapsFor('Cl')[0]).toBe('F');
  });
});

describe('asked for in conversation', () => {
  const talk = async () => {
    const bus = new EventBus();
    const screens: string[] = [];
    bus.on('WORKSPACE_REQUESTED', ({ workspace }) => screens.push(workspace));
    const mine = new Lab(off);
    return { ...(await conversation(() => ({ text: 'From the model.' }), { chemistry: new ChemistryDesk(mine, bus) })), screens, lab: mine };
  };
  it('is answered at once, and shown', async () => {
    const t = await talk();
    const from = performance.now();
    const reply = await t.say('what if I changed the oxygen in water to sulfur');
    expect(performance.now() - from).toBeLessThan(500);
    expect(t.asked).toHaveLength(0);
    expect(reply.text).toContain('H2O becomes H2S');
    expect(reply.text).toContain('not a substance anybody has made');
    expect(t.lab.state.change?.to?.atoms).toHaveLength(3);
    expect(t.screens).toEqual(['molecular']);
  });
  it('says plainly when it cannot be done', async () => {
    const t = await talk();
    await t.say('show me benzene');
    expect((await t.say('change the carbon to oxygen')).text).toContain('cannot hold them all');
    expect(t.lab.state.change?.to).toBeNull();
  });
  it('says when there is no such atom', async () => {
    const t = await talk();
    expect((await t.say('change the sulfur in water to oxygen')).text).toContain('no sulfur atom');
  });
  it('goes to the model when it is to be explained, with the facts', async () => {
    const t = await talk();
    await t.say('explain what would happen if the oxygen in water were sulfur');
    expect(t.asked).toHaveLength(1);
    expect(JSON.stringify(t.asked[0])).toContain('not a measured structure');
  });
  it('leaves the rest alone', async () => {
    const t = await talk();
    for (const text of ['change my notes to a list', 'replace the file with a new one', 'change the model to mistral']) await t.say(text);
    expect(t.lab.state.change).toBeNull();
    expect(t.screens).toEqual([]);
  });
  it('can be put back', async () => {
    const t = await talk();
    await t.say('what if the oxygen in water were sulfur');
    t.lab.putBack();
    expect(t.lab.state.change).toBeNull();
    expect(t.lab.state.subject?.molecule?.atoms[0]?.symbol).toBe('O');
  });
});
