import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { EventBus } from '../../core/EventBus.js';
import { ChemistryDesk } from '../ask.js';
import { Lab } from '../Lab.js';
import type { Fact } from '../pubchem.js';
import { askedReal } from './asking.js';
import { estimate, sayReal } from './estimate.js';
import { curve, matterFrom, readSolubility, spreadOf } from './learn.js';
import { forget, learn, matterOf, neverTogether } from './matter.js';
import { holdsAt } from './physics.js';
import { ALIASES, GUM_NAMES, LIQUIDS, SOLIDS, STUFF } from './stuff.js';

/** What PubChem's records say, word for word, read on 31 December 2026. */
interface Page { readonly name: string; readonly cid: number; readonly solubility: readonly string[]; readonly density?: readonly string[]; readonly melts?: readonly string[]; readonly boils?: readonly string[] }
const PAGES = JSON.parse(readFileSync(new URL('./pubchem.fixture.json', import.meta.url), 'utf8')) as Page[];
const page = (name: string) => PAGES.find((one) => one.name === name)!;
const facts = (one: Page): Fact[] => ([['Solubility', one.solubility], ['Density', one.density], ['Melting Point', one.melts], ['Boiling Point', one.boils]] as const).flatMap(([what, all]) => (all ?? []).map((value): Fact => ({ what, value, source: { origin: 'database', name: 'HSDB' } })));
const record = (name: string, more: Partial<Parameters<typeof matterFrom>[0]> = {}) => matterFrom({ title: name, formula: 'X', mass: 150, hazards: [], food: false, facts: facts(page(name)), ...more }, name);
afterEach(forget);

const json = (one: object) => JSON.stringify(one);
/** PubChem, with these compounds in it and no others. */
function online(known: Readonly<Record<string, string>>) {
  const asked: string[] = [];
  const transport = { unavailableReason: () => null, fetch: (url: string) => {
    asked.push(url);
    const name = /compound\/name\/([^/]+)\//.exec(url)?.[1];
    if (name !== undefined) { const it_ = page(known[decodeURIComponent(name).toLowerCase()] ?? ''); return Promise.resolve(it_ === undefined ? { status: 404, body: '' } : { status: 200, body: json({ PropertyTable: { Properties: [{ CID: it_.cid, Title: it_.name, MolecularFormula: 'C5H11NO2', MolecularWeight: '117.15' }] } }) }); }
    const it_ = PAGES.find(({ cid }) => url.includes(`/compound/${cid}/`));
    if (it_ === undefined || !url.includes('Experimental')) return Promise.resolve({ status: url.includes('FDA') ? 200 : 404, body: '{}' });
    return Promise.resolve({ status: 200, body: json({ Record: { Reference: [{ ReferenceNumber: 1, SourceName: 'HSDB' }], Section: [{ Section: facts(it_).map((one) => ({ TOCHeading: one.what, Information: [{ ReferenceNumber: 1, Value: { StringWithMarkup: [{ String: one.value }] } }] })) }] } }) });
  } };
  const lab = new Lab(transport as never);
  return { asked, lab, desk: new ChemistryDesk(lab, new EventBus()) };
}

describe('the figures that are kept here', () => {
  const both = SOLIDS.flatMap((one) => { const read = PAGES.find(({ name }) => name === one[0]); const taken = read === undefined ? [] : readSolubility(read.solubility).taken; // Merck has 61% by weight for erythritol, and everybody who sells it has 61 g to 100 g of water, which is a third less.
    // Inositol has a lone 0.17 mg/ml, for something that is stirred into drinks by the spoon. Merck has 14 g in 100 ml.
    return taken.length === 0 || /^(?:erythritol|inositol)$/.test(one[0]) ? [] : [[one[0], one[2], taken] as const]; });
  it('are held against PubChem, nearly all of them', () => expect(both.length).toBeGreaterThan(38));
  it.each(both)('%s is what somebody measured', (_name, solid, taken) => {
    // Its records do not agree with each other, so it is one of them that has to be near.
    const nearest = Math.min(...taken.map(({ at, grams }) => Math.abs(Math.log(grams / holdsAt(solid, at ?? 22)))));
    expect(Math.exp(nearest)).toBeLessThan(1.5);
  });
  it('spreads as fast as has been measured', () => { for (const [mass, is] of [[60, 1.38e-9], [180, 6.7e-10], [342, 5.2e-10]] as const) expect(Math.abs(spreadOf(mass) / is - 1)).toBeLessThan(0.12); });
});

