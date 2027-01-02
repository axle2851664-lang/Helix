import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../core/EventBus.js';
import { conversation } from '../core/talkHarness.js';
import { ImageResultsStore } from '../images/ImageResultsStore.js';
import { ChemistryDesk } from '../molecular/ask.js';
import { Lab } from '../molecular/Lab.js';
import type { Simulation } from '../molecular/md/Simulation.js';
import { build } from '../solid/recipe.js';
import { SolidDesk } from '../solid/SolidDesk.js';
import { SpatialDesk } from './SpatialDesk.js';
import { aboutStage, Stage, stageNote } from './stage.js';

const off = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
/** A simulation that does nothing by itself, and is asked what was done to it. */
function still(plan: unknown) {
  const heard = new Set<() => void>();
  const it2 = { plan, phase: 'running' as string, frames: [{ at: new Float32Array(3), box: 1, seen: { ps: 0 } }, { at: new Float32Array(3), box: 1, seen: { ps: 1 } }], seen: [], events: [], soFar: [], shown: null, last: null, cursor: null, replaying: false, saved: null, why: null, finding: null, version: 0, ended: false, done: [] as string[], subscribe: (hear: () => void) => { heard.add(hear); return () => heard.delete(hear); }, pause() { this.done.push('pause'); this.phase = 'paused'; }, resume() { this.done.push('resume'); this.phase = 'running'; }, replay() { this.done.push('replay'); this.replaying = true; }, seek() { this.done.push('seek'); }, end() { this.ended = true; }, finished: () => new Promise(() => undefined) };
  return it2;
}
type Still = ReturnType<typeof still>;

const make = async (fineWhen: Promise<void> = Promise.resolve()) => {
  const bus = new EventBus();
  const went: string[] = [];
  bus.on('WORKSPACE_REQUESTED', ({ workspace }) => went.push(workspace));
  const stage = new Stage();
  const lab = new Lab(off, { simulate: (plan) => still(plan) as unknown as Simulation });
  const files: Array<{ name: string; data: Uint8Array; mimeType: string; kind: string }> = [];
  const shelf = { find: async (name: string) => files.filter((one) => one.name.toLowerCase().includes(name.toLowerCase())).map((one) => ({ asset: { id: one.name, fileName: one.name, mimeType: one.mimeType, kind: one.kind }, project: { id: 'p' } })), files: async () => [], data: async ({ asset }: { asset: { fileName: string } }) => files.find((one) => one.name === asset.fileName)!.data };
  const think = vi.fn(async () => '{"name":"Box","parts":[{"shape":"box","size":[20,30,40],"at":[0,15,0]}]}');
  const solid = new SolidDesk({ bus, shelf: shelf as never, toComputer: (async () => '') as never, think, build: async (recipe, fine) => { if (fine !== undefined) await fineWhen; return build(recipe, 20); }, substance: (name) => lab.here(name) !== null });
  const paint = { now: null, wanted: () => null, cannotPaint: 'no', matches: () => false };
  const chemistry = new ChemistryDesk(lab, bus, { formFirst: () => false });
  const removed: string[] = [];
  const desk: SpatialDesk = new SpatialDesk({ bus, stage, lab, solid, paint: paint as never, shelf: shelf as never, results: new ImageResultsStore(), chemistry, still: () => false, remove: async (id) => { removed.push(id); const label = desk.scene.get(id)?.label; desk.scene.remove(id); return `${label} is off.`; }, clear: async () => { desk.scene.clear(); return 'The stage is empty.'; } });
  return { bus, went, stage, lab, files, think, solid, desk, removed };
};
let t: Awaited<ReturnType<typeof make>>;
beforeEach(async () => { t = await make(); });
const labels = () => t.desk.scene.objects.map((one) => one.label);
const say = async (text: string) => (t.desk.matches(text) ? t.desk.answer(text) : null);

describe('a thing that is made for the stage', () => {
  it('is there as soon as it can be seen, and gets finer where it stands', async () => {
    let go: () => void = () => undefined;
    const t = await make(new Promise<void>((done) => { go = done; }));
    await t.desk.answer('make a 3d skull in spatial');
    const first = t.desk.scene.objects[0]!;
    expect(t.solid.finer).toBe(0);
    expect(first.live?.kind).toBe('solid');
    t.desk.scene.move(first.id, 0.3, 0.4);
    const moved = t.desk.scene.objects[0]!;
    go();
    await t.solid.finished;
    await new Promise((done) => setTimeout(done, 0));
    const now = t.desk.scene.objects[0]!;
    expect(t.solid.finer).toBe(1);
    expect(now.live).toMatchObject({ kind: 'solid' });
    expect(now.live?.kind === 'solid' && now.live.solid === t.solid.solid).toBe(true);
    expect(now.live).not.toBe(first.live);
    expect([now.id, now.x, now.y, now.scale]).toEqual([moved.id, moved.x, moved.y, moved.scale]);
  }, 30_000);
});

describe('putting things in Spatial', () => {
  it('a molecule by its name, from any screen, and it goes there', async () => { expect(await say('put benzene in Spatial')).toMatch(/Benzene is in Spatial/); expect(labels()).toEqual(['Benzene']); expect(t.went).toEqual(['spatial']); expect(t.desk.scene.objects[0]?.live?.kind).toBe('molecule'); });
  it('several at once', async () => { await say('put water and benzene in spatial'); expect(labels()).toEqual(['Water', 'Benzene']); });
  it('what is open, as "this"', async () => { await t.lab.open('caffeine'); await say('put this in spatial'); expect(labels()).toEqual(['Caffeine']); });
  it('made first, and then put there', async () => { expect(await say('give me a 3D simulation of a skull in spatial')).toMatch(/Human skull is in Spatial/); expect(t.think).not.toHaveBeenCalled(); await say('make a 3D box and put it in spatial'); expect(t.think).toHaveBeenCalledTimes(1); expect(labels()).toEqual(['Human skull', 'Box']); });
  it('says so where there is no such thing', async () => { expect(await say('put the flurble in spatial')).toMatch(/nothing called the flurble.*make a 3D flurble/); expect(labels()).toEqual([]); });
  it('says so where nothing is open', async () => expect(await say('put this in spatial')).toMatch(/nothing open to put there/));
});

