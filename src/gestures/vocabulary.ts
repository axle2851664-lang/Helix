import { isClosed, STRAIGHT } from './measure.js';
import { LANDMARK, PINCH_RELEASE, distance, isOpen, isPinching, midpoint } from './recognize.js';
import type { Point2D, TrackedHand } from './types.js';

/**
 * The ten gestures, as pure functions over landmarks.
 *
 * Pure on purpose, and the same reason as `recognize.ts`: landmarks in, a
 * reading out. No camera, no timers, no DOM. Everything here is checked
 * against synthetic hands whose geometry is written by hand, so a threshold
 * can be argued about in a test instead of by waving at a webcam.
 *
 * WHAT THIS FILE DOES NOT DO. It does not decide that a gesture *happened*.
 * Every function below reports what the hand looks like in one frame, with a
 * confidence, and nothing more. One frame is not evidence - a hand passing
 * through a shape on its way somewhere else makes exactly the same landmarks
 * as a hand holding it. Turning readings into events is `GestureStability`'s
 * job, and it is deliberately a separate file so that neither half can be
 * tempted to do the other's work.
 *
 * CONFIDENCE IS A MARGIN, NOT A GUESS. Each reading scores how far the hand
 * is past the threshold rather than how certain some classifier feels, which
 * means it is a number with a meaning: 0 at the boundary, 1 when the shape is
 * unambiguous. The stability layer uses it to require a clear reading rather
 * than a borderline one, so the two halves agree about what "sure" means.
 */

/** Every gesture Victor knows. */
export type GestureName =
  | 'pinch'
  | 'two-hand-pinch'
  | 'double-pinch'
  | 'open-palm'
  | 'fist'
  | 'swipe'
  | 'rotate'
  | 'point'
  | 'pinch-hold'
  | 'palm-forward';

export interface Reading {
  /** Whether the hand is in this shape right now. */
  present: boolean;
  /** 0 at the threshold, 1 when unmistakable. Null when it cannot be judged. */
  confidence: number;
}

const NO: Reading = { present: false, confidence: 0 };
const TOGETHER = 0.62;
const SQUARE_ON = 0.8;

/**
 * How far past a threshold a value sits, as 0..1.
 *
 * `span` is how much further than the threshold counts as completely certain.
 * Linear rather than a curve: a curve would imply a precision about hand
 * geometry that 21 estimated points do not have.
 */
function margin(value: number, threshold: number, span: number, below = true): number {
  const past = below ? threshold - value : value - threshold;
  if (past <= 0) return 0;
  return Math.min(1, past / span);
}

/* ------------------------------------------------------------------ */
/* 1. Single-hand pinch                                                */
/* ------------------------------------------------------------------ */

/**
 * Thumb and index tip together on one hand.
 *
 * `engaged` carries the previous frame's answer so the hysteresis in
 * `recognize.ts` holds: a pinch that has started releases at a looser
 * threshold than it engaged at. Without it a hand hovering on the boundary
 * flickers, and whatever it is holding is dropped and re-grabbed.
 */
export function readPinch(hand: TrackedHand, engaged = false): Reading {
  if (hand.shape === null) return NO;
  if (!(hand.pinching ?? isPinching(hand.shape, engaged))) return NO;
  // Sure by how closed it is, and never nothing: it has been decided already.
  return { present: true, confidence: Math.max(0.2, margin(hand.shape.gap, PINCH_RELEASE, PINCH_RELEASE)) };
}

/**
 * How far the index tip must sit from the palm centre for a pinch to count,
 * as a fraction of hand span. Below this the hand is closed, not pinching.
 */

/** Where a pinch is, for anything being dragged by it. */
export function pinchPoint(hand: TrackedHand): Point2D {
  const thumb = hand.landmarks[LANDMARK.THUMB_TIP];
  const index = hand.landmarks[LANDMARK.INDEX_TIP];
  return thumb && index ? midpoint(thumb, index) : hand.palm;
}

/* ------------------------------------------------------------------ */
/* 2. Both-hands pinch                                                 */
/* ------------------------------------------------------------------ */

export interface TwoHandPinch extends Reading {
  /** Distance between the two pinch points. Drives scale. */
  separation: number | null;
  /** Angle between them in radians. Drives rotation. */
  angle: number | null;
}

/**
 * Both hands pinching at once, which is how a thing gets resized.
 *
 * Both must pass, and the reading is only as confident as the weaker hand -
 * a firm pinch beside a doubtful one is a doubtful two-handed pinch, and
 * averaging the two would hide exactly the case worth being careful about.
 */
export function readTwoHandPinch(
  hands: readonly TrackedHand[],
  engaged = false,
): TwoHandPinch {
  const [first, second] = hands;
  if (!first || !second) return { ...NO, separation: null, angle: null };

  const left = readPinch(first, engaged);
  const right = readPinch(second, engaged);
  if (!left.present || !right.present) return { ...NO, separation: null, angle: null };

  const a = pinchPoint(first);
  const b = pinchPoint(second);
  return {
    present: true,
    confidence: Math.min(left.confidence, right.confidence),
    separation: distance(a, b),
    angle: Math.atan2(b.y - a.y, b.x - a.x),
  };
}

/* ------------------------------------------------------------------ */
/* 4. Open palm                                                        */
/* ------------------------------------------------------------------ */

/**
 * All four fingers extended and the thumb clear of the index.
 *
 * Strict on purpose: this opens a menu, and a half-open hand on its way to a
 * pinch passes through something close to it.
 */
