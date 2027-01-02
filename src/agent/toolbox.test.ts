import { describe, expect, it } from 'vitest';
import type { ActionDefinition } from '../actions/action.js';
import { DRAWERS, mayBeCannot, saysHeCannot, Toolbox } from './toolbox.js';

const action = (id: string): ActionDefinition => ({ id, label: id, group: 'workspace', permission: 'NONE', confirmation: 'none', reversible: true, appliesTo: [], summary: `Does ${id}.`, parameters: {}, describe: () => id, run: async () => ({ message: 'done' }) } as unknown as ActionDefinition);
const ALL = ['web.search', 'web.read', 'notepad.write', 'chemistry.mix', 'chemistry.simulate', 'mail.search', 'desktop.click', 'chrome.do', 'spatial.work', 'earth.work', 'solid.work', 'settings.change', 'library.files', 'brand.new'].map(action);
const names = (box: Toolbox) => box.tools.map((tool) => tool.function.name);

describe('what goes along with a question', () => {
  it('the everyday ones, what is in no drawer, and the way to the rest', () => { const box = new Toolbox(ALL); expect(names(box)).toEqual(['web__search', 'web__read', 'notepad__write', 'brand__new', 'tools__more']); const more = box.tools.at(-1)!; expect(more.function.description).toContain('"molecular"'); expect((more.function.parameters.properties['drawer'] as { enum: string[] }).enum).toEqual(['computer', 'molecular', 'spatial', 'mail', 'pictures', 'earth', 'library', 'victor']); });
  it('a drawer that is opened stands after them, and they do not move', () => { const box = new Toolbox(ALL); const before = names(box).slice(0, 4); expect(box.open('molecular')).toEqual(['chemistry__mix', 'chemistry__simulate']); expect(names(box).slice(0, 4)).toEqual(before); expect(names(box)).toEqual([...before, 'chemistry__mix', 'chemistry__simulate', 'tools__more']); box.open('mail'); expect(names(box).slice(0, 7)).toEqual([...before, 'chemistry__mix', 'chemistry__simulate', 'mail__search']); });
  it('with all of them open there is nothing more to ask for', () => { const box = new Toolbox(ALL); box.openAll(); expect(names(box)).toHaveLength(ALL.length); expect(names(box)).not.toContain('tools__more'); expect(box.shut).toEqual([]); });
  it('there is no drawer of that name', () => { const box = new Toolbox(ALL); expect(box.open('garage')).toEqual([]); expect(box.opened).toEqual([]); });
  it('one that has nothing in it here is not spoken of', () => { const box = new Toolbox([action('web.search'), action('mail.search')]); expect(box.shut.map((one) => one.name)).toEqual(['mail']); });
  it.each([
    ['hello there', []], ['what is the capital of Peru', ['earth']], ['click the blue button', ['computer', 'victor']], ['what happens when salt is put in water', ['molecular', 'spatial']], ['make the ball bigger', ['spatial']],
    ['do I have any unread emails', ['mail']], ['draw me a lighthouse', ['pictures']], ['how far is Leeds', ['earth']], ['put it in my project folder', ['library', 'spatial']], ['turn your voice off', ['victor', 'spatial']],
  ] as const)('%s', (said, drawers) => { const wanted = Toolbox.wanted(said); for (const one of drawers) expect(wanted, one).toContain(one); if (drawers.length === 0) expect(wanted).toEqual([]); });
  it('what is on the screen opens its own', () => { expect(Toolbox.wanted('do it again', { chemistry: true, stage: true })).toEqual(expect.arrayContaining(['molecular', 'spatial'])); });
  it('knows which one a thing he did came out of', () => { expect(Toolbox.of('chemistry.mix')).toBe('molecular'); expect(Toolbox.of('web.search')).toBeNull(); });
  it('no two hold the same', () => { const all = DRAWERS.flatMap((one) => one.groups); expect(new Set(all).size).toBe(all.length); });
});
describe('he says that he cannot', () => {
  it.each(['I can\u2019t open applications from here.', 'Sorry, I don\'t have access to your mail.', 'I am unable to do that.', 'I do not have a tool for this.', 'There is no way for me to see it.'])('%s', (said) => { expect(saysHeCannot(said)).toBe(true); expect(mayBeCannot(said)).toBe(true); });
  it.each(['You can\u2019t mix those safely.', 'It is four.', 'The shop cannot deliver before Friday.', 'Done. It is open.'])('is not meant by %s', (said) => expect(saysHeCannot(said)).toBe(false));
});
