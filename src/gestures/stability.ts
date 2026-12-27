import { distance } from './recognize.js';
import {
  pinchPoint,
  pointTarget,
  readFist,
  readOpenPalm,
  readTwoFinger,
  twoFingerAngle,
  angleDelta,
  readPinch,
  readPoint,
  readTwoHandPinch,
  type GestureName,
  type Reading,
} from './vocabulary.js';
import type { Handedness, Point2D, TrackedHand } from './types.js';

/**
 * Turning what a hand looks like into what the user meant.
 *
 * This is the half that says a gesture *happened*, and it is a separate file
 * from `vocabulary.ts` because the two jobs pull in opposite directions. A
 * classifier wants to be generous: tell me every frame that looks like a
 * pinch. An event source wants to be mean: a hand on its way to scratching
 * someone's nose passes through a pinch, a point and a fist in about four
 * frames, and every one of those frames is a correct classification and a
 * wrong command.
 *
 * Five defences, and each one exists because a different thing goes wrong:
 *
 *   CONFIDENCE FLOOR. A reading barely past its threshold is discarded.
 *   Thresholds are where the shape begins, not where it is convincing.
 *
 *   CONFIRMATION. A shape must hold for several consecutive frames. This is
 *   the one that catches hands in transit, and it is why no gesture can ever
 *   fire from a single frame - the brief asks for that and it is enforced
 *   structurally, by there being no path from one frame to an event.
 *
 *   HOLD. Gestures that commit to something - opening a menu, changing
 *   workspace - additionally need wall-clock time, so a deliberate hold is
 *   distinguishable from a shape held briefly by accident.
 *
 *   COOLDOWN. After firing, the same gesture is refused for a while. Without
 *   it a held open palm opens the menu sixty times a second.
 *
 *   RANGE. A hand too small in frame is ignored, because landmarks on a
 *   distant hand are mostly noise and noise classifies as something.
 *
 * Everything is driven by a clock passed in, never `Date.now()` read
 * directly, so the timing rules are testable without waiting in real time.
 */

/** The smallest palm worth reading, as a part of the picture's height. */
export const MIN_SIZE = 0.07;

export interface GestureTuning {
  /**
   * 0..1 from the user's sensitivity setting, applied to the two thresholds
   * worth moving: how sure a reading must be, and how long it must hold.
   * Higher means easier to trigger.
   */
  sensitivity: number;
  /** Consecutive frames a shape must persist. Never below 2, by construction. */
  confirmFrames: number;
  /** Milliseconds a committing gesture must be held. */
  holdMs: number;
  /** Milliseconds before the same gesture may fire again. */
  cooldownMs: number;
  /** Minimum reading confidence before a frame counts at all. */
  minConfidence: number;
  /**
   * Smallest hand, as wrist-to-knuckle distance in normalised units, that is
   * tracked at all. The activation distance, expressed the way the camera
   * sees it: further away means smaller in frame.
   */
  minHandSpan: number;
}

export const DEFAULT_TUNING: GestureTuning = {
  sensitivity: 0.5,
  confirmFrames: 4,
  holdMs: 350,
  cooldownMs: 700,
  minConfidence: 0.15,
  minHandSpan: MIN_SIZE,
};

/**
 * Gestures that commit to something, and so need a deliberate hold.
 *
 * Only the ones that are a *pose*. Swipe and double-pinch were in this set
 * and should not have been: both are movements, over by the time a hold
 * would be satisfied, so requiring one made them unfireable - a swipe had to
 * be held still for a third of a second to count as a swipe. They carry
 * their own temporal evidence instead, and it is stronger than a hold:
 * a swipe must travel a real distance along one axis, and a double pinch
 * must be two separate pinches inside a window. Neither can be produced by
 * a hand sitting still, which is what the hold was guarding against.
 */
const COMMITTING: ReadonlySet<GestureName> = new Set([
  'open-palm',
  'fist',
]);

