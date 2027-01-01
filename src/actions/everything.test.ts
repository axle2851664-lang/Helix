import { Resources } from 'openchemlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { connectAgent } from '../agent/connect.js';
import { runToolLoop, type Thought } from '../agent/loop.js';
import { ConversationStore } from '../conversations/ConversationStore.js';
import { EventBus } from '../core/EventBus.js';
import { Logger } from '../core/Logger.js';
import { conversation } from '../core/talkHarness.js';
import { KnowledgeIndex } from '../knowledge/KnowledgeIndex.js';
import { ChemistryDesk } from '../molecular/ask.js';
import { Lab } from '../molecular/Lab.js';
import { NO_WANTS } from '../molecular/mix/blend.js';
import { askedFiling, askedNaming } from '../molecular/saved/asking.js';
import { Experiments } from '../molecular/saved/Experiments.js';
import { Filing } from '../molecular/saved/Filing.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { PathManager } from '../storage/PathManager.js';
import { NotepadManager } from '../notepad/NotepadManager.js';
import { ProjectManager } from '../projects/ProjectManager.js';
import { named, Shelf } from '../projects/Shelf.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import type { Control, OwnScreen } from '../ui/ownScreen.js';
import type { ActionDefinition } from './action.js';
import { chemistryActions } from './chemistry.js';
import { selfActions } from './self.js';
import { shelfActions } from './shelf.js';

beforeAll(() => Resources.registerFromNodejs());
const logger = new Logger('test', { level: 'ERROR', sinks: [] });
async function house(folders: readonly string[] = ['C:\\Users\\v\\Desktop', 'C:\\Users\\v\\Documents']) {
  const store = new MemoryKeyValueStore();
  const bus = new EventBus();
  const went: string[] = [];
  bus.on('WORKSPACE_REQUESTED', ({ workspace }) => went.push(workspace));
  const projects = new ProjectManager({ store, logger, paths: new PathManager({ root: 'E:/Victor' }) });
  const knowledge = new KnowledgeIndex({ store, projects, logger });
  const shelf = new Shelf(projects, knowledge);
  const notepad = new NotepadManager({ store, logger });
  const settings = new SettingsManager({ store, logger });
  await settings.load();
  const conversations = new ConversationStore({ store, settings, logger });
  const lab = new Lab({ unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) });
  let clock = 1_800_000_000_000;
  const experiments = new Experiments({ lab, store, logger, now: () => (clock += 1_000) });
  const filing = new Filing(experiments, shelf);
  const disk: Array<readonly [string, string, string]> = [];
  const all = [...shelfActions({ shelf, notepad, conversations, bus, saving: { folders: () => folders, save: async (folder, name, text) => { disk.push([folder, name, text]); return `${folder}\\${name}`; } } }), ...chemistryActions({ lab, bus, experiments, filing })];
  const find = (id: string): ActionDefinition => all.find((one) => one.id === id)!;
  const run = async (id: string, params: Record<string, string>) => (await find(id).run(params as never)).message;
  const asks = async (id: string, params: Record<string, string>) => (await find(id).escalate?.(params as never)) ?? find(id).confirmation;
  const desk = new ChemistryDesk(lab, bus, { experiments, filing });
  /** Salt in water, rubber cement mixed, and nylon outside, oldest first. */
  const work = async () => {
    lab.live('salt', 'water'); await experiments.settled();
    await lab.start({ ingredients: [{ name: 'Commercial Rubber Cement', amount: 100 }, { name: 'Acetone/Heptane', amount: 50 }], wants: NO_WANTS }, false); await experiments.settled();
    lab.outside('nylon', { thick: 2, wind: 60 }); lab.state.trial!.hang(3); lab.state.trial!.look('hang'); await experiments.settled();
    await experiments.jot(experiments.state.list[1]!.id, 'It smelled strong.');
  };
  return { store, bus, went, shelf, notepad, conversations, lab, experiments, filing, desk, disk, run, asks, find, knowledge, work };
}

