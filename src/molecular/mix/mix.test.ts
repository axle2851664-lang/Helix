import { Resources } from 'openchemlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { chemistryActions } from '../../actions/chemistry.js';
import { EventBus } from '../../core/EventBus.js';
import { Logger } from '../../core/Logger.js';
import { conversation } from '../../core/talkHarness.js';
import { MemoryKeyValueStore } from '../../storage/KeyValueStore.js';
import { ChemistryDesk } from '../ask.js';
import { Builder } from '../build.js';
import { Lab } from '../Lab.js';
import { planFor } from '../md/plan.js';
import { MATERIALS, materialNamed } from '../outdoors/materials.js';
import { Experiments } from '../saved/Experiments.js';
import { asAtoms } from './atoms.js';
import { askedMix, wantsIn } from './asking.js';
import { blend, checks, forbidden, MEETS, NO_WANTS, type Blend, type Meets, type Wants } from './blend.js';
import { askedFor, Mix, sayMix, soundly } from './Mix.js';
import { partsKept, type Part } from './parts.js';

beforeAll(() => Resources.registerFromNodejs());
type Pot = ReadonlyArray<readonly [string, number]>;
const partsOf = (pot: Pot): Part[] => pot.flatMap(([name, much]) => { const it_ = partsKept(name, much); if (it_ === null || typeof it_ === 'string') throw new Error(`${name}: ${it_}`); return [...it_.parts]; });
const made = (pot: Pot, wants: Partial<Wants> = {}): Blend => blend('Mix', partsOf(pot), { ...NO_WANTS, ...wants });
const mix = (pot: Pot, wants: Partial<Wants> = {}) => new Mix({ ingredients: pot.map(([name, amount]) => ({ name, amount })), wants: { ...NO_WANTS, ...wants } }, {});
const fate = (it_: Blend, name: string) => it_.fates.find(([one]) => one === name)?.[1];

