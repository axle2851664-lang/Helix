import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsentQueue } from '../ui/consent/ConsentQueue.js';
import { readApproval } from './approval.js';
import { Call, aloud, type CallOptions } from './Call.js';
import { forSpeech, withTopOf } from './speech.js';

const question = (over = {}) => ({
  kind: 'action' as const, title: 'Click something', detail: 'Click "Send" in Google Chrome. This may send something to other people.',
  reason: null, note: null, allowLabel: 'Yes', denyLabel: 'No', alwaysLabel: null, danger: false, ...over,
});

/** A telephone line. `hears` is what the person says next; null hangs. */
function line() {
  const said: string[] = [];
  const hears: Array<string | (() => string)> = [];
  const state = { open: false, error: null as string | null, input: null as string | null, output: null as string | null };
  let waiting: ((text: string) => void) | null = null;
  const queue = new ConsentQueue();
  const notices: string[] = [];
  const sent: string[] = [];
  let slow: (() => void) | null = null;
  let turn: (text: string) => Promise<string | null> = async (text) => `reply to ${text}`;

  const voice = {
    inputBlocker: () => state.input, outputBlocker: () => state.output,
    beginSession: () => { state.open = true; },
    endSession: () => { state.open = false; waiting?.(''); waiting = null; },
    get sessionOpen() { return state.open; },
    listen: async () => {
      const next = hears.shift();
      if (next !== undefined) return typeof next === 'string' ? next : next();
      return new Promise<string>((resolve) => { waiting = resolve; });
    },
    speak: async (text: string) => { said.push(text); await Promise.resolve(); },
    sayAndHear: (text: string) => {
      const done = voice.speak(text);
      const heard = done.then(() => (state.open ? voice.listen() : ''));
      heard.catch(() => undefined);
      return { done, heard };
    },
    stopSpeaking: vi.fn(),
    get snapshot() { return { error: state.error }; },
  } as unknown as CallOptions['voice'];

  const call = new Call({
    voice, questions: queue, oneTurn: () => false, notice: (message) => notices.push(message),
    send: async (text, spoken) => {
      sent.push(text);
      const reply = await turn(text);
      if (reply === null || !spoken.wanted()) return;
      await spoken.say(reply);
    },
    later: (work) => { slow = work; return () => { slow = null; }; },
  });
  return { call, said, hears, state, queue, notices, sent, slow: () => slow?.(), work: (next: typeof turn) => { turn = next; }, escape: () => voice.endSession(), finish: (text: string) => { waiting?.(text); waiting = null; } };
}

let l: ReturnType<typeof line>;
beforeEach(() => { l = line(); });
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('a call', () => {
  it('goes back and forth until it is ended, and closes the microphone', async () => {
    l.hears.push('open Chrome', 'what time is it');
    void l.call.toggle();
    await settle();
    expect(l.said).toEqual(['reply to open Chrome', 'reply to what time is it']);
    expect(l.call.live).toBe(true);
    await l.call.toggle();
    await settle();
    expect(l.call.live).toBe(false);
    expect(l.state.open).toBe(false);
  });

  it('ends on goodbye, and after nobody has spoken twice', async () => {
    l.hears.push('goodbye');
    await l.call.toggle();
    expect(l.call.live).toBe(false);
    l.hears.push('', '');
    await l.call.toggle();
    expect(l.notices).toEqual(['I did not hear anything, so I hung up.']);
  });

  it('says why it cannot start, rather than doing nothing', async () => {
    l.state.input = 'No speech provider is configured.';
    await l.call.toggle();
    expect(l.notices).toEqual(['No speech provider is configured.']);
    expect(l.call.live).toBe(false);
  });

  it('does not say a reply into the room after hanging up', async () => {
    let finish: (reply: string) => void = () => {};
    l.work(() => new Promise((resolve) => (finish = resolve)));
    l.hears.push('search for the best laptop');
    void l.call.toggle();
    await settle();
    l.call.end();
    finish('The Example 14.');
    await settle();
    expect(l.sent).toEqual(['search for the best laptop']);
    expect(l.said).toEqual([]);
  });

  it('says one moment when he is slow, and does not talk over it', async () => {
    let finish: (reply: string) => void = () => {};
    l.work(() => new Promise((resolve) => (finish = resolve)));
    l.hears.push('search for the best laptop');
    void l.call.toggle();
    await settle();
    l.slow();
    await settle();
    finish('The Example 14.');
    await settle();
    expect(l.said).toEqual(['One moment.', 'The Example 14.']);
    l.call.end();
  });
});