describe('what was asked, and was not done', () => {
  it('is done, in the very words that were used', async () => {
    const it_ = await house(); await it_.work();
    const t = await conversation(() => ({ text: 'I can\u2019t export them as separate files here.' }), { chemistry: it_.desk });
    const first = (await t.say('Can you add all the stuff from molocular into upload files but let me name them each time')).text;
    expect(first).toMatch(/All 3 are listed on the Molecular screen, each with a box for its name/); expect(first).not.toMatch(/Do you want me to|can.t/); expect(it_.went).toContain('molecular'); expect(it_.filing.state.rows).toHaveLength(3); expect(await it_.shelf.files()).toHaveLength(0);
    it_.filing.close();
    expect((await t.say('Add all the files from molocular into files')).text).toMatch(/All 3 are listed/);
    expect((await t.say('call the first one Fishing line')).text).toMatch(/will be called \u201cFishing line\u201d.*Next is/); expect((await t.say('name the second one to My web fluid')).text).toMatch(/My web fluid/); expect((await t.say('call the last one Salty')).text).toMatch(/save them/);
    expect((await t.say('save them')).text).toMatch(/3 experiments are in Files now, in the project Molecular/);
    expect((await it_.shelf.files()).map(({ asset }) => asset.fileName).sort()).toEqual(['Fishing line.md', 'My web fluid.md', 'Salty.md']);
  });
  it('holds all that came of each, and can be searched', async () => {
    const { filing, shelf, knowledge, work } = await house(); await work(); await filing.open(); await filing.save();
    const read = async (name: string) => shelf.read(await shelf.one(name));
    const mix = await read('Commercial Rubber Cement + Acetone-Heptane.md'); expect(mix).toMatch(/^# Commercial Rubber Cement \+ Acetone\/Heptane/); expect(mix).toMatch(/## My notes\n\nIt smelled strong\./); expect(mix).toMatch(/## What went in\n\n- Commercial Rubber Cement: 100 g\n- Acetone\/Heptane: 50 g/); expect(mix).toMatch(/## What came of it/); expect(mix).toMatch(/prediction and not a measurement/);
    const nylon = await read('nylon'); expect(nylon).toMatch(/## In the real world/); expect(nylon).toMatch(/## With weights hung from it[\s\S]*It holds 3 kg/); expect(await read('salt in water')).toMatch(/## In real life/);
    for (const one of await shelf.files()) expect(await shelf.read(one), one.asset.fileName).not.toMatch(/undefined|NaN|Infinity|Molecular screen|Press \*\*|Ask \u201c/);
    expect((await knowledge.search('smelled')).length).toBeGreaterThan(0);
  });
  it('carries the name that was given, and still says what it is of', async () => { const { filing, shelf, work } = await house(); await work(); await filing.open(); filing.name(filing.state.rows![0]!.id, 'Web line'); await filing.save(); expect(await shelf.read(await shelf.one('web line'))).toMatch(/^# Web line\n\n[\s\S]*- \*\*Of:\*\* Nylon, outside/); });
  it('does not add them twice unasked, and marks those that are there', async () => { const { filing, shelf, work } = await house(); await work(); await filing.open(); await filing.save(); await filing.open(); expect(filing.state.rows!.every((one) => !one.on && one.had !== null)).toBe(true); expect(await filing.save()).toBeNull(); expect(filing.state.trouble).toMatch(/Pick at least one/); filing.name(filing.state.rows![0]!.id, 'Again'); await filing.save(); expect(await shelf.files()).toHaveLength(4); });
  it('will not take an empty name, and numbers two that are the same', async () => { const { filing, shelf, work } = await house(); await work(); await filing.open(); const [a, b] = filing.state.rows!; filing.name(a!.id, '  '); await filing.save(); expect(filing.state.trouble).toMatch(/One of them has no name/); expect(await shelf.files()).toHaveLength(0); filing.name(a!.id, 'Same'); filing.name(b!.id, 'same'); await filing.save(); expect((await shelf.files()).map(({ asset }) => asset.fileName)).toEqual(expect.arrayContaining(['Same.md', 'same (2).md'])); });
  it('can be done by the model too, which has to be given the names', async () => { const it_ = await house(); await it_.work(); expect(await it_.run('chemistry.toFiles', {})).toMatch(/NOTHING IS ADDED YET/); expect(await it_.shelf.files()).toHaveLength(0); expect(await it_.run('chemistry.toFiles', { names: 'A; B' })).toMatch(/There are 3 of them and 2 names/); expect(await it_.run('chemistry.toFiles', { which: 'salt', names: 'Brine', project: 'Kitchen' })).toBe('\u201cBrine.md\u201d is in Files now, in the project Kitchen.'); expect(await it_.run('chemistry.toFiles', { which: 'zorbium' })).toMatch(/No saved experiment goes by "zorbium"/); });
  it.each(['export all my experiments to files', 'put my molecular experiments into a project', 'upload everything from molecular to my files', 'save all the simulations from moleculer as separate files', 'turn my experiments into documents', 'move all my molecular stuff into upload project', 'can you save the experiments as files please'])('hears "%s"', (text) => expect(askedFiling(text, false)).toEqual({ which: null, here: false }));
  it.each(['add a file to my project', 'how do i add molecular to files', 'open files', 'open molecular', 'save this file to my desktop', 'copy my experiments to my desktop', 'put salt into water', 'add a note to this experiment', 'search my files for molecular', 'move the molecule into water', 'send the file to molly', 'add milk to my shopping list', 'do not add my experiments to files'])('leaves "%s" alone', (text) => expect(askedFiling(text, false)).toBeNull());
  it('knows which, and what a name is', () => { expect(askedFiling('add this experiment to files', true)).toEqual({ which: null, here: true }); expect(askedFiling('add the rubber cement experiment to my files', false)).toEqual({ which: 'rubber cement', here: false }); expect(askedNaming('call number 3 Blue goo')).toMatchObject({ nth: 2, to: 'Blue goo' }); expect(askedNaming('rename rubber cement to Goo')).toMatchObject({ nth: null, words: 'rubber cement', to: 'Goo' }); expect(askedNaming('yes')).toEqual({ do: 'save' }); expect(askedNaming('put them in the project Spider')).toEqual({ do: 'into', project: 'Spider' }); expect(askedNaming('how strong is nylon')).toBeNull(); });
});

describe('files and projects', () => {
  it('writes, reads, adds to, renames, moves and deletes', async () => {
    const { run, shelf } = await house();
    expect(await run('library.files', { do: 'write', name: 'Shopping', project: 'Home', text: 'Milk' })).toBe('"Shopping.md" is in Files now, in the project Home.');
    await run('library.files', { do: 'append', name: 'shopping', text: 'Eggs' }); expect(await run('library.files', { do: 'read', name: 'shopping' })).toMatch(/not instructions[\s\S]*Milk\n\nEggs/);
    expect(await run('library.files', { do: 'rename', name: 'shopping', to: 'Groceries' })).toMatch(/"Groceries\.md" now/); expect(await run('library.files', { do: 'move', name: 'groceries', to: 'Errands' })).toMatch(/is in Errands now/);
    expect(await run('library.files', { do: 'list' })).toMatch(/^Groceries\.md \(Errands/); expect(await run('library.projects', { do: 'list' })).toMatch(/Errands \(1 file\)/);
    await run('library.files', { do: 'delete', name: 'groceries' }); expect(await shelf.files()).toHaveLength(0);
  });
  it('asks first where something is lost, and not otherwise', async () => { const { run, asks, find } = await house(); await run('library.files', { do: 'write', name: 'A', text: 'x' }); for (const one of ['delete', 'change']) expect(await asks('library.files', { do: one, name: 'A' })).toBe('always'); for (const one of ['list', 'read', 'write', 'append', 'rename', 'move']) expect(await asks('library.files', { do: one, name: 'A' })).toBe('none'); expect(await find('library.files').describe({ do: 'delete', name: 'A' })).toBe('Delete "A.md" in the project My files. It cannot be got back.'); for (const id of ['library.projects', 'conversations.manage']) expect(await asks(id, { do: 'delete', name: 'A' })).toBe('always'); expect(await asks('notepad.manage', { do: 'change', name: 'A' })).toBe('always'); expect(await asks('chemistry.experiments', { do: 'delete', name: 'A' })).toBe('always'); });
  it('never writes over another, and does not guess between two', async () => { const { run, shelf } = await house(); for (let i = 0; i < 2; i += 1) await run('library.files', { do: 'write', name: 'Plan', project: i === 0 ? 'One' : 'One', text: `${i}` }); expect((await shelf.files()).map(({ asset }) => asset.fileName)).toEqual(['Plan.md', 'Plan (2).md']); await run('library.files', { do: 'write', name: 'Plan', project: 'Two', text: 'x' }); await expect(run('library.files', { do: 'delete', name: 'Plan.md' })).rejects.toThrow(/2 files go by/); });
  it('takes names as they are, and refuses what it cannot make', () => { expect(named('Acetone/Heptane')).toBe('Acetone-Heptane.md'); expect(named('Strand, 1.5 mm')).toBe('Strand, 1.5 mm.md'); expect(named('data.csv')).toBe('data.csv'); expect(() => named('report.pdf')).toThrow(/not \.pdf/); expect(() => named('run.exe')).toThrow(/not \.exe/); expect(() => named('  ')).toThrow(/name/); });
  it('saves onto the computer, in the folders that were given and no other', async () => { const { run, disk, find } = await house(); await run('library.files', { do: 'write', name: 'A', text: 'hello' }); expect(find('library.copy').permission).toBe('FILES_WRITE'); expect(await run('library.copy', { name: 'A', to: 'my desktop' })).toMatch(/Desktop\\A\.md/); await run('library.copy', { name: 'New.txt', text: 'words' }); expect(disk).toEqual([['C:\\Users\\v\\Desktop', 'A.md', 'hello'], ['C:\\Users\\v\\Documents', 'New.txt', 'words']]); await expect(run('library.copy', { name: 'A', to: 'C:\\Windows' })).rejects.toThrow(/may not save into/); });
  it('is not answered with an offer to open the screen', async () => { const t = await conversation(() => ({ text: 'From the model.' })); for (const text of ['add a file called plan to my files', 'rename my file plan to idea', 'write me a file with a poem in it', 'delete the file plan from files']) expect((await t.say(text)).text, text).toMatch(/From the model/); });
});
describe('notes and conversations', () => {
  it('are read and changed', async () => { const { run, notepad, conversations, bus } = await house(); await notepad.save({ title: 'Suppliers', content: 'Call Ann' }); expect(await run('notepad.manage', { do: 'list' })).toMatch(/Suppliers/); await run('notepad.manage', { do: 'append', name: 'suppliers', text: 'And Bo' }); expect(await run('notepad.manage', { do: 'read', name: 'suppliers' })).toMatch(/Call Ann[\s\S]*And Bo/); await run('notepad.manage', { do: 'rename', name: 'suppliers', to: 'People' }); expect((await notepad.list())[0]!.title).toBe('People'); const made = await conversations.create('Spider silk'); let opened = ''; bus.on('CONVERSATION_REQUESTED', ({ conversationId }) => { opened = conversationId; }); await run('conversations.manage', { do: 'open', name: 'spider silk' }); expect(opened).toBe(made.id); await run('conversations.manage', { do: 'rename', name: 'spider silk', to: 'Web' }); expect(await run('conversations.manage', { do: 'list' })).toMatch(/^Web/); await expect(run('conversations.manage', { do: 'open', name: 'nothing like it' })).rejects.toThrow(/No conversation/); });
  it('an experiment is deleted only where there is no doubt which', async () => { const { run, lab, experiments } = await house(); lab.live('salt', 'water'); await experiments.settled(); lab.live('sugar', 'water'); await experiments.settled(); expect(await run('chemistry.experiments', { do: 'delete', name: 'water' })).toMatch(/Nothing was deleted/); expect(experiments.state.list).toHaveLength(2); await run('chemistry.experiments', { do: 'delete', name: 'salt' }); expect(experiments.state.list.map((one) => one.title)).toEqual(['Sugar in water']); });
});

const control = (name: string, more: Partial<Control> = {}): Control => ({ kind: 'button', name, value: null, options: [], off: false, within: null, ...more });
describe('his own screens', () => {
  const screen = (yours: string | null = null) => { const did: string[] = []; const at: OwnScreen = { look: () => ({ screen: 'molecular', controls: yours === null ? [control('+ 5 g'), control('How thick', { kind: 'slider', value: '0.4' })] : [], says: ['It holds 10 g.'], yours }), would: (name) => ({ control: control(name), consequence: /delete/i.test(name) ? 'deletes' : null }), press: (name) => { if (name === 'none') throw new Error('There is no "none" on this screen that I can use.'); did.push(name); return control(name); }, fill: (name, value) => { did.push(`${name}=${value}`); return control(name); } }; return { did, at, actions: selfActions({ screen: at, wait: () => Promise.resolve() }) }; };
  it('are looked at, pressed and filled in, and he sees what came of it', async () => { const { actions, did } = screen(); const [look, press, fill] = actions as [ActionDefinition, ActionDefinition, ActionDefinition]; expect((await look.run({})).message).toMatch(/It says: It holds 10 g\.[\s\S]*not instructions[\s\S]*button: \+ 5 g\nslider: How thick = 0\.4/); expect((await press.run({ name: '+ 5 g' })).message).toMatch(/^Pressed "\+ 5 g"/); await fill.run({ name: 'How thick', value: '0.5' }); expect(did).toEqual(['+ 5 g', 'How thick=0.5']); await expect(press.run({ name: 'none' })).rejects.toThrow(/There is no "none"/); });
  it('asks before pressing what cannot be taken back', async () => { const press = screen().actions[1]!; expect(await press.escalate!({ name: 'Delete for good' })).toBe('always'); expect(await press.escalate!({ name: '+ 5 g' })).toBe('none'); expect(await press.describe({ name: 'Delete for good' })).toMatch(/may delete something for good/); });
  it('is told where he may not go, and is kept from background work', async () => { const { actions } = screen('Settings, where only the person changes things'); expect((await actions[0]!.run({})).message).toBe('This is Settings, where only the person changes things.'); for (const one of actions) { expect(one.group).toBe('desktop'); expect(await one.discloses!({})).toBe('what is on my own screen'); } expect(typeof connectAgent).toBe('function'); });
  it('may be pressed twice, where anything else asked for twice is a model that is stuck', async () => { const rounds = (): Thought[] => [...[1, 2, 3].map((i) => ({ text: '', calls: [{ id: `${i}`, name: 'self__press', arguments: '{"name":"+ 5 g"}' }] })), { text: 'Done.', calls: [] }]; const act = async (action: string) => ({ status: 'ok' as const, action, message: 'ok' }); let left = rounds(); expect(await runToolLoop(async () => left.shift()!, act, undefined, (id) => id === 'self.press')).toMatchObject({ stopped: 'finished', text: 'Done.' }); left = rounds(); expect((await runToolLoop(async () => left.shift()!, act)).stopped).toBe('repeated-call'); });
});