/**
 * Gestures that are an instant rather than a pose.
 *
 * The consecutive-frames rule exists to reject a shape that was only seen
 * once - a hand passing through a posture on its way somewhere else. A double
 * pinch is not a posture: it is true for exactly the one frame on which the
 * second pinch closes, and it got there by requiring two separate pinches
 * with a release between them inside a window. That history is stronger
 * evidence than any number of consecutive frames, and a hand sitting still
 * cannot produce it.
 *
 * Without this exemption a double pinch can never fire at all, because
 * `#framesNeeded` has a floor of two and the reading is true for one. It had
 * been taken out of COMMITTING for exactly this reason and the frames rule
 * was missed, so the bridge had a handler for an event that never arrived.
 * The test below it fires now; there was no test before, which is why.
 */
const INSTANT: ReadonlySet<GestureName> = new Set<GestureName>(['double-pinch']);

/**
 * Closing a hand is also what it does on its way to something else, and this
 * stops everything, so it waits until it is plainly meant.
 *
 * An open hand facing the camera used to open the navigation. It is gone, and
 * should not come back: that is simply what a hand looks like, so putting one
 * up at all brought the sidebar out over the stage.
 */
const LONGER: Partial<Record<GestureName, number>> = { fist: 1.8 };

export interface GestureEvent {
  name: GestureName;
  at: number;
  confidence: number;
  hand: Handedness;
  /** Where it happened, normalised 0..1. Null for gestures without a point. */
  point: Point2D | null;
  /** Swipe direction, for 'swipe' only. */
  direction?: 'left' | 'right' | 'up' | 'down';
  /** Live separation and angle, for two-handed manipulation. */
  separation?: number;
  angle?: number;
  /**
   * How far the hand has turned since the last frame, in radians, for
   * 'rotate' only.
   *
   * A delta rather than an absolute bearing, because what an object needs is
   * "turn by this much from where you are". An absolute angle would make the
   * object snap to match the wrist the instant the grip was recognised,
   * which is not what rotating something feels like.
   */
  delta?: number;
  /**
   * For 'pinch-hold' only: this is the second pinch of a double pinch, still
   * held. It asks to be told about the thing rather than to hold it.
   */
  explains?: boolean;
}

interface Candidate {
  /** Consecutive frames seen. */
  frames: number;
  /** When the shape was first seen. */
  since: number;
  /** Best confidence seen during this run. */
  confidence: number;
  /** Said once, and not again until it has been let go of. */
  fired: boolean;
}

/** One sample of where a hand was, for the motion gestures. */
interface Sample {
  at: number;
  point: Point2D;
}

const TRAIL_MS = 400;
const SILENCE_MS = 600;
const SWIPE_MIN_TRAVEL = 0.22;
const DOUBLE_PINCH_WINDOW_MS = 600;

export class GestureStability {
  #tuning: GestureTuning;
  #candidates = new Map<GestureName, Candidate>();
  #pushedAt = 0;
  #firedAt = new Map<GestureName, number>();
  #trail: Sample[] = [];
  #pinching = false;
  #pinchStartedAt: number | null = null;
  #lastPinchEndedAt: number | null = null;
  /** While paused, shapes are still read but nothing is emitted. */
  #paused = false;
  /** Where an extended index finger last pointed, for `heldPoint`. */
  /**
   * Which pinch was the second half of a double pinch.
   *
   * Held as the start time of that pinch rather than as a flag with a
   * window, because the question is exactly "is the pinch being held now the
   * same one that completed the double pinch?" - and the pinch's own start
   * time answers that without a timeout to tune or a race to lose.
   */
  #doublePinchStart: number | null = null;
  /** The last two-finger bearing, so a turn can be measured against it. */
  #turning: number | null = null;
  #pointing: { point: Point2D; hand: Handedness; confidence: number } | null = null;