export function readOpenPalm(hand: TrackedHand): Reading {
  const { shape } = hand;
  if (hand.pinching === true || shape === null || !isOpen(shape)) return NO;
  // By the least straight finger. It is the one that would make it something else.
  return { present: true, confidence: Math.max(0.2, margin(Math.min(...shape.reach), STRAIGHT, 0.4, false)) };
}

/* ------------------------------------------------------------------ */
/* 5. Closed fist                                                      */
/* ------------------------------------------------------------------ */

/**
 * No fingers extended, and the tips gathered near the palm.
 *
 * The second test is what stops a hand seen end-on from reading as a fist:
 * edge-on, the tips project close to the wrist and the extension test fails
 * for every finger, but they are nowhere near the palm centre.
 */
export function readFist(hand: TrackedHand): Reading {
  const { shape } = hand;
  if (hand.pinching === true || shape === null || !isClosed(shape)) return NO;
  return { present: true, confidence: Math.max(0.2, margin(Math.max(...shape.reach), STRAIGHT, 0.4)) };
}

/* ------------------------------------------------------------------ */
/* 8. Index finger pointing                                            */
/* ------------------------------------------------------------------ */

/**
 * Index extended, the other three curled.
 *
 * The thumb is not tested. It sits wherever it likes when people point, and
 * requiring it tucked rejects most real pointing.
 */
export function readPoint(hand: TrackedHand): Reading {
  const { shape } = hand;
  if (hand.pinching === true || shape === null) return NO;
  const [index, ...others] = shape.reach;
  if (index < STRAIGHT || others.some((reach) => reach >= STRAIGHT)) return NO;
  return { present: true, confidence: Math.max(0.2, margin(index - Math.max(...others), 0.15, 0.5, false)) };
}

/** Where the index finger is aimed, for highlighting. */
export function pointTarget(hand: TrackedHand): Point2D | null {
  const tip = hand.landmarks[LANDMARK.INDEX_TIP];
  return tip ? { x: tip.x, y: tip.y } : null;
}

/* ------------------------------------------------------------------ */
/* 7. Two fingers, for rotation                                        */
/* ------------------------------------------------------------------ */

/**
 * Index and middle extended together, the other two curled: the shape you
 * make to turn something.
 *
 * WHY THIS IS NOT "POINT WITH TWO FINGERS". A point is one finger out of
 * four; this is two out of four, and the two have to be the *adjacent* two.
 * Index and pinky extended is a different shape entirely and must not rotate
 * anything.
 *
 * WHAT CARRIES THE ROTATION. Not the fingers moving in a circle - that is
 * what it looks like from outside, but what the landmarks actually show is
 * the whole pair swinging about the knuckles. So the angle is measured from
 * the index knuckle to the midpoint of the two tips: a line that lies along
 * the fingers and turns with the wrist. Measuring a single fingertip against
 * the palm centre would also turn, but it wobbles with every small flex of
 * that one finger, and a rotation that jitters while the hand is still is
 * worse than none.
 *
 * It deliberately shares no code with `readPoint`. The two shapes are
 * neighbours and the exclusivity test checks they never both read true, which
 * only means anything while they are judged independently.
 */
export function readTwoFinger(hand: TrackedHand): Reading {
  const { shape } = hand;
  if (hand.pinching === true || shape === null) return NO;
  const [index, middle, ring, little] = shape.reach;
  if (index < STRAIGHT || middle < STRAIGHT || ring >= STRAIGHT || little >= STRAIGHT) return NO;
  // Together, and not a V: a peace sign is the same fingers.
  if (shape.tipsApart > TOGETHER) return NO;
  return { present: true, confidence: Math.max(0.2, margin(Math.min(index, middle), STRAIGHT, 0.4, false)) };
}

/**
 * The angle the two fingers lie along, in radians, or null.
 *
 * From the index knuckle to the midpoint of the tips - see above for why not
 * from the palm, and not from one tip.
 *
 * The value is an absolute bearing, not a delta. Turning it into "how far has
 * this rotated" needs a previous frame to compare against, and that is the
 * stability layer's business: anything stateful here would make this file
 * untestable against a single synthetic hand.
 */
export function twoFingerAngle(hand: TrackedHand): number | null {
  return hand.shape?.turn ?? null;
}

/**
 * The smaller way round between two bearings, in radians.
 *
 * Wrists cross the discontinuity at pi all the time - a hand turning through
 * vertical does it - and subtracting the raw angles there gives very nearly a
 * full turn in the wrong direction. An object that spins 350 degrees because
 * a wrist moved two is the bug this exists to prevent.
 */
export function angleDelta(from: number, to: number): number {
  let delta = to - from;
  while (delta > Math.PI) delta -= 2 * Math.PI;
  while (delta < -Math.PI) delta += 2 * Math.PI;
  return delta;
}

/* ------------------------------------------------------------------ */
/* 10. Palm facing the camera                                          */
/* ------------------------------------------------------------------ */

/**
 * An open hand turned towards the lens, which opens Victor.
 *
 * Distinguished from an open palm held edge-on by area rather than by depth.
 * MediaPipe's z is relative and noisy; the projected spread of the knuckles
 * is not. A hand facing the camera projects a wide quadrilateral between
 * index and pinky knuckles; the same hand turned ninety degrees projects a
 * narrow one, whatever z says.
 */
export function readPalmForward(hand: TrackedHand): Reading {
  const open = readOpenPalm(hand);
  const facing = hand.shape?.facing ?? 0;
  // Square on, or near it. Measured in depth, which a hand turned edge-on
  // cannot hide from by being narrow or wide.
  if (!open.present || facing < SQUARE_ON) return NO;
  return { present: true, confidence: Math.min(open.confidence, Math.max(0.2, margin(facing, SQUARE_ON, 1 - SQUARE_ON, false))) };
}