describe('reading a record', () => {
  const at = (name: string, celsius = 22) => holdsAt({ holds: curve(readSolubility(page(name).solubility).taken)!.holds }, celsius);
  it('gets it as a chemist would', () => {
    for (const [name, is] of [['glutamine', 4.1], ['boric acid', 5], ['paracetamol', 1.4], ['ibuprofen', 0.0021], ['sodium percarbonate', 14], ['potassium nitrate', 35.7], ['sodium sulfate', 28], ['theanine', 42], ['citrulline', 22]] as const) { expect(at(name) / is, name).toBeGreaterThan(0.8); expect(at(name) / is, name).toBeLessThan(1.25); }
    expect(at('boric acid', 100)).toBeCloseTo(38, 0);
  });
  it('knows a litre of solution from a litre of water', () => { expect(readSolubility(['545000 mg/L (at 25 \u00b0C)']).taken[0]!.grams).toBeCloseTo(82, 0); expect(readSolubility(['41300 mg/L']).taken[0]!.grams).toBeCloseTo(4.13); expect(readSolubility(['28.1 g/100 g water at 25 \u00b0C']).taken).toEqual([{ at: 25, grams: 28.1 }]); });
  it('does not take what is not a figure, or is not for water', () => {
    for (const one of ['greater than or equal to 100 mg/mL at 72 \u00b0F (NTP, 1992)', 'less than 1 mg/mL', '1 to 5 mg/mL', 'In ethanol, 50 mg/mL', 'Solubility in 99% alcohol: 0.72', '>22.7 [ug/mL] (The mean of the results at pH 7.4)', 'Very soluble in water']) expect(readSolubility([one]).taken, one).toEqual([]);
    expect(readSolubility(['Insoluble in ether']).none).toBe(false);
    expect(readSolubility(['Insoluble in water']).none).toBe(true);
  });
  it('takes nothing from what water changes, or from a record at odds with itself', () => { for (const name of ['acetyl chloride', 'phosphorus trichloride', 'oxycodone', 'saccharin']) expect(record(name), name).toBeNull(); });
  it('says what it had to take for granted', () => {
    expect(record('betaine')).toMatchObject({ kind: 'soluble', shaky: true, taken: expect.stringContaining('single figure') });
    expect(record('lidocaine')!.taken).toContain('differ 10 times over');
    expect(record('menthol')!.taken).toContain('It floats');
    expect(record('propylene glycol')).toMatchObject({ kind: 'liquid', mixes: true });
    expect(record('ibuprofen')).toMatchObject({ kind: 'insoluble' });
  });
  it('is only bettered where it is a food with nothing on its label', () => {
    const word: Fact = { what: 'Signal word', value: 'Warning', source: { origin: 'database', name: 'ECHA' } };
    const burns: Fact = { what: 'Hazard', value: 'Causes serious eye damage (92% of reports)', source: word.source };
    expect(record('betaine', { food: true })!.friendly).toBe(true);
    expect(record('betaine')!.friendly).toBe(false);
    expect(record('betaine', { food: true, hazards: null })!.friendly).toBe(false);
    expect(record('betaine', { food: true, hazards: [word] })!.friendly).toBe(false);
    const it_ = record('betaine', { food: true, hazards: [burns] })!;
    expect(it_.friendly).toBe(false);
    learn('betaine', it_);
    expect(sayReal(estimate('betaine', 'water')!)).toMatch(/Stay safe\.\*\* On its label: Causes serious eye damage\./);
    expect(estimate('betaine', 'water')!.tips).toEqual([]);
  });
  it('never learns what is made to do harm', () => { expect(matterFrom({ title: 'Sarin', formula: 'C4H10FO2P', mass: 140, hazards: [], food: true, facts: facts(page('betaine')) }, 'gb')).toBeNull(); });
});