describe('what is in a thing', () => {
  it('takes what comes off a shelf apart', () => {
    expect(made([['Commercial Rubber Cement', 100]]).parts.map((one) => one.name)).toEqual(['Heptane', 'Raw rubber']);
    const both = partsKept('Acetone/Heptane'); if (both === null || typeof both === 'string') throw new Error(); expect(both.parts.map((one) => [one.name, one.share])).toEqual([['Acetone', 0.5], ['Heptane', 0.5]]); expect(both.says).toMatch(/equal weights of acetone and heptane/);
    for (const one of ['glue', "Elmer's glue", 'liquid latex', 'epoxy', 'uv resin', 'vodka', 'cement', 'superglue', 'slime', 'styrofoam']) expect(typeof partsKept(one), one).toBe('object');
    expect(partsKept('my phone')).toMatch(/is a thing/); expect(partsKept('zorbium')).toBeNull();
  });
  it('adds up, and is the same thing from two bottles', () => { for (const pot of [[['rubber cement', 100], ['Acetone/Heptane', 50]], [['glue', 30], ['water', 10], ['glycerol', 2]]] as Pot[]) { const { parts } = made(pot); expect(parts.reduce((sum, one) => sum + one.share, 0)).toBeCloseTo(1, 9); expect(new Set(parts.map((one) => one.name)).size).toBe(parts.length); } });
});
describe('what goes into what', () => {
  it.each([
    [[['rubber cement', 100]], 'Raw rubber', 'dissolved'], [[['rubber cement', 100], ['Acetone/Heptane', 50]], 'Raw rubber', 'dissolved'], [[['rubber cement', 30], ['acetone', 100]], 'Raw rubber', 'swollen'], [[['raw rubber', 10], ['toluene', 90]], 'Raw rubber', 'dissolved'], [[['raw rubber', 10], ['water', 90]], 'Raw rubber', 'apart'],
    [[['styrofoam', 20], ['acetone', 80]], 'Polystyrene', 'dissolved'], [[['styrofoam', 20], ['water', 80]], 'Polystyrene', 'apart'], [[['abs', 10], ['acetone', 90]], 'ABS', 'dissolved'], [[['nylon', 10], ['acetone', 90]], 'Nylon', 'apart'], [[['polyethylene', 10], ['toluene', 90]], 'Polyethylene', 'apart'], [[['pla', 10], ['acetone', 90]], 'PLA', 'apart'],
    [[['polyvinyl alcohol', 10], ['water', 90]], 'Polyvinyl alcohol', 'dissolved'], [[['polyvinyl alcohol', 10], ['heptane', 90]], 'Polyvinyl alcohol', 'apart'], [[['glue', 100], ['water', 50]], 'Polyvinyl acetate', 'afloat'], [[['glue', 100], ['acetone', 100]], 'Polyvinyl acetate', 'swollen'], [[['salt', 5], ['water', 100]], 'Salt', 'dissolved'], [[['salt', 5], ['acetone', 100]], 'Salt', 'apart'], [[['rubber', 10], ['heptane', 90]], 'Rubber', 'swollen'],
  ] as ReadonlyArray<readonly [Pot, string, string]>)('%j: %s is %s', (pot, name, want) => expect(fate(made(pot), name)).toBe(want));
});
describe('what becomes of it', () => {
  const change = (pot: Pot, meets: Meets) => made(pot).changes[meets];
  it('starts as it should', () => { for (const [pot, form] of [[[['rubber cement', 100]], 'liquid'], [[['nylon', 10]], 'solid'], [[['helium', 1], ['nitrogen', 5]], 'gas'], [[['cement', 100], ['water', 50], ['sand', 200]], 'liquid'], [[['sand', 100], ['water', 5]], 'solid'], [[['superglue', 5]], 'liquid'], [[['hot glue', 50]], 'solid']] as ReadonlyArray<readonly [Pot, string]>) expect(made(pot).start.form, JSON.stringify(pot)).toBe(form); });
  it('dries, sets, freezes and melts as things are known to', () => {
    expect(change([['rubber cement', 100]], 'air')).toMatchObject({ form: 'solid' });
    const [low, high] = change([['rubber cement', 100]], 'air').takes!; expect(low).toBeGreaterThan(2); expect(high).toBeLessThan(3_600);
    expect(change([['glue', 100]], 'air').takes![1]).toBeGreaterThan(change([['rubber cement', 100]], 'air').takes![1]);
    expect(change([['acetone', 50], ['heptane', 50]], 'air')).toMatchObject({ form: 'gas' });
    expect(change([['uv resin', 50]], 'light')).toMatchObject({ form: 'solid' }); expect(change([['uv resin', 50]], 'air').takes).toBeNull();
    expect(change([['superglue', 5]], 'water').takes![1]).toBeLessThan(60); expect(change([['epoxy', 50]], 'air')).toMatchObject({ form: 'solid' });
    expect(change([['abs', 15], ['acetone', 85]], 'water')).toMatchObject({ form: 'solid' }); expect(change([['polyvinyl alcohol', 10], ['water', 90]], 'water')).toMatchObject({ form: 'liquid' }); expect(change([['rubber cement', 100]], 'water').takes).toBeNull();
    expect(change([['gelatin', 8], ['water', 92]], 'cold')).toMatchObject({ form: 'solid' }); expect(change([['rubber cement', 100]], 'cold').takes).toBeNull(); expect(change([['hot glue', 50]], 'heat')).toMatchObject({ form: 'liquid' });
    expect(change([['cement', 100], ['water', 50]], 'air')).toMatchObject({ form: 'solid' });
  });
  it('stays a mush where too much of it never dries', () => { const it_ = made([['rubber cement', 100], ['glycerol', 300]]); expect(it_.dry).toBeNull(); expect(it_.changes.air.form).toBe('liquid'); expect(it_.changes.air.why).toMatch(/stay wet, as a mush/); });
  it('warns of fire, and will not have some things together', () => {
    for (const pot of [[['rubber cement', 100]], [['abs', 10], ['acetone', 90]], [['vodka', 100], ['sugar', 10]]] as Pot[]) { expect(made(pot).changes.heat.danger, JSON.stringify(pot)).toMatch(/Never heat this/); expect(made(pot).warns.join(' ')).toMatch(/fire/); }
    expect(made([['glue', 100]]).changes.heat.danger).toBeUndefined();
    const no = (pot: Pot) => forbidden(pot.map(([name]) => name), partsOf(pot)); expect(no([['bleach', 10], ['vinegar', 10]])).toMatch(/poisonous gas/); expect(no([['bleach', 10], ['acetone', 10], ['water', 10]])).toMatch(/Never put these together/); expect(no([['rubber cement', 10], ['acetone', 10]])).toBeNull();
    expect(partsKept('gunpowder')).toMatch(/explosive/); expect(partsKept('sugar and TNT')).toMatch(/explosive/);
  });
  it('has a strength that lies with what is in it', () => {
    const dry = (pot: Pot, wants: Partial<Wants> = {}) => made(pot, wants).dry;
    const cement = dry([['rubber cement', 100]])!; expect(cement.strength[1]).toBeLessThan(5); expect(cement.stretch[1]).toBeGreaterThan(500);
    expect(dry([['salt', 5], ['water', 100]])).toBeNull(); expect(dry([['acetone', 50]])).toBeNull(); expect(dry([['nylon', 10], ['acetone', 90]])).toBeNull();
    const plain = dry([['polyvinyl alcohol', 10], ['water', 90]])!; const soft = dry([['polyvinyl alcohol', 10], ['water', 90], ['glycerol', 4]])!; expect(soft.strength[1]).toBeLessThan(plain.strength[1]); expect(soft.stretch[1]).toBeGreaterThan(plain.stretch[1]);
    const filled = dry([['epoxy', 50], ['sand', 50]])!; const bare = dry([['epoxy', 50]])!; expect(filled.stretch[1]).toBeLessThan(bare.stretch[1]); expect(filled.stiff[0]).toBeGreaterThan(bare.stiff[0]);
    const drawn = dry([['polyvinyl alcohol', 10], ['water', 90]], { drawn: true })!; expect(drawn.strength[1]).toBeGreaterThan(plain.strength[1] * 2); expect(drawn.stretch[1]).toBeLessThan(plain.stretch[1]); expect(dry([['rubber cement', 100]], { drawn: true })!.strength).toEqual(cement.strength);
  });
  it('reads as it should, for any two or three of a good many', () => {
    const some = ['rubber cement', 'acetone', 'heptane', 'water', 'glue', 'styrofoam', 'polyvinyl alcohol', 'nylon', 'sand', 'salt', 'glycerol', 'olive oil', 'superglue', 'uv resin', 'epoxy', 'cement', 'gelatin', 'liquid latex', 'hot glue', 'helium', 'steel', 'starch', 'contact cement', 'abs'];
    for (const a of some) for (const b of some) { if (a === b) continue; const it_ = mix([[a, 50], [b, 30], ...(a < b ? [['sugar', 5] as const] : [])], { start: 'liquid', when: 'air', becomes: 'solid', strength: 15, stretch: [100, 1e9] }); for (const text of [sayMix(it_), sayMix(it_, true)]) expect(text, `${a} ${b}`).not.toMatch(/undefined|NaN|null|Infinity|\.\.|  |\be\+/); const { dry } = it_.blend; if (dry !== null) { expect(dry.strength[0], `${a} ${b}`).toBeGreaterThan(0); expect(dry.strength[0]).toBeLessThanOrEqual(dry.strength[1]); expect(dry.stretch[0]).toBeLessThanOrEqual(dry.stretch[1]); } for (const one of Object.keys(MEETS) as Meets[]) { const { takes } = it_.blend.changes[one]; if (takes !== null) expect(takes[0], `${a} ${b} ${one}`).toBeLessThanOrEqual(takes[1]); } }
  });
});
describe('beside what was asked for', () => {
  const WEB: Partial<Wants> = { start: 'liquid', when: 'air', becomes: 'solid', strength: 15, stretch: [100, 1e9] };
  it('says what is met and what is not, and finds what would', () => {
    const it_ = mix([['rubber cement', 100], ['Acetone/Heptane', 50]], WEB);
    expect(it_.checks.map((one) => [one.what, one.is])).toEqual([['To begin with', 'yes'], ['Left in the air', 'yes'], ['Tensile strength', 'no'], ['Stretch', 'yes']]);
    expect(it_.tips.length).toBeGreaterThan(0);
    for (const tip of it_.tips) { const better = new Mix(tip.asked, {}); const count = (all: Mix) => all.checks.reduce((sum, one) => sum + (one.is === 'yes' ? 2 : one.is === 'close' ? 1 : 0), 0); expect(count(better), tip.what).toBeGreaterThan(count(it_)); }
    expect(mix([['liquid latex', 100]], WEB).checks.every((one) => one.is === 'yes')).toBe(true);
    expect(mix([['liquid latex', 100]], WEB).tips).toEqual([]);
  });
  it('owns up where no mixing gets there', () => { const it_ = mix([['rubber cement', 100]], { ...WEB, strength: 900 }); expect(it_.beyond).toMatch(/stretched many times over as they are spun/); expect(checks(it_.blend, { ...NO_WANTS })).toEqual([]); });
  it('calls a change that means heating what burns no more than close', () => expect(mix([['rubber cement', 100]], { when: 'heat', becomes: 'solid' }).checks[0]!.is).toBe('close'));
  it('will not take nonsense off a form', () => { expect(soundly(askedFor([]))).toMatch(/at least one/); expect(soundly({ ingredients: [{ name: 'water', amount: 0 }], wants: NO_WANTS })).toMatch(/more than nothing/); expect(soundly({ ingredients: [{ name: 'water', amount: Number.NaN }], wants: NO_WANTS })).toMatch(/How much/); expect(soundly({ ingredients: [{ name: 'Water', amount: 1 }, { name: 'water', amount: 1 }], wants: NO_WANTS })).toMatch(/twice/); });
});
describe('its atoms', () => {
  it('has all of its liquids round its solid, in about their shares', async () => {
    const builder = new Builder();
    const { guest, medium, left } = await asAtoms(made([['rubber cement', 100], ['Acetone/Heptane', 50], ['sand', 5]]).parts, { smiles: (smiles, name) => builder.molecule(smiles, name), find: () => Promise.reject(new Error('not looked for')) });
    expect(guest.name).toBe('Raw rubber'); expect(medium.name).toBe('Heptane and acetone'); expect(left).toEqual(['Sand']);
    expect(medium.pieces.filter((one) => one.atoms.length === 23).length).toBeGreaterThan(medium.pieces.filter((one) => one.atoms.length === 10).length);
    const plan = planFor(guest, medium); expect(plan.world.atoms.length).toBeLessThan(2_400); expect(new Set(plan.world.atoms.map((one) => one.symbol))).toEqual(new Set(['C', 'H', 'O']));
  }, 30_000);
});
describe('heard right', () => {
  it('knows what it is to be', () => {
    expect(wantsIn('starts liquid, turns solid in air, as strong as nylon, stretchy, 2 mm')).toMatchObject({ start: 'liquid', when: 'air', becomes: 'solid', strength: 500, thick: 2 });
    expect(wantsIn('a liquid that hardens in sunlight')).toMatchObject({ start: 'liquid', when: 'light', becomes: 'solid' }); expect(wantsIn('a solid that melts when heated')).toMatchObject({ start: 'solid', when: 'heat', becomes: 'liquid' }); expect(wantsIn('something that turns solid when it touches water and is very stretchy')).toMatchObject({ when: 'water', becomes: 'solid', stretch: [400, 1e9] }); expect(wantsIn('at least 20 MPa')).toMatchObject({ strength: 20 }); expect(wantsIn('hello there')).toEqual({});
  });
  it('opens the form, with what was named in it', () => {
    expect(askedMix('mix rubber cement, acetone and heptane')!.ingredients.map((one) => one.name)).toEqual(['rubber cement', 'acetone', 'heptane']);
    expect(askedMix('mix 50 g of glue with 20 ml water')!.ingredients).toEqual([{ name: 'glue', amount: 50 }, { name: 'water', amount: 20 }]);
    expect(askedMix('mix rubber cement and acetone so it turns solid in air')!.wants).toMatchObject({ when: 'air', becomes: 'solid' });
    expect(askedMix('make a liquid that turns into a solid thread in air')).toMatchObject({ ingredients: [], wants: { start: 'liquid', when: 'air', becomes: 'solid' } });
    for (const one of ['mix multiple ingredients', 'open the mixing form', 'mix ingredients']) expect(askedMix(one)?.ingredients, one).toEqual([]);
  });
  it.each(['mix it up', 'mix baking soda and vinegar', 'combine hydrogen and oxygen', 'put milk and eggs on my shopping list', 'combine these two files and send them', 'make a note that turns into a task', 'make me a playlist', 'what happens when you mix salt and water', 'mix the audio tracks together', 'make the screen go solid black', 'put the phone down and listen'])('%s is for somebody else', (text) => expect(askedMix(text)).toBeNull());
  it('has every glue that it names among the materials', () => { for (const one of ['Raw rubber', 'Neoprene', 'Polyvinyl acetate', 'Superglue', 'UV resin', 'Paint film', 'Polyurethane', 'Epoxy', 'Silicone']) expect(materialNamed(one)?.name, one).toBe(one); expect(MATERIALS.length).toBeGreaterThan(70); });
});

