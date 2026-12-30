import { describe, expect, it } from 'vitest';
import { EventBus } from '../core/EventBus.js';
import { conversation } from '../core/talkHarness.js';
import { another, ChemistryDesk, explaining, levelSet } from './ask.js';
import { findElement } from './elements.js';
import { effectiveCharge, explain, explainReaction, ionicShare, newestFirst, rotational, sayExplained, unbroken } from './explain.js';
import { Lab, type Subject } from './Lab.js';
import { levelIn, LEVELS, type Level } from './levels.js';
import { MORE, SAMPLES } from './samples.js';

const off = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
const lab = () => new Lab(off);
const text = (subject: Subject, level: Level) => sayExplained(subject.title, explain(subject, level), false);
const heads = (subject: Subject, level: Level) => explain(subject, level).map((one) => one.head);

describe('the level that was asked for', () => {
  it.each<[string, Level | null, string]>([
    ['explain water simply', 'simple', 'explain water'], ['explain caffeine like I\u2019m five', 'simple', 'explain caffeine'], ['explain benzene in simple terms', 'simple', 'explain benzene'], ['explain water in detail', 'educational', 'explain water'],
    ['explain ethanol in depth', 'advanced', 'explain ethanol'], ['Explain this molecule in extreme detail', 'technical', 'Explain this molecule'], ['explain salt at level 4', 'technical', 'explain salt'], ['explain water to a beginner', 'simple', 'explain water'], ['explain water', null, 'explain water'],
  ])('%s', (said, level, rest) => expect(levelIn(said)).toEqual({ level, rest }));
  it('is everything when everything is asked for', () => {
    expect(explaining('Explain everything about this molecule')).toEqual({ name: null, level: 'technical', plainly: true });
    expect(explaining('tell me everything about caffeine')).toEqual({ name: 'caffeine', level: 'technical', plainly: false });
    expect(explaining('explain why water is polar')).toBeNull();
  });
  it.each<[string, Level | null]>([['simpler', 'simple'], ['make it simpler', 'simple'], ['I don\u2019t get it', 'simple'], ['go deeper', 'advanced'], ['more technical please', null], ['explain it technically', 'technical'], ['more detail', 'advanced'], ['what is the weather', null], ['open my files', null]])('%s, after one', (said, to) => expect(another(said, 'educational')).toBe(to));
  it('can be set for good, and only when it is chemistry', () => {
    expect(levelSet('always explain chemistry simply')).toBe('simple');
    expect(levelSet('set chemistry to technical')).toBe('technical');
    expect(levelSet('set the volume to level 2')).toBeNull();
    expect(levelSet('explain chemistry simply')).toBeNull();
  });
});

