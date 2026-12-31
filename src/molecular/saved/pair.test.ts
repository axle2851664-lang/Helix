import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../../core/EventBus.js';
import { Logger } from '../../core/Logger.js';
import { conversation } from '../../core/talkHarness.js';
import { MemoryKeyValueStore } from '../../storage/KeyValueStore.js';
import { ChemistryDesk } from '../ask.js';
import { Lab } from '../Lab.js';
import type { Conditions } from '../real/conditions.js';
import { forget } from '../real/matter.js';
import { forgetTimings, RealPlay } from '../real/RealPlay.js';
import { askedSaved, asksWhich } from './asking.js';
import { Experiments } from './Experiments.js';
import { Pair, sayPair, type Half } from './pair.js';

const off = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
const quiet = new Logger('test', { level: 'ERROR', sinks: [] });
let clock = 1_000_000;
function opened(store = new MemoryKeyValueStore()) {
  const lab = new Lab(off);
  const experiments = new Experiments({ lab, store, logger: quiet, now: () => (clock += 1_000) });
  const bus = new EventBus();
  const live = async (put: string, into: string, how: Partial<Conditions> = {}) => { lab.live(put, into, how); await experiments.settled(); return experiments.state.current!; };
  return { lab, store, experiments, bus, live, desk: new ChemistryDesk(lab, bus, { experiments }) };
}
const half = (put: string, into: string, how: Partial<Conditions> = {}, more: Partial<Half> = {}): Half => { const real = RealPlay.of(put, into, how)!; return { id: `${put}${JSON.stringify(how)}`, title: `${put} in ${into}`, name: null, made: 1, kind: 'Real life', real, finding: null, run: null, molecule: null, result: real.it.headline, ...more }; };
const said = (a: Half, b: Half) => new Pair(a, b).says.join(' ');
beforeEach(() => { forget(); forgetTimings(); });

describe('what is said of two', () => {
  it('is which is quicker, by how much, and what did it', () => {
    const it_ = new Pair(half('sugar', 'water', { celsius: 10 }), half('sugar', 'water', { celsius: 65 }));
    expect(it_.title).toBe('sugar in water: 10 \u00b0C or 65 \u00b0C');
    expect(it_.says[0]).toMatch(/^sugar in water, 65 \u00b0C is about [\d.]+ times quicker: .+ seconds, against .+ seconds\.$/);
    expect(it_.says.join(' ')).toContain('Only how warm it is differs, so that is what did it.');
    const [a, b] = [it_.left.real!.it.takes!.likely, it_.right.real!.it.takes!.likely];
    expect(Number(/about ([\d.]+) times/.exec(it_.says[0]!)![1])).toBeCloseTo(a / b, 0);
  });
  it('takes the ways apart when there is more than one, the largest first', () => {
    const [a, b] = [half('salt', 'water', { mixing: 'still', celsius: 10 }), half('salt', 'water', { mixing: 'stirred', celsius: 60 })];
    const text = said(a, b);
    expect(text).toMatch(/Stirring it by itself takes .* from .* hours to .* seconds\. Warming it from 10 to 60 \u00b0C by itself takes/);
    expect(text).toContain('as good as sure');
    // Worked out again that way, and not shared out.
    const alone = RealPlay.of('salt', 'water', { ...a.real!.it.how, mixing: 'stirred' })!.it.takes!.likely;
    expect(text).toContain(`to ${Math.round(alone)} seconds`);
  });
  it('is careful where it cannot be sure', () => {
    expect(said(half('salt', 'water'), half('salt', 'water', { celsius: 30 }))).toContain('both by about as much');
    expect(said(half('salt', 'water'), half('sugar', 'water'))).toMatch(/could be the other way about.*not the same two things/);
    expect(said(half('salt', 'water'), half('salt', 'water'))).toMatch(/as good as the same time.*done in the same way/);
    const timed = half('salt', 'water', { celsius: 60 });
    const other = half('salt', 'water', { mixing: 'shaken' });
    timed.real!.timed(30);
    expect(said(timed, other)).toContain('goes by your own timing and the other by my sum');
  });
  it('does not work out how to push along what is dangerous', () => {
    const text = said(half('sodium hydroxide', 'water', { celsius: 10, grain: 'lumps' }), half('sodium hydroxide', 'water', { celsius: 80, grain: 'fine' }));
    expect(text).not.toMatch(/by itself|what did it/);
    expect(new Pair(half('sodium hydroxide', 'water'), half('salt', 'water')).safety.join()).toMatch(/burns skin/);
  });
  it('says so when one has no time to be measured by', () => { expect(said(half('salt', 'water'), half('xanthan gum', 'hydrogen'))).toMatch(/salt in water: It is gone.*xanthan gum in hydrogen: Nothing/); });
  it('goes by one clock', () => {
    const it_ = new Pair(half('salt', 'water'), half('salt', 'water', { mixing: 'still' }));
    expect(it_.ends).toBe(it_.right.real!.it.ends);
    it_.seekPlace(0.5);
    expect(it_.place).toBeCloseTo(0.5, 6);
    it_.seek(1e12);
    expect(it_.at).toBe(it_.ends);
  });
  it('calls two of the same by when they were done', () => { const it_ = new Pair(half('salt', 'water', {}, { made: 1 }), half('salt', 'water', {}, { made: 2, id: 'b' })); expect([it_.left.label, it_.right.label]).toEqual(['salt in water, the earlier', 'salt in water, the later']); });
  it('reads as it should, for every two of a good many', () => {
    const all = [half('salt', 'water'), half('salt', 'water', { mixing: 'still' }), half('baking soda', 'vinegar', { celsius: 50 }), half('oil', 'water'), half('tea', 'water'), half('iron', 'water'), half('cement', 'water'), half('sodium', 'water'), half('xanthan gum', 'hydrogen'), half('ice', 'water', { grams: 150 })];
    for (const a of all) for (const b of all) { const it_ = new Pair(a, b); for (const text of [sayPair(it_), sayPair(it_, true), it_.title]) expect(text, it_.title).not.toMatch(/undefined|NaN|null|Infinity|\.\./); }
  });
});

