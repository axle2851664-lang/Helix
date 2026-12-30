import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus } from '../../core/EventBus.js';
import { conversation } from '../../core/talkHarness.js';
import { ChemistryDesk, playbackAsked } from '../ask.js';
import { Lab } from '../Lab.js';
import type { Plan } from '../md/plan.js';
import { Simulation } from '../md/Simulation.js';
import type { FromSim, ToSim } from '../md/sim.worker.js';
import { frameOf, Watcher } from '../md/watch.js';
import { ready } from '../md/world.js';
import { askedOfMoment, momentInWords, momentOfSimulation } from './moment.js';
import { motionOf } from './motion.js';

const off = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
/** The real engine, but only as far as it is told to go, so that a test knows where it is. */
class Bench {
  readonly sent: ToSim['do'][] = [];
  onmessage: ((event: { data: FromSim }) => void) | null = null;
  onerror = null;
  #engine: ReturnType<typeof ready> | null = null;
  #watch: Watcher | null = null;
  readonly #plan: Plan;
  constructor(plan: Plan) { this.#plan = plan; }
  postMessage(to: ToSim): void { this.sent.push(to.do); if (to.do === 'pause') this.onmessage?.({ data: { is: 'paused' } }); if (to.do === 'stop') this.onmessage?.({ data: { is: 'done', seconds: 1 } }); }
  terminate(): void { /* nothing is running */ }
  go(frames: number, steps = 40): void {
    this.#engine ??= ready(this.#plan.world);
    this.#watch ??= new Watcher(this.#plan.world);
    for (let i = 0; i < frames; i += 1) { this.#engine.run(steps); this.onmessage?.({ data: { is: 'frame', at: frameOf(this.#engine, this.#plan.world), box: this.#engine.box, seen: this.#watch.look(this.#engine), part: 0.1 } }); }
  }
}
async function talk() {
  const bus = new EventBus();
  const benches: Bench[] = [];
  const sent: string[] = [];
  const lab = new Lab(off, { simulate: (plan) => { const bench = new Bench(plan); benches.push(bench); return new Simulation(plan, () => bench); } });
  const t = await conversation((messages) => { sent.push(JSON.stringify(messages)); return { text: 'From the model.' }; }, { chemistry: new ChemistryDesk(lab, bus) });
  const ask = async (text: string) => (await t.say(text)).text;
  return { ...t, bus, lab, benches, sent, ask };
}

describe('moving, turning and bending are not the same', () => {
  const shape = Float64Array.from([0, 0, 0, 1.5, 0, 0, 2, 1.4, 0, 3, 1.5, 0.9]);
  const turn = (by: number, [dx, dy, dz]: readonly number[] = [0, 0, 0]) => Float64Array.from(Array.from({ length: 4 }, (_, i) => [shape[i * 3]!, shape[i * 3 + 1]!, shape[i * 3 + 2]!]).flatMap(([x, y, z]) => [x! * Math.cos(by) - y! * Math.sin(by) + dx!, x! * Math.sin(by) + y! * Math.cos(by) + dy!, z! + dz!]));
  it('calls each what it is', () => {
    const moved = motionOf(shape, turn(0, [3, 4, 0]), 0, 4);
    expect([moved.moved, moved.turned, moved.bend].map((one) => Math.round(one * 100) / 100)).toEqual([5, 0, 0]);
    const turned = motionOf(shape, turn(1.2), 0, 4);
    expect(turned.turned).toBeCloseTo((1.2 * 180) / Math.PI, 3);
    expect(turned.bend).toBeLessThan(1e-6);
    const bent = Float64Array.from(turn(0.7)); bent[11] = bent[11]! + 2;
    expect(motionOf(shape, bent, 0, 4).bend).toBeGreaterThan(0.4);
  });
  it('goes the short way round a box', () => expect(motionOf(Float64Array.from([1, 0, 0]), Float64Array.from([19, 0, 0]), 0, 1, 20).moved).toBeCloseTo(2, 9));
});

describe('what was asked', () => {
  it.each([['VICTOR, what\u2019s happening right now?', 'now'], ['Explain what these molecules are doing.', 'now'], ['Why did that bond change?', 'why'], ['Which atoms are involved?', 'atoms'], ['What is the resulting molecule?', 'result'], ['Why is this structure different from the original?', 'different'], ['Is this a chemical reaction or just molecular movement?', 'reaction'], ['is this real?', 'real'], ['what happened so far?', 'timeline'], ['what just happened', 'now']])('%s', (text, what) => expect(askedOfMoment(text)?.what).toBe(what));
  it.each(['what is caffeine used for', 'what is the final score', 'why is the sky blue', 'what are you doing tonight', 'which atoms make up water and salt', 'what can the resulting compound be used for', 'show me my files'])('%s is not about it', (text) => { const it = askedOfMoment(text); expect(it === null || !it.plainly).toBe(true); });
  it.each([['pause', 'pause'], ['pause the simulation', 'pause'], ['resume', 'resume'], ['rewind', 'back'], ['go back 3 picoseconds', 'back'], ['rewind to the start', 'start'], ['play it again', 'replay'], ['go to 5 ps', 'to']])('%s', (text, does) => expect(playbackAsked(text)?.do).toBe(does));
  it.each(['pause the music', 'go back to my email', 'continue the essay', 'play some jazz'])('%s is for something else', (text) => expect(playbackAsked(text)).toBeNull());
});

describe('a simulation that is running', () => {
  let t: Awaited<ReturnType<typeof talk>>;
  beforeAll(async () => { t = await talk(); await t.say('simulate ethanol in water'); t.benches[0]!.go(40); }, 60_000);
  const run = () => t.lab.state.simulation!.run;
  it('is described from its own numbers', async () => {
    const said = await t.ask('what\u2019s happening right now?');
    const shown = run().shown!;
    const links = run().watcher.bonds(shown.at, shown.box).length;
    // The picture is of the same instant as the measurement: both count the same.
    expect(links).toBe(shown.seen.links);
    expect(said).toContain(`${links} places`);
    expect(said).toContain('computed prediction');
    expect(said).not.toMatch(/has reacted|new molecule/);
    expect(t.sent).toHaveLength(0);
  });
  it('is never called a reaction', async () => {
    const said = await t.ask('Is this a chemical reaction or just molecular movement?');
    expect(said).toMatch(/^It is movement, and not a chemical reaction/);
    expect(said).toContain('cannot break or make one');
    expect(await t.ask('what is the resulting molecule?')).toContain('no new molecule');
    expect(await t.ask('why did that bond change?')).toContain('No chemical bond has changed');
  });
  it('is paused, and explained at that very point', async () => {
    const said = await t.ask('pause the simulation');
    expect(run().phase).toBe('paused');
    expect(t.benches[0]!.sent.at(-1)).toBe('pause');
    const ps = run().shown!.seen.ps;
    expect(said).toContain(`${ps.toFixed(1)} picoseconds in, where it is paused`);
    expect(await t.ask('what happened?')).toContain(`${ps.toFixed(1)} picoseconds in`);
  });
  it('is gone back in, and explained as it was then and not as it is now', async () => {
    const late = run().shown!;
    const before = momentOfSimulation(run());
    const said = await t.ask('rewind to the start');
    const early = run().shown!;
    expect(early.seen.ps).toBeLessThan(0.2);
    expect(said).toContain(`${early.seen.ps.toFixed(1)} picoseconds in, which is earlier than where it has got to (${late.seen.ps.toFixed(1)})`);
    const then = momentOfSimulation(run());
    expect(then.measures).toContainEqual(['Hydrogen bonds', String(early.seen.links)]);
    expect(then.events.length).toBeLessThanOrEqual(before.events.length);
    expect(then.events.every((one) => one.at <= early.seen.ps + 1e-6)).toBe(true);
    // To the middle, by time.
    await t.ask('go to 1.5 ps');
    expect(Math.abs(run().shown!.seen.ps - 1.5)).toBeLessThan(0.1);
    expect(await t.ask('what is happening')).toContain('1.5 picoseconds in');
  });
  it('gives the model the state at that moment for anything else', async () => {
    await t.ask('would this be different if it were hotter?');
    const last = t.sent.at(-1)!;
    expect(last).toContain('WHAT IS ON THE MOLECULAR SCREEN AT THIS MOMENT');
    expect(last).toContain('1.5 picoseconds in, which is earlier');
    expect(last).toContain('Never call moving, turning or bending a chemical reaction');
  });
  it('goes on from where it was, and is live again', async () => {
    await t.ask('resume');
    expect(run().phase).toBe('running');
    expect(run().cursor).toBeNull();
    t.benches[0]!.go(5);
    expect(run().shown).toBe(run().last);
    expect(await t.ask('what is going on')).not.toContain('earlier');
  }, 20_000);
  it('knows its molecules and atoms', () => {
    const it = momentOfSimulation(run());
    const [ethanol, water] = it.molecules;
    expect([ethanol?.name, ethanol?.formula, ethanol?.atoms, water?.name, water?.formula]).toEqual(['ethanol', 'C2H6O', 9, 'water', 'H2O']);
    expect(it.atoms.total).toBe(ethanol!.count * 9 + water!.count * 3);
    expect(it.atoms.elements.reduce((sum, [, n]) => sum + n, 0)).toBe(it.atoms.total);
    expect(it.changes.map((one) => one.kind)).not.toContain('chemical transformation');
  });
  it('does not answer for it when something else is being looked at', async () => {
    t.bus.emit('WORKSPACE_CHANGED', { workspace: 'home', previous: 'molecular' });
    // To the chat is where one goes to ask about it.
    expect(await t.ask('what is happening right now?')).not.toContain('From the model');
    t.bus.emit('WORKSPACE_CHANGED', { workspace: 'mail', previous: 'home' });
    expect(await t.ask('what is happening right now?')).toContain('From the model');
    expect(await t.ask('what are the molecules in the simulation doing?')).not.toContain('From the model');
  });
});

describe('what was noticed', () => {
  it('is only what stayed changed, and ions leaving are not a reaction', async () => {
    const t = await talk();
    await t.say('simulate salt in water');
    const run = t.lab.state.simulation!.run;
    const look = (ps: number, lone: number) => t.benches[0]!.onmessage?.({ data: { is: 'frame', at: new Float32Array(run.plan.world.topology.symbols.length * 3), box: 25, part: 0.1, seen: { ps, kelvin: 298, pull: -900, links: 0, touching: 20, together: 4, lone, bend: 0 } } });
    [0, 0, 0, 0, 1, 0, 0, 0, 0].forEach((lone, i) => look(i, lone));
    expect(run.events).toHaveLength(1);
    [1, 1, 1, 1, 1, 3, 3, 3, 3].forEach((lone, i) => look(10 + i, lone));
    expect(run.events.slice(1).map((one) => one.what)).toEqual([expect.stringContaining('An ion came away'), expect.stringContaining('2 ions came away')]);
    expect(run.events.every((one) => one.kind !== 'chemical transformation')).toBe(true);
    run.pause();
    expect(await t.ask('what happened so far?')).toMatch(/13\.0 ps\*\* An ion came away/);
    run.seekTime(11);
    expect(await t.ask('what happened so far?')).not.toContain('came away');
  });
});

describe('the picture of a reaction', () => {
  it('names what is formed only once it is, and says what kind of picture it is', async () => {
    const t = await talk();
    await t.say('what happens when methane burns');
    const { play } = t.lab.state.reaction!;
    expect(await t.ask('what is the resulting molecule?')).toMatch(/Nothing new has formed at this point.*will be carbon dioxide and water/);
    expect(await t.ask('Is this a chemical reaction or just molecular movement?')).toContain('no bond has changed yet');
    play.seek(0.5);
    expect(await t.ask('what is happening right now?')).toMatch(/50% of the way.*old partners have let go/);
    play.seek(1);
    expect(await t.ask('what is the resulting molecule?')).toMatch(/They are carbon dioxide \(CO\u2082\) and 2 water \(H\u2082O\)\. That is an established product/);
    const said = await t.ask('Which atoms are involved?');
    expect(said).toMatch(/9 atoms of 9 change partners/);
    expect(said).toMatch(/The carbon was joined to 4 hydrogen, and ends joined to 2 oxygen\. Each of 4 hydrogen atoms was joined to 1 carbon/);
    expect(await t.ask('is this a chemical reaction?')).toMatch(/real chemical change.*4 C\u2013H.*The reaction is established\. The moving picture of it is only an illustration/s);
    expect(await t.ask('is this real?')).toContain('nobody has computed the path');
    expect(momentInWords(t.lab.moment()!)).toContain('gone: 4 C\u2013H and 2 O=O; made: 2 C=O and 4 O\u2013H');
    // Back again, and it has not happened.
    await t.ask('rewind to the start');
    expect(await t.ask('what is the resulting molecule?')).toContain('Nothing new has formed');
    expect(t.lab.moment()!.bonds.gone).toEqual([]);
    expect(t.sent).toHaveLength(0);
  });
  it('does not vouch for products that somebody only typed', async () => {
    const t = await talk();
    await t.say('hydrogen + oxygen -> hydrogen peroxide');
    t.lab.state.reaction?.play.seek(1);
    const moment = t.lab.moment();
    if (moment?.kind === 'reaction' && t.lab.state.reaction?.of.verdict === 'given') expect(moment.result?.says).toContain('not confirmed');
    else expect(t.lab.state.reaction?.of.verdict).not.toBe('given');
  });
  it('knows when nothing is happening at all', async () => {
    const t = await talk();
    await t.say('show me the structure of caffeine');
    expect(await t.ask('what is happening right now?')).toContain('Nothing is happening to it');
    expect(await t.ask('is this a chemical reaction?')).toContain('held still');
  });
});
