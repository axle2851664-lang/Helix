import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../../core/EventBus.js';
import { conversation } from '../../core/talkHarness.js';
import { ChemistryDesk } from '../ask.js';
import { Lab } from '../Lab.js';
import { Simulation } from '../md/Simulation.js';
import { askedReal } from './asking.js';
import { between, clock, conditionsIn, lasting, USUAL } from './conditions.js';
import { estimate, sayReal } from './estimate.js';
import { matterOf } from './matter.js';
import { dissolving, falling, holdsAt, thickness } from './physics.js';
import { forgetTimings, RealPlay } from './RealPlay.js';

const off = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
const takes = (put: string, into: string, given = {}) => estimate(put, into, given)!.takes!.likely;
beforeEach(forgetTimings);

describe('the laws, against what has been measured', () => {
  it('has water as thick as it is', () => { expect(thickness(20) * 1_000).toBeCloseTo(1.0, 1); expect(thickness(50) * 1_000).toBeCloseTo(0.55, 1); });
  it('drops sand and lifts oil as fast as they go', () => {
    // A quartz grain of 0.2 mm settles at about 2 cm a second in every book on rivers.
    expect(falling(2e-4, 1_650, 20)).toBeGreaterThan(0.017);
    expect(falling(2e-4, 1_650, 20)).toBeLessThan(0.03);
  });
  it('knows how much water holds', () => {
    const salt = matterOf('salt')!.solid!;
    expect(holdsAt(salt, 25)).toBeCloseTo(36, 0);
    expect(holdsAt(matterOf('sugar')!.solid!, 80)).toBeGreaterThan(330);
    // What is left is what would not go in.
    const full = dissolving(salt, { ...USUAL, grams: 100 });
    expect(full.fills).toBe(true);
    expect(full.most).toBeCloseTo(71.8, 0);
  });
  it('never gives back what has dissolved, and ends at all of it', () => { for (const mixing of ['still', 'stirred', 'shaken'] as const) for (const grain of ['fine', 'grains', 'lumps'] as const) { const it = dissolving(matterOf('salt')!.solid!, { ...USUAL, mixing, grain }); let last = 0; for (let i = 0; i <= 60; i += 1) { const now = it.part((it.over * i) / 60); expect(now).toBeGreaterThanOrEqual(last - 1e-9); last = now; } expect(it.part(it.over)).toBeGreaterThan(0.99); } });
});

describe('what anybody can see in a kitchen', () => {
  it('is about as long as it is', () => {
    expect(takes('salt', 'water')).toBeGreaterThan(4); expect(takes('salt', 'water')).toBeLessThan(40);
    expect(takes('salt', 'water', { mixing: 'still' })).toBeGreaterThan(20 * 60);
    expect(takes('sugar', 'water', { grain: 'lumps', celsius: 85 })).toBeLessThan(90);
    expect(takes('baking soda', 'vinegar')).toBeGreaterThan(8); expect(takes('baking soda', 'vinegar')).toBeLessThan(90);
    expect(takes('oil', 'water', { mixing: 'stirred' })).toBeLessThan(20);
    expect(takes('oil', 'water', { mixing: 'shaken' })).toBeGreaterThan(40);
  });
  it('goes the right way with everything that changes it', () => {
    const base = takes('sugar', 'water');
    expect(takes('sugar', 'water', { celsius: 60 })).toBeLessThan(base);
    expect(takes('sugar', 'water', { celsius: 3 })).toBeGreaterThan(base);
    expect(takes('sugar', 'water', { grain: 'fine' })).toBeLessThan(base);
    expect(takes('sugar', 'water', { mixing: 'still' })).toBeGreaterThan(base * 20);
  });
  it('has the gas from vinegar and baking soda by the equation', () => {
    // 5 g is 0.06 mol, and a mole of gas is 24 litres in a room.
    expect(estimate('baking soda', 'vinegar')!.headline).toMatch(/1\.4 litres/);
    const short = estimate('baking soda', 'vinegar', { grams: 30, ml: 100 })!;
    expect(short.facts.join(' ')).toMatch(/vinegar runs out first.*430 ml/);
    expect(short.safety.join(' ')).toMatch(/closed bottle/);
  });
  it('does not care which is said first', () => { const it = estimate('water', 'salt')!; expect([it.put, it.into]).toEqual(['salt', 'water']); });
  it('says nothing happens when nothing does', () => {
    const it = estimate('xanthan gum', 'hydrogen')!;
    expect(it.headline).toMatch(/^Nothing, after a second, an hour or a year/);
    expect(it.takes).toBeNull();
    expect(it.safety.join()).toContain('spark');
  });
  it('gives no figure where there is nothing to go by', () => { for (const [a, b] of [['octane', 'ethanol'], ['phone', 'water'], ['gold', 'copper'], ['helium', 'neon']] as const) expect(estimate(a, b), `${a} ${b}`).toBeNull(); });
});

