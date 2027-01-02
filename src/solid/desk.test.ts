import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../core/EventBus.js';
import { folderFor } from '../projects/keepMade.js';
import { asStl } from './save.js';
import { askedSolid, SolidDesk, stuffNamed } from './SolidDesk.js';
import { build, readRecipe } from './recipe.js';
import { posed, through } from './solid.js';

const BOX = '{"name":"Box","parts":[{"shape":"box","size":[20,30,40],"at":[0,15,0]}]}';
const desk = (answers: readonly string[] = [BOX], files: Array<{ name: string; bytes: Uint8Array }> = []) => {
  const asked: string[] = []; const opened: string[] = []; const kept: string[] = []; let n = 0;
  const bus = new EventBus(); bus.on('WORKSPACE_REQUESTED', ({ workspace }) => opened.push(workspace));
  const shelf = { find: async (name: string) => files.filter((one) => one.name.toLowerCase() === name.toLowerCase()).map((one) => ({ asset: { id: one.name, fileName: one.name }, project: {} })), files: async () => [], data: async ({ asset }: { asset: { fileName: string } }) => files.find((one) => one.name === asset.fileName)!.bytes, keep: async ({ name, project }: { name: string; project: string }) => { kept.push(name); return { asset: { fileName: name }, project: { name: project } }; } };
  return { it: new SolidDesk({ bus, shelf: shelf as never, toComputer: async (name) => `C:\\Docs\\${name}`, think: async (_, words) => { asked.push(words); return answers[Math.min(n++, answers.length - 1)]!; } }), asked, opened, kept };
};

describe('what was asked about a thing in 3D', () => {
  it.each([
    ['make me a 3D model of a mug with a handle', { do: 'make', what: 'a mug with a handle' }], ['design a phone stand in 3d', { do: 'make', what: 'a phone stand' }], ['design a hook I can 3D print', { do: 'make' }], ['3D print a gear', { do: 'make', what: 'a gear' }], ['create a printable 3D hook for a 20 mm shelf', { do: 'make', what: 'hook for a 20 mm shelf' }],
    ['open bracket.stl', { do: 'show', name: 'bracket.stl' }], ['show me my house model.glb in 3d', { do: 'show', name: 'house model.glb' }], ['open the 3d viewer', { do: 'open' }],
  ] as const)('%s', (said, wanted) => { expect(askedSolid(said, false)).toMatchObject(wanted); });
  it.each(['make me a sandwich', 'design a logo', 'show me the 3D molecule of caffeine', 'make a note', 'open notes.txt', 'how much does it weigh', 'save it', 'cut it in half', 'make it bigger', 'build me a website', 'open my files'])('leaves %s to others', (said) => { expect(askedSolid(said, false)).toBeNull(); });
  it('hears more while one is open', () => {
    for (const [said, wanted] of [['make it 12 cm tall', { do: 'size', mm: 120, axis: 1 }], ['scale it to 4 inches', { do: 'size', mm: 101.6, axis: null }], ['what would it weigh in steel?', { do: 'weigh', stuff: 'steel' }], ['how heavy is it', { do: 'weigh', stuff: null }], ['show it in brass', { do: 'stuff', stuff: 'brass' }], ['make it out of oak', { do: 'stuff', stuff: 'oak' }], ['show the wireframe', { do: 'style', style: 'wire' }], ['cut it in half', { do: 'cut', on: true }], ['how big is it', { do: 'big' }], ['save it as an stl', { do: 'save', kind: 'stl' }], ['can I print it', { do: 'print' }], ['make the walls thicker', { do: 'change' }], ['add a lid', { do: 'change' }], ['make it rounder', { do: 'change' }]] as const) expect(askedSolid(said, true), said).toMatchObject(wanted);
    for (const said of ['what time is it', 'what is the weather', 'tell me a joke', 'open my files']) expect(askedSolid(said, true), said).toBeNull();
  });
});
describe('a 3D simulation, image or the like of a thing', () => {
  it.each([['give me a 3d simulation of a skull', 'a skull'], ['Victor, show me a realistic 3D simulation of a human skull', 'a human skull'], ['make a 3D image of a dog', 'a dog'], ['I want a 3D picture of a castle', 'a castle'], ['create a three dimensional render of a chess piece', 'a chess piece'], ['3d simulation of a heart', 'a heart']])('%s', (said, what) => expect(askedSolid(said, false)).toMatchObject({ do: 'make', what }));
  it('goes round by itself where it was to be a simulation', () => { expect(askedSolid('give me a 3d simulation of a skull', false)).toMatchObject({ moving: true }); expect(askedSolid('give me a 3d picture of a skull', false)).not.toHaveProperty('moving'); });
  it.each(['give me a 3D simulation of salt in water', 'show me a 3D simulation of sodium and chlorine', 'make a 3D simulation of a benzene molecule', 'simulate salt in water', 'show me a 3D image of the earth', 'run a simulation of the reaction'])('is chemistry, or the globe: %s', (said) => expect(askedSolid(said, false)).toBeNull());
  it('of a substance is for the chemistry', () => { const bus = new EventBus(); const desk = new SolidDesk({ bus, shelf: {} as never, toComputer: (async () => '') as never, think: async () => '', substance: (name) => name === 'water' }); expect(desk.matches('give me a 3d simulation of water')).toBe(false); expect(desk.matches('give me a 3d simulation of a skull')).toBe(true); });
});