describe('saved ones, side by side', () => {
  it('are put on the bench, and are there after closing', async () => {
    const first = opened();
    const [a, b] = [await first.live('salt', 'water', { celsius: 10 }), await first.live('salt', 'water', { celsius: 70 })];
    await first.experiments.rename(b, 'Hot one');
    first.experiments.write(b, 'Much faster');
    expect(await first.experiments.compare(a, b)).toBe(true);
    expect(first.lab.state).toMatchObject({ real: null, subject: null });
    expect(first.lab.state.pair!.right.label).toBe('Hot one');
    await first.experiments.settled();
    expect(first.experiments.state.list[0]).toMatchObject({ title: 'Salt in water, 10 \u00b0C beside Hot one', recipe: { kind: 'pair', ids: [a, b] } });
    const next = opened(first.store);
    await next.experiments.reopen();
    expect(next.lab.state.pair!.left.id).toBe(a);
    // Again is not another, and either can be opened from there.
    await next.experiments.compare(b, a);
    await next.experiments.settled();
    expect(next.lab.state.pair!.left.id).toBe(b);
    expect(next.experiments.state.list).toHaveLength(3);
    await next.experiments.open(b);
    expect(next.lab.state.pair).toBeNull();
    expect(next.lab.state.real!.it.how.celsius).toBe(70);
    await next.experiments.remove(a);
    expect(await next.experiments.open(next.experiments.state.list.find((one) => one.recipe.kind === 'pair')!.id)).toBe(false);
    expect(next.experiments.state.trouble).toContain('One of the two has been deleted.');
  });
  it('are compared as molecules, when that is what they are', async () => {
    const { lab, experiments } = opened();
    await lab.open('methane'); await experiments.settled(); const a = experiments.state.current!;
    await lab.open('water'); lab.change(0, 'S'); await experiments.settled(); const b = experiments.state.current!;
    expect(await experiments.compare(a, b)).toBe(true);
    expect(lab.state.comparison!.subjects).toHaveLength(2);
    expect(lab.state.comparison!.subjects[1]!.molecule!.atoms.some((one) => one.symbol === 'S')).toBe(true);
  });
  it('are shown each as what it is, when they are of different kinds', async () => {
    const { lab, experiments, live } = opened();
    const a = await live('salt', 'water'); await lab.open('gold'); await experiments.settled();
    expect(await experiments.compare(a, experiments.state.current!)).toBe(true);
    const pair = lab.state.pair!;
    expect(pair.mode).toBe('own');
    expect([pair.shows(pair.left), pair.shows(pair.right)]).toEqual(['glass', 'molecule']);
    expect(pair.right.molecule!.atoms.every((one) => one.symbol === 'Au')).toBe(true);
    pair.seekPlace(1);
    expect(pair.atOf(pair.left)).toBe(pair.left.real!.it.ends);
    expect(sayPair(pair)).not.toMatch(/undefined|NaN|null/);
    // Two that are two already cannot be one of two.
    await experiments.settled();
    expect(await experiments.compare(a, experiments.state.current!)).toBe(false);
    expect(experiments.state.trouble).toContain('several things already');
  });
});