describe('what each level says', () => {
  it('is more at every step, and always what it is for and how to be safe', async () => {
    for (const name of ['water', 'caffeine', 'sodium', 'salt']) {
      const subject = await lab().look(name);
      const long = LEVELS.slice(1).map((level) => text(subject, level).length);
      expect(long[1]!).toBeGreaterThan(long[0]! * 1.15);
      expect(long[2]!).toBeGreaterThan(long[1]! * 1.15);
      for (const level of LEVELS) { expect(heads(subject, level)).toContain('Used for'); expect(heads(subject, level)).toContain('Safety'); expect(new Set(heads(subject, level)).size).toBe(heads(subject, level).length); }
    }
  });
  it('keeps the words of a chemist out of the simple one, for everything kept here', async () => {
    const jargon = /electronegativ|covalent|VSEPR|hybridi|dipole|polar\b|orbital|valence|\u0394|[A-Z][a-z]?\d|sp\d|kJ|g\/mol|ionisation|C\d?v|\d[spd]\d|lattice|dispersion/;
    for (const { name } of [...SAMPLES, ...MORE]) { const subject = lab().here(name); if (subject !== null) expect(text(subject, 'simple'), name).not.toMatch(jargon); }
    for (const name of ['hydrogen', 'carbon', 'oxygen', 'sodium', 'iron', 'gold', 'helium', 'chlorine', 'salt', 'uranium']) expect(text(await lab().look(name), 'simple'), name).not.toMatch(jargon);
  });
  it('brings the terms, then the reasoning, then the maths and the references', async () => {
    const water = await lab().look('water');
    expect(text(water, 'educational')).toMatch(/polar covalent[\s\S]*hydrogen bond/);
    expect(text(water, 'educational')).not.toContain('\u0394\u03c7');
    expect(text(water, 'advanced')).toMatch(/\u0394\u03c7 = 1\.24[\s\S]*sp3/);
    expect(heads(water, 'advanced')).not.toContain('References');
    expect(heads(water, 'technical').slice(-2)).toEqual(['What is assumed', 'References']);
    expect(text(water, 'technical')).toContain('pubchem.ncbi.nlm.nih.gov/compound/962');
  });
  it('puts what a level adds where it is seen, on the screen', async () => {
    const water = await lab().look('water');
    const top = (level: Level) => newestFirst(explain(water, level), level).map((one) => one.head);
    expect(top('educational')[1]).toBe('Used for');
    expect(top('advanced').slice(0, 2)).toEqual(['What it is', 'Bond by bond']);
    expect(top('technical').slice(0, 2)).toEqual(['What it is', 'The numbers behind it']);
    expect(top('technical').at(-1)).toBe('References');
    expect([...top('technical')].sort()).toEqual([...heads(water, 'technical')].sort());
  });
  it('keeps a bond on one line, and leaves the rest alone', () => {
    expect(unbroken('C\u2013N and C=O')).toBe('C\u2060\u2013\u2060N and C\u2060=\u2060O');
    expect(unbroken('B = h, 1 \u2212 x')).toBe('B = h, 1 \u2212 x');
  });
  it('has the numbers right', async () => {
    const water = await lab().look('water');
    // Measured by microwaves: 835.8, 435.4 and 278.1 GHz.
    rotational(water.molecule!)!.forEach((one, i) => expect(Math.abs(one / [835.8, 435.4, 278.1][i]! - 1)).toBeLessThan(0.07));
    // A straight molecule turns about two axes and not three. Carbon monoxide at its
    // measured length, since the one PubChem has is 0.07 too short: 57.9 GHz.
    const kept = (await lab().look('carbon monoxide')).molecule!;
    const co = rotational({ ...kept, atoms: kept.atoms.map((atom, i) => ({ ...atom, x: i * 1.1283, y: 0, z: 0 })) })!;
    expect(co).toHaveLength(2);
    expect(co[0]!).toBeCloseTo(57.9, 0);
    expect(ionicShare(1.7)).toBeCloseTo(0.51, 2);
    // As the textbooks give them, by Slater's rules.
    for (const [name, felt] of [['sodium', 2.2], ['oxygen', 4.55], ['carbon', 3.25], ['helium', 1.7], ['iron', 3.75]] as const) expect(effectiveCharge(findElement(name)!).felt).toBeCloseTo(felt, 2);
    expect(text(await lab().look('caffeine'), 'technical')).toContain('= 6.');
  });
  it('does not call a piece of a chain the whole of it', async () => {
    const gum = await lab().look('xanthan gum');
    for (const level of LEVELS) { expect(text(gum, level)).not.toMatch(/gum is a (?:molecule|charged)/); expect(text(gum, level)).toContain('repeating unit'); }
  }, 20_000);
  it('goes no deeper than is right into something made to do harm', () => {
    const it = { ...lab().here('water')!, title: 'Something', concern: 'a nerve agent' };
    const said = text(it, 'technical');
    expect(said).toContain('how people are kept safe');
    expect(said).not.toMatch(/Bond by bond|Why it reacts|numbers behind/);
    expect(said.length).toBe(text(it, 'educational').length);
  });
  it('does the same for a reaction', async () => {
    const it = await lab().react('sodium + water', false);
    const say = (level: Level) => sayExplained('It', explainReaction(it, level), false);
    expect(say('simple')).toMatch(/turn into sodium hydroxide and hydrogen[\s\S]*violent/);
    expect(say('simple')).not.toMatch(/Na\(s\)|kJ/);
    expect(say('educational')).toMatch(/2 Na\(s\)[\s\S]*368\.6 kJ/);
    expect(say('advanced')).toContain('oxidised');
    expect(say('technical')).toContain('\u0394H\u00b0');
  });
  it('is heard without headings, symbols or a lecture', async () => {
    const said = sayExplained('Water', explain(await lab().look('water'), 'technical'), true);
    expect(said).not.toMatch(/\*|\u0394|\u00c5|\u2080|http/);
    expect(said.length).toBeLessThan(700);
    expect(said).toContain('The rest is on the screen.');
  });
});

