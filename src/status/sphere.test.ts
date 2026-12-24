import { describe, expect, it } from 'vitest';
import { PRIORITY, type StatusCode } from './codes.js';
import { STATUS_MOTION, motionSignature, tintFor } from './sphere.js';

const ALL = PRIORITY as readonly StatusCode[];

describe('the sphere speaks each code differently', () => {
  it('has motion for all eight', () => {
    for (const code of ALL) expect(STATUS_MOTION[code]).toBeDefined();
  });

  /*
    Colour is the one channel that fails completely for a colour-blind
    person and partly for everyone in bright light. If two codes moved
    identically, those people would have eight codes and fewer than
    eight signals.
  */
  it('gives every code a motion no other code has', () => {
    const signatures = ALL.map(motionSignature);
    expect(new Set(signatures).size).toBe(ALL.length);
  });

  it('makes red the fastest, so it can pull your eye', () => {
    const pulses = ALL.map((code) => STATUS_MOTION[code].pulse).filter(
      (pulse): pulse is number => pulse !== null,
    );
    expect(STATUS_MOTION.red.pulse).toBe(Math.min(...pulses));
  });

  /* Stillness is a signal: both of these mean Victor has stopped. */
  it('holds the two stopped codes completely still', () => {
    expect(STATUS_MOTION.orange.pulse).toBeNull();
    expect(STATUS_MOTION.black.pulse).toBeNull();
  });

  it('separates the two still codes by brightness instead', () => {
    expect(STATUS_MOTION.orange.aura).toBeGreaterThan(STATUS_MOTION.black.aura);
  });

  it('keeps information quieter than any problem', () => {
    expect(STATUS_MOTION.blue.aura).toBeLessThan(STATUS_MOTION.red.aura);
    expect(STATUS_MOTION.blue.aura).toBeLessThan(STATUS_MOTION.purple.aura);
  });

  it('leaves white as the slow idle the sphere always had', () => {
    expect(STATUS_MOTION.white.pulse).toBe(9000);
    expect(STATUS_MOTION.white.aura).toBe(0.74);
  });
});

describe('tintFor', () => {
  it('reads the code colour as RGB', () => {
    expect(tintFor('red')).toEqual([224, 36, 60]);
  });

  /*
    Victor at rest looks like Victor. A sphere that looks unusual only
    when something has happened says more than one that looks unusual
    always, and white as a resting glow spends that signal on nothing.
  */
  it('wears crimson at rest rather than white', () => {
    expect(tintFor('white')).toEqual([224, 36, 60]);
  });

  it('leaves the other seven codes their own colours', () => {
    for (const code of ALL.filter((c) => c !== 'white' && c !== 'red')) {
      expect(tintFor(code)).not.toEqual([224, 36, 60]);
    }
  });

  it('gives all eight a tint', () => {
    for (const code of ALL) {
      const tint = tintFor(code);
      expect(tint).toHaveLength(3);
      for (const channel of tint) {
        expect(Number.isNaN(channel)).toBe(false);
        expect(channel).toBeGreaterThanOrEqual(0);
        expect(channel).toBeLessThanOrEqual(255);
      }
    }
  });

  /* White and red now share the resting crimson, deliberately. */
  it('gives every code but white its own tint', () => {
    const others = ALL.filter((code) => code !== 'white');
    expect(new Set(others.map((code) => tintFor(code).join(','))).size).toBe(others.length);
  });
});
