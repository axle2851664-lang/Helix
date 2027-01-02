import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../core/EventBus.js';
import { conversation } from '../../core/talkHarness.js';
import { Logger } from '../../core/Logger.js';
import { MemoryKeyValueStore } from '../../storage/KeyValueStore.js';
import { ChemistryDesk } from '../ask.js';
import { askedFor } from '../mix/Mix.js';
import { Lab } from '../Lab.js';
import type { FromSim } from '../md/sim.worker.js';
import { Simulation } from '../md/Simulation.js';
import { forget, learn, matterOf } from '../real/matter.js';
import { forgetTimings } from '../real/RealPlay.js';
import { askedNote, askedSaved } from './asking.js';
import { Experiments, type Pocket } from './Experiments.js';

const off = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
const quiet = new Logger('test', { level: 'ERROR', sinks: [] });
type Engine = { hear: (data: FromSim) => void; frames: (n: number) => void };
let clock = 1_000_000;
/** Victor, opened. What was in his head the last time is gone, and only what is in the store is left. */
function opened(store = new MemoryKeyValueStore(), pocket?: Pocket) {
  forget();
  forgetTimings();
  const engines: Engine[] = [];
  const lab = new Lab(off, { simulate: (plan) => {
    const machine = { postMessage() { /* it is told by hand */ }, terminate() { /* nothing to stop */ }, onmessage: null as ((event: { data: FromSim }) => void) | null, onerror: null };
    const run = new Simulation(plan, () => machine);
    const hear = (data: FromSim) => machine.onmessage?.({ data });
    let at = 0;
    engines.push({ hear, frames: (n) => { for (let i = 0; i < n; i += 1) { at += 1; hear({ is: 'frame', at: Float32Array.from({ length: plan.world.topology.symbols.length * 3 }, (_, k) => ((k * 7 + at) % 40) - 20 + at / 100), box: 28, part: at / 60, seen: { ps: at, kelvin: 298, pull: -40, links: 3, touching: 9, together: 2, lone: 1, bend: 0.1 } }); } } });
    return run;
  } });
  const experiments = new Experiments({ lab, store, logger: quiet, ...(pocket === undefined ? {} : { pocket }), now: () => (clock += 1_000) });
  return { lab, store, experiments, engines, desk: new ChemistryDesk(lab, new EventBus(), { experiments }) };
}
const titles = (it: Experiments) => it.state.list.map((one) => one.title);
beforeEach(() => { forget(); forgetTimings(); });