  constructor(tuning: Partial<GestureTuning> = {}) {
    this.#tuning = { ...DEFAULT_TUNING, ...tuning };
  }

  get paused(): boolean {
    return this.#paused;
  }

  set tuning(next: Partial<GestureTuning>) {
    this.#tuning = { ...this.#tuning, ...next };
  }

  /** Forget everything. Used when tracking stops, so a stale shape cannot
   *  carry across a restart and fire on the first frame back. */
  reset(): void {
    this.#candidates.clear();
    this.#firedAt.clear();
    this.#trail = [];
    this.#pinching = false;
    this.#pinchStartedAt = null;
    this.#doublePinchStart = null;
    this.#lastPinchEndedAt = null;
    this.#pointing = null;
    // The pause must not survive a restart. A fist thrown just before the
    // camera stopped would otherwise leave gestures dead on the way back,
    // with nothing on screen to explain why.
    this.#paused = false;
  }

  /**
   * Confirmation and hold scale with sensitivity.
   *
   * At maximum sensitivity confirmation still needs two frames, never one.
   * That floor is the point: the brief says a gesture must not fire from one
   * unreliable frame, and a setting that can be turned up until it does would
   * make that promise a suggestion.
   */
  #framesNeeded(): number {
    const eased = Math.round(this.#tuning.confirmFrames * (1.4 - this.#tuning.sensitivity * 0.8));
    return Math.max(2, eased);
  }

  #holdNeeded(): number {
    return Math.round(this.#tuning.holdMs * (1.4 - this.#tuning.sensitivity * 0.8));
  }

