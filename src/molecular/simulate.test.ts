import { describe, expect, it } from 'vitest';
import { EventBus } from '../core/EventBus.js';
import { conversation } from '../core/talkHarness.js';
import { ChemistryDesk, mixing } from './ask.js';
import { Lab } from './Lab.js';
import { CannotSimulate, type Plan } from './md/plan.js';
import { Simulation } from './md/Simulation.js';
import type { FromSim, ToSim } from './md/sim.worker.js';
import { findingOf, frameOf, Watcher, type Measure } from './md/watch.js';
import { ready } from './md/world.js';
import { mended } from './spelling.js';

const off = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
/** A stand-in for the thread, so that what is asked of it can be seen. */
function machine() {
  const sent: ToSim[] = [];
  const it = { sent, ended: false, onmessage: null as ((event: { data: FromSim }) => void) | null, onerror: null, postMessage: (to: ToSim) => { sent.push(to); }, terminate() { it.ended = true; }, say: (data: FromSim) => it.onmessage?.({ data }) };
  return it;
}
function lab(options: { standIn?: (name: string) => Promise<string | null> } = {}) {
  const machines: Array<ReturnType<typeof machine>> = [];
  return { machines, it: new Lab(off, { ...options, simulate: (plan) => { const one = machine(); machines.push(one); return new Simulation(plan, () => one); } }) };
}
const planned = async (put: string, into: string, options: Parameters<typeof lab>[0] = {}): Promise<Plan> => (await lab(options).it.simulate(put, into)).run.plan;
const m = (over: Partial<Measure> = {}): Measure => ({ ps: 10, kelvin: 298, pull: -10, links: 0, touching: 3, together: null, lone: null, bend: 0, ...over });

describe('what somebody meant', () => {
  it.each([['Xanthum Gum', 'xanthan gum'], ['Hydrogyn', 'hydrogen'], ['gelatine', 'gelatine'], ['sodum chloride', null], ['caffiene', 'caffeine'], ['ethane', 'ethane'], ['phone', null], ['files', null], ['calendar', null]])('%s', (typed, meant) => expect(mended(typed)?.toLowerCase() ?? null).toBe(meant));
  it.each([
    ['What happenes when Xanthum Gum is put into... Hydrogyn (example)', 'Xanthum Gum|Hydrogyn'], ['simulate salt in water', 'salt|water'], ['what happens if I put sugar in water?', 'sugar|water'], ['simulate xanthan gum and hydrogen', 'xanthan gum|hydrogen'],
    ['what would happen if you mix oil with water', 'oil|water'], ['show me a simulation of caffeine dissolving in water', null], ['create a simulation of teflon in water', 'teflon|water'], ['what happens when starch is added to ethanol', 'starch|ethanol'], ['salt in water', 'salt|water'], ['what happens when honey is mixed into water', 'honey|water'],
  ])('%j', (text, meant) => { const got = mixing(text); if (meant !== null) expect(got === null ? null : `${got.put}|${got.into}`).toBe(meant); });
  it.each(['put milk in the shopping list', 'add a meeting to my calendar', 'what is in my inbox', 'drop the file into documents', 'mix it up', 'what happens in the film'])('%j is not a mixture', (text) => { const got = mixing(text); expect(got === null || (!got.plainly && mended(got.put) === null && mended(got.into) === null)).toBe(true); });
});

describe('what goes in the box', () => {
  it('is a piece of the gum with the gas round it', async () => {
    const plan = await planned('Xanthum Gum', 'Hydrogyn');
    expect([plan.guest.name, plan.medium.name, plan.medium.state]).toEqual(['Xanthan gum', 'Hydrogen', 'g']);
    expect(plan.guest.pieces[0]?.atoms).toHaveLength(112);
    expect(plan.guest.notes.join()).toContain('one repeating unit');
    expect(plan.notes.join()).toContain('squeezed');
  }, 20_000);
  it('is a lump of crystal in water, whichever way round it was said', async () => {
    for (const plan of [await planned('salt', 'water'), await planned('water', 'salt')]) {
      expect([plan.guest.name, plan.medium.name]).toEqual(['Sodium chloride', 'Water']);
      expect(plan.world.guests).toBe(18);
      expect(Math.abs(plan.world.topology.charge.reduce((a, b) => a + b, 0))).toBeLessThan(1e-9);
      // As much water as that much room holds.
      expect((plan.copies.medium * 18.015) / 0.60221 / plan.world.final ** 3).toBeGreaterThan(0.85);
    }
  });
  it('is stood in for by what a mixture is mostly made of, and says so', async () => {
    const plan = await planned('honey', 'water', { standIn: async () => 'fructose' });
    expect(plan.guest.name).toBe('Honey');
    expect(plan.guest.notes.join()).toContain('stood in for by fructose');
    await expect(planned('phone', 'water', { standIn: async () => null })).rejects.toThrow(CannotSimulate);
  });
  it('is refused for what it cannot honestly do', async () => {
    await expect(planned('iron', 'water')).rejects.toThrow(/no good numbers/);
    await expect(planned('hydrochloric acid', 'water')).rejects.toThrow(/cannot break bonds/);
    await expect(planned('water', 'water')).rejects.toThrow(/twice/);
  });
});