describe('closed, and opened again', () => {
  const again = async (it: ReturnType<typeof opened>) => { await it.experiments.settled(); const next = opened(it.store); await next.experiments.reopen(); return next; };
  it('has the molecule, with the atom that was changed', async () => {
    const first = opened();
    await first.lab.open('water');
    first.lab.change(first.lab.state.subject!.molecule!.atoms.findIndex((one) => one.symbol === 'O'), 'S');
    const next = await again(first);
    expect(next.lab.state.subject!.title).toBe('Water');
    expect(next.lab.state.change!.to!.atoms.map((one) => one.symbol)).toContain('S');
    expect(titles(next.experiments)).toEqual(['Water, changed']);
  });
  it('has an element as the table has it', async () => { const first = opened(); await first.lab.open('gold'); const next = await again(first); expect(next.lab.state.subject!.element!.symbol).toBe('Au'); expect(next.lab.state.subject!.element).toBe(next.lab.element(next.lab.state.subject!.element!).element); });
  it('has the glass, at the moment and in the way that it was', async () => {
    const first = opened();
    const play = first.lab.live('salt', 'water', { celsius: 60 })!;
    play.change({ mixing: 'still' });
    play.seek(100);
    const next = await again(first);
    expect(next.lab.state.scale).toBe('life');
    expect(next.lab.state.real!.it.how).toMatchObject({ celsius: 60, mixing: 'still' });
    expect(next.lab.state.real!.at).toBe(100);
  });
  it('has the reaction, the comparison and the two elements', async () => {
    const first = opened();
    await first.lab.react('sodium + water');
    let next = await again(first);
    expect(next.lab.state.reaction!.of.products.map(({ of }) => of.formula)).toContain('H2');
    await next.lab.compare(['methane', 'carbon dioxide']);
    next = await again(next);
    expect(next.lab.state.comparison!.subjects.map((one) => one.title)).toEqual(['Methane', 'Carbon dioxide']);
    const [a, b] = [next.lab.element((await next.lab.look('carbon')).element!).element!, (await next.lab.look('oxygen')).element!];
    if (a !== null && b !== null) next.lab.combineElements(a, b);
    next = await again(next);
    expect(next.lab.state.combination?.elements.map((one) => one.symbol)).toEqual(['C', 'O']);
    expect(titles(next.experiments)).toHaveLength(3);
  });
  it('has the simulation to look at, and does not run it again', async () => {
    const first = opened();
    const { run } = await first.lab.simulate('salt', 'water');
    first.engines[0]!.frames(300);
    first.engines[0]!.hear({ is: 'done', seconds: 50 });
    const next = await again(first);
    const back = next.lab.state.simulation!.run;
    expect(next.engines).toHaveLength(0);
    expect([back.phase, back.saved]).toEqual(['done', 'whole']);
    expect(back.finding).toEqual(run.finding);
    expect(back.finding).not.toBeNull();
    expect(back.events).toEqual(run.events);
    expect(back.frames).toHaveLength(120);
    expect(back.last!.seen.ps).toBe(300);
    // To a thousandth of an angstrom, which is far less than an atom jostles.
    back.last!.at.forEach((one, i) => { if (Math.abs(one - run.last!.at[i]!) > 2e-3) throw new Error(`atom place ${i}`); });
    back.seek(3);
    expect(next.lab.moment()!.where.state).toBe('earlier');
    expect(next.experiments.state.list[0]!.result).toBe(run.finding!.headline);
    // Run once more, it is another, and the first is still there.
    next.lab.again();
    await next.experiments.settled();
    expect(next.engines).toHaveLength(1);
    expect(titles(next.experiments)).toHaveLength(2);
  });
  it('has as much of a simulation as there was when he was closed', async () => {
    const first = opened();
    await first.lab.simulate('salt', 'water');
    first.engines[0]!.frames(20);
    await first.experiments.settled();
    first.engines[0]!.frames(20);
    const next = await again(first);
    const back = next.lab.state.simulation!.run;
    expect([back.saved, back.finding]).toEqual(['part', null]);
    expect(back.last!.seen.ps).toBeGreaterThanOrEqual(20);
  });
  it('runs it again when the recording has gone, and keeps the one record', async () => {
    const first = opened();
    await first.lab.simulate('salt', 'water');
    first.engines[0]!.frames(20);
    await first.experiments.settled();
    await first.store.clearNamespace('experiment-bodies');
    const next = await again(first);
    expect(next.engines).toHaveLength(1);
    expect(titles(next.experiments)).toHaveLength(1);
  });
  it('remembers what was timed, and what was looked up', async () => {
    const first = opened();
    first.lab.live('salt', 'water')!.timed(25);
    learn('betaine', { name: 'betaine', kind: 'soluble', species: null, friendly: true, from: 'PubChem', solid: { holds: [[22, 60]], density: 1.4, spread: 9e-10 } });
    const next = await again(first);
    expect(next.lab.state.real!.it.takes!.likely).toBeCloseTo(25, 0);
    expect(matterOf('betaine')).toMatchObject({ from: 'PubChem' });
    next.lab.state.real!.untime();
    const last = await again(next);
    expect(last.lab.state.real!.it.takes!.likely).toBeLessThan(15);
  });
});