describe('asked in conversation', () => {
  async function talk(think?: Parameters<typeof conversation>[0]) {
    const bus = new EventBus();
    const screens: string[] = [];
    bus.on('WORKSPACE_REQUESTED', ({ workspace }) => screens.push(workspace));
    const mine = lab();
    return { ...(await conversation(think ?? (() => ({ text: 'From the model.' })), { chemistry: new ChemistryDesk(mine, bus) })), lab: mine, screens };
  }
  it('explains at the depth asked for, and simpler or deeper when told', async () => {
    const t = await talk();
    expect((await t.say('explain caffeine in simple terms')).text).toContain('which means a group of atoms');
    expect(t.screens).toEqual(['molecular']);
    expect((await t.say('go deeper')).text).toContain('polar covalent');
    expect((await t.say('explain it technically')).text).toContain('References');
    expect((await t.say('simpler')).text).toContain('Bond by bond');
    expect(t.asked).toHaveLength(0);
    // What was for that one is not for the next.
    expect((await t.say('explain ethanol')).text).toContain('polar covalent');
    expect(t.lab.level).toBe('educational');
  });
  it('explains everything about what is open, and never with a definition', async () => {
    const t = await talk();
    await t.lab.open('caffeine');
    const { text: said } = await t.say('Explain everything about this molecule');
    expect(said.length).toBeGreaterThan(2_500);
    expect(said).toContain('References');
  });
  it('remembers when told to', async () => {
    const t = await talk();
    expect((await t.say('always explain chemistry simply')).text).toContain('simple level');
    expect((await t.say('explain benzene')).text).toContain('which means a group of atoms');
    expect(t.lab.level).toBe('simple');
  });
  it('does not think that everything is about the molecule', async () => {
    const t = await talk();
    await t.say('explain water simply');
    await t.say('what should I cook tonight');
    expect((await t.say('simpler')).text).toContain('From the model');
    for (const one of ['explain recursion simply', 'tell me about mercury', 'explain my homework', 'tell me about gold', 'explain this', 'describe the picture in detail', 'tell me about yourself', 'explain how a car works in detail']) expect((await t.say(one)).text, one).toContain('From the model');
  });
  it('tells the model how deep to go, and gives it the facts, for a question of why', async () => {
    const sent: string[] = [];
    const t = await talk((messages) => { sent.push(JSON.stringify(messages)); return { text: 'Because it is bent.' }; });
    await t.say('explain why water is polar, like I am five');
    expect(sent.at(-1)).toContain('SIMPLE. Everyday words');
    expect(sent.at(-1)).toContain('Point group C2v');
    // It was a question, and not a wish to see.
    expect(t.screens).toEqual([]);
    await t.say('what is the difference between an atom and an ion');
    expect(sent.at(-1)).toContain('EDUCATIONAL');
    await t.say('what should I wear today');
    expect(sent.at(-1)).not.toContain('HOW DEEP TO EXPLAIN');
  });
});
