import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MOTION, coreGeometry } from './Core.js';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const core = readFileSync(join(ROOT, 'src', 'ui', 'hero', 'Core.tsx'), 'utf8');

/**
 * The sphere must look busiest when it is busiest.
 *
 * Everything lively about speech was wired to the MEASURED voice
 * level, and a synthesiser that reports none left all of it at zero -
 * so the orbits appeared to stop at exactly the moment Victor was
 * talking. These hold the two halves of the fix: the orbits are
 * faster while talking whatever is measured, and the sphere breathes
 * when nothing can be measured.
 */
describe('the orbits quicken while anyone is talking', () => {
  it('spins faster while speaking than at rest', () => {
    expect(MOTION.speaking.spin).toBeGreaterThan(MOTION.idle.spin);
  });

  it('spins faster while listening than at rest', () => {
    expect(MOTION.listening.spin).toBeGreaterThan(MOTION.idle.spin);
  });

  /* It used to be 1.2 against idle's 1 - a difference nobody can see. */
  it('is a difference big enough to notice, not a nudge', () => {
    expect(MOTION.speaking.spin).toBeGreaterThanOrEqual(MOTION.idle.spin * 2);
    expect(MOTION.listening.spin).toBeGreaterThanOrEqual(MOTION.idle.spin * 2);
  });

  it('churns faster while talking too', () => {
    expect(MOTION.speaking.churn).toBeGreaterThan(MOTION.idle.churn);
    expect(MOTION.listening.churn).toBeGreaterThan(MOTION.idle.churn);
  });

  it('leaves the stopped states alone', () => {
    expect(MOTION.awaiting.spin).toBe(0);
  });
});

describe('the sphere changes size with the swell', () => {
  it('is bigger at full swell than at rest', () => {
    expect(coreGeometry(560, 1).radius).toBeGreaterThan(coreGeometry(560, 0).radius);
  });

  it('grows smoothly rather than in a jump', () => {
    const half = coreGeometry(560, 0.5).radius;
    expect(half).toBeGreaterThan(coreGeometry(560, 0).radius);
    expect(half).toBeLessThan(coreGeometry(560, 1).radius);
  });

  it('still fits the canvas at full swell', () => {
    expect(coreGeometry(560, 1).aura).toBeLessThanOrEqual(560);
  });
});

/*
  Source-level, because the breath lives inside an animation frame
  that needs a canvas. What matters is not the arithmetic but the
  CONDITION: the breath must never run alongside a real measurement.
*/
describe('the breath fills in only where nothing is measured', () => {
  const body = (() => {
    const at = core.indexOf('const talking =');
    expect(at, 'swell target not found').toBeGreaterThan(-1);
    return core.slice(at, at + 700);
  })();

  it('breathes while talking', () => {
    expect(body).toContain('BREATH_DEPTH');
  });

  it('prefers a real measurement over the breath', () => {
    expect(body).toContain('level > MEASURED_AT ? level');
  });

  it('does not breathe when nothing is being said', () => {
    expect(body).toContain('!talking ? 0');
  });
});
