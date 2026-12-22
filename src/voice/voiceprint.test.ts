import { describe, expect, it } from 'vitest';

import {
  bandsOf,
  compare,
  pitchOf,
  profileFrom,
  rms,
  spectrum,
} from './voiceprint.js';

const RATE = 16000;

/**
 * A rough stand-in for a voice: a fundamental with harmonics, whose
 * relative strengths stand in for timbre.
 */
function say(options: {
  hz: number;
  ms?: number;
  harmonics?: number[];
  jitter?: number;
}): Float32Array {
  const { hz, ms = 1000, harmonics = [1, 0.5, 0.25, 0.12], jitter = 0 } = options;
  const samples = new Float32Array(Math.floor((RATE * ms) / 1000));

  for (let i = 0; i < samples.length; i += 1) {
    const t = i / RATE;
    // A slow wobble, so the pitch is not perfectly constant.
    const f = hz * (1 + jitter * Math.sin(2 * Math.PI * 1.7 * t));
    let value = 0;
    harmonics.forEach((strength, index) => {
      value += strength * Math.sin(2 * Math.PI * f * (index + 1) * t);
    });
    samples[i] = value * 0.2;
  }
  return samples;
}

const silence = (ms = 500) => new Float32Array(Math.floor((RATE * ms) / 1000));

describe('reading a frame', () => {
  it('measures loudness', () => {
    expect(rms(silence())).toBe(0);
    expect(rms(say({ hz: 120 }))).toBeGreaterThan(0.05);
  });

  it('finds the pitch of a voiced frame', () => {
    const frame = say({ hz: 120, ms: 60 }).subarray(0, 640);
    const found = pitchOf(frame, RATE);

    expect(found).not.toBeNull();
    expect(found!).toBeGreaterThan(110);
    expect(found!).toBeLessThan(130);
  });

  it('tells a low voice from a high one', () => {
    const low = pitchOf(say({ hz: 100, ms: 60 }).subarray(0, 640), RATE)!;
    const high = pitchOf(say({ hz: 210, ms: 60 }).subarray(0, 640), RATE)!;

    expect(high).toBeGreaterThan(low * 1.5);
  });

  /** Inventing a pitch for silence would fill the profile with noise. */
  it('reports no pitch for silence', () => {
    expect(pitchOf(silence(60).subarray(0, 640), RATE)).toBeNull();
  });

  it('produces a spectrum with a peak where the tone is', () => {
    const frame = say({ hz: 200, ms: 60, harmonics: [1] }).subarray(0, 640);
    const magnitudes = spectrum(frame);
    const peak = magnitudes.indexOf(Math.max(...magnitudes));
    const hz = (peak / magnitudes.length) * (RATE / 2);

    expect(hz).toBeGreaterThan(150);
    expect(hz).toBeLessThan(260);
  });

  /** Standing nearer the microphone must not read as a different person. */
  it('gives the same bands however loud the speaking is', () => {
    const quiet = say({ hz: 120, ms: 60 }).subarray(0, 640);
    const loud = new Float32Array(quiet.map((value) => value * 4));

    const a = bandsOf(quiet, RATE);
    const b = bandsOf(loud, RATE);

    a.forEach((value, index) => {
      expect(Math.abs(value - (b[index] ?? 0))).toBeLessThan(0.05);
    });
  });
});

describe('building a profile', () => {
  it('needs something voiced to work from', () => {
    expect(profileFrom([silence()], RATE)).toBeNull();
  });

  it('describes the voice it heard', () => {
    const profile = profileFrom([say({ hz: 120, jitter: 0.05 })], RATE);

    expect(profile).not.toBeNull();
    expect(profile!.pitchHz).toBeGreaterThan(105);
    expect(profile!.pitchHz).toBeLessThan(135);
    expect(profile!.frames).toBeGreaterThan(10);
  });

  it('takes several recordings together', () => {
    const one = profileFrom([say({ hz: 120 })], RATE)!;
    const several = profileFrom(
      [say({ hz: 120 }), say({ hz: 118 }), say({ hz: 123 })],
      RATE,
    )!;

    expect(several.frames).toBeGreaterThan(one.frames * 2);
  });
});

describe('deciding whether it is the same voice', () => {
  const me = profileFrom([say({ hz: 120, jitter: 0.06 })], RATE)!;

  it('accepts the voice it enrolled', () => {
    const again = profileFrom([say({ hz: 122, jitter: 0.06 })], RATE)!;
    expect(compare(me, again).matches).toBe(true);
  });

  it('rejects a voice an octave away', () => {
    const other = profileFrom([say({ hz: 240, jitter: 0.06 })], RATE)!;
    const result = compare(me, other);

    expect(result.matches).toBe(false);
    expect(result.distance).toBeGreaterThan(1);
  });

  /**
   * The reason timbre is weighted above pitch: two people can share a
   * pitch and sound nothing alike.
   */
  it('rejects a different timbre at the same pitch', () => {
    const nasal = profileFrom(
      [say({ hz: 120, jitter: 0.06, harmonics: [0.2, 1, 0.9, 0.8, 0.7] })],
      RATE,
    )!;

    expect(compare(me, nasal).matches).toBe(false);
  });

  it('says which of the two it was that failed', () => {
    const other = profileFrom([say({ hz: 300, jitter: 0.02 })], RATE)!;
    expect(compare(me, other).reason).toMatch(/pitch|timbre/i);
  });

  /** A person whose pitch moves a lot must not be challenged for moving it. */
  it('is more forgiving of a voice that was variable at enrolment', () => {
    const steady = profileFrom([say({ hz: 120, jitter: 0.01 })], RATE)!;
    const variable = profileFrom([say({ hz: 120, jitter: 0.25 })], RATE)!;
    const sample = profileFrom([say({ hz: 140, jitter: 0.05 })], RATE)!;

    expect(compare(variable, sample).distance).toBeLessThan(
      compare(steady, sample).distance,
    );
  });
});

describe('the sample rate matters', () => {
  /**
   * Why the enrolment screen asks the browser for the real rate rather
   * than assuming one. Pitch is the sample rate divided by a lag, so
   * reading audio at the wrong rate reports the wrong pitch, and a
   * profile built that way rejects the person who recorded it.
   *
   * The error is not a tidy proportion of the mistake, which was this
   * test's first guess and wrong: the assumed rate also sets the lag
   * bounds that are searched, so a modest error can move the chosen peak
   * to a different multiple of the period entirely. Being wrong is the
   * claim worth holding, not the size of it.
   */
  it('misreads the pitch when the rate is wrong', () => {
    const frame = say({ hz: 120, ms: 60 }).subarray(0, 640);

    const right = pitchOf(frame, RATE)!;
    const wrong = pitchOf(frame, RATE * 1.1)!;

    expect(right).toBeGreaterThan(110);
    expect(right).toBeLessThan(130);
    expect(Math.abs(wrong - right) / right).toBeGreaterThan(0.08);
  });
});
