import { MIN_UTTERANCE_MS, compare, profileFrom, type Voiceprint } from './voiceprint.js';

/**
 * Teaching Victor a voice.
 *
 * Several phrases rather than one, the way Siri does it, and for the same
 * reason: a profile built from a single sentence is a profile *of that
 * sentence*. It learns the handful of vowels in it and then challenges the
 * owner the first time they say something with different ones. The phrases
 * below are chosen to move around the mouth - front and back vowels, hard
 * consonants, an "ee" and an "oo" - so what is learnt is the voice rather
 * than one thing it said.
 *
 * WHAT A TAKE HAS TO PASS. Three things, and each exists because of a
 * specific way enrolment goes wrong and poisons the profile for months:
 *
 *   LONG ENOUGH. A clipped recording is mostly silence and one syllable.
 *
 *   SOMETHING VOICED IN IT. A muted microphone produces a perfectly valid
 *   recording of nothing, and nothing has no pitch. Accepting it would
 *   build a profile out of room tone.
 *
 *   LIKE THE OTHER TAKES. Checked from the second one onwards. If someone
 *   else answers, or a door goes, or the phrase is read by the wrong
 *   person as a joke, that take is refused rather than averaged in. A
 *   profile with a stranger blended into it is worse than no profile: it
 *   accepts them and it drifts away from the owner.
 */

/**
 * What to say. Deliberately ordinary sentences, not a passphrase.
 *
 * Nothing here is secret and none of it is checked against what was
 * actually said - the words are a way to get a person talking for a few
 * seconds. Making them secret would imply the phrase is the credential,
 * which it is not; the passcode is.
 */
export const PHRASES: readonly string[] = [
  'Good morning Victor, what does today look like',
  'Remember that I prefer the blue room before three',
  'Could you queue up the usual evening music',
  'The quick brown fox jumps over the lazy dog',
  'Show me who is free to meet on Thursday',
];

/** Takes needed before a profile is built. */
export const TAKES_NEEDED = PHRASES.length;

/** How far a take may sit from the ones before it. Looser than the guard. */
export const TAKE_CONSISTENCY = 1.6;

export type TakeResult =
  | { accepted: true; remaining: number }
  | { accepted: false; why: string };

export interface EnrolmentState {
  /** The phrase to show now, or null when there are none left. */
  phrase: string | null;
  index: number;
  total: number;
  done: boolean;
}

export class Enrolment {
  readonly #rate: number;
  readonly #takes: Float32Array[] = [];
  #running: Voiceprint | null = null;

  constructor(sampleRate: number) {
    this.#rate = sampleRate;
  }

  get state(): EnrolmentState {
    const index = this.#takes.length;
    return {
      phrase: PHRASES[index] ?? null,
      index,
      total: TAKES_NEEDED,
      done: index >= TAKES_NEEDED,
    };
  }

  /** Throw away everything and start over. */
  reset(): void {
    this.#takes.length = 0;
    this.#running = null;
  }

  /**
   * Offer one recording.
   *
   * Refusing is normal and is not an error: the message says what to do
   * differently, and the same phrase is asked for again.
   */
  take(samples: Float32Array, durationMs: number): TakeResult {
    if (durationMs < MIN_UTTERANCE_MS) {
      return { accepted: false, why: 'That was too short. Say the whole phrase.' };
    }

    const profile = profileFrom([samples], this.#rate);
    if (profile === null) {
      return {
        accepted: false,
        why: 'I could not hear a voice in that. Check the microphone and try again.',
      };
    }

    /*
      From the second take on, it has to resemble the first ones.

      This is the check that keeps a stranger, a slammed door or a
      television out of the profile. Looser than the threshold the guard
      uses day to day, because reading five different sentences does move
      a voice around, and being refused repeatedly during setup is how
      somebody gives up on the feature.
    */
    if (this.#running !== null) {
      const against = compare(this.#running, profile, TAKE_CONSISTENCY);
      if (!against.matches) {
        return {
          accepted: false,
          why: 'That did not sound like the earlier recordings. Let us do that one again.',
        };
      }
    }

    this.#takes.push(samples);
    this.#running = profileFrom(this.#takes, this.#rate);

    return { accepted: true, remaining: Math.max(0, TAKES_NEEDED - this.#takes.length) };
  }

  /**
   * The finished profile, or null if there are not enough takes yet.
   *
   * Built from every take together rather than averaged from each take's
   * own profile: a frame from a short recording should not count for more
   * than a frame from a long one simply because it had fewer to share
   * with.
   */
  finish(): Voiceprint | null {
    if (this.#takes.length < TAKES_NEEDED) return null;
    return profileFrom(this.#takes, this.#rate);
  }
}