describe('everything with everything', () => {
  const names = [...SOLIDS.map(([name]) => name), ...Object.keys(LIQUIDS), ...Object.keys(STUFF), ...Object.keys(GUM_NAMES), ...Object.keys(ALIASES), 'iron', 'copper', 'sodium', 'hydrogen', 'carbon dioxide', 'xanthan gum', 'polyethylene', 'calcium carbonate', 'sulfuric acid', 'hydrochloric acid', 'potassium hydroxide', 'bleach', 'ammonia', 'hydrogen peroxide', 'drain cleaner'];
  it('comes to something that can be read, or to nothing', () => {
    let many = 0;
    for (const a of names) for (const b of names) {
      const it_ = estimate(a, b);
      if (it_ === null) continue;
      many += 1;
      const text = sayReal(it_);
      expect(text, `${a} + ${b}`).not.toMatch(/undefined|NaN|null|Infinity|\[object|\b(\w+ (?:seconds|minutes|hours)) becomes \1/);
      if (it_.takes !== null) expect(it_.takes.low <= it_.takes.likely && it_.takes.likely <= it_.takes.high && it_.takes.low > 0, `${a} + ${b}`).toBe(true);
      expect(it_.part(it_.ends) >= it_.part(0), `${a} + ${b}`).toBe(true);
      // No way of doing it better, where either of them is not for everybody.
      if (neverTogether(a, b) !== null || [a, b].some((one) => matterOf(one)?.warns !== undefined)) expect(it_.tips, `${a} + ${b}`).toEqual([]);
    }
    expect(many).toBeGreaterThan(2_500);
  }, 60_000);
  it('is the same whichever is said first', () => { for (const [a, b] of [['tea', 'water'], ['lemon juice', 'milk'], ['ice', 'water'], ['mentos', 'cola'], ['egg', 'vinegar'], ['sugar', 'tea'], ['creatine', 'water']] as const) { const [x, y] = [estimate(a, b)!, estimate(b, a)!]; expect([y.put, y.into, y.kind], a).toEqual([x.put, x.into, x.kind]); } });
});

describe('what anybody can check', () => {
  const minutes = (put: string, into: string, given = {}) => estimate(put, into, given)!.takes!.likely / 60;
  it('is about as long as it is', () => {
    for (const [put, into, given, low, high] of [['tea', 'water', {}, 3, 6], ['coffee', 'water', { celsius: 4 }, 8 * 60, 24 * 60], ['alka-seltzer', 'water', {}, 0.6, 1.5], ['ice', 'water', {}, 3, 15], ['yeast', 'water', {}, 5, 15], ['plaster of paris', 'water', {}, 20, 45], ['egg', 'vinegar', {}, 18 * 60, 48 * 60], ['honey', 'water', {}, 0.3, 3], ['rust', 'vinegar', {}, 6 * 60, 24 * 60]] as const) { expect(minutes(put, into, given), put).toBeGreaterThan(low); expect(minutes(put, into, given), put).toBeLessThan(high); }
  });
  it('has the ice end where the heat runs out', () => { expect(estimate('ice', 'water')!.headline).toMatch(/about 12 \u00b0C/); expect(estimate('ice', 'water', { grams: 150 })!.headline).toMatch(/more ice than this water can melt/); });
  it('knows a drink that is stirred into from leaves that are brewed', () => { const it_ = estimate('sugar', 'tea')!; expect([it_.kind, it_.into, it_.how.celsius]).toEqual(['dissolving', 'tea', 70]); });
  it('does not call a trick a reaction', () => { expect(estimate('mentos', 'coke')!.kind).toBe('losing gas'); expect(estimate('mentos', 'coke')!.facts.join()).toContain('Nothing new is made'); });
  it('has no atoms to show of what is many things at once', async () => {
    expect([estimate('tea', 'water')!.atoms, estimate('egg', 'vinegar')!.atoms, estimate('creatine', 'water')!.atoms]).toEqual([false, false, true]);
    const { desk } = online({});
    await desk.answer('how long does tea take to brew in water', false);
    expect(await desk.answer('show me the atoms', false)).toContain('many substances at once');
  });
  it('warns before anything else', () => {
    for (const [a, b] of [['bleach', 'toilet cleaner'], ['bleach', 'lemon juice'], ['bleach', 'vodka'], ['bleach', 'urea'], ['potassium permanganate', 'glycerin'], ['lye', 'toilet cleaner'], ['drain cleaner', 'bleach']] as const) expect(estimate(a, b)!.headline, `${a} ${b}`).toMatch(/^(?:Never|Do not) put these together/);
    expect(neverTogether('polyethylene', 'citric acid')).toBeNull();
    expect(estimate('sulfuric acid', 'water')!.safety.join()).toMatch(/Water must never be poured into it/);
    expect(estimate('plaster', 'water')!.safety.join()).toMatch(/Never put a hand/);
  });
});

describe('asking', () => {
  it.each([['how long should I steep tea in hot water', 'tea', 'water'], ['how long does betaine take to dissolve in water', 'betaine', 'water'], ['what happens if I mix bleach and toilet cleaner', 'bleach', 'toilet cleaner'], ['what happens when mentos are put in coke in real life', 'mentos', 'coke'], ['how do I dissolve creatine in water better', 'creatine', 'water'], ['how long does cement take to harden in water', 'cement', 'water']])('%s', (text, put, into) => expect(askedReal(text)).toMatchObject({ what: 'pair', put, into }));
  it.each(['how long does the bus take to get to water', 'how long does paint take to dry on water', 'how long does it take to swim in water', 'what happens if I put my phone in water', 'can I mix work and study', 'how to mix her voice with water', 'how do I clean my kitchen with bleach'])('%s is not one', (text) => expect(askedReal(text)).toBeNull());

  it('looks up one that he has never heard of, and says so', async () => {
    const { desk, lab, asked } = online({ betaine: 'betaine' });
    expect(desk.matches('how long does betaine take to dissolve in water')).toBe(true);
    const said = await desk.answer('how long does betaine take to dissolve in water', false);
    expect(said).toMatch(/It is gone in .* seconds.*I looked it up\. It rests on a single figure/s);
    expect(lab.state.real!.it.source.name).toContain('PubChem (HSDB)');
    const many = asked.length;
    await desk.answer('how long does betaine take to dissolve in water', false);
    expect(asked).toHaveLength(many);
  });
  it('does not take a real name for a misspelt one', async () => {
    // As sucralose was taken for sucrose, until it was looked up.
    const spelt = askedReal('how long does sucrase take to dissolve in water');
    expect(spelt).toMatchObject({ put: 'sucrose', spelt: ['sucrase', 'water'] });
    const real = online({ sucrase: 'betaine' });
    expect(await real.desk.answer('how long does sucrase take to dissolve in water', false)).toMatch(/of sucrase|of betaine/);
    forget();
    const slip = online({});
    expect(await slip.desk.answer('how long does sucrase take to dissolve in water', false)).toMatch(/^I took \u201csucrase\u201d to be sucrose\./);
  });
  it('gives up quietly, for the model to say what it can', async () => { expect(await online({}).desk.answer('how long does florbium take to dissolve in water', false)).toBeNull(); expect(await online({ oxycodone: 'oxycodone' }).desk.answer('how long does oxycodone take to dissolve in water', false)).toBeNull(); });
});
