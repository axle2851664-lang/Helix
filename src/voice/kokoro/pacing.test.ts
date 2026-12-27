import { describe, expect, it } from 'vitest';
import { AT_FIRST, learn, waitFor, type Speed } from './pacing.js';

/** How long he is silent in the middle, having waited as told. */
function silences(letters: readonly number[], speed: Speed, truth: Speed): number {
  const work = letters.map((one) => truth.fixed + one * truth.letter * truth.work);
  const begins = (work[0] ?? 0) + Math.max(0, waitFor((letters[0] ?? 0) * truth.letter, letters.slice(1), speed));
  let [made, said, silent] = [work[0] ?? 0, begins + (letters[0] ?? 0) * truth.letter, 0];
  letters.slice(1).forEach((one, i) => {
    made += work[i + 1] ?? 0;
    silent += Math.max(0, made - said);
    said = Math.max(said, made) + one * truth.letter;
  });
  return silent;
}

describe('when to begin speaking', () => {
  const reply = [24, 48, 43, 90];
  it('waits just long enough that he does not stop part-way', () => {
    for (const work of [0.4, 0.8, 1.2]) expect(silences(reply, { ...AT_FIRST, work }, { ...AT_FIRST, work })).toBeCloseTo(0);
  });
  it('does not wait at all when he is quick, or has it all', () => {
    expect(waitFor(3, reply.slice(1), { letter: 0.067, work: 0.1, fixed: 0.05 })).toBe(0);
    expect(waitFor(1, [], AT_FIRST)).toBe(0);
  });
  it('learns how quick this computer is', () => {
    let speed = AT_FIRST;
    for (let i = 0; i < 8; i += 1) speed = learn(speed, 50, 3.35, 0.5 + 3.35 * 1.4);
    expect(speed.work).toBeCloseTo(1.4, 1);
    expect(learn(speed, 4, 0.4, 3)).toBe(speed);
  });
});