describe('making and keeping them', () => {
  it('makes what was designed, and says what it is and what it is not', async () => {
    const { it: one, opened, asked } = desk();
    const said = await one.answer('make me a 3d model of a box');
    expect(said).toMatch(/\*\*Box\*\*.*20 mm wide, 30 mm tall and 40 mm deep.*24 cm\u00b3.*Nothing has tested how strong/);
    expect(opened).toEqual(['solid']);
    expect(asked[0]).toBe('Design this: a box');
  });
  it('asks once more where the answer made no sense, and then says so', async () => { const bad = desk(['sorry']); expect(await bad.it.answer('make me a 3d model of a box')).toMatch(/could not make that/); expect(bad.asked).toHaveLength(2); expect(bad.it.solid).toBeNull(); expect(bad.it.busy).toBeNull(); const good = desk(['sorry', BOX]); expect(await good.it.answer('make me a 3d model of a box')).toMatch(/Box/); });
  it('changes what it made, and not what came from a file', async () => {
    const made = desk([BOX, BOX.replace('[20,30,40]', '[20,30,80]')]);
    made.it.showing = true;
    await made.it.answer('make me a 3d model of a box');
    expect(await made.it.answer('make it deeper')).toMatch(/80 mm deep/);
    expect(made.asked[1]).toContain('"size":[20,30,40]');
    const box = build(readRecipe(BOX) as never, 30);
    const other = desk([BOX], [{ name: 'part.stl', bytes: asStl(box, 1) }]);
    other.it.showing = true;
    expect(await other.it.answer('open part.stl')).toMatch(/\*\*part\*\* is 20 mm wide/);
    expect(await other.it.answer('add a handle')).toMatch(/came from a file/);
    expect(other.asked).toEqual([]);
  });
  it('weighs, resizes and keeps it', async () => {
    const { it: one, kept } = desk();
    one.showing = true;
    await one.answer('make me a 3d model of a box');
    expect(await one.answer('what would it weigh in steel')).toMatch(/\*\*190 g\*\*/);
    expect(await one.answer('make it 60 mm tall')).toMatch(/40 mm wide, 60 mm tall and 80 mm deep/);
    // Twice as large each way is eight times as much.
    expect(one.cc! / 192).toBeCloseTo(1, 1);
    expect(await one.answer('save it')).toMatch(/Kept as Box\.stl, in 3D models/);
    expect(kept).toEqual(['Box.stl']);
    expect(await one.save('stl', 'computer')).toBe('Saved to C:\\Docs\\Box.stl.');
    expect(await one.answer('can I print it')).toMatch(/skin is closed.*fits on most printers.*have not looked for thin walls/);
  });
  it('says when there is no such file', async () => { expect(await desk().it.answer('open nothing.stl')).toMatch(/I found no nothing\.stl/); });
  it('is quiet about a shape that has not a size', () => { const { it: one } = desk(); expect(one.sides).toBeNull(); expect(one.sayBig()).toBe('There is nothing open.'); });
  it('knows its materials by the names people use', () => { expect(stuffNamed('aluminum')?.id).toBe('aluminium'); expect(stuffNamed('wood')?.id).toBe('oak'); expect(stuffNamed('cheese')).toBeNull(); });
});
it('puts a picture with pictures, and only in a folder that was given', () => { const all = ['C:\\Users\\a\\Documents', 'C:\\Users\\a\\Pictures']; expect(folderFor('a.png', all)).toBe(all[1]); expect(folderFor('a.stl', all)).toBe(all[0]); expect(folderFor('a.stl', [])).toBeNull(); void vi; });