describe('which is opened', () => {
  it('is caffeine the very first time, which is nobody\u2019s experiment until it is touched', async () => {
    const { lab, experiments } = opened();
    await experiments.reopen();
    expect(lab.state.subject!.title).toBe('Caffeine');
    await experiments.settled();
    expect(experiments.state.list).toEqual([]);
    lab.change(0, 'S');
    await experiments.settled();
    expect(titles(experiments)).toHaveLength(1);
  });
  it('does not sweep away a form that was asked for before the screen was there', async () => {
    // "Simulate salt in water", as the first thing that is said. The screen opens after the form, and puts something out on an empty bench.
    const { lab, experiments } = opened();
    const form = askedFor(['salt', 'water']);
    lab.ask(form);
    await experiments.reopen();
    expect(lab.state.form).toBe(form);
    expect(lab.state.subject).toBeNull();
  });
  it('does not keep the caffeine when something else is looked up from there', async () => {
    const { lab, experiments } = opened();
    await experiments.reopen();
    await lab.open('florbium').catch(() => undefined);
    await experiments.settled();
    expect(titles(experiments)).toEqual([]);
    await lab.open('gold');
    await experiments.settled();
    expect(titles(experiments)).toEqual(['Gold']);
    await experiments.startNew();
    await lab.open('caffeine');
    await experiments.settled();
    expect(titles(experiments)).toEqual(['Caffeine', 'Gold']);
  });
  it('is caffeine for good, if caffeine is asked for', async () => { const { lab, experiments } = opened(); await experiments.reopen(); await lab.open('caffeine'); await experiments.settled(); expect(titles(experiments)).toEqual(['Caffeine']); });
  it('is what was asked for, and not the last one', async () => {
    const first = opened();
    await first.lab.open('gold');
    await first.experiments.settled();
    const next = opened(first.store);
    const coming = next.experiments.reopen();
    next.lab.live('sugar', 'water');
    await coming;
    expect(next.lab.state.real!.names).toEqual(['sugar', 'water']);
    await next.experiments.settled();
    expect(titles(next.experiments)).toEqual(['Sugar in water', 'Gold']);
  });
  it('is nothing, once it was cleared, and the last one the next time he is opened', async () => {
    const first = opened();
    await first.lab.open('gold');
    await first.experiments.startNew();
    expect(first.lab.empty).toBe(true);
    // Gone to another screen, and back.
    await first.experiments.reopen();
    expect(first.lab.empty).toBe(true);
    const next = opened(first.store);
    await next.experiments.reopen();
    expect(next.lab.state.subject!.title).toBe('Gold');
  });
});

describe('what is one experiment, and what is two', () => {
  it('is one in its glass and as atoms, and with its sliders moved', async () => {
    const { lab, experiments, engines } = opened();
    const play = lab.live('sugar', 'water')!;
    play.change({ celsius: 70 });
    await experiments.settled();
    await lab.lookAt('atoms');
    engines[0]!.frames(3);
    await lab.lookAt('life');
    await experiments.settled();
    expect(experiments.state.list).toHaveLength(1);
    expect(experiments.state.list[0]!.recipe.kind).toBe('simulation');
  });
  it('is another in hotter water, and the same when it is the same', async () => {
    const { lab, experiments } = opened();
    lab.live('salt', 'water'); await experiments.settled();
    lab.live('salt', 'water', { celsius: 80 }); await experiments.settled();
    lab.live('salt', 'water'); await experiments.settled();
    expect(experiments.state.list).toHaveLength(2);
    await lab.open('water'); await experiments.settled();
    await lab.open('gold'); await experiments.settled();
    await lab.open('water'); await experiments.settled();
    expect(titles(experiments).slice(0, 2)).toEqual(['Water', 'Gold']);
    expect(experiments.state.list).toHaveLength(4);
  });
  it('does not lose what was changed by opening it as it was', async () => {
    const { lab, experiments } = opened();
    await lab.open('water');
    lab.change(0, 'S');
    await experiments.settled();
    await lab.open('water');
    await experiments.settled();
    expect(titles(experiments)).toEqual(['Water', 'Water, changed']);
  });
  it('keeps the last of one that is left before it was written', async () => {
    const { lab, experiments, store } = opened();
    lab.live('salt', 'water')!.change({ celsius: 90 });
    await lab.open('gold');
    await experiments.settled();
    const kept = (await store.entries<{ title: string; recipe: { real?: { how: { celsius: number } } } }>('experiments')).map(([, one]) => one).find((one) => one.title === 'Salt in water')!;
    expect(kept.recipe.real!.how.celsius).toBe(90);
  });
});