describe('asked for', () => {
  it.each([
    ['compare my last two experiments', { one: null, two: null, both: '' }], ['compare the last two experiments side by side', { one: null, two: null, both: '' }], ['compare my two salt experiments', { one: null, two: null, both: 'salt' }], ['compare the salt experiment with the sugar experiment', { one: 'salt', two: 'sugar' }], ['Compare salt in water and Hot One experiments', { one: 'salt in water', two: 'Hot One' }], ['compare this experiment to the last one', { one: null, two: null }], ['compare this experiment with my hot one experiment', { one: null, two: 'hot one' }], ['put my last two experiments side by side', { one: null, two: null, both: '' }], ['what\u2019s the difference between the salt experiment and the sugar experiment?', { one: 'salt', two: 'sugar' }],
  ])('%s', (text, want) => expect(askedSaved(text, false)).toEqual({ do: 'compare', ...want }));
  it.each(['show them side by side', 'side by side', 'compare them', 'compare these two', 'show me the side by side comparison', 'put them next to each other'])('%s, with an experiment open', (text) => { expect(askedSaved(text, true)).toEqual({ do: 'compare', one: null, two: null, both: '' }); expect(askedSaved(text, false)).toBeNull(); });
  it('takes what is in what for the name of one', () => expect(askedSaved('compare nylon in water with caffeine in ethanol', true)).toEqual({ do: 'compare', one: 'nylon in water', two: 'caffeine in ethanol' }));
  it.each(['compare salt and sugar', 'compare methane with carbon dioxide', 'compare my two files', 'what is the difference between salt and sugar', 'set a timer for two minutes'])('%s is for somebody else', (text) => expect(askedSaved(text, true)).toBeNull());
  it('knows when it is which of the two', () => { for (const one of ['which is faster?', 'which one was quicker', 'what\u2019s the difference?', 'which one dissolves faster', 'why is the hot one faster']) expect(asksWhich(one), one).toBe(true); for (const one of ['which film is best', 'what is caffeine', 'which one do you like']) expect(asksWhich(one), one).toBe(false); });
  it('is done, and gone on about, without a model', async () => {
    const { lab, experiments, live, desk, bus } = opened();
    const sent: string[] = [];
    const t = await conversation((messages) => { sent.push(JSON.stringify(messages)); return { text: 'From the model.' }; }, { chemistry: desk });
    await live('salt', 'water', { celsius: 10 }); const hot = await live('salt', 'water', { celsius: 70 });
    experiments.write(hot, 'A private word'); await experiments.settled();
    const text = (await t.say('compare my last two experiments')).text;
    expect(text).toMatch(/Salt in water: 10 \u00b0C or 70 \u00b0C.*70 \u00b0C is about .* times quicker.*How warm: 10 \u00b0C, against 70 \u00b0C/s);
    expect(text).not.toContain('private');
    bus.emit('WORKSPACE_CHANGED', { workspace: 'molecular', previous: 'home' });
    expect((await t.say('which is faster?')).text).toMatch(/times quicker/);
    expect((await t.say('pause it')).text).not.toContain('From the model');
    expect(lab.state.pair!.playing).toBe(false);
    expect((await t.say('what if I use hot water')).text).toContain('Open the one you mean first');
    await live('sugar', 'water');
    expect((await t.say('compare this experiment with the last one')).text).toMatch(/Sugar in water/);
    expect(sent).toEqual([]);
    expect((await t.say('compare the moon experiment with the sun experiment')).text).toContain('I did not find two');
  });
});