describe('a simulation in Spatial', () => {
  const run = async () => { await t.lab.simulate('salt', 'water'); const it2 = t.lab.state.simulation!.run as unknown as Still; await say('put the simulation in spatial'); return it2; };
  it('is the very one that is running, and is not put there twice', async () => { const it2 = await run(); const live = t.desk.scene.objects[0]!.live!; expect(live.kind === 'simulation' && live.run).toBe(it2); await say('put the simulation in spatial'); expect(labels()).toHaveLength(1); });
  it('goes on when the bench goes on to something else, and ends when it is taken off', async () => { const it2 = await run(); await t.lab.open('benzene'); expect(it2.ended).toBe(false); await say('put benzene in spatial'); t.desk.show(); await say('remove the simulation'); expect(t.removed).toHaveLength(1); expect(it2.ended).toBe(true); });
  it('stays on the bench when it is taken off here', async () => { const it2 = await run(); t.desk.show(); await say('take the simulation off the stage'); expect(labels()).toEqual([]); expect(it2.ended).toBe(false); });
  it('rests when nobody is looking, and goes on after', async () => { const it2 = await run(); const leave = t.desk.show(); await t.lab.open('benzene'); leave(); expect(it2.done).toEqual(['pause']); t.desk.show(); expect(it2.done).toEqual(['pause', 'resume']); });
  it('is paused and played when he is told', async () => { const it2 = await run(); t.desk.show(); expect(await say('pause')).toMatch(/paused/); expect(it2.phase).toBe('paused'); expect(await say('play it')).toMatch(/going/); expect(it2.phase).toBe('running'); });
});

describe('being told what to do with them', () => {
  beforeEach(async () => { await say('put water and benzene and caffeine in spatial'); t.desk.show(); });
  const scale = (label: string) => { const one = t.desk.scene.objects.find((each) => each.label === label)!; return Math.round((one.scale / one.natural!) * 100); };
  it('smaller, by the steps that were asked for, each time it is said', async () => { const said: Array<string | null> = []; for (let i = 0; i < 5; i += 1) said.push(await say(i === 0 ? 'make the benzene smaller' : i === 2 ? 'even smaller' : 'make it smaller')); expect(said.slice(0, 4).join(' ')).toMatch(/15% smaller.*30% smaller.*45% smaller.*60% smaller/); expect(said[4]).toMatch(/as far as I go.*hands/); expect(scale('Benzene')).toBe(40); });
  it('and bigger', async () => { for (const _ of [1, 2]) await say('make the caffeine bigger'); expect(scale('Caffeine')).toBe(130); await say('more'); expect(scale('Caffeine')).toBe(145); });
  it('all the way to the back, in layers', async () => { expect(await say('put the caffeine in the back')).toMatch(/all the way at the back, behind the 2 others/); expect(labels()).toEqual(['Caffeine', 'Water', 'Benzene']); await say('bring it forward one layer'); expect(labels()).toEqual(['Water', 'Caffeine', 'Benzene']); expect(await say('what are the layers')).toBe('From the front to the back: Benzene, Caffeine and Water.'); });
  it('asks which one, and takes the answer', async () => { t.desk.scene.select(null); const all = t.desk; (all as unknown as { pointed: null }).pointed = null; await say('remove the water'); await say('add a test object'); await say('add a test object'); t.desk.scene.select(null); expect(await say('make the test object bigger')).toMatch(/^Which one: Test object 1 or Test object 2\?$/); expect(await say('Test object 2')).toMatch(/Test object 2 is 15% bigger/); });
  it('two things at once', async () => { await say('make the water smaller and put it in the back'); expect(scale('Water')).toBe(85); expect(labels()[0]).toBe('Water'); });
  it('leaves alone what is not on it', () => { for (const text of ['make the window bigger', 'what is the weather', 'open chrome', 'pause the music', 'play some music', 'delete my notes', 'turn on the lights', 'stop']) expect(t.desk.matches(text), text).toBe(false); });
  it('and everything, once the screen is left', async () => { const fresh = await make(); await fresh.desk.answer('put benzene in spatial'); expect(fresh.desk.matches('make it smaller')).toBe(false); });
});

describe('in a conversation', () => {
  it('"it" is what is on the stage, and the model is not asked', async () => {
    await say('put benzene in spatial'); t.desk.show();
    const talk = await conversation(undefined, { stage: t.stage, spatial: t.desk });
    expect(JSON.stringify(await talk.say('make it smaller'))).toMatch(/15% smaller/);
    expect(JSON.stringify(await talk.say('make it smaller again'))).toMatch(/30% smaller/);
    expect(JSON.stringify(await talk.say('put it in the back'))).toMatch(/only thing there/);
    expect(talk.asked).toHaveLength(0);
  });
  it('he knows what is there, and what a simulation is doing', async () => { await say('put benzene in spatial'); t.desk.show(); expect(aboutStage('what is on the stage?', t.stage)).toMatch(/Benzene: a molecule in 3D/); expect(stageNote(t.stage)).toMatch(/Benzene.*a molecule in 3D/); });
});