describe('by itself, and honestly', () => {
  it('says it is saved only once it is', async () => {
    vi.useFakeTimers();
    try {
      const { lab, experiments } = opened();
      await lab.open('gold');
      expect(experiments.state.savedAt).toBeNull();
      await vi.advanceTimersByTimeAsync(800);
      expect(experiments.state.savedAt).not.toBeNull();
    } finally { vi.useRealTimers(); }
  });
  it('says so when it could not be, and tries again', async () => {
    const it_ = opened();
    const set = it_.store.set.bind(it_.store);
    it_.store.set = () => Promise.reject(new Error('The disk is full.'));
    await it_.lab.open('gold');
    await it_.experiments.settled();
    expect(it_.experiments.state).toMatchObject({ savedAt: null, trouble: 'This experiment is not saved: The disk is full.' });
    it_.store.set = set;
    await it_.experiments.settled();
    expect(it_.experiments.state.trouble).toBeNull();
    expect(await it_.store.keys('experiments')).toHaveLength(2 - 1);
  });
  it('writes nothing while nothing changes', async () => { const { lab, experiments, store } = opened(); await lab.open('gold'); await experiments.settled(); const set = vi.spyOn(store, 'set'); await experiments.settled(); expect(set).not.toHaveBeenCalled(); });
  it('is not stopped by a record that makes no sense', async () => { const store = new MemoryKeyValueStore(); await store.set('experiments', 'x', { nonsense: true }); await store.set('experiments', 'notes', 7); const { experiments, lab } = opened(store); await experiments.reopen(); expect(experiments.state.list).toEqual([]); expect(lab.state.subject!.title).toBe('Caffeine'); });
  it('deletes one for good, and it does not come back by being saved', async () => {
    const { lab, experiments, store } = opened();
    await lab.open('gold'); await experiments.settled();
    await lab.open('water');
    await experiments.remove(experiments.state.current!);
    await experiments.settled();
    expect(titles(experiments)).toEqual(['Gold']);
    expect(await store.keys('experiments')).toHaveLength(1);
    expect(await store.keys('experiment-bodies')).toHaveLength(1);
    expect(lab.empty).toBe(true);
  });
  it('is carried in a backup as it is', async () => { const it_ = opened(); await it_.lab.simulate('salt', 'water'); it_.engines[0]!.frames(9); await it_.experiments.settled(); for (const [, one] of await it_.store.entries('experiments')) expect(JSON.parse(JSON.stringify(one))).toEqual(one); });
});

