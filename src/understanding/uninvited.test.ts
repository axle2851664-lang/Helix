import { describe, expect, it } from 'vitest';
import { conversation } from '../core/talkHarness.js';
import { ConversationState } from './state.js';
import { wantsNoSources } from '../core/VictorOrchestrator.js';
import { understand } from './understand.js';

/** As it was typed, and answered with a clock. */
const SILK = "FIND A THING TO DO SO! I NEED IT TO BE LIKE ACTUAL SPIDER SILK. DON'T GIVE ME SOURCES. I NEED AN ANSWER. AFTER YOU FIND THE MOST RELIABLE BUT ALSO CHEAP ONE. MAKE A NEW SIMULATION KEEPING EVERYTHING THAT NEEDS TO BE KEPT. JUST FIND THE BEST CHEMICALS THAT ARE CHEAP BUT ACHEIVE WHAT I NEED. UNDERSTOON?";
const NOT_FOR_IT = [
  SILK,
  'This takes too much time, find me a faster way', 'I need more time to think about it', 'give me something that saves time', 'every time I ask you it breaks',
  'show me how spider silk is made over time', 'make it stronger this time', 'tell me about a time when you failed', 'find the chemicals and give me the answer this time',
  'last time you gave me the wrong thing', 'I do not have time for this', 'give me the best one at a time', 'can you show me real time prices', 'what time does the shop close',
  'what time is the game on Sunday', 'at the same time make it cheap', 'give me a clock speed comparison', 'I told you three times', 'what is the time complexity of quicksort',
  'show me the time in Tokyo', 'it is time to go', 'show me what we did last time', 'how many times did I ask', 'that took a long time', 'give me a time machine story',
  'the performance of spider silk is amazing, show me why', 'how does the load on a bridge work', 'show me a movie to watch', 'I want to watch the game tonight', 'check the usage of the word whom',
  'find resources about polymers', 'go back to the part about silk', 'return to the first idea', "that's enough salt in the water", 'find me the strongest fibre that is cheap',
];
const PANELS = ['time', 'weather', 'system'];
const shown = (ui: unknown): string | null => { const it_ = ui as { overlay?: string | null; panel?: { name: string } } | undefined; return it_?.overlay ?? it_?.panel?.name ?? null; };

describe('nothing is put up that was not asked for', () => {
  const both = NOT_FOR_IT.flatMap((one) => (one === one.toUpperCase() ? [one, one.toLowerCase()] : [one, one.toUpperCase()]));
  it.each(both)('%s', async (text) => {
    const fresh = await conversation(() => ({ text: 'From the model.' }));
    const said = await fresh.say(text);
    expect(PANELS).not.toContain(shown(said.ui));
    expect(said.text).not.toMatch(/show the time|set a timer|refers to/);
    // And with the clock up already, which is when it was worst.
    const after = await conversation(() => ({ text: 'From the model.' }));
    expect(shown((await after.say('what time is it')).ui)).toBe('time');
    const then = await after.say(text);
    expect(PANELS).not.toContain(shown(then.ui));
    expect(then.text).not.toMatch(/System clock|Closed/);
  });
  it('is the model that answers the one about silk, and not a search of whatever is open', async () => {
    for (const before of ['what time is it', 'open my notes', 'set a timer for 5 minutes', 'show me the performance of this machine']) {
      const t = await conversation(() => ({ text: 'From the model.' }));
      await t.say(before);
      expect((await t.say(SILK)).text, before).toContain('From the model');
    }
  });
});

describe('no sources, when they say so', () => {
  it('knows it when it is said', () => {
    for (const one of [SILK, "don't give me sources", 'no sources please', 'find it without any links', 'do not show me the references', 'stop giving me links', 'DONT GIVE ME SOURCES']) expect(wantsNoSources(one), one).toBe(true);
    for (const one of ['give me sources', 'what are your sources', 'no idea what sources of heat there are', 'why don\'t you like links', 'find renewable sources of energy']) expect(wantsNoSources(one), one).toBe(false);
  });
  it('leaves the list and the numbers off, and keeps them otherwise', async () => {
    let call = 0;
    const think = () => { call += 1; return call % 2 === 1 ? { toolCalls: [{ name: 'web_search', arguments: { query: 'spider silk substitute' } }] } : { text: 'Nylon 6,6 is the closest cheap one [1][2].' }; };
    const t = await conversation(think as never);
    const said = await t.say(SILK);
    expect(said.text).toMatch(/^Nylon 6,6 is the closest cheap one/);
    expect(said.text).not.toMatch(/\[\d/);
    expect(said.card).toBeUndefined();
    const other = await t.say('look into which cheap fibre comes closest to the strength of it');
    if (/Nylon/.test(other.text)) expect(other.card ?? null).not.toBeNull();
  });
});

describe('what is asked for still comes', () => {
  it.each([
    'what time is it', 'What time is it?', 'WHAT TIME IS IT', 'whats the time', "what's the time", 'what is the current time', 'tell me the time', 'can you tell me the time please', 'show me the time', 'show the clock', 'open the clock',
    'time', 'the time please', 'clock', 'do you have the time', 'what time is it right now', 'Victor, what time is it?', 'do you know what time it is', 'give me the exact time', 'bring up the clock', 'pull the clock up', 'hey victor time please',
  ])('%s', async (text) => { const t = await conversation(() => ({ text: 'From the model.' })); expect(shown((await t.say(text)).ui)).toBe('time'); });
  it.each(["that's enough", 'close that', 'close it', 'go back', 'CLOSE IT', 'hide the clock', 'close the clock', 'take the clock down'])('%s puts it away', async (text) => {
    const t = await conversation(() => ({ text: 'From the model.' }));
    await t.say('what time is it');
    expect((await t.say(text)).ui).toEqual({ overlay: null });
  });
  it('is the machine that is meant, when nothing else is', () => {
    const of = (text: string) => understand(text, new ConversationState()).steps[0]?.match?.capability.id ?? null;
    for (const one of ['show me the performance', 'system performance', 'how hard is this machine working', 'show cpu usage', 'open the performance panel']) expect(of(one), one).toBe('performance');
    for (const one of ['start the stopwatch', 'start the watch', 'time me while I run', 'stop the stopwatch']) expect(of(one), one).toBe('stopwatch');
    for (const one of ['set a timer for 5 minutes', 'SET A TIMER FOR 5 MINUTES', 'remind me in ten minutes']) expect(of(one), one).toBe('timer');
  });
  it('does not go on about something for ever', () => { const state = new ConversationState(); state.advance(); state.setTopic('notepad'); expect(state.topic).toBe('notepad'); for (let i = 0; i < 7; i += 1) state.advance(); expect(state.topic).toBeNull(); });
  it('still writes a long thing down, when that is what it is', async () => {
    const t = await conversation(() => ({ text: 'From the model.' }));
    await t.say('create a note called Silk');
    await t.say('add that I need to call the supplier about the nylon and the kevlar and ask whether they can send ten metres of each by the end of next week at the latest');
    expect(JSON.stringify(await t.notepad.list())).toContain('kevlar');
  });
});
