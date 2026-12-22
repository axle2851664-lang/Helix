import type { EventBus } from '../core/EventBus.js';
import type { Logger } from '../core/Logger.js';
import type { SettingsManager } from '../settings/SettingsManager.js';
import type { KeyValueStore } from '../storage/KeyValueStore.js';
import { VoiceGuard } from './VoiceGuard.js';
import type { Voiceprint } from './voiceprint.js';

/**
 * The enrolled voice: keeping it, forgetting it, and who asks about it.
 *
 * WHAT IS STORED IS NOT A RECORDING. A `Voiceprint` is a pitch, a spread
 * and sixteen numbers describing the shape of the spectrum. The audio
 * recorded during enrolment is held in memory while the takes are
 * collected and is never written anywhere; nothing here can reconstruct a
 * voice, or a word that was said into it.
 *
 * That is deliberate and it is also the honest answer to "is it
 * encrypted". It is not. Victor's store is an ordinary local database, so
 * anyone who can read the disk can read these numbers - the same as every
 * note and memory already there. Storing descriptive numbers rather than
 * audio is what keeps that from mattering much; claiming an encryption
 * that is not there would be worse than either.
 *
 * It never leaves the machine. No provider is reachable from this file.
 */

const NAMESPACE = 'voice-identity';
const KEY = 'profile';

export interface VoiceIdentityOptions {
  store: KeyValueStore;
  settings: SettingsManager;
  logger: Logger;
  bus?: EventBus;
}

export class VoiceIdentity {
  readonly #store: KeyValueStore;
  readonly #settings: SettingsManager;
  readonly #logger: Logger;
  #guard: VoiceGuard;
  #profile: Voiceprint | null = null;

  constructor(options: VoiceIdentityOptions) {
    this.#store = options.store;
    this.#settings = options.settings;
    this.#logger = options.logger;
    this.#guard = new VoiceGuard({ logger: options.logger, profile: null });
  }

  /**
   * Bring back the enrolled voice, if there is one.
   *
   * A store that cannot be read means no voice is enrolled, not that
   * Victor fails to start. This is an optional convenience sitting in
   * front of a passcode that works regardless, and letting it take the
   * whole application down with it would be the tail wagging the dog -
   * which is exactly what it did when first wired in, caught by the
   * kernel's own test that startup survives broken storage.
   */
  async load(): Promise<void> {
    try {
      this.#profile = (await this.#store.get<Voiceprint>(NAMESPACE, KEY)) ?? null;
    } catch (error) {
      this.#profile = null;
      this.#logger.warn('Could not read the enrolled voice. Carrying on without one.', {
        reason: error instanceof Error ? error.message : String(error),
      });
    }

    this.#guard.enrol(this.#profile);
    if (this.#profile !== null) {
      this.#logger.info('A voice is enrolled.', { frames: this.#profile.frames });
    }
  }

  get enrolled(): boolean {
    return this.#profile !== null;
  }

  /**
   * Whether an unfamiliar voice should be challenged.
   *
   * Separate from being enrolled, so the profile can be kept while the
   * behaviour is paused. Someone who turns this off to get through a week
   * with laryngitis should not have to record five phrases again
   * afterwards.
   */
  get active(): boolean {
    return this.#profile !== null && this.#settings.get('challengeUnfamiliarVoice');
  }

  /**
   * The guard, or null when it should not be consulted.
   *
   * Returning null rather than an inert guard means a caller cannot
   * accidentally act on a verdict from a feature that is switched off.
   */
  get guard(): VoiceGuard | null {
    return this.active ? this.#guard : null;
  }

  async enrol(profile: Voiceprint): Promise<void> {
    await this.#store.set(NAMESPACE, KEY, profile);
    this.#profile = profile;
    this.#guard.enrol(profile);
    this.#logger.info('Enrolled a voice.', { frames: profile.frames });
  }

  /**
   * Forget the voice entirely.
   *
   * Deleting, not disabling: the record goes. A stored voiceprint that
   * survives being forgotten is the kind of thing that makes people stop
   * believing any of the other deletions.
   */
  async forget(): Promise<void> {
    await this.#store.delete(NAMESPACE, KEY);
    this.#profile = null;
    this.#guard.enrol(null);
    this.#logger.info('Forgot the enrolled voice.');
  }
}