describe('called what they like', () => {
  it('keeps the name, and what it is of, through everything that comes after', async () => {
    const first = opened();
    first.lab.live('salt', 'water');
    await first.experiments.settled();
    const id = first.experiments.state.current!;
    expect(await first.experiments.rename(id, '  My   pasta test ')).toBe(true);
    first.lab.state.real!.change({ celsius: 90 });
    await first.lab.open('gold');
    await first.experiments.settled();
    const next = opened(first.store);
    await next.experiments.ready;
    const one = next.experiments.state.list.find((each) => each.id === id)!;
    expect(one).toMatchObject({ name: 'My pasta test', title: 'Salt in water', recipe: { real: { how: { celsius: 90 } } } });
    // It was only named, and gold is still what was last worked on.
    expect(next.experiments.state.list[0]!.title).toBe('Gold');
    await next.experiments.open(id);
    await next.experiments.settled();
    expect(next.experiments.state.list[0]!.name).toBe('My pasta test');
    // The same one done again is that one, under its name.
    await next.lab.open('gold');
    next.lab.live('salt', 'water', { celsius: 90 });
    await next.experiments.settled();
    expect(next.experiments.state.list[0]).toMatchObject({ id, name: 'My pasta test' });
  });
  it('is found by either, and by its very name first', async () => {
    const { lab, experiments } = opened();
    await lab.open('gold'); await experiments.settled();
    await experiments.rename(experiments.state.current!, 'Ring');
    await lab.open('water'); await experiments.settled();
    await experiments.rename(experiments.state.current!, 'Ring cleaning');
    expect(experiments.find('ring')[0]!.title).toBe('Gold');
    expect(experiments.find('the gold one')[0]!.name).toBe('Ring');
    expect(experiments.find('cleaning')[0]!.title).toBe('Water');
  });
  it('is called what it is of again, given nothing', async () => { const { lab, experiments } = opened(); await lab.open('gold'); await experiments.settled(); const id = experiments.state.current!; await experiments.rename(id, 'Ring'); await experiments.rename(id, '  '); expect(experiments.state.list[0]!.name).toBeUndefined(); expect(await experiments.rename('nobody', 'x')).toBe(false); });
  it('says so when the name could not be saved', async () => { const { lab, experiments, store } = opened(); await lab.open('gold'); await experiments.settled(); store.set = () => Promise.reject(new Error('The disk is full.')); expect(await experiments.rename(experiments.state.current!, 'Ring')).toBe(false); expect(experiments.state.trouble).toBe('The new name is not saved: The disk is full.'); });
  it.each([['rename this experiment to Pasta Test', null, 'Pasta Test'], ['call this experiment \u201cPasta Test\u201d', null, 'Pasta Test'], ['change the name of this experiment to pasta', null, 'pasta'], ['rename the salt in water experiment to Brine', 'salt in water', 'Brine']])('%s', (text, which, to) => expect(askedSaved(text, false)).toEqual({ do: 'rename', which, to }));
  it.each(['rename the file to salt', 'call my mum', 'rename this note to pasta', 'rename it to pasta'])('%s is for somebody else', (text) => expect(askedSaved(text, false)).toBeNull());
  it('is done by asking, in a conversation, without a model', async () => {
    const { lab, experiments, desk } = opened();
    lab.live('salt', 'water'); await experiments.settled();
    const sent: string[] = [];
    const t = await conversation((messages) => { sent.push(JSON.stringify(messages)); return { text: 'From the model.' }; }, { chemistry: desk });
    expect((await t.say('rename this experiment to Pasta Test')).text).toMatch(/^Salt in water is now called Pasta Test/);
    expect((await t.say('open the pasta test experiment')).text).toMatch(/^Here is Pasta Test again/);
    expect((await t.say('rename the pasta test experiment to Brine')).text).toMatch(/^Pasta Test is now called Brine/);
    expect(experiments.state.list.map((one) => one.name)).toEqual(['Brine']);
    expect(sent).toEqual([]);
  });
});