describe('a design that is kept', () => {
  it.each(['a skull', 'a human skull', 'a realistic skull', 'skull'])('is there without a model being asked: %s', async (what) => { const { it: one, asked } = desk(); const solid = await one.make(what); expect(solid.name).toBe('Human skull'); expect(asked).toEqual([]); });
  it('is closed, and as large as one is', async () => { const { it: one } = desk(); await one.make('a skull'); expect(one.size!.open).toBe(0); const [wide, tall, deep] = one.sides!; expect(wide).toBeGreaterThan(130); expect(wide).toBeLessThan(165); expect(tall).toBeGreaterThan(190); expect(tall).toBeLessThan(225); expect(deep).toBeGreaterThan(170); expect(deep).toBeLessThan(205); });
  it('but anything more is designed', async () => { const { it: one, asked } = desk(); await one.make('a skull with horns'); expect(asked).toHaveLength(1); });
  it('goes round when a simulation of it was asked for, and says what it is', async () => { const { it: one, asked, opened } = desk(); const said = await one.answer('give me a 3d simulation of a skull'); expect(one.spinning).toBe(true); expect(opened).toEqual(['solid']); expect(asked).toEqual([]); expect(said).toMatch(/design that I keep/); });
});

it('says in plain words why a design did not come', async () => {
  const fail = (why: string) => new SolidDesk({ bus: new EventBus(), shelf: {} as never, toComputer: (async () => '') as never, think: async () => { throw new Error(why); } });
  expect(await fail('No inference provider could answer. mistral-5-flash on mistral: Mistral thought for the whole length of its answer and wrote nothing, twice.').answer('make me a 3D dog')).toMatch(/^Mistral thought about it until it had no room left/);
  expect(await fail('No inference provider could answer. mistral-5-flash on mistral: mistral returned 429: too many').answer('make me a 3D dog')).toBe('I could not design that just now. mistral-5-flash on mistral: mistral returned 429: too many');
});

describe('things that move, and what they are made of', () => {
  it('a heart is kept ready, and beats', async () => { const { it: one, asked } = desk(); const solid = await one.make('a beating heart'); expect(asked).toEqual([]); expect(solid.motions).toHaveLength(1); const at = (seconds: number) => posed(solid, solid.motions[0]!, seconds)[1]![0]!; expect(Math.min(...Array.from({ length: 20 }, (_, i) => at(i * 0.05)))).toBeLessThan(0.93); expect(at(0.7)).toBeCloseTo(1, 1); });
  it('a wheel goes round and the rest stands still, each in the look of what it is', () => {
    const recipe = readRecipe(JSON.stringify({ name: 'Mill', parts: [{ shape: 'box', size: [20, 60, 20], at: [0, 30, 0], made: 'oak' }, { shape: 'box', size: [60, 6, 2], at: [0, 50, 14], made: 'steel', group: 'sails' }], moves: [{ group: 'sails', how: 'spin', axis: 'z', about: [0, 50, 14], seconds: 4 }, { group: 'nothing', how: 'spin' }, { group: 'sails', how: 'dance' }] }));
    if (typeof recipe === 'string') throw new Error(recipe);
    expect(recipe.moves).toHaveLength(1);
    const solid = build(recipe, 40);
    expect(solid.pieces.map((one) => [one.skin.name, one.node, one.skin.metal])).toEqual([['Wood', 0, 0], ['Steel', 1, 1]]);
    const [still, quarter] = [posed(solid, solid.motions[0]!, 0), posed(solid, solid.motions[0]!, 1)];
    expect(Math.abs(quarter[1]![0]!)).toBeLessThan(0.02);
    expect([...still[0]!]).toEqual([...quarter[0]!]);
    expect(through(quarter[1]!, 0, 0, 0)).toEqual([0, 50, 14]);
  });
  it('what is in a crease sees less of the sky than what stands out', () => { const recipe = readRecipe(JSON.stringify({ name: 'L', parts: [{ shape: 'box', size: [100, 10, 100], at: [0, 5, 0] }, { shape: 'box', size: [10, 80, 100], at: [-45, 45, 0] }] })); if (typeof recipe === 'string') throw new Error(recipe); const [piece] = build(recipe, 50).pieces; const mean = (of: (x: number, y: number) => boolean) => { let [sum, n] = [0, 0]; for (let i = 0; i < piece!.open!.length; i += 1) { const [x, y] = [piece!.at[i * 3]!, piece!.at[i * 3 + 1]!]; if (of(x, y)) { sum += piece!.open![i]!; n += 1; } } return sum / n; }; expect(mean((x, y) => x > -39 && x < -33 && Math.abs(y - 10) < 0.5)).toBeLessThan(mean((x, y) => x > 20 && x < 40 && Math.abs(y - 10) < 0.5) - 0.15); });
});