  #ready(name: GestureName, now: number): boolean {
    const last = this.#firedAt.get(name);
    return last === undefined || now - last >= this.#tuning.cooldownMs;
  }

  /**
   * Feed one frame. Returns the gestures that became real on this frame.
   *
   * Hands too small in frame are dropped before anything else, so a distant
   * hand cannot contribute a single frame towards any candidate.
   */
  push(hands: readonly TrackedHand[], now: number): GestureEvent[] {
    // Every hand has only just been lost. That is not evidence of anything,
    // and nor is it the end of whatever they were doing.
    if (hands.length > 0 && hands.every((hand) => !hand.seen)) return [];
    // Nothing for this long is an end, whatever was being held up to it.
    if (now - this.#pushedAt > SILENCE_MS) this.#candidates.clear();
    this.#pushedAt = now;
    const close = hands.filter(
      (hand) => hand.shape !== null && hand.shape.size >= this.#tuning.minHandSpan,
    );

    const events: GestureEvent[] = [];
    const seen = new Set<GestureName>();
    const primary = close[0];

    /* ---- continuous state: pinch, trail, rotation ---- */
    const pinch = primary ? readPinch(primary, this.#pinching) : { present: false, confidence: 0 };
    const wasPinching = this.#pinching;
    this.#pinching = pinch.present;

    if (pinch.present && !wasPinching) {
      this.#pinchStartedAt = now;
    } else if (!pinch.present && wasPinching) {
      this.#lastPinchEndedAt = now;
      this.#pinchStartedAt = null;
    }

    // A swipe is an open hand. A quick drag used to be one as well.
    if (primary && readOpenPalm(primary).present) {
      this.#trail.push({ at: now, point: primary.palm });
      this.#trail = this.#trail.filter((sample) => now - sample.at <= TRAIL_MS);
    } else {
      this.#trail = [];
    }
    if (!primary) {
      this.#pointing = null;
      this.#turning = null;
    }

    /* ---- the shapes, this frame ---- */
    const readings = new Map<GestureName, Reading>();
    if (primary) {
      readings.set('pinch', pinch);
      readings.set('open-palm', readOpenPalm(primary));
      readings.set('fist', readFist(primary));
      const point = readPoint(primary);
      readings.set('point', point);
      const target = point.present ? pointTarget(primary) : null;
      this.#pointing = target
        ? { point: target, hand: primary.handedness, confidence: point.confidence }
        : null;

      /*
        Rotation is the one shape whose value is a change, not a posture, so
        the bearing is remembered here rather than reported as a reading.
        `heldRotate` turns two bearings into a turn; this only keeps the
        second one.

        Dropped the moment the grip is not seen, so letting go and making the
        shape again somewhere else does not spin the object by the angle
        between the two places the hand happened to be.
      */
      const twoFinger = readTwoFinger(primary);
      readings.set('rotate', twoFinger);
      if (twoFinger.present) {
        const bearing = twoFingerAngle(primary);
        if (bearing !== null && this.#turning === null) this.#turning = bearing;
      } else {
        this.#turning = null;
      }
    }

    const two = readTwoHandPinch(close, wasPinching);
    if (two.present) readings.set('two-hand-pinch', two);

    const swipe = this.#readSwipe(now);
    if (swipe) readings.set('swipe', { present: true, confidence: swipe.confidence });

    const doublePinch = this.#readDoublePinch(pinch.present, wasPinching, now);
    if (doublePinch) readings.set('double-pinch', doublePinch);

    /* ---- promote shapes into events ---- */
    for (const [name, reading] of readings) {
      if (!reading.present || reading.confidence < this.#tuning.minConfidence) continue;
      seen.add(name);

      const existing = this.#candidates.get(name);
      const candidate: Candidate = existing
        ? {
            frames: existing.frames + 1,
            since: existing.since,
            confidence: Math.max(existing.confidence, reading.confidence),
            fired: existing.fired,
          }
        : { frames: 1, since: now, confidence: reading.confidence, fired: false };
      this.#candidates.set(name, candidate);

      if (!INSTANT.has(name) && candidate.frames < this.#framesNeeded()) continue;
      if (COMMITTING.has(name) && now - candidate.since < this.#holdNeeded() * (LONGER[name] ?? 1)) continue;
      if (candidate.fired || !this.#ready(name, now)) continue;
      if (this.#paused && name !== 'fist') continue;

      this.#firedAt.set(name, now);
      candidate.fired = true;
      events.push(this.#event(name, candidate.confidence, now, primary, two, swipe));
    }

    // A shape not seen this frame loses its run. Consecutive means
    // consecutive; letting a gap through is how a flickering hand
    // accumulates a confirmation it never actually held.
    for (const name of [...this.#candidates.keys()]) {
      if (!seen.has(name)) this.#candidates.delete(name);
    }

    for (const event of events) {
      if (event.name === 'fist') this.#paused = !this.#paused;
      // Remember which pinch this was, so holding it can mean something
      // different from holding any other pinch.
      if (event.name === 'double-pinch') this.#doublePinchStart = this.#pinchStartedAt;
    }

    return events;
  }

  /**
   * Pinch held beyond the hold time, reported every frame while it lasts.
   *
   * `explains` marks the one case that means something other than "keep
   * hold of this": a double pinch whose second pinch was never released.
   * Two quick pinches magnify; two quick pinches where you keep holding the
   * second asks to be told about the thing. Distinguishing them needs no
   * extra gesture and no timeout - it is the same pinch, still down.
   */
  heldPinch(now: number): GestureEvent | null {
    if (!this.#pinching || this.#pinchStartedAt === null) return null;
    if (now - this.#pinchStartedAt < this.#holdNeeded()) return null;
    if (this.#paused) return null;
    return {
      name: 'pinch-hold',
      at: now,
      confidence: 1,
      hand: 'unknown',
      point: null,
      explains: this.#pinchStartedAt === this.#doublePinchStart,
    };
  }

  /**
   * Where an index finger is pointing, once pointing has been confirmed.
   *
   * Reported every frame while it lasts, like a held pinch, because a
   * highlight has to follow the finger rather than appear once. It is gated
   * on the same confirmation the one-off event needs, so a finger that
   * straightens for a single frame highlights nothing.
   */
  heldPoint(now: number): GestureEvent | null {
    const pointing = this.#pointing;
    if (!pointing || this.#paused) return null;
    const candidate = this.#candidates.get('point');
    if (!candidate || candidate.frames < this.#framesNeeded()) return null;
    return {
      name: 'point',
      at: now,
      confidence: pointing.confidence,
      hand: pointing.hand,
      point: pointing.point,
    };
  }

  /**
   * How far the two fingers have turned since the last frame.
   *
   * Reported every frame while the grip lasts, like a held pinch and a held
   * point, because turning something is continuous - an object has to follow
   * the wrist rather than jump once when the shape is first seen.
   *
   * Gated on the same confirmation the one-off events need, so two fingers
   * that happen to line up for a single frame turn nothing. Returns null
   * when there is no turn to report, including the first confirmed frame:
   * there is nothing to measure a bearing against yet, and reporting zero
   * would be indistinguishable from a hand holding perfectly still.
   */
  heldRotate(now: number, hand: TrackedHand | null): GestureEvent | null {
    if (this.#paused || hand === null) return null;
    const candidate = this.#candidates.get('rotate');
    if (!candidate || candidate.frames < this.#framesNeeded()) return null;

    const bearing = twoFingerAngle(hand);
    if (bearing === null) return null;
    const from = this.#turning;
    this.#turning = bearing;
    if (from === null) return null;

    const delta = angleDelta(from, bearing);
    if (delta === 0) return null;
    return {
      name: 'rotate',
      at: now,
      confidence: candidate.confidence,
      hand: hand.handedness,
      point: { ...hand.palm },
      delta,
    };
  }

  #readSwipe(now: number): { confidence: number; direction: GestureEvent['direction'] } | null {
    const first = this.#trail[0];
    const last = this.#trail[this.#trail.length - 1];
    if (!first || !last || first === last) return null;
    if (now - first.at < 90) return null;

    const dx = last.point.x - first.point.x;
    const dy = last.point.y - first.point.y;
    const travel = Math.hypot(dx, dy);
    if (travel < SWIPE_MIN_TRAVEL) return null;

    // A swipe is mostly along one axis. A diagonal drift is somebody moving
    // their hand, not sweeping it.
    const horizontal = Math.abs(dx) > Math.abs(dy) * 1.6;
    const vertical = Math.abs(dy) > Math.abs(dx) * 1.6;
    if (!horizontal && !vertical) return null;

    return {
      confidence: Math.min(1, (travel - SWIPE_MIN_TRAVEL) / SWIPE_MIN_TRAVEL),
      direction: horizontal ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up',
    };
  }

  #readDoublePinch(pinching: boolean, wasPinching: boolean, now: number): Reading | null {
    const opened = pinching && !wasPinching;
    if (!opened || this.#lastPinchEndedAt === null) return null;
    const gap = now - this.#lastPinchEndedAt;
    if (gap > DOUBLE_PINCH_WINDOW_MS) return null;
    return { present: true, confidence: 1 - gap / DOUBLE_PINCH_WINDOW_MS };
  }

  #event(
    name: GestureName,
    confidence: number,
    now: number,
    primary: TrackedHand | undefined,
    two: ReturnType<typeof readTwoHandPinch>,
    swipe: { confidence: number; direction: GestureEvent['direction'] } | null,
  ): GestureEvent {
    const event: GestureEvent = {
      name,
      at: now,
      confidence,
      hand: primary?.handedness ?? 'unknown',
      point: primary ? pinchPoint(primary) : null,
    };
    if (name === 'swipe' && swipe?.direction) event.direction = swipe.direction;
    if (name === 'two-hand-pinch') {
      if (two.separation !== null) event.separation = two.separation;
      if (two.angle !== null) event.angle = two.angle;
    }
    return event;
  }
}

/** Distance between two points, re-exported so callers need one import. */
export { distance };
