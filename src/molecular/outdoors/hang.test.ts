import { Resources } from 'openchemlib';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../core/EventBus.js';
import { Logger } from '../../core/Logger.js';
import { conversation } from '../../core/talkHarness.js';
import { MemoryKeyValueStore } from '../../storage/KeyValueStore.js';
import { ChemistryDesk } from '../ask.js';
import { Lab } from '../Lab.js';
import { NO_WANTS } from '../mix/blend.js';
import { Experiments } from '../saved/Experiments.js';
import { askedOutside } from './asking.js';
import { hangSaid, heavy, onIt, sayHang, stepsFor, thickFor } from './hang.js';
import { likely, MATERIALS, materialNamed, pullsBack, stretchedBy } from './materials.js';
import { momentOfTrial, weigh } from './say.js';
import { Trial } from './Trial.js';

beforeAll(() => Resources.registerFromNodejs());
const of = (name: string) => materialNamed(name)!;
const hung = (name: string, kilos: number, how = {}) => { const trial = new Trial(of(name), how); trial.look('hang'); trial.hang(kilos); return trial; };

describe('a weight on the end of it', () => {
  it('takes strength times how thick it is, by hand', () => {
    const { most } = hung('raw rubber', 0, { thick: 1 }).hanging;
    expect(most).toBeCloseTo((likely(of('raw rubber').strength) * Math.PI * 0.25) / 9.81, 6);
    expect(hung('raw rubber', 0, { thick: 2 }).hanging.most / most).toBeCloseTo(4, 6);
  });
  it('stretches by as much as the stretch test says for that pull', () => { for (const one of MATERIALS) { const [s, e, k] = [likely(one.strength), likely(one.stretch), likely(one.stiff)]; for (const part of [0.05, 0.4, 0.9, 1]) expect(stretchedBy(s, e, k)(pullsBack(s, e, k)((part * e) / 100)), one.name).toBeCloseTo(part * e, 4); } });
  it('holds under what it takes and snaps at it, whatever it is', () => {
    for (const one of MATERIALS) for (const how of [{}, { thick: 0.01 }, { thick: 20, wet: true }, { celsius: 250 }, { months: 60 }]) {
      const trial = new Trial(one, how); trial.look('hang'); const { most, weak, best, gone } = trial.hanging;
      expect(weak).toBeLessThanOrEqual(most); expect(most).toBeLessThanOrEqual(best);
      for (const part of [0, 0.01, 0.5, 0.95, 1, 1.5, 30]) {
        trial.hang(most * part);
        if (!gone) expect(trial.hanging.snapped, `${one.name} ${part}`).toBe(part >= 1);
        for (const text of [hangSaid(trial), sayHang(trial), sayHang(trial, true), momentOfTrial(trial).title]) expect(text, one.name).not.toMatch(/undefined|NaN|null|Infinity|\.\.|  |\de[+-]/);
      }
    }
  });
  it('is made thick enough to be trusted with it, and no thicker than it must be', () => {
    for (const one of MATERIALS) for (const kilos of [0.01, 1, 50]) { const trial = new Trial(one, { thick: 0.5 }); trial.hang(kilos); if (trial.hanging.safe >= kilos) continue; const thick = thickFor(one, trial.how, kilos); if (thick === null) continue; trial.change({ thick }); expect(trial.hanging.safe, one.name).toBeGreaterThanOrEqual(kilos * 0.999); trial.change({ thick: thick * 0.85 }); expect(trial.hanging.safe, one.name).toBeLessThan(kilos); }
  });
  it('offers weights of the right size, and says the one that was given', () => {
    expect(stepsFor(0.071)).toEqual([0.001, 0.005, 0.02]); expect(stepsFor(180)).toEqual([2, 10, 50]); expect(stepsFor(0)).toEqual([]);
    expect([0.125, 1.25, 0.00005, 2_500, 80].map(heavy)).toEqual(['125 g', '1.25 kg', '50 mg', '2.5 tonnes', '80 kg']);
  });
  it('adds up, starts on a new piece once one has gone, and can be taken off', () => {
    const trial = hung('nylon', 0); const { most } = trial.hanging;
    trial.add(most * 0.4); trial.add(most * 0.4); expect(trial.hanging.snapped).toBe(false); trial.add(most * 0.4); expect(trial.hanging.snapped).toBe(true); trial.add(most * 0.4); expect(trial.hanging.used).toBeCloseTo(0.4, 6);
    trial.hang(0); expect(hangSaid(trial)).toMatch(/Nothing is on it yet/); trial.hang(Number.NaN); expect(trial.hung).toBe(0); trial.hang(-5); expect(trial.hung).toBe(0);
  });
  it('is filled until it snaps, and no further', () => {
    vi.useFakeTimers(); try { const trial = hung('raw rubber', 0, { thick: 1 }); trial.fill(); expect(trial.filling).toBe(true); vi.advanceTimersByTime(3_500); expect(trial.hanging.used).toBeGreaterThan(0.4); expect(trial.hanging.used).toBeLessThan(0.6); vi.advanceTimersByTime(5_000); expect(trial.filling).toBe(false); expect(trial.hanging.used).toBe(1); expect(hangSaid(trial)).toMatch(/^It snapped at about/); expect(onIt(trial)).toBe(weigh(trial.hanging.most)); trial.fill(); trial.look('outside'); expect(trial.filling).toBe(false); } finally { vi.useRealTimers(); }
  });
  it('tells of the weight and not of the weather, where that is what is looked at', () => { const trial = hung('nylon', 5); expect(momentOfTrial(trial)).toMatchObject({ title: 'Nylon, with weights hung from it', where: { says: '5 kg is on it.' } }); expect(momentOfTrial(trial).now[0]![1]).toMatch(/It holds 5 kg/); trial.look('stretch'); expect(momentOfTrial(trial).title).toMatch(/stretched between two grips/); trial.look('outside'); expect(momentOfTrial(trial).title).toBe('Nylon, outside'); });
});
describe('asked for', () => {
  it.each([
    ['where do i add wieghts, to see how much it can hold', null, undefined], ['add weights', null, undefined], ['hang some weights on it', null, undefined], ['how do i put weight on it', null, undefined], ['let me add weights to see how much it can hold', null, undefined], ['hang weights from nylon', 'nylon', undefined],
    ['hang 50 g on it', null, 0.05], ['put 2 kg on it', null, 2], ['add 50 g', null, 0.05], ['add 200 grams to it', null, 0.2], ['hang 10 pounds from nylon', 'nylon', 4.536], ['how much can it hold', null, undefined], ['how much weight can nylon hold', 'nylon', undefined], ['how much weight can 3 mm nylon hold', 'nylon', undefined],
  ] as const)('%s', (text, name, load) => { const it_ = askedOutside(text, true, true); expect(it_).toMatchObject({ do: 'tell', name, weighs: text.startsWith('add ') && load !== undefined ? 'add' : 'set' }); expect(it_?.do === 'tell' ? it_.given.load : 0).toEqual(load === undefined ? undefined : expect.closeTo(load, 3)); });
  it.each(['how do i lose weight', 'add weight to my workout', 'add weights to my shopping list', 'put 50 g of salt in water', 'try 2 mm', 'hang up', 'what is the atomic weight of iron', 'put it on my calendar', 'how much can my suitcase hold'])('%s is for somebody else', (text) => { const it_ = askedOutside(text, false, false); expect(it_ !== null && 'weighs' in it_).toBe(false); });
  it('says nothing of weights where the wind is asked about', () => expect(askedOutside('how much weight can nylon hold in a storm', true, true)).not.toHaveProperty('weighs'));
});
describe('on the bench', () => {
  const quiet = new Logger('test', { level: 'ERROR', sinks: [] });
  const open = (store = new MemoryKeyValueStore()) => { const lab = new Lab({ unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) }); let clock = 1; const experiments = new Experiments({ lab, store, logger: quiet, now: () => (clock += 1_000) }); return { lab, store, experiments, desk: new ChemistryDesk(lab, new EventBus(), { experiments }) }; };
  const POT = { ingredients: [{ name: 'Commercial Rubber Cement', amount: 100 }, { name: 'Acetone/Heptane', amount: 50 }], wants: { ...NO_WANTS, thick: 1 } };
  it('hangs them from their mix, and has them still after closing', async () => {
    const first = open(); expect(await first.lab.start(POT, false)).toBeNull(); expect(await first.lab.testMix('hang')).toBeNull();
    const trial = first.lab.state.trial!; expect(trial.view).toBe('hang'); expect(first.lab.state.mix).not.toBeNull(); expect(trial.hanging.most).toBeGreaterThan(0.02); expect(trial.hanging.most).toBeLessThan(0.3);
    trial.hang(0.03); await first.experiments.settled();
    const next = open(first.store); await next.experiments.reopen(); expect(next.lab.state.trial).toMatchObject({ hung: 0.03, view: 'hang' }); expect(next.lab.state.trial!.hanging.used).toBeCloseTo(trial.hanging.used, 9);
  });
  it('owns up where there is nothing to hang them from', async () => { const { lab } = open(); await lab.start({ ingredients: [{ name: 'salt', amount: 5 }, { name: 'water', amount: 50 }], wants: NO_WANTS }, false); expect(await lab.testMix('hang')).toMatch(/nothing can be hung/); });
  it('does as it is told in the chat, and by voice', async () => {
    const { lab, desk } = open(); const t = await conversation(() => ({ text: 'From the model.' }), { chemistry: desk });
    expect((await t.say('hang 2 kg from nylon')).text).toMatch(/It holds 2 kg/); expect(lab.state.trial).toMatchObject({ view: 'hang', hung: 2 }); expect(lab.state.trial!.how.load).toBe(0);
    expect((await t.say('what about 5000 kg')).text).toMatch(/It snapped\. 5 tonnes/); expect((await t.say('how much can it hold', true)).text).toMatch(/I would trust it with \S+ kilos/);
    await lab.start(POT, false); await lab.test(`${lab.state.mix!.name}, still wet`); expect(lab.state.yard).not.toBeNull(); expect((await t.say('hang 20 g on it')).text).toMatch(/It holds 20 g/); expect(lab.state.trial!.hung).toBe(0.02);
    expect((await t.say('add 10 g')).text).toMatch(/It holds 30 g/);
    await lab.test('water'); expect((await t.say('hang 20 g on it')).text).toMatch(/is not solid/);
  });
});