describe('what they wrote about it', () => {
  it('is kept as it was typed, with the experiment it was typed for', async () => {
    const first = opened();
    first.lab.live('salt', 'water');
    await first.experiments.settled();
    const id = first.experiments.state.current!;
    // A letter at a time, and gone to another before it was put away.
    for (const text of ['I', 'It went  cloudy.', 'It went  cloudy.\nTry hot water ']) first.experiments.write(id, text);
    expect(first.experiments.state.list[0]!.notes).toBe('It went  cloudy.\nTry hot water ');
    await first.lab.open('gold');
    await first.experiments.settled();
    const next = opened(first.store);
    await next.experiments.ready;
    expect(next.experiments.state.list.map((one) => [one.title, one.notes])).toEqual([['Gold', undefined], ['Salt in water', 'It went  cloudy.\nTry hot water ']]);
    // The same one again, and with another name, still has them.
    next.lab.live('salt', 'water');
    await next.experiments.settled();
    await next.experiments.rename(id, 'Brine');
    next.lab.state.real!.change({ celsius: 80 });
    await next.experiments.settled();
    expect(next.experiments.state.list[0]).toMatchObject({ id, name: 'Brine', notes: 'It went  cloudy.\nTry hot water ' });
    next.experiments.write(id, '');
    await next.experiments.settled();
    expect(await next.store.get('experiments', id)).not.toHaveProperty('notes');
  });
  it('is there even when the store was too late, and what is put by never beats what is newer', async () => {
    let held: string | null = null;
    const pocket: Pocket = { read: () => held, write: (text) => { held = text; } };
    const first = opened(undefined, pocket);
    await first.lab.open('gold');
    await first.experiments.settled();
    const id = first.experiments.state.current!;
    const set = first.store.set.bind(first.store);
    first.store.set = () => new Promise(() => { /* the window has gone before it answers */ });
    first.experiments.write(id, 'The last words');
    first.experiments.closing();
    first.store.set = set;
    const next = opened(first.store, pocket);
    await next.experiments.reopen();
    expect(next.experiments.state.list.map((one) => one.notes)).toEqual(['The last words']);
    expect(held).toBeNull();
    // Told that it is going away, and then it does not.
    next.experiments.closing();
    await next.experiments.settled();
    next.experiments.write(id, 'Newer');
    await next.experiments.settled();
    expect(held).toBeNull();
    expect(await next.store.get('experiments', id)).toMatchObject({ notes: 'Newer' });
    next.experiments.closing();
    await next.experiments.remove(id);
    expect(held).toBeNull();
    held = '{ broken';
    const last = opened(next.store, pocket);
    await last.experiments.ready;
    expect(last.experiments.state.list).toEqual([]);
  });
  it('is found by them, after those that are called that', async () => {
    const { lab, experiments } = opened();
    await lab.open('gold'); await experiments.settled(); experiments.write(experiments.state.current!, 'Compare with water');
    await lab.open('water'); await experiments.settled();
    await lab.open('salt'); await experiments.settled();
    expect(experiments.find('water').map((one) => one.title)).toEqual(['Water', 'Gold']);
  });
  it('has room for so much, and does not cut a line that has none', async () => {
    const { lab, experiments } = opened();
    await lab.open('gold'); await experiments.settled();
    const id = experiments.state.current!;
    experiments.write(id, 'x'.repeat(19_990));
    expect(await experiments.jot(id, 'more than ten letters')).toBe(false);
    expect(experiments.state.list[0]!.notes).toHaveLength(19_990);
  });
  const jot = (line: string, which: string | null = null) => ({ do: 'jot', which, line });
  it.each([['note that it went cloudy now', 'It went cloudy now'], ['add a note: try hot water next time, please', 'Try hot water next time, please'], ['Victor, write down that the salt didn\u2019t dissolve.', 'The salt didn\'t dissolve.'], ['add try hot water to my notes', 'Try hot water']])('%s, with one on the screen', (text, line) => { expect(askedNote(text, true)).toEqual(jot(line)); expect(askedNote(text, false)).toBeNull(); });
  it.each([['add a note to this experiment: it went cloudy', jot('It went cloudy')], ['note on this experiment that it went cloudy', jot('It went cloudy')], ['add a note to the salt in water experiment: try sugar', jot('Try sugar', 'salt in water')], ['add a note to this experiment', jot('')], ['read my notes on this experiment', { do: 'notes', which: null }], ['what do my notes on the brine experiment say?', { do: 'notes', which: 'brine' }]])('%s, wherever they are', (text, is) => expect(askedNote(text, false)).toEqual(is));
  it.each(['open my notes', 'read my notes', 'start a new note', 'take a note', 'note that in my notepad', 'add a note to the notepad: buy milk', 'delete my notes', 'what is a note', 'write an essay about salt', 'remind me to note that'])('%s is for the Notepad, even then', (text) => expect(askedNote(text, true)).toBeNull());
  it('is done by saying so, without a model, and only there', async () => {
    const bus = new EventBus();
    const it_ = opened();
    const desk = new ChemistryDesk(it_.lab, bus, { experiments: it_.experiments });
    const sent: string[] = [];
    const t = await conversation((messages) => { sent.push(JSON.stringify(messages)); return { text: 'From the model.' }; }, { chemistry: desk });
    it_.lab.live('salt', 'water'); await it_.experiments.settled();
    expect((await t.say('note that it is on the Notepad')).text).toMatch(/Noted/);
    expect(it_.experiments.state.list[0]!.notes).toBeUndefined();
    bus.emit('WORKSPACE_CHANGED', { workspace: 'molecular', previous: 'home' });
    expect((await t.say('note that it went cloudy')).text).toMatch(/^Written in your notes on Salt in water: \u201cIt went cloudy\u201d/);
    await t.say('note that it cleared after a minute');
    expect(it_.experiments.state.list[0]!.notes).toBe('It went cloudy\nIt cleared after a minute');
    expect((await t.say('what did I write about this?')).text).toMatch(/Your notes on Salt in water.*It went cloudy\nIt cleared after a minute/s);
    expect(sent).toEqual([]);
  });
});

