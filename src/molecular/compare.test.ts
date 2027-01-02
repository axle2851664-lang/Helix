import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EventBus } from '../core/EventBus.js';
import { conversation } from '../core/talkHarness.js';
import { ChemistryDesk, comparing } from './ask.js';
import { atLevel, compare, comparisonInWords, degrees, sayComparison, type Comparison } from './compare.js';
import { LEVELS, type Level } from './levels.js';
import { Lab, type Subject } from './Lab.js';
import { countAtoms, readSdf, type Molecule } from './molecule.js';
import { MORE } from './samples.js';
import { laidOver, sharedPart } from './shared.js';

const off = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
const lab = new Lab(off);
const here = (name: string): Subject => { const got = lab.here(name); if (got === null) throw new Error(name); return got; };
const of = (...names: string[]): Comparison => compare(names.map(here));
const fixture = (cid: number) => readSdf(readFileSync(new URL(`./fixtures/c${cid}.sdf`, import.meta.url), 'utf8'), String(cid), { origin: 'computed', name: 'PubChem' });
const mol = (name: string) => here(name).molecule as Molecule;
const left = (molecule: Molecule, only: ReadonlySet<number>) => Object.fromEntries(countAtoms([...only].map((i) => molecule.atoms[i]?.symbol ?? '')));
const row = (it: Comparison, what: string) => it.rows.find((one) => one.what === what)?.cells.map((one) => one?.text ?? null);

describe('what two molecules share', () => {
  it('is all but one methyl, for caffeine and theobromine', () => {
    const [caffeine, theobromine] = [mol('caffeine'), fixture(5429)];
    const got = sharedPart(caffeine, theobromine);
    expect(got).toMatchObject({ certain: true, heavy: [14, 13] });
    expect(got?.pairs.size).toBe(13);
    expect(left(caffeine, got?.only[0] ?? new Set())).toEqual({ C: 1, H: 3 });
    expect(left(theobromine, got?.only[1] ?? new Set())).toEqual({ H: 1 });
  });
  it('is a carbon and an oxygen, for methanol and ethanol', () => expect(sharedPart(mol('methanol'), mol('ethanol'))?.pairs.size).toBe(2));
  it('is all of it, for a thing and itself', () => {
    for (const name of ['glucose', 'benzene', 'caffeine', 'octane']) { const got = sharedPart(mol(name), mol(name)); expect(got?.only.map((one) => one.size), name).toEqual([0, 0]); }
  });
  it('matches a ring whichever way its double bonds are drawn', () => {
    // Aspirin and paracetamol: the ring, and the oxygen on it. What is next to those is not the same.
    const got = sharedPart(fixture(2244), fixture(1983));
    expect(got?.pairs.size).toBe(7);
  });
  it('is found soon enough not to be waited for', () => {
    const from = performance.now();
    sharedPart(mol('caffeine'), mol('glucose'));
    sharedPart(fixture(2244), mol('caffeine'));
    expect(performance.now() - from).toBeLessThan(700);
  });
  it('is laid the same way in both, and nothing is stretched', () => {
    const [caffeine, theobromine] = [mol('caffeine'), fixture(5429)];
    const pairs = sharedPart(caffeine, theobromine)?.pairs ?? new Map<number, number>();
    const over = laidOver(caffeine, theobromine, pairs);
    const off2 = Math.sqrt([...pairs].reduce((sum, [a, b]) => { const [p, q] = [caffeine.atoms[a], over.atoms[b]]; return sum + ((p?.x ?? 0) - (q?.x ?? 9)) ** 2 + ((p?.y ?? 0) - (q?.y ?? 9)) ** 2 + ((p?.z ?? 0) - (q?.z ?? 9)) ** 2; }, 0) / pairs.size);
    expect(off2).toBeLessThan(0.15);
    const far = (it: Molecule) => Math.hypot((it.atoms[0]?.x ?? 0) - (it.atoms[9]?.x ?? 0), (it.atoms[0]?.y ?? 0) - (it.atoms[9]?.y ?? 0), (it.atoms[0]?.z ?? 0) - (it.atoms[9]?.z ?? 0));
    expect(far(over)).toBeCloseTo(far(theobromine), 5);
  });
});

