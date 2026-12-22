import { describe, expect, it, vi } from 'vitest';

import { Logger } from '../core/Logger.js';
import { Passcode } from '../security/passcode.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { VoiceGuard } from './VoiceGuard.js';
import { answerChallenge } from './challenge.js';
import type { Voiceprint } from './voiceprint.js';

const print = (pitchHz = 120): Voiceprint => ({
  pitchHz,
  pitchSpreadHz: 10,
  bands: Array.from({ length: 16 }, () => 0.0625),
  frames: 120,
});

async function setup(options: { withPasscode?: boolean } = {}) {
  const store = new MemoryKeyValueStore();
  const logger = new Logger('test', { level: 'ERROR', sinks: [] });
  const passcode = new Passcode({ store, logger });
  if (options.withPasscode !== false) await passcode.set('correct horse');

  const guard = new VoiceGuard({ logger, profile: print() });
  // Drive it into a pending challenge the way speech would.
  const stranger = { ...print(260), bands: Array.from({ length: 16 }, (_, i) => i / 120) };
  for (let i = 0; i < 3; i += 1) guard.heard(stranger, 2000);

  return { passcode, guard, logger };
}

describe('answering the challenge', () => {
  it('carries on when the passcode is right', async () => {
    const { passcode, guard } = await setup();

    const result = await answerChallenge({ passcode, guard, entry: 'correct horse' });

    expect(result).toEqual({ outcome: 'continued' });
    expect(guard.challenging).toBe(false);
  });

  it('locks when the passcode is wrong', async () => {
    const { passcode, guard } = await setup();

    const result = await answerChallenge({ passcode, guard, entry: 'nope nope' });

    expect(result.outcome).toBe('locked');
    expect(passcode.unlocked).toBe(false);
    expect(guard.challenging).toBe(false);
  });

  /** Shown raw, a person would be told "wrong", which reads as a fault. */
  it('explains the refusal in words, not in codes', async () => {
    const { passcode, guard } = await setup();

    const result = await answerChallenge({ passcode, guard, entry: 'nope nope' });

    expect(result).toMatchObject({ reason: expect.stringMatching(/passcode was not right/i) });
    expect(JSON.stringify(result)).not.toMatch(/"wrong"|too-many/);
  });

  /**
   * A challenge with nothing to answer it would lock someone out of
   * their own assistant with no way back in.
   */
  it('does nothing when no passcode is set', async () => {
    const { passcode, guard } = await setup({ withPasscode: false });

    const result = await answerChallenge({ passcode, guard, entry: 'anything' });

    expect(result).toEqual({ outcome: 'no-passcode' });
    expect(guard.challenging).toBe(false);
  });

  /** Announcing a lock that then failed would be worse than either. */
  it('locks before it reports the lock', async () => {
    const { passcode, guard } = await setup();
    const order: string[] = [];
    /*
      The delay is the point. A mock that pushes synchronously records
      the same order whether or not the call is awaited, so the first
      version of this test passed against code that did not await - it
      proved nothing.
    */
    vi.spyOn(passcode, 'lock').mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push('locked');
    });

    const result = await answerChallenge({ passcode, guard, entry: 'nope nope' });
    order.push('reported');

    expect(order).toEqual(['locked', 'reported']);
    expect(result.outcome).toBe('locked');
  });
});