describe('making it better', () => {
  it('is worked out again each way, and every one offered is quicker', () => {
    const it = estimate('salt', 'water', { mixing: 'still' })!;
    expect(it.tips.length).toBeGreaterThan(2);
    for (const tip of it.tips) if (tip.then !== null && tip.change !== null) { expect(tip.then).toBeLessThan(it.takes!.likely * 0.81); expect(takes('salt', 'water', { mixing: 'still', ...tip.change })).toBeCloseTo(tip.then, 3); }
    expect(estimate('salt', 'water', { grams: 100 })!.tips.some((one) => /at least 279 ml/.test(one.what))).toBe(true);
  });
  it('is offered for everyday things only', () => {
    for (const [a, b] of [['sodium', 'water'], ['methane', 'oxygen'], ['hydrochloric acid', 'sodium hydroxide'], ['zinc', 'hydrochloric acid'], ['hydrogen', 'oxygen'], ['calcium', 'water'], ['octane', 'water'], ['caffeine', 'water'], ['bleach', 'ammonia'], ['bleach', 'vinegar'], ['hydrogen peroxide', 'vinegar']] as const) {
      const it = estimate(a, b);
      if (it === null) continue;
      expect(it.tips, `${a} ${b}`).toEqual([]);
      expect(sayReal(it)).not.toMatch(/improve it/);
    }
    // Nothing that reads as how to do it.
    expect(sayReal(estimate('sodium', 'water')!)).not.toMatch(/small amounts|in the open/);
    for (const [a, b] of [['bleach', 'vinegar'], ['bleach', 'ammonia']] as const) expect(estimate(a, b)!.headline).toMatch(/^Never put these together/);
    for (const [a, b] of [['sodium', 'water'], ['methane', 'oxygen'], ['zinc', 'hydrochloric acid']] as const) expect(estimate(a, b)!.safety.length, a).toBeGreaterThan(0);
  });
  it('is left alone for what is made to do harm', () => { for (const one of ['sarin', 'tnt', 'fentanyl', 'potassium cyanide']) expect(estimate(one, 'water'), one).toBeNull(); });
  it('is stopping it, where it is rust', () => { expect(estimate('iron', 'water')!.kind).toBe('rusting'); });
  it('is keeping it dry and covered', () => expect(estimate('iron', 'oxygen')!.tips.map((one) => one.what).join()).toMatch(/dry.*[Oo]il/));
});

describe('time as people say it', () => {
  it('is never in picoseconds', () => {
    expect([0.2, 7.2, 45, 200, 5_400, 90_000, 86_400 * 9, 86_400 * 100, 86_400 * 365 * 3].map(lasting)).toEqual(['under a second', '7 seconds', '45 seconds', '3.5 minutes', '1.5 hours', '25 hours', '9 days', '3.5 months', '3 years']);
    expect(between(4.9, 16)).toBe('5 to 16 seconds');
    expect(between(50, 400)).toBe('50 seconds to 7 minutes');
    expect([clock(7, 60), clock(75, 300), clock(3_725, 9_000)]).toEqual(['0:07', '1:15', '1:02:05']);
  });
  it('hears how it is done', () => {
    expect(conditionsIn('2 teaspoons of sugar in a cup of boiling water, stirred').given).toEqual({ grams: 8.4, ml: 240, celsius: 95, mixing: 'stirred' });
    expect(conditionsIn('salt in water at 104 F').given.celsius).toBeCloseTo(40);
    expect(conditionsIn('what if i crush it').given).toEqual({ grain: 'fine' });
    expect(conditionsIn('after 2 minutes').at).toBe(120);
  });
  it.each([['how long does it take oil to separate from water when shaken', 'oil', 'water'], ['what happens when sodium is put in water in real life', 'sodium', 'water'], ['how do I stop iron rusting in water', 'iron', 'water'], ['what happens if I put salt in water in real life', 'salt', 'water'], ['what happens when sugar is stirred into water at home', 'sugar', 'water'], ['how does iron rust in water in real life', 'iron', 'water']])('%s', (text, put, into) => expect(askedReal(text)).toMatchObject({ what: 'pair', put, into }));
  it.each(['how long does it take to drive to Paris', 'how can I improve my essay', 'what is the weather in real life', 'how to make a cake at home', 'mix the salad with dressing at home', 'how long is the film'])('%s is not about it', (text) => expect(askedReal(text)).toBeNull());
});

