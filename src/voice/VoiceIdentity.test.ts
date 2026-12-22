import { describe, expect, it, vi } from 'vitest';

import { Logger } from '../core/Logger.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { VoiceIdentity } from './VoiceIdentity.js';
import type { Voiceprint } from './voiceprint.js';

const print = (pitchHz = 120): Voiceprint => ({
  pitchHz,
  pitchSpreadHz: 10,
  bands: Array.from({ length: 16 }, () => 0.0625),
  frames: 120,
});

async function setup() {
  const store = new MemoryKeyValueStore();
  const logger = new Logger('test', { level: 'ERROR', sinks: [] });
  const settings = new SettingsManager({ store, logger });
  await settings.load();

  const identity = new VoiceIdentity({ store, settings, logger });
  await identity.load();
  return { identity, settings, store, logger };
}

describe('before anyone has enrolled', () => {
  it('is not enrolled and not active', async () => {
    const { identity } = await setup();

    expect(identity.enrolled).toBe(false);
    expect(identity.active).toBe(false);
  });

  /**
   * Null rather than an inert guard, so a caller cannot act on a verdict
   * from a feature that is switched off.
   */
  it('offers no guard to consult', async () => {
    expect((await setup()).identity.guard).toBeNull();
  });
});

describe('once a voice is enrolled', () => {
  it('is enrolled and active', async () => {
    const { identity } = await setup();
    await identity.enrol(print());

    expect(identity.enrolled).toBe(true);
    expect(identity.active).toBe(true);
    expect(identity.guard).not.toBeNull();
  });

  it('is still there after a restart', async () => {
    const { identity, store, settings, logger } = await setup();
    await identity.enrol(print(133));

    const again = new VoiceIdentity({ store, settings, logger });
    await again.load();

    expect(again.enrolled).toBe(true);
  });

  /** Laryngitis for a week should not cost five phrases afterwards. */
  it('can be paused without losing the profile', async () => {
    const { identity, settings } = await setup();
    await identity.enrol(print());
    await settings.set('challengeUnfamiliarVoice', false);

    expect(identity.active).toBe(false);
    expect(identity.guard).toBeNull();
    expect(identity.enrolled).toBe(true);
  });

  it('comes back when it is turned on again', async () => {
    const { identity, settings } = await setup();
    await identity.enrol(print());
    await settings.set('challengeUnfamiliarVoice', false);
    await settings.set('challengeUnfamiliarVoice', true);

    expect(identity.guard).not.toBeNull();
  });
});

describe('forgetting', () => {
  /**
   * A stored voiceprint that survives being forgotten is the kind of
   * thing that makes people stop believing any of the other deletions.
   */
  it('really removes it', async () => {
    const { identity, store } = await setup();
    await identity.enrol(print());
    await identity.forget();

    expect(identity.enrolled).toBe(false);
    expect(await store.keys('voice-identity')).toEqual([]);
  });

  it('stays forgotten after a restart', async () => {
    const { identity, store, settings, logger } = await setup();
    await identity.enrol(print());
    await identity.forget();

    const again = new VoiceIdentity({ store, settings, logger });
    await again.load();

    expect(again.enrolled).toBe(false);
  });
});

describe('what is kept', () => {
  /** No audio, ever. Only numbers describing a voice. */
  it('stores no recording, only the description', async () => {
    const { identity, store } = await setup();
    await identity.enrol(print());

    const stored = await store.get<Record<string, unknown>>('voice-identity', 'profile');
    expect(Object.keys(stored ?? {}).sort()).toEqual([
      'bands',
      'frames',
      'pitchHz',
      'pitchSpreadHz',
    ]);
  });
});

describe('when storage is broken', () => {
  /**
   * This is an optional convenience in front of a passcode that works
   * regardless. Taking the whole application down with it would be the
   * tail wagging the dog - which is what it did when first wired in.
   */
  it('reports no enrolled voice rather than throwing', async () => {
    const store = new MemoryKeyValueStore();
    const logger = new Logger('test', { level: 'ERROR', sinks: [] });
    const settings = new SettingsManager({ store, logger });
    await settings.load();
    vi.spyOn(store, 'get').mockRejectedValue(new Error('storage gone'));

    const identity = new VoiceIdentity({ store, settings, logger });

    await expect(identity.load()).resolves.toBeUndefined();
    expect(identity.enrolled).toBe(false);
    expect(identity.guard).toBeNull();
  });
});
