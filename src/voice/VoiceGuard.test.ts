import { describe, expect, it } from 'vitest';

import { Logger } from '../core/Logger.js';
import { STRIKES_NEEDED, VoiceGuard } from './VoiceGuard.js';
import type { Voiceprint } from './voiceprint.js';

const print = (pitchHz: number, tilt = 0): Voiceprint => ({
  pitchHz,
  pitchSpreadHz: 10,
  bands: Array.from({ length: 16 }, (_, i) => 0.05 + tilt * (i / 16)),
  frames: 50,
});

const me = print(120);
const stranger = print(260, 0.08);
const LONG = 2000;

function makeGuard(options: { profile?: Voiceprint | null } = {}) {
  let clock = 1_000_000;
  const guard = new VoiceGuard({
    logger: new Logger('test', { level: 'ERROR', sinks: [] }),
    profile: options.profile === undefined ? me : options.profile,
    now: () => clock,
  });
  return { guard, advance: (ms: number) => { clock += ms; } };
}

describe('when nobody has enrolled', () => {
  it('judges nothing', () => {
    const { guard } = makeGuard({ profile: null });

    expect(guard.enrolled).toBe(false);
    expect(guard.heard(stranger, LONG).action).toBe('ignored');
  });
});

describe('listening', () => {
  it('lets the enrolled voice through', () => {
    const { guard } = makeGuard();
    expect(guard.heard(print(122), LONG)).toEqual({ action: 'pass' });
  });

  /**
   * The gesture rule, applied to a voice. A cough, a mouthful of food or
   * someone else in the room answering is one odd reading, and
   * challenging on each would make Victor unusable by his owner.
   */
  it('does not challenge on one strange utterance', () => {
    const { guard } = makeGuard();
    expect(guard.heard(stranger, LONG).action).toBe('ignored');
  });

  it('challenges after a run of them', () => {
    const { guard } = makeGuard();
    for (let i = 0; i < STRIKES_NEEDED - 1; i += 1) {
      expect(guard.heard(stranger, LONG).action).toBe('ignored');
    }
    expect(guard.heard(stranger, LONG).action).toBe('challenge');
  });

  it('forgets the run as soon as the right voice speaks', () => {
    const { guard } = makeGuard();
    guard.heard(stranger, LONG);
    guard.heard(stranger, LONG);
    guard.heard(print(121), LONG);

    expect(guard.strikes).toBe(0);
    expect(guard.heard(stranger, LONG).action).toBe('ignored');
  });

  /** Three odd mornings over a fortnight do not add up to an intruder. */
  it('forgets a run that has gone cold', () => {
    const { guard, advance } = makeGuard();
    guard.heard(stranger, LONG);
    guard.heard(stranger, LONG);
    advance(10 * 60 * 1000);

    expect(guard.heard(stranger, LONG).action).toBe('ignored');
  });

  /** "Yes" carries almost no timbre; scoring it would be scoring noise. */
  it('will not judge an utterance too short to carry a voice', () => {
    const { guard } = makeGuard();
    for (let i = 0; i < 10; i += 1) {
      expect(guard.heard(stranger, 200).action).toBe('ignored');
    }
    expect(guard.strikes).toBe(0);
  });

  it('ignores an utterance with nothing voiced in it', () => {
    const { guard } = makeGuard();
    expect(guard.heard(null, LONG).action).toBe('ignored');
  });
});

describe('once it has asked', () => {
  function challenged() {
    const made = makeGuard();
    for (let i = 0; i < STRIKES_NEEDED; i += 1) made.guard.heard(stranger, LONG);
    return made;
  }

  it('is waiting', () => {
    expect(challenged().guard.challenging).toBe(true);
  });

  /**
   * The important one. If speaking could clear a pending challenge, an
   * impostor would only have to keep talking.
   */
  it('cannot be talked out of the challenge', () => {
    const { guard } = challenged();

    expect(guard.heard(print(120), LONG).action).toBe('ignored');
    expect(guard.challenging).toBe(true);
  });

  it('carries on when the passcode is right', () => {
    const { guard } = challenged();

    expect(guard.answered(true)).toBe('continue');
    expect(guard.challenging).toBe(false);
    expect(guard.strikes).toBe(0);
  });

  it('locks when it is wrong', () => {
    const { guard } = challenged();
    expect(guard.answered(false)).toBe('lock');
  });

  it('asks again rather than locking on the next bad run', () => {
    const { guard } = challenged();
    guard.answered(true);

    for (let i = 0; i < STRIKES_NEEDED - 1; i += 1) {
      expect(guard.heard(stranger, LONG).action).toBe('ignored');
    }
    expect(guard.heard(stranger, LONG).action).toBe('challenge');
  });
});

describe('enrolling again', () => {
  it('judges against the new voice and drops any run', () => {
    const { guard } = makeGuard();
    guard.heard(stranger, LONG);
    guard.enrol(stranger);

    expect(guard.strikes).toBe(0);
    expect(guard.heard(stranger, LONG)).toEqual({ action: 'pass' });
  });
});