describe('being asked something on a call', () => {
  const sending = (allowed: boolean[]) => l.work(async () => {
    allowed.push(await l.queue.ask(question()));
    return allowed.at(-1) ? 'Sent.' : 'Cancelled.';
  });

  it('is out loud, and a yes is enough', async () => {
    const allowed: boolean[] = [];
    sending(allowed);
    l.hears.push('click send', 'Yes, please.');
    void l.call.toggle();
    await settle();
    expect(allowed).toEqual([true]);
    expect(l.said).toEqual(['Click "Send" in Google Chrome. This may send something to other people. Shall I?', 'Sent.']);
    l.call.end();
  });

  it('asks once more when it is not sure, and then takes it as no', async () => {
    const allowed: boolean[] = [];
    sending(allowed);
    l.hears.push('click send', 'the blue one', 'hmm');
    void l.call.toggle();
    await settle();
    expect(allowed).toEqual([false]);
    expect(l.said.slice(1)).toEqual(['Yes, or no?', 'Cancelled.']);
    l.call.end();
  });

  it('is a no when they hang up, and left for the side chat when that takes over', async () => {
    const allowed: boolean[] = [];
    sending(allowed);
    l.hears.push('click send');
    void l.call.toggle();
    await settle();
    l.call.end();
    await settle();
    expect(allowed).toEqual([false]);

    l = line();
    sending(allowed);
    l.hears.push('click send');
    void l.call.toggle();
    await settle();
    l.call.end({ keepQuestion: true });
    await settle();
    expect(l.queue.current).not.toBeNull();
    expect(l.call.live).toBe(false);
  });

  it('is not stuck when the microphone is closed from outside', async () => {
    const allowed: boolean[] = [];
    sending(allowed);
    l.hears.push('click send');
    void l.call.toggle();
    await settle();
    l.escape();
    await settle();
    expect(allowed).toEqual([false]);
    expect(l.call.live).toBe(false);
  });

  it('waits until they have finished talking', async () => {
    void l.call.toggle();
    await settle();
    const answer = l.queue.ask(question());
    await settle();
    expect(l.said).toEqual([]);
    l.hears.push('yes');
    l.finish('what time is it');
    await settle();
    expect(await answer).toBe(true);
    expect(l.said).toEqual([expect.stringContaining('Shall I?'), 'reply to what time is it']);
    l.call.end();
  });

  it('is shown when it could not be said, and a yes to it still counts', async () => {
    l.state.output = 'No text-to-speech provider is configured.';
    const allowed: boolean[] = [];
    sending(allowed);
    l.hears.push('click send', 'yes');
    void l.call.toggle();
    await settle();
    expect(l.notices[1]).toContain('Shall I?');
    expect(allowed).toEqual([true]);
    l.call.end();
  });

  it('is no when the microphone fails, and says so', async () => {
    const allowed: boolean[] = [];
    sending(allowed);
    l.hears.push('click send', () => { throw new Error('The microphone was unplugged.'); });
    void l.call.toggle();
    await settle();
    expect(allowed).toEqual([false]);
    expect(l.call.live).toBe(false);
    expect(l.notices).toHaveLength(1);
  });

  it('that was waiting before the call is the first thing he says', async () => {
    const answer = l.queue.ask(question());
    l.hears.push('no');
    void l.call.toggle();
    await settle();
    expect(await answer).toBe(false);
    expect(l.said).toHaveLength(1);
    l.call.end();
  });

  it('does not hold up the next call', async () => {
    const allowed: boolean[] = [];
    sending(allowed);
    l.hears.push('click send');
    void l.call.toggle();
    await settle();
    void l.call.toggle();
    l.hears.push('click send again', 'yes');
    void l.call.toggle();
    await settle();
    expect(allowed).toEqual([false, true]);
    expect(l.call.live).toBe(true);
    l.call.end();
  });

  it('can be answered on the screen instead', async () => {
    const allowed: boolean[] = [];
    sending(allowed);
    l.hears.push('click send', () => { l.queue.answer(l.queue.current?.id ?? -1, true); return 'no'; });
    void l.call.toggle();
    await settle();
    expect(allowed).toEqual([true]);
    l.call.end();
  });
});

