import { describe, expect, it } from 'vitest';
import { judge, judgeAnswer, wantsMore } from './interruption.js';
import { OverlapDetector, TurnTimer, type TalkOver } from './overlap.js';

const TICK = 50;
/** His voice: syllables, between silence and loud. */
const his = (at: number) => Math.max(0, 0.45 + 0.4 * Math.sin(at / 60) + 0.15 * Math.sin(at / 23));

/** Runs them against each other. Returns when he was cut off, or null. */
function talk(detector: OverlapDetector, ms: number, leak: number, person: (at: number) => number, own = his): number | null {
  detector.begin();
  for (let at = 0; at < ms; at += TICK) {
    // His voice is late to the microphone, and uneven.
    const echo = at < 80 ? 0 : own(at - 80) * leak * (0.8 + 0.4 * Math.abs(Math.sin(at / 170)));
    if (detector.push(Math.hypot(echo, person(at), 0.003), own(at), at) === 'talking') return at;
  }
  return null;
}
const between = (from: number, to: number, level: number) => (at: number) => (at >= from && at < to ? level * (0.7 + 0.3 * Math.sin(at / 40)) : 0);

describe('him or them', () => {
  it.each([0, 0.005, 0.02, 0.08, 0.25])('does not stop at his own voice, at a leak of %d', (leak) => {
    const detector = new OverlapDetector();
    for (let reply = 0; reply < 5; reply += 1) expect(talk(detector, 20_000, leak, () => 0)).toBeNull();
  });

  it.each([0, 0.005, 0.02])('stops within a third of a second of somebody, at a leak of %d', (leak) => {
    const at = talk(new OverlapDetector(), 9000, leak, between(3000, 5000, 0.12));
    expect(at).not.toBeNull();
    expect(at! - 3000).toBeLessThanOrEqual(350);
  });

  it('needs them to speak up when most of him is getting through', () => {
    expect(talk(new OverlapDetector(), 9000, 0.05, between(3000, 5000, 0.12))).toBeNull();
    expect(talk(new OverlapDetector(), 9000, 0.05, between(3000, 5000, 0.25))).toBeLessThanOrEqual(3400);
  });

  it('hears them before he has made a sound', () => {
    expect(talk(new OverlapDetector(), 3000, 0, between(500, 1500, 0.08), () => 0)).toBeLessThanOrEqual(850);
  });

  it.each([['a key', 50], ['a knock', 100], ['a door', 150]])('is not stopped by %s', (_what, long) => {
    expect(talk(new OverlapDetector(), 6000, 0.01, between(3000, 3000 + long, 0.3))).toBeNull();
  });

  /** One syllable: a sound, a dip, and a sound. */
  const word = (from: number, loud = 0.16, long = 400) => (at: number) => {
    const t = (at - from) / long;
    return t < 0 || t >= 1 ? 0 : loud * (t < 0.35 ? 1 : t < 0.55 ? 0.1 : 0.9);
  };

  it.each([0, 0.005, 0.02])('stops for a single short word, wherever it falls, at a leak of %d', (leak) => {
    for (let from = 2000; from < 2500; from += 35) expect(talk(new OverlapDetector(), 5000, leak, word(from)), `at ${from}`).not.toBeNull();
  });

  it('still hears a word just after a knock', () => {
    for (let from = 3000; from < 3400; from += 35) {
      expect(talk(new OverlapDetector(), 5000, 0.01, (at) => between(2000, 2100, 0.3)(at) + word(from)(at)), `at ${from}`).toBeGreaterThan(3000);
    }
  });

  it('is harder to fool the second time', () => {
    const detector = new OverlapDetector();
    talk(detector, 2000, 0.01, () => 0);
    const faint = between(1000, 3000, 0.035);
    expect(talk(detector, 4000, 0.01, faint)).not.toBeNull();
    for (let i = 0; i < 4; i += 1) detector.mistaken();
    expect(talk(detector, 4000, 0.01, faint)).toBeNull();
  });
});

