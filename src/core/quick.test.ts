import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '../ai/types.js';
import { EventBus } from './EventBus.js';
import { conversation } from './talkHarness.js';

/** With somebody looking: everything that was shown while it was being written, and how often it ended. */
function watched() { const bus = new EventBus(); const shown: string[] = []; let ended = 0; bus.on('AI_STREAM_CHUNK', ({ text }) => shown.push(text)); bus.on('AI_STREAM_END', () => { ended += 1; }); return { bus, shown, ended: () => ended }; }
const last = (messages: readonly ChatMessage[]) => messages.at(-1)!;

describe('answering without being waited for', () => {
  it('a question that only the web can answer is looked up at once, and the model is asked one time', async () => {
    const w = watched();
    const t = await conversation(() => ({ text: 'The home side won it two to one [1].' }), { bus: w.bus });
    const said = await t.say('who won the match last night');
    expect(t.searched).toHaveLength(1);
    expect(t.searched[0]).toMatch(/^who won the match last night \d+ \w+ 20\d\d$/);
    expect(t.asked).toHaveLength(1);
    expect(t.hows[0]).toEqual({ effort: 'none', tools: [] });
    expect(said.text).toContain('two to one');
    expect(said.card).toBeDefined();
    expect(w.shown.join('')).toBe('The home side won it two to one [1].');
    expect(w.ended()).toBe(1);
  });
  it('one about them is not, and goes to the model with everything it may need', async () => { const t = await conversation(() => ({ text: 'You have not told me.' })); await t.say('what did I do last night'); expect(t.searched).toEqual([]); expect(t.hows[0]!.tools).toContain('web__search'); });
  it('small talk is not thought about, and more is where more is wanted', async () => {
    const t = await conversation(() => ({ text: 'Right.' }));
    await t.say('hello there'); await t.say('why do cats purr'); await t.say('compare cats and dogs as company'); await t.say('think hard about why cats purr');
    expect(t.hows.map((one) => one.effort)).toEqual(['none', 'low', 'medium', 'high']);
    await t.say('why do dogs bark', true);
    expect(t.hows.at(-1)!.effort).toBe('none');
  });
  it('what is the same for every message comes first, and what changes each minute just before the question', async () => {
    const t = await conversation(() => ({ text: 'Right.' }));
    await t.say('why do cats purr'); await t.say('why do dogs bark');
    const [a, b] = [t.asked[0]!, t.asked[1]!];
    expect(b[0]).toEqual(a[0]);
    // All that went with the first, but for the last three, is the beginning of the second.
    expect(b.slice(0, a.length - 3)).toEqual(a.slice(0, -3));
    expect(b.map((one) => one.content).slice(a.length - 3, -3)).toEqual(['why do cats purr', expect.stringContaining('Right.')]);
  });
});
describe('everything he can do, without reading it all out each time', () => {
  it('has what is needed every day, and the rest when it is called for', async () => {
    const t = await conversation(() => ({ text: 'Right.' }));
    await t.say('why do cats purr');
    expect(t.hows[0]!.tools).toEqual(expect.arrayContaining(['web__search', 'web__read', 'tools__more']));
    expect(t.hows[0]!.tools.some((one) => one.startsWith('desktop__'))).toBe(false);
    await t.say('press the blue button for the thing that I was telling you about yesterday evening');
    expect(t.hows.at(-1)!.tools.some((one) => one.startsWith('desktop__'))).toBe(true);
  });
  it('the model can open a drawer itself, and goes on with what is in it', async () => {
    const t = await conversation((messages, tools) => {
      const names = (tools as Array<{ function: { name: string } }>).map((one) => one.function.name);
      if (!names.includes('desktop__windows')) return { toolCalls: [{ name: 'tools__more', arguments: { drawer: 'computer' } }] };
      return last(messages).content.startsWith('Open. You have these as well now') ? { toolCalls: [{ name: 'desktop__windows', arguments: {} }] } : { text: 'There they are.' };
    });
    expect((await t.say('tell me something about the things I have got in front of me')).text).toContain('There they are');
    expect(t.hows[0]!.tools).not.toContain('desktop__windows');
    expect(t.hows.at(-1)!.tools).toContain('desktop__windows');
    // It stays open in this conversation.
    const before = t.hows.length;
    await t.say('why do cats purr');
    expect(t.hows[before]!.tools).toContain('desktop__windows');
  });
  it('a drawer that there is not is said to be none, and which there are', async () => { let told = ''; const t = await conversation((messages) => { if (last(messages).role !== 'tool') return { toolCalls: [{ name: 'tools__more', arguments: { drawer: 'garage' } }] }; told = last(messages).content; return { text: 'All right.' }; }); await t.say('why do cats purr'); expect(told).toMatch(/no such drawer.*computer/i); });
  it('"I cannot" is not said before he has looked, and is never shown', async () => {
    const w = watched();
    const t = await conversation((_, tools) => ((tools as Array<{ function: { name: string } }>).some((one) => one.function.name.startsWith('desktop__')) ? { text: 'It is done.' } : { text: 'Sorry, I don\u2019t have a tool to do that from here, so you would have to do it yourself.' }), { bus: w.bus });
    expect((await t.say('get rid of that little grey thing for good')).text).toContain('It is done');
    expect(t.asked).toHaveLength(2);
    expect(w.shown.join('')).toBe('It is done.');
  });
  it('what only begins like it is shown, all of it', async () => { const w = watched(); const words = 'Sorry to hear that. It usually passes within a day or two, and rest is the best thing for it.'; const t = await conversation(() => ({ text: words }), { bus: w.bus }); await t.say('why does a cold make you feel so rotten'); expect(t.asked).toHaveLength(1); expect(w.shown.join('')).toBe(words); });
});
describe('how long it took', () => {
  it('is told when asked, of the answer before, and asking does not change it', async () => {
    const t = await conversation(() => ({ text: 'The home side won it.' }));
    await t.say('who won the match last night');
    const said = (await t.say('how long did that take')).text;
    expect(said).toMatch(/Looking it up took .+ of that\. Mistral 5 Flash was asked once/);
    expect((await t.say('how fast was that')).text).toContain('Looking it up took');
    expect(t.asked).toHaveLength(1);
  });
  it('the first thing that is asked goes on to the model, since there was nothing before it', async () => { const t = await conversation(() => ({ text: 'Which one?' })); await t.say('how long did that take'); expect(t.asked).toHaveLength(1); });
});
describe('nothing that is only good to know holds him up', () => {
  it('a voice that takes its time to say its name is not waited for', async () => {
    const t = await conversation(() => ({ text: 'Good morning.' }), { running: { keys: async () => [], voice: () => new Promise(() => undefined) } as never });
    const began = Date.now();
    expect((await t.say('hello there')).text).toContain('Good morning');
    expect(Date.now() - began).toBeLessThan(900);
  });
});