describe('a comparison', () => {
  it('says why water boils so much higher than methane', () => {
    const it2 = of('water', 'methane');
    expect(row(it2, 'Boils')).toEqual(['100 °C', '−161.5 °C']);
    expect(row(it2, 'Polar')).toEqual(['yes', 'no']);
    expect(it2.only.map((one) => one.size)).toEqual([0, 0]);
    expect(it2.reasons.join(' ')).toContain('Water boils 262 °C higher than methane. What holds it together is hydrogen bonds');
  });
  it('says that neither methane nor carbon dioxide is polar, for all that one has polar bonds', () => {
    const it2 = of('methane', 'carbon dioxide');
    expect(row(it2, 'Polar')).toEqual(['no', 'no']);
    expect(row(it2, 'Shape')).toEqual(['tetrahedral', 'linear']);
  });
  it('gives size as the reason between two alike, and no reason where none fits', () => {
    expect(of('ethane', 'octane').reasons.join(' ')).toContain('octane is larger');
    // Smaller, and yet it boils higher.
    expect(of('hydrogen peroxide', 'ethanol').reasons.join(' ')).toContain('I will not offer one');
  });
  it('knows a salt from a molecule', () => {
    const it2 = of('table salt', 'glucose');
    expect(row(it2, 'Formula')).toEqual(['NaCl', 'C6H12O6']);
    expect(it2.reasons.join(' ')).not.toContain('share');
    expect(it2.reasons.join(' ')).toContain('melts 655 °C higher than glucose. What holds it together is the pull between opposite ions');
    expect(row(it2, 'Polar')?.[0]).toBe('not a molecule');
  });
  it('puts elements side by side by their shells', () => {
    const it2 = of('sodium', 'neon');
    expect(row(it2, 'Shells')).toEqual(['2, 8, 1', '2, 8']);
    expect(it2.reasons.join(' ')).toContain('outer shell is full');
  });
  it('knows many that people ask about without waiting for anybody', () => {
    for (const { name } of MORE) { const got = here(name); expect(got.molecule?.atoms.length, name).toBeGreaterThan(7); expect(countAtoms(got.molecule?.atoms.map((atom) => atom.symbol) ?? []).get('C'), name).toBeGreaterThan(0); }
    expect(of('aspirin', 'paracetamol').shared?.pairs.size).toBe(7);
    expect(of('caffeine', 'theobromine').shared?.pairs.size).toBe(13);
    const sugars = of('glucose', 'fructose');
    expect(sugars.reasons[0]).toContain('isomers');
    // The one is not given the other's figures for being made of the same atoms.
    expect(row(sugars, 'Melts')).toEqual(['146 °C', null]);
  });
  it('takes three, and says where each thing is from', () => {
    const it2 = of('methane', 'ethane', 'propane');
    expect(row(it2, 'Boils')).toHaveLength(3);
    expect(it2.rows.flatMap((one) => one.cells).every((one) => one === null || one.source.name !== '')).toBe(true);
    expect(comparisonInWords(it2)).toContain('experiment: CRC Handbook');
  });
  it('does not take another thing of the same formula for the one it knows', () => {
    const fructose: Subject = { ...here('glucose'), title: 'Fructose', compound: null };
    expect(row(compare([here('glucose'), fructose]), 'Melts')).toEqual(['146 °C', null]);
  });
  it('leaves out what should be left out', () => {
    const it2 = compare([{ ...here('water'), concern: 'an explosive' }, here('methane')]);
    expect(it2.held).not.toBeNull();
    expect(it2.rows.map((one) => one.what)).not.toContain('Boils');
  });
  it('reads degrees as they come', () => expect(['178 °C', '352 °F at 760 mmHg', '-161.5 °C', 'decomposes', null].map(degrees)).toEqual([178, 177.8, -161.5, null, null]));
  it('is said aloud without symbols', () => expect(sayComparison(of('water', 'methane'), true)).not.toMatch(/[°−*|]/));
});

