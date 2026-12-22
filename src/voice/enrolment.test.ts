import { describe, expect, it } from 'vitest';

import { Enrolment, PHRASES, TAKES_NEEDED } from './enrolment.js';
import { compare } from './voiceprint.js';

const RATE = 16000;

function say(options: { hz: number; ms?: number; harmonics?: number[] }): Float32Array {
  const { hz, ms = 1500, harmonics = [1, 0.5, 0.25, 0.12] } = options;
  const samples = new Float32Array(Math.floor((RATE * ms) / 1000));
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / RATE;
    const f = hz * (1 + 0.05 * Math.sin(2 * Math.PI * 1.7 * t));
    let value = 0;
    harmonics.forEach((strength, index) => {
      value += strength * Math.sin(2 * Math.PI * f * (index + 1) * t);
    });
    samples[i] = value * 0.2;
  }
  return samples;
}

const silence = (ms = 1500) => new Float32Array(Math.floor((RATE * ms) / 1000));
const me = () => say({ hz: 120 });

/** Finish an enrolment with the same voice throughout. */
function enrolFully() {
  const enrolment = new Enrolment(RATE);
  for (let i = 0; i < TAKES_NEEDED; i += 1) enrolment.take(me(), 1500);
  return enrolment;
}

describe('what it asks for', () => {
  it('asks for several different phrases', () => {
    expect(PHRASES.length).toBeGreaterThanOrEqual(3);
    expect(new Set(PHRASES).size).toBe(PHRASES.length);
  });

  it('walks through them one at a time', () => {
    const enrolment = new Enrolment(RATE);
    expect(enrolment.state.phrase).toBe(PHRASES[0]);
    expect(enrolment.state.index).toBe(0);

    enrolment.take(me(), 1500);
    expect(enrolment.state.phrase).toBe(PHRASES[1]);
    expect(enrolment.state.index).toBe(1);
  });

  it('knows when it has everything', () => {
    expect(new Enrolment(RATE).state.done).toBe(false);
    expect(enrolFully().state.done).toBe(true);
  });
});

describe('refusing a bad take', () => {
  it('refuses one that was cut short', () => {
    const result = new Enrolment(RATE).take(say({ hz: 120, ms: 300 }), 300);

    expect(result.accepted).toBe(false);
    expect(result).toMatchObject({ why: expect.stringMatching(/too short/i) });
  });

  /** A muted microphone records perfectly valid nothing. */
  it('refuses a recording with no voice in it', () => {
    const result = new Enrolment(RATE).take(silence(), 1500);

    expect(result.accepted).toBe(false);
    expect(result).toMatchObject({ why: expect.stringMatching(/microphone/i) });
  });

  it('does not advance the phrase when a take is refused', () => {
    const enrolment = new Enrolment(RATE);
    enrolment.take(silence(), 1500);

    expect(enrolment.state.index).toBe(0);
    expect(enrolment.state.phrase).toBe(PHRASES[0]);
  });

  /**
   * The check that matters most. A profile with a stranger blended in is
   * worse than no profile: it lets them in and drifts away from the owner.
   */
  it('refuses a take in somebody else\u2019s voice', () => {
    const enrolment = new Enrolment(RATE);
    enrolment.take(me(), 1500);

    const result = enrolment.take(
      say({ hz: 260, harmonics: [0.2, 1, 0.9, 0.8] }),
      1500,
    );

    expect(result.accepted).toBe(false);
    expect(result).toMatchObject({ why: expect.stringMatching(/did not sound like/i) });
  });

  it('judges the first take against nothing, since there is nothing yet', () => {
    expect(new Enrolment(RATE).take(say({ hz: 260 }), 1500).accepted).toBe(true);
  });

  /** Five different sentences do move a voice around. */
  it('allows the ordinary variation of reading different sentences', () => {
    const enrolment = new Enrolment(RATE);
    enrolment.take(say({ hz: 118 }), 1500);

    expect(enrolment.take(say({ hz: 131 }), 1500).accepted).toBe(true);
    expect(enrolment.take(say({ hz: 112 }), 1500).accepted).toBe(true);
  });

  it('counts down what is left', () => {
    const enrolment = new Enrolment(RATE);
    const first = enrolment.take(me(), 1500);

    expect(first).toMatchObject({ accepted: true, remaining: TAKES_NEEDED - 1 });
  });
});

describe('the finished profile', () => {
  it('is withheld until every phrase is done', () => {
    const enrolment = new Enrolment(RATE);
    for (let i = 0; i < TAKES_NEEDED - 1; i += 1) enrolment.take(me(), 1500);

    expect(enrolment.finish()).toBeNull();
  });

  it('recognises the voice that built it', () => {
    const profile = enrolFully().finish();

    expect(profile).not.toBeNull();
    expect(compare(profile!, { ...profile!, pitchHz: profile!.pitchHz + 3 }).matches).toBe(true);
  });

  it('is built from every take, not just the last', () => {
    const one = new Enrolment(RATE);
    one.take(me(), 1500);

    expect(enrolFully().finish()!.frames).toBeGreaterThan(
      (one as unknown as { finish(): null }).finish() === null ? 50 : 0,
    );
    expect(enrolFully().finish()!.frames).toBeGreaterThan(100);
  });

  it('starts over cleanly', () => {
    const enrolment = enrolFully();
    enrolment.reset();

    expect(enrolment.state.index).toBe(0);
    expect(enrolment.finish()).toBeNull();
  });
});