describe('when a turn begins and ends', () => {
  const run = (levels: (at: number) => number, says: (at: number) => 'quiet' | 'maybe' | 'talking', doneAt = Infinity) => {
    const log: string[] = [];
    let now = 0;
    let after = -1;
    const over: TalkOver = { push: () => says(now), done: () => now >= doneAt, began: (because) => log.push(`${because}@${now}`), settled: (ms) => { after = ms; } };
    const timer = new TurnTimer(over);
    let kept = false;
    for (; now < 20_000; now += TICK) {
      const { record, end } = timer.push(levels(now), now);
      if (record !== kept) { log.push(`${record ? 'keep' : 'drop'}@${now}`); kept = record; }
      if (end !== null) { log.push(`${end}@${now}`); break; }
    }
    return { log, after };
  };

  it('keeps nothing until somebody might be talking, and drops it if they were not', () => {
    const { log } = run(() => 0, (at) => (at >= 1000 && at < 1200 ? 'maybe' : 'quiet'), 3000);
    expect(log.slice(0, 4)).toEqual(['keep@1000', 'drop@1200', 'done@3000', 'keep@3000']);
  });

  it('ends a second after they stop, with the start of what they said kept', () => {
    const { log, after } = run((at) => (at >= 1000 && at < 2500 ? 0.1 : 0), (at) => (at < 1000 ? 'quiet' : at < 1250 ? 'maybe' : 'talking'));
    expect(log).toEqual(['keep@1000', 'talking@1250', expect.stringMatching(/^silence@34\d\d$/)]);
    expect(after).toBeGreaterThan(900);
  });

  it('does not wait fifteen seconds after one short word', () => {
    const { log, after } = run((at) => (at >= 1000 && at < 1300 ? 0.1 : 0), (at) => (at < 1000 ? 'quiet' : at < 1250 ? 'maybe' : 'talking'));
    expect(log.at(-1)).toMatch(/^silence@2[23]\d\d$/);
    expect(after).toBeLessThan(120);
  });
});

describe('what they meant', () => {
  const saying = 'The Example 14 is the best laptop for school. It has a long battery life, and it costs six hundred dollars.';
  const over = (heard: string, extra = {}) => ({ heard, saying, progress: 0.5, afterMs: 700, ...extra });

  it.each(['what about something cheaper', 'no, the other one', 'open it in Chrome', 'stop the timer', 'goodbye', 'what', 'okay but does it have a touchscreen', 'hang up'])(
    '%j is something to answer', (heard) => expect(judge(over(heard)).meant).toBe('take'));
  it.each(['wait', 'Stop.', 'Victor, stop', 'okay okay stop talking', 'hold on', 'one second', 'shut up', 'never mind', 'got it, thanks', 'Victor'])(
    '%j is only be quiet', (heard) => expect(judge(over(heard)).meant).toBe('hold'));
  it.each(['', '(coughs)', 'yeah', 'Mm-hmm.', 'uh huh', 'okay', 'oh wow', 'yeah, right', 'go on', 'keep going'])(
    '%j lets him finish', (heard) => expect(judge(over(heard)).meant).toBe('go on'));

  it('knows his own words when they come back', () => {
    expect(judge(over('long battery life'))).toEqual({ meant: 'go on', himself: true });
    expect(judge(over('has a long batteries life and it costs'))).toEqual({ meant: 'go on', himself: true });
    expect(judge(over('batter', { afterMs: 0 }))).toEqual({ meant: 'go on', himself: true });
    // The same words from elsewhere in what he said are a person quoting him.
    expect(judge(over('the Example 14', { progress: 0.95 })).meant).toBe('take');
  });

  it('is still heard when it is short and over quickly', () => {
    expect(judge(over('no', { afterMs: 0 })).meant).toBe('take');
    expect(judge(over('stop', { afterMs: 0 })).meant).toBe('hold');
  });

  it('can be told to carry on after a wait', () => {
    expect(wantsMore('okay, go on')).toBe(true);
    expect(wantsMore('continue')).toBe(true);
    expect(wantsMore('go on the website')).toBe(false);
  });

  const ask = 'Click "Send" in Google Chrome. This may send something to other people. Shall I?';
  const at = (heard: string, progress: number | null, saying = ask) => judgeAnswer({ heard, saying, progress, afterMs: 400 }).meant;
  it('takes a no to a question at once, and a yes only when it has been asked', () => {
    expect(at("no, don't", 0.2)).toBe('take');
    expect(at('wait', 0.2)).toBe('take');
    expect(at('yes', 0.2)).toBe('go on');
    expect(at('yes', 0.8)).toBe('go on');
    expect(at('yes', null)).toBe('go on');
    expect(at('yes', 0.96)).toBe('take');
    // "You can say yes" is him, however much it sounds like one.
    const longer = 'Send the words in "Setup" to Mistral. You can say yes, or yes and stop asking. Shall I?';
    expect(at('yes', 0.6, longer)).toBe('go on');
    expect(at('yes and stop asking', 0.8, longer)).toBe('go on');
  });
});