const quiet = new Logger('test', { level: 'ERROR', sinks: [] });
const off = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
let clock = 1_000_000;
function opened(store = new MemoryKeyValueStore()) {
  const lab = new Lab(off);
  const experiments = new Experiments({ lab, store, logger: quiet, now: () => (clock += 1_000) });
  const bus = new EventBus();
  return { lab, store, experiments, bus, desk: new ChemistryDesk(lab, bus, { experiments, formFirst: () => true }) };
}
const WANTS: Wants = { ...NO_WANTS, start: 'liquid', when: 'air', becomes: 'solid', strength: 15, stretch: [100, 1e9], thick: 2 };
const POT = { ingredients: [{ name: 'Commercial Rubber Cement', amount: 100 }, { name: 'Acetone/Heptane', amount: 50 }, { name: 'glycerol', amount: 2 }], wants: WANTS };
describe('on the bench', () => {
  it('is begun from the form, tested, stretched, and there after closing', async () => {
    const first = opened();
    first.lab.ask(POT); expect(first.lab.state.form).toBe(POT);
    expect(await first.lab.start(POT, false)).toBeNull();
    expect(first.lab.state).toMatchObject({ scale: 'mix', form: null }); expect(first.lab.state.mix!.name).toBe('Commercial Rubber Cement + Acetone/Heptane + glycerol');
    expect(first.lab.testables).toEqual([first.lab.state.mix!.name, `${first.lab.state.mix!.name}, still wet`, 'Commercial Rubber Cement', 'Acetone/Heptane', 'glycerol']);
    expect(await first.lab.test(first.lab.state.mix!.name)).toBeNull();
    const trial = first.lab.state.trial!; expect(first.lab.state).toMatchObject({ scale: 'world' }); expect(first.lab.state.mix).not.toBeNull(); expect(trial.how.thick).toBe(2);
    trial.look('stretch'); trial.stretchTo(0.5); const half = trial.reading; trial.stretchTo(0.99); expect(trial.reading.stress).toBeGreaterThan(half.stress); expect(trial.reading.stretch).toBeGreaterThan(half.stretch); expect(trial.reading.snapped).toBe(false); trial.stretchTo(1.05); expect(trial.reading).toMatchObject({ snapped: true, stress: 0 });
    expect(await first.lab.test(`${first.lab.state.mix!.name}, still wet`)).toBeNull(); expect(first.lab.state.yard!.profile.kind).toBe('liquid');
    await first.experiments.settled();
    expect(first.experiments.state.list).toHaveLength(1); expect(first.experiments.state.list[0]).toMatchObject({ recipe: { kind: 'mix' } });
    const next = opened(first.store); await next.experiments.reopen();
    expect(next.lab.state.mix!.asked).toEqual(first.lab.state.mix!.asked); expect(next.lab.state.mix!.blend.dry!.strength).toEqual(first.lab.state.mix!.blend.dry!.strength);
  });
  it('is not begun where it must not be, and leaves what was there', async () => {
    const { lab } = opened(); await lab.open('caffeine');
    expect(await lab.start({ ingredients: [{ name: 'bleach', amount: 10 }, { name: 'vinegar', amount: 10 }], wants: NO_WANTS })).toMatch(/poisonous gas/);
    expect(await lab.start({ ingredients: [{ name: 'zorbium', amount: 10 }], wants: NO_WANTS })).toMatch(/could not find out what \u201czorbium\u201d is/);
    expect(lab.state.subject!.title).toBe('Caffeine'); expect(lab.state.mix).toBeNull();
    lab.ask(askedFor(['water'])); await lab.open('methane'); expect(lab.state.form).toBeNull();
  });
  it('takes what is open onto the form', async () => { const { lab } = opened(); lab.live('salt', 'water'); lab.askFromBench(); expect(lab.state.form!.ingredients.map((one) => one.name)).toEqual(['salt', 'water']); expect(lab.state.real).not.toBeNull(); expect(await lab.start(lab.state.form!, false)).toBeNull(); expect(lab.state.real!.names).toEqual(['salt', 'water']); });
  it('tests one part of what is open and leaves it open', async () => { const { lab } = opened(); await lab.start({ ingredients: [{ name: 'rubber cement', amount: 100 }, { name: 'Acetone/Heptane', amount: 50 }], wants: NO_WANTS }, false); const { mix: was } = lab.state; expect(await lab.test('Acetone/Heptane')).toBeNull(); expect(lab.state.mix).toBe(was); expect(lab.state.yard!.profile).toMatchObject({ kind: 'liquid', name: 'Acetone/Heptane' }); expect(await lab.test('rubber cement')).toBeNull(); expect(lab.state.mix).toBe(was); expect(lab.state.trial!.material.name).toBe('rubber cement'); });
  it('tests what is known only by what is in it', async () => { const { lab } = opened(); expect(await lab.test('commercial rubber cement')).toBeNull(); expect(lab.state.trial!.material.chain).toBe('Rubber'); });
  it('opens before a simulation that is asked for in the chat, and not on a call', async () => {
    const { lab, desk } = opened();
    const t = await conversation(() => ({ text: 'From the model.' }), { chemistry: desk });
    expect((await t.say('simulate nylon in water')).text).toMatch(/short form/); expect(lab.state.form!.ingredients.map((one) => one.name.toLowerCase())).toEqual(['nylon', 'water']); expect(lab.state.simulation).toBeNull();
    expect((await t.say('mix rubber cement, acetone and heptane')).text).toMatch(/form is open/); expect(lab.state.form!.ingredients).toHaveLength(3);
    expect((await t.say('mix glue, water and glycerol', true)).text).toMatch(/A liquid that turns solid/); expect(lab.state.mix).not.toBeNull();
  });
  it('is something that the model can try out, and leaves the starting to them', async () => {
    const { lab, bus } = opened();
    const act = (formFirst: boolean) => chemistryActions({ lab, bus, formFirst: () => formFirst }).find((one) => one.id === 'chemistry.mix')!;
    const told = await act(true).run({ ingredients: 'rubber cement 100; acetone 10; heptane 20', like: 'starts liquid, turns solid in air, stretchy' } as never) as { message: string };
    expect(told.message).toMatch(/Stretch:.*The form is open|The form is open[\s\S]*Stretch/); expect(lab.state.form!.ingredients.map((one) => one.amount)).toEqual([100, 10, 20]); expect(lab.state.mix).toBeNull();
    expect(((await act(true).run({ ingredients: 'bleach 10; ammonia 10' } as never)) as { message: string }).message).toMatch(/cannot be mixed/);
  });
});