describe('what it comes to', () => {
  it('is drawn whole, with nothing overlapping, and measured', async () => {
    const { world } = await planned('ethanol', 'water');
    const engine = ready(world);
    engine.run(150);
    const at = frameOf(engine, world);
    for (const { a, b } of world.bonds) expect(Math.hypot(at[a * 3]! - at[b * 3]!, at[a * 3 + 1]! - at[b * 3 + 1]!, at[a * 3 + 2]! - at[b * 3 + 2]!)).toBeLessThan(2);
    const seen = new Watcher(world).look(engine);
    expect(seen.links).toBeGreaterThan(4);
    expect(seen.pull).toBeLessThan(-100);
    expect(Math.abs(seen.kelvin - 298)).toBeLessThan(40);
  }, 60_000);
  const names = { guest: 'xanthan gum', medium: 'hydrogen', mediumState: 'g' as const, salt: false, guests: 1, heavy: 62, places: { guest: 45, medium: 3 } };
  it('is said from what was counted', () => {
    expect(findingOf([m(), m(), m(), m()], names)).toMatchObject({ how: 'takes no notice' });
    const wet = findingOf(Array.from({ length: 6 }, () => m({ pull: -900, links: 22, touching: 60 })), { ...names, medium: 'water', mediumState: 'l', wet: 'it swells' });
    expect(wet).toMatchObject({ how: 'clings' });
    expect(wet?.reasons.join(' ')).toContain('22 hydrogen bonds');
    expect(wet?.reasons.join(' ')).toContain('it swells');
  });
  it('is not fooled by how hard everything in a liquid pulls', () => {
    // From real runs: the pull is large in all of them, and only some are held.
    const run = (guest: string, heavy: number, guests: number, pull: number, links: number, places = 6) => findingOf(Array.from({ length: 10 }, () => m({ pull, links, touching: 60, together: 1 })), { ...names, guest, medium: 'water', mediumState: 'l', heavy, guests, places: { guest: places, medium: 3 } })?.how;
    expect([run('glucose', 48, 4, -1146, 42), run('ethanol', 30, 10, -796, 24)]).toEqual(['clings', 'clings']);
    expect([run('vegetable oil', 63, 1, -560, 4.9), run('methane', 6, 6, -66, 0, 0), run('oxygen', 12, 6, -54, 0)]).toEqual(['left alone', 'left alone', 'left alone']);
    const oil = { ...names, medium: 'vegetable oil', mediumState: 'l' as const, places: { guest: 34, medium: 0 }, heavy: 45 };
    expect(findingOf(Array.from({ length: 10 }, () => m({ pull: -370, links: 1.6 })), { ...oil, guest: 'cellulose' })?.how).toBe('left alone');
    expect(findingOf(Array.from({ length: 10 }, () => m({ pull: -370 })), { ...oil, guest: 'polyethylene', places: { guest: 0, medium: 0 } })?.how).toBe('mixes');
  });
  it('does not say a salt never dissolves because it had not yet', () => {
    const salt = { ...names, guest: 'sodium chloride', medium: 'water', mediumState: 'l' as const, salt: true, guests: 18, heavy: 18 };
    expect(findingOf(Array.from({ length: 10 }, () => m({ together: 4, pull: -3000 })), salt)?.reasons.join(' ')).toContain('does not show that it never dissolves');
    expect(findingOf(Array.from({ length: 10 }, (_, i) => m({ together: 4 - i * 0.35, pull: -3000 })), salt)?.how).toBe('comes apart');
  });
});

describe('asked in conversation', () => {
  async function talk(options: Parameters<typeof lab>[0] = {}) {
    const bus = new EventBus();
    const screens: string[] = [];
    bus.on('WORKSPACE_REQUESTED', ({ workspace }) => screens.push(workspace));
    const mine = lab(options);
    return { ...(await conversation(() => ({ text: 'From the model.' }), { chemistry: new ChemistryDesk(mine.it, bus) })), ...mine, screens };
  }
  it('answers that it has begun, and then what it came to', async () => {
    const t = await talk();
    const reply = await t.say('What happenes when Xanthum Gum is put into... Hydrogyn');
    expect(reply.text).toContain('I took that as xanthan gum and hydrogen');
    expect(t.asked).toHaveLength(0);
    expect(t.screens).toEqual(['molecular']);
    const [one] = t.machines;
    expect(one?.sent[0]?.do).toBe('begin');
    for (let i = 0; i < 6; i += 1) one?.say({ is: 'frame', at: new Float32Array(3), box: 30, seen: m({ ps: i * 5 }), part: i / 6 });
    one?.say({ is: 'done', seconds: 55 });
    await new Promise((done) => { setTimeout(done, 20); });
    const messages = (await t.conversations.get(t.id))?.messages ?? [];
    expect(messages.at(-1)?.text).toContain('Next to nothing happens');
    expect(messages.at(-1)?.text).toContain('cannot show bonds breaking');
  }, 20_000);
  it('leaves a real reaction to its own picture', async () => {
    const t = await talk();
    expect((await t.say('what happens when sodium is dropped in water')).text).toContain('sodium hydroxide');
    expect(t.machines).toHaveLength(0);
  });
  it('gives a question that is not chemistry to the model', async () => {
    const t = await talk({ standIn: async () => null });
    expect((await t.say('what happens if I drop my phone in water')).text).toContain('From the model');
    await t.say('what happens when I put my notes in a folder');
    expect(t.machines).toHaveLength(0);
    expect(t.screens).toEqual([]);
  });
  it('stops computing when something else is opened', async () => {
    const t = await talk();
    await t.say('simulate salt in water');
    expect(t.machines[0]?.ended).toBe(false);
    await t.it.open('caffeine');
    expect(t.machines[0]?.ended).toBe(true);
    expect(t.it.state.simulation).toBeNull();
  });
});
