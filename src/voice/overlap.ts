import { MAX_SILENT_WAIT_MS, SPEECH_FLOOR, SilenceDetector } from './silence.js';

/**
 * Telling somebody talking over Victor from Victor himself.
 *
 * On loudspeakers the microphone hears both. The browser takes most of him out
 * and never all of it, so what is left is learnt as he speaks: how loud the
 * microphone is for how loud he is. A person is what is well above that, and
 * goes on for longer than a click or a knock.
 *
 * It errs towards letting him finish. Being talked over by somebody he did not
 * notice is a nuisance, and stopping at his own echo makes him useless.
 */

/** Loud enough to be somebody, with him silent. Above the ordinary floor. */
const FLOOR = SPEECH_FLOOR * 1.7;
const MARGIN = 1.8;
/**
 * This long since it began, with this much of it loud, before he stops. A word
 * is not loud all through: "wait" is two sounds with a dip between them, and a
 * knock is one.
 */
const SPAN_MS = 220;
const LOUD_MS = 140;
/** A gap this long and it was not a sentence starting. */
const GAP_MS = 220;
/** He takes this long to reach the microphone and die away. */
const TAIL_MS = 300;
/** Listened to before anything is believed: the browser is still learning too. */
const LEARN_MS = 500;
const AUDIBLE = 0.06;

export type Overlap = 'quiet' | 'maybe' | 'talking';

export class OverlapDetector {
  /** How loud the microphone is for how loud he is. Kept for the whole call. */
  #leak = 0;
  #learnt = 0;
  #own: Array<{ at: number; level: number }> = [];
  #loudMs = 0;
  #loudAt: number | null = null;
  #since: number | null = null;
  #last: number | null = null;
  #peak = 0;

  /** A new sentence of his, or the same one after a pause. */
  begin(): void {
    this.#own = [];
    this.#loudMs = 0;
    this.#loudAt = null;
    this.#since = null;
    this.#last = null;
    this.#peak = 0;
  }

  /** He has a different voice, or it comes from somewhere else. */
  forget(): void {
    this.#leak = 0;
    this.#learnt = 0;
    this.begin();
  }

  /** It was him after all. Harder to convince from here on. */
  mistaken(): void {
    this.#leak = Math.max(this.#leak * 1.6, 0.02);
  }

  /** `mic` and `own` are how loud each is, and `at` is when. */
  push(mic: number, own: number, at: number): Overlap {
    const passed = this.#last === null ? 0 : Math.min(200, Math.max(0, at - this.#last));
    this.#last = at;
    this.#own.push({ at, level: own });
    while (this.#own[0] !== undefined && at - this.#own[0].at > TAIL_MS) this.#own.shift();
    const loudest = this.#own.reduce((most, one) => Math.max(most, one.level), 0);
    const ratio = loudest > AUDIBLE ? mic / loudest : 0;

    if (loudest > AUDIBLE && this.#learnt < LEARN_MS) {
      this.#learnt += passed;
      this.#leak = Math.max(this.#leak, ratio);
      return 'quiet';
    }

    if (mic > Math.max(FLOOR, this.#leak * loudest * MARGIN + SPEECH_FLOOR / 2)) {
      this.#loudMs += passed;
      this.#loudAt = at;
      this.#since ??= at - passed;
      this.#peak = Math.max(this.#peak, ratio);
      return at - this.#since >= SPAN_MS && this.#loudMs >= LOUD_MS ? 'talking' : 'maybe';
    }
    if (this.#loudAt !== null) {
      if (at - this.#loudAt <= GAP_MS) return 'maybe';
      // It came to nothing. If it was near what comes back of him, it was him,
      // and is learnt from. A knock is far above that and teaches nothing: it
      // used to leave him deaf to the next few words.
      if (this.#peak < Math.max(this.#leak, 0.01) * 4) this.#leak = Math.max(this.#leak, this.#peak * 0.6);
      this.#loudAt = null;
      this.#since = null;
      this.#loudMs = 0;
      this.#peak = 0;
    }
    if (loudest > AUDIBLE) this.#leak = Math.max(this.#leak * 0.99, ratio);
    return 'quiet';
  }
}

/** Listening while he speaks. What the recorder needs to know about it. */
export interface TalkOver {
  /** How loud the microphone is now, and whether that is somebody. */
  push(level: number, at: number): Overlap;
  /** He has got to the end, so this is ordinary listening from here. */
  done(): boolean;
  /** Listening has begun in earnest, because of them or because he is done. */
  began(because: 'talking' | 'done'): void;
  /** How long they went on after he stopped. None of that can be him. */
  settled(afterMs: number): void;
}

/** He is silent this soon after being stopped, echo and all. */
const CLEAR_MS = 160;
/** Shorter than usual: a "wait" is answered by silence, not by a reply. */
const OVER_HOLD_MS = 950;

/**
 * When a turn begins and ends, from the level alone. No microphone in here.
 *
 * `record` says whether what is being heard should be kept. Until somebody
 * might be talking nothing is, and if they were not it is thrown away.
 */
export class TurnTimer {
  readonly #over: TalkOver | undefined;
  #detector: SilenceDetector | null;
  #stoppedAt: number | null = null;
  #afterMs = 0;
  #last: number | null = null;

  constructor(over?: TalkOver) {
    this.#over = over;
    this.#detector = over === undefined ? new SilenceDetector() : null;
  }

  push(level: number, at: number): { record: boolean; end: 'silence' | 'no-speech' | 'too-long' | null } {
    const over = this.#over;
    if (this.#detector === null && over !== undefined) {
      if (over.done()) {
        this.#detector = new SilenceDetector({ maxSilentWaitMs: MAX_SILENT_WAIT_MS });
        over.began('done');
      } else {
        const heard = over.push(level, at);
        if (heard !== 'talking') return { record: heard === 'maybe', end: null };
        // They have been talking already, so there is nothing to wait for.
        this.#detector = new SilenceDetector({ holdMs: OVER_HOLD_MS, minSpeechMs: 0 });
        this.#stoppedAt = at;
        over.began('talking');
      }
    }
    if (this.#stoppedAt !== null && at - this.#stoppedAt > CLEAR_MS && level >= SPEECH_FLOOR) {
      this.#afterMs += Math.min(200, at - (this.#last ?? at));
    }
    this.#last = at;
    const verdict = this.#detector?.push(level, at);
    if (verdict?.end !== true) return { record: true, end: null };
    if (this.#stoppedAt !== null) over?.settled(this.#afterMs);
    return { record: true, end: verdict.reason };
  }
}