describe('asked in conversation', () => {
  it.each([
    ['compare methane and carbon dioxide', 'methane|carbon dioxide'], ['what is the difference between ethanol and methanol?', 'ethanol|methanol'], ['how is caffeine different from theobromine', 'caffeine|theobromine'],
    ['water vs ammonia', 'water|ammonia'], ['compare methane, ethane and propane', 'methane|ethane|propane'], ['Victor, compare the structure of glucose and caffeine please', 'glucose|caffeine'], ['tell me the difference between sodium and neon', 'sodium|neon'],
  ])('%j', (text, names) => expect(comparing(text)?.join('|')).toBe(names));
  const talk = async () => { const bus = new EventBus(); const screens: string[] = []; bus.on('WORKSPACE_REQUESTED', ({ workspace }) => screens.push(workspace)); const mine = new Lab(off); return { ...(await conversation(() => ({ text: 'From the model.' }), { chemistry: new ChemistryDesk(mine, bus) })), screens, lab: mine }; };
  it('is answered at once, with no model', async () => {
    const t = await talk();
    const from = performance.now();
    const reply = await t.say('compare water and methane');
    expect(performance.now() - from).toBeLessThan(500);
    expect(t.asked).toHaveLength(0);
    expect(reply.text).toContain('hydrogen bonds');
    expect(t.lab.state.comparison?.subjects).toHaveLength(2);
    expect(t.screens).toEqual(['molecular']);
  });
  it('goes to the model once to be explained, with the facts', async () => {
    const t = await talk();
    await t.say('explain why water is different from methane');
    expect(t.asked).toHaveLength(1);
    expect(JSON.stringify(t.asked[0])).toContain('CRC Handbook');
  });
  it('leaves the rest alone', async () => {
    const t = await talk();
    for (const text of ['compare my two files', 'what is the difference between an atom and an ion', 'gold vs bitcoin', 'compare these two']) await t.say(text);
    expect(t.lab.state.comparison).toBeNull();
    expect(t.screens).toEqual([]);
  });
});

describe('a comparison, at each level', () => {
  const whole = of('glucose', 'benzene');
  const whats = (level: Level) => atLevel(whole, level).rows.map((one) => one.what);
  it('tells more at each, and never takes back what it told before', () => {
    const plainly: Record<string, string> = { 'Turns to liquid': 'Melts', 'Turns to gas': 'Boils', 'What holds it together': 'Held together by' };
    const [a, b, c, d] = LEVELS.map((level) => whats(level).map((one) => plainly[one] ?? one)) as [string[], string[], string[], string[]];
    for (const [less, more] of [[a, b], [b, c], [c, d]] as const) { expect(more.length).toBeGreaterThan(less.length); expect(less.filter((one) => !more.includes(one))).toEqual([]); }
    expect(d).toEqual(whole.rows.map((one) => one.what));
  });
  it('is careful at all of them', () => { for (const level of LEVELS) expect(whats(level).includes('Take care')).toBe(whole.rows.some((one) => one.what === 'Take care')); });
  it('says what there is more of, and where', () => {
    expect(atLevel(whole, 'simple').more).toMatchObject({ at: 'educational' });
    expect(atLevel(whole, 'educational').more).toMatchObject({ at: 'advanced' });
    expect(atLevel(whole, 'technical').more).toBeNull();
    const { more } = atLevel(whole, 'advanced');
    expect(whats('technical').length - whats('advanced').length).toBe(more?.lines);
  });
  it('counts as chemists do', () => {
    expect(row(whole, 'Electrons')).toEqual(['96', '42']);
    expect(row(whole, 'Hydrogen bonds it can give')).toEqual(['5', '0']);
    expect(row(whole, 'Hydrogen bonds it can take')).toEqual(['6', '0']);
    expect(row(whole, 'Rings and multiple bonds')).toEqual(['1', '4']);
    expect(row(of('caffeine', 'ethanol'), 'Rings and multiple bonds')).toEqual(['6', '0']);
    expect(row(of('water', 'ethanol'), 'Rings and multiple bonds')).toEqual([null, '0']);
  });
  it('gives the plain reasons to whoever wants it simple', () => {
    const it2 = of('water', 'methane');
    expect(atLevel(it2, 'simple').reasons.length).toBeLessThanOrEqual(2);
    expect(atLevel(it2, 'simple').reasons[0]).toMatch(/boils/);
    expect(sayComparison(it2, false, 'simple').length).toBeLessThanOrEqual(sayComparison(it2, false, 'technical').length);
  });
});
