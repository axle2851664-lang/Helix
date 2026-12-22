import type { Logger } from '../core/Logger.js';
import { MIN_UTTERANCE_MS, compare, type Voiceprint } from './voiceprint.js';

/**
 * What happens when the voice does not sound right.
 *
 * The rule asked for: if the voice does not match, ask for the passcode;
 * right, carry on; wrong, sign out and log back in. Not sign out straight
 * away - the challenge comes first.
 *
 * THE VOICE IS THE TRIPWIRE, THE PASSCODE IS THE LOCK. That ordering is
 * the whole reason this is safe to ship. Voice comparison is weak: a
 * similar voice can pass, a cold can fail, and a recording defeats it
 * outright. Used as the decision it would be theatre. Used to decide when
 * to ask for a passcode that is genuinely strong, it costs an impostor
 * everything and costs the owner a rare retype.
 *
 * ONE BAD UTTERANCE IS NOT AN INTRUDER. The same rule the gestures
 * follow. A cough, a mouthful of food, a phone on speaker, someone else
 * in the room answering a question - all of these produce one odd
 * reading, and challenging on each would make Victor unusable by the
 * person he belongs to. It takes a run of them.
 *
 * SHORT UTTERANCES ARE NOT JUDGED AT ALL. "Yes" carries almost no timbre.
 * Scoring it would be scoring noise, and noise fails eventually by
 * accident.
 */

/** Consecutive mismatches before the passcode is asked for. */
export const STRIKES_NEEDED = 3;

/** A run of mismatches older than this is stale and starts again. */
export const RUN_EXPIRES_MS = 2 * 60 * 1000;

export type GuardVerdict =
  | { action: 'pass' }
  | { action: 'ignored'; why: string }
  | { action: 'challenge'; why: string };

export interface VoiceGuardOptions {
  logger: Logger;
  /** Enrolled voice, or null when nobody has enrolled yet. */
  profile: Voiceprint | null;
  /** Distance above which a sample counts as a different voice. */
  threshold?: number;
  now?: () => number;
}

export class VoiceGuard {
  readonly #logger: Logger;
  readonly #now: () => number;
  #profile: Voiceprint | null;
  #threshold: number;
  #strikes = 0;
  #lastStrikeAt = 0;
  #challenging = false;

  constructor(options: VoiceGuardOptions) {
    this.#logger = options.logger;
    this.#profile = options.profile;
    this.#threshold = options.threshold ?? 1;
    this.#now = options.now ?? (() => Date.now());
  }

  get enrolled(): boolean {
    return this.#profile !== null;
  }

  get challenging(): boolean {
    return this.#challenging;
  }

  /** Visible for the settings screen, and for re-enrolment. */
  enrol(profile: Voiceprint | null): void {
    this.#profile = profile;
    this.#strikes = 0;
    this.#challenging = false;
  }

  /**
   * Judge one utterance.
   *
   * `durationMs` is taken rather than measured so the caller can pass what
   * it actually recorded, including any silence it trimmed.
   */
  heard(sample: Voiceprint | null, durationMs: number): GuardVerdict {
    if (this.#profile === null) {
      return { action: 'ignored', why: 'No voice has been enrolled.' };
    }
    if (this.#challenging) {
      // Already asking. Further speech does not add strikes, and must not
      // be able to clear the challenge either.
      return { action: 'ignored', why: 'Waiting for the passcode.' };
    }
    if (durationMs < MIN_UTTERANCE_MS) {
      return { action: 'ignored', why: 'Too short to judge.' };
    }
    if (sample === null) {
      return { action: 'ignored', why: 'Nothing voiced in it.' };
    }

    // A run that has gone cold starts again, so three odd mornings spread
    // over a fortnight do not add up to an intruder.
    if (this.#now() - this.#lastStrikeAt > RUN_EXPIRES_MS) this.#strikes = 0;

    const result = compare(this.#profile, sample, this.#threshold);

    if (result.matches) {
      this.#strikes = 0;
      return { action: 'pass' };
    }

    this.#strikes += 1;
    this.#lastStrikeAt = this.#now();

    if (this.#strikes < STRIKES_NEEDED) {
      // Deliberately not logged as a security event. It usually is not one.
      return { action: 'ignored', why: `${result.reason} Not enough to ask yet.` };
    }

    this.#challenging = true;
    this.#logger.info('Asking for the passcode: the voice has not matched.', {
      strikes: this.#strikes,
    });
    return { action: 'challenge', why: result.reason };
  }

  /**
   * The answer to the challenge.
   *
   * Returns what should happen. Locking is the caller's to do, because the
   * passcode and the session live there; this decides, it does not reach.
   */
  answered(correct: boolean): 'continue' | 'lock' {
    this.#challenging = false;
    this.#strikes = 0;

    if (correct) {
      this.#logger.info('Passcode accepted after a voice challenge.');
      return 'continue';
    }

    this.#logger.warn('Wrong passcode after a voice challenge. Locking.');
    return 'lock';
  }

  /** For the settings screen: how close to a challenge things are. */
  get strikes(): number {
    return this.#strikes;
  }
}