describe('in conversation', () => {
  async function talk() {
    const bus = new EventBus();
    const sent: string[] = [];
    const lab = new Lab(off, { simulate: (plan) => new Simulation(plan, () => ({ postMessage() { /* it is not needed to run */ }, terminate() { /* nor to stop */ }, onmessage: null, onerror: null })) });
    const t = await conversation((messages) => { sent.push(JSON.stringify(messages)); return { text: 'From the model.' }; }, { chemistry: new ChemistryDesk(lab, bus) });
    return { bus, lab, sent, ask: async (text: string) => (await t.say(text)).text };
  }
  it('goes from the atoms to minutes, and to how to better it', async () => {
    const t = await talk();
    await t.ask('simulate salt in water');
    expect(t.lab.state.scale).toBe('atoms');
    expect(await t.ask('show it in real life')).toMatch(/In real life \(5 g as ordinary grains, 200 ml of water at 22 \u00b0C, stirred\).*gone in 5 to 16 seconds/s);
    expect(t.lab.state.scale).toBe('life');
    expect(await t.ask('what if I don\u2019t stir it')).toMatch(/slower: from about 9 seconds to about \d/);
    expect(await t.ask('And what can i do to improve it')).toMatch(/Stir it: .*(?:hours|minutes) becomes 9 seconds/);
    expect(await t.ask('what if I stir it')).toMatch(/quicker/);
    expect(await t.ask('what does it look like after 3 seconds')).toMatch(/3 seconds in\. .*Half/i);
    expect(await t.ask('is this a chemical reaction?')).toContain('Dissolving is not a chemical reaction');
    expect(await t.ask('show me the atoms')).toMatch(/^Here are the atoms/);
    expect(t.lab.state.scale).toBe('atoms');
    expect(t.lab.state.simulation).not.toBeNull();
    expect(t.sent).toHaveLength(0);
  }, 30_000);
  it('goes by what somebody timed, and not by what cannot be', async () => {
    const t = await talk();
    await t.ask('how long does salt take to dissolve in water');
    expect(await t.ask('it took 25 seconds')).toMatch(/I had about 9 seconds, so I was 2\.\d times too fast/);
    expect(t.lab.state.real!.it.takes!.likely).toBeCloseTo(25, 0);
    // It holds for the next time, and for doing it warmer.
    expect(await t.ask('how long does salt take to dissolve in water at 60 degrees')).toContain('Going by what you timed');
    expect(await t.ask('it took 3 days')).toContain('too far off');
    expect(t.lab.state.real!.it.takes!.likely).toBeLessThan(30);
  });
  it('answers for what was asked in the first place, misspelt', async () => {
    const t = await talk();
    expect(await t.ask('what happenes when Xanthum Gum is put into Hydrogyn in real life?')).toMatch(/Nothing, after a second, an hour or a year/);
    expect(await t.ask('how will baking soda react with vinegar in real life')).toMatch(/1\.4 litres of carbon dioxide.*closed bottle.*improve it/s);
  });
  it('sets the atoms going only when they are wanted', async () => {
    const t = await talk();
    await t.ask('how long does sugar take to dissolve in hot water');
    expect(t.lab.state.simulation).toBeNull();
    const { real } = t.lab.state;
    await t.lab.lookAt('atoms');
    expect(t.lab.state.simulation).not.toBeNull();
    expect(t.lab.state.real).toBe(real);
    await t.lab.lookAt('life');
    expect(t.lab.state.scale).toBe('life');
    await t.lab.open('caffeine');
    expect(t.lab.state.real).toBeNull();
  }, 30_000);
  it('hands on what it has no figures for, with the rule not to help it along', async () => {
    const t = await talk();
    expect(await t.ask('how long does octane take to dissolve in ethanol in real life')).toContain('From the model');
    expect(t.sent.at(-1)).toMatch(/THEY ASK ABOUT REAL LIFE.*give no way to make it go faster/s);
    expect(await t.ask('how can I improve my essay')).toContain('From the model');
    expect(await t.ask('how long does it take to get to Paris')).toContain('From the model');
  });
  it('is not about the glass when that is not what is looked at', async () => {
    const t = await talk();
    await t.ask('how long does salt take to dissolve in water');
    t.bus.emit('WORKSPACE_CHANGED', { workspace: 'mail', previous: 'molecular' });
    for (const one of ['how can I improve it?', 'it took 2 hours', 'how long does it take?']) expect(await t.ask(one), one).toContain('From the model');
  });
});

describe('playing it', () => {
  it('spends its time where things happen, and can be gone about in', () => {
    const play = RealPlay.of('salt', 'water')!;
    play.seekPlace(0.5);
    expect(play.at).toBeLessThan(play.it.ends * 0.4);
    expect(play.place).toBeCloseTo(0.5, 6);
    play.seek(1e9);
    expect(play.at).toBe(play.it.ends);
    play.change({ mixing: 'still' });
    expect(play.it.how).toMatchObject({ mixing: 'still', grams: 5 });
    play.end();
  });
});