describe('asked for', () => {
  it.each([['start a new experiment', 'new'], ['Victor, new experiment please', 'new'], ['clear the bench', 'new'], ['open my last experiment', 'last'], ['go back to the previous experiment', 'last'], ['show me my experiments', 'list'], ['what experiments have I saved?', 'list'], ['open the salt in water experiment', 'open'], ['bring back my experiment with caffeine', 'open'], ['delete that experiment', 'delete']])('%s', (text, does) => expect(askedSaved(text, false)?.do).toBe(does));
  it.each(['open my last project', 'start a new project', 'what is a good experiment for kids', 'explain the double slit experiment', 'start a new note', 'open the salt file', 'run an experiment on salt'])('%s is for somebody else', (text) => expect(askedSaved(text, false)).toBeNull());
  it('takes a project for one, when it is what is looked at', () => { expect(askedSaved('open my last project', true)?.do).toBe('last'); expect(askedSaved('start a new project', true)?.do).toBe('new'); });
  it('answers, and does it', async () => {
    const { lab, experiments, desk } = opened();
    expect(await desk.answer('show me my experiments', false)).toMatch(/no saved experiments yet/);
    lab.live('salt', 'water'); await experiments.settled();
    await lab.open('gold'); await experiments.settled();
    expect(await desk.answer('show me my experiments', false)).toMatch(/You have 2 saved experiments.*\*\*Gold\*\*, molecule.*\*\*Salt in water\*\*, real life/s);
    expect(await desk.answer('open my last experiment', false)).toMatch(/^Here is Salt in water again, as you left it\. It is gone in/);
    expect(lab.state.real).not.toBeNull();
    expect(await desk.answer('open the gold experiment', false)).toMatch(/^Here is Gold again/);
    expect(await desk.answer('start a new experiment', false)).toBe('The bench is clear. What you had is saved. What shall we try?');
    expect(lab.empty).toBe(true);
    // There is a tool for that, which asks first. It is not done by these rules.
    expect(await desk.answer('delete the gold experiment', false)).toBeNull();
    expect(titles(experiments)).toHaveLength(2);
    expect(await desk.answer('open the moon landing experiment', false)).toBeNull();
  });
});

describe('two simulations, side by side', () => {
  it('are both there as atoms, by one clock, and again after closing', async () => {
    const first = opened();
    const ids: string[] = [];
    for (const [put, into, frames] of [['caffeine', 'water', 20], ['caffeine', 'ethanol', 10]] as const) {
      await first.lab.simulate(put, into);
      first.engines.at(-1)!.frames(frames);
      first.lab.state.simulation!.run.stop();
      await first.experiments.settled();
      ids.push(first.experiments.state.current!);
    }
    expect(await first.experiments.compare(ids[0]!, ids[1]!)).toBe(true);
    const whole = (it: ReturnType<typeof opened>) => {
      const pair = it.lab.state.pair!;
      expect(pair.modes).toContain('atoms');
      pair.look('atoms');
      expect([pair.shows(pair.left), pair.shows(pair.right)]).toEqual(['atoms', 'atoms']);
      expect(pair.ends).toBe(20);
      pair.seek(5);
      expect([pair.left.run!.shown!.seen.ps, pair.right.run!.shown!.seen.ps]).toEqual([5, 5]);
      // The shorter one stays at its last moment while the other goes on.
      pair.seek(18);
      expect(Math.abs(pair.left.run!.shown!.seen.ps - 18)).toBeLessThanOrEqual(1);
      expect(pair.right.run!.shown!.seen.ps).toBe(10);
    };
    whole(first);
    await first.experiments.settled();
    const next = opened(first.store);
    await next.experiments.reopen();
    whole(next);
  });
});