describe('what counts as a yes', () => {
  it.each(['yes', 'Yes.', 'yeah do it', 'sure, go ahead', 'okay', 'yes please send it', 'Go ahead, Victor'])('%s', (said) =>
    expect(readApproval(said)).toEqual({ allowed: true, always: false }));
  it.each(['no', "no don't", 'yes no wait', 'cancel that', 'yeah actually never mind', "don't send it", 'stop'])('%s is a no', (said) =>
    expect(readApproval(said)).toEqual({ allowed: false, always: false }));
  it.each(['', 'the blue one', 'yesterday', 'yes and tell her I am running late', 'what does it say', 'open chrome'])('%j is neither', (said) =>
    expect(readApproval(said)).toBeNull());
  it('is for good only where that was offered', () => {
    expect(readApproval('yes and stop asking', true)).toEqual({ allowed: true, always: true });
    expect(readApproval("yes, don't ask me again", true)).toEqual({ allowed: true, always: true });
    expect(readApproval('yes and stop asking', false)).toEqual({ allowed: false, always: false });
    expect(readApproval('no, stop', true)).toEqual({ allowed: false, always: false });
  });
});

describe('how things sound', () => {
  it('puts a question the way a person would', () => {
    expect(aloud({ id: 1, ...question({ kind: 'permission', title: 'Use your camera' }) } as never)).toBe('I need your permission to use your camera. Shall I?');
    expect(aloud({ id: 1, ...question({ detail: 'Send the words in "Setup" (Google Chrome) to Mistral 5 Flash, so he can answer. Only words, no picture.', alwaysLabel: 'x' }) } as never))
      .toBe('Send the words in "Setup" (Google Chrome) to Mistral 5 Flash, so he can answer. You can say yes, or yes and stop asking. Shall I?');
  });

  it('leaves out what is only for reading', () => {
    expect(forSpeech('**The Example 14** is best [1][2]. See [the review](https://a.example/x) or https://www.site.com/long/path?q=1.')).toBe('The Example 14 is best. See the review or site.com');
    expect(forSpeech('Three match:\n- a.pdf\n- b.pdf\n')).toBe('Three match: a.pdf. b.pdf.');
    expect(forSpeech('Here:\n```js\nlet a = 1;\n```\nDone.')).toBe('Here: The code is on the screen. Done.');
    expect(forSpeech('It is 8:17 PM.')).toBe('It is 8:17 PM.');
    expect(forSpeech('snake_case and 2 * 3')).toContain('2 * 3');
  });

  it('stops at the end of a sentence when there is too much', () => {
    const long = forSpeech('This is a sentence about something. '.repeat(40));
    expect(long.length).toBeLessThan(640);
    expect(long).toMatch(/something\. The rest is written down\.$/);
  });

  it('says what is on the screen when that is all the reply was', () => {
    const card = { kind: 'result', title: 'T', caveat: '', sections: [{ heading: 'H', items: ['Finish the report.', 'Call the bank', 'Buy milk', 'Fourth'].map((label) => ({ label })) }] } as never;
    expect(withTopOf('Four tasks for today. The list is on screen', card)).toBe('Four tasks for today. The list is on screen. First: Finish the report. Call the bank. Buy milk.');
    expect(withTopOf('The Example 14 is best.', card)).toBe('The Example 14 is best.');
    expect(withTopOf('It is on screen', undefined)).toBe('It is on screen');
  });
});
