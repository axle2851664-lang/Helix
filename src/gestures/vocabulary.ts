import { LANDMARK, PINCH_ENGAGE, PINCH_RELEASE, distance, extendedFingerCount, fingerExtended, handSpan, midpoint, pinchDistance, indexIsReaching } from './recognize.js';
import type { Point2D, Point3D, TrackedHand } from './types.js';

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
  const d = pinchDistance(hand.landmarks);
  if (d === null) return NO;
  const threshold = engaged ? PINCH_RELEASE : PINCH_ENGAGE;
  if (d >= threshold) return NO;

  /*
    A fist is not a pinch, and by thumb-to-index distance alone it is
    indistinguishable from one.

    Curl your fingers and the thumb tip ends up right beside the index tip -
    which is exactly what a pinch measures. The exclusivity test caught this:
    a closed hand read as both, so the gesture meant to *pause* interaction
    would also have grabbed whatever was under it.

    What separates them is where the index tip went. In a pinch it is out at
    the thumb, well clear of the palm; in a fist it is folded back against
    it. So the tip has to be a reasonable fraction of the hand's own span
    away from the palm centre - which is scale-free, like everything else
    here, and does not care how the hand is rotated.
  */
  // A fist puts the thumb beside the index too, so the gap alone is not a
  // pinch. The index must not be folded into the palm - see indexIsReaching.
  if (!indexIsReaching(hand.landmarks)) return NO;

  return { present: true, confidence: margin(d, threshold, threshold) };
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
  const extended = extendedFingerCount(hand.landmarks);
  if (extended < 4) return NO;
  const d = pinchDistance(hand.landmarks);
  if (d === null || d <= PINCH_RELEASE) return NO;
  return { present: true, confidence: margin(d, PINCH_RELEASE, PINCH_RELEASE, false) };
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
  if (extendedFingerCount(hand.landmarks) > 0) return NO;

  const span = handSpan(hand.landmarks);
  const tips = [
    LANDMARK.INDEX_TIP,
    LANDMARK.MIDDLE_TIP,
    LANDMARK.RING_TIP,
    LANDMARK.PINKY_TIP,
  ]
    .map((index) => hand.landmarks[index])
    .filter((point): point is Point3D => point !== undefined);
  if (tips.length < 4) return NO;

  const furthest = Math.max(...tips.map((tip) => distance(tip, hand.palm) / span));
  const LIMIT = 0.9;
  if (furthest >= LIMIT) return NO;
  return { present: true, confidence: margin(furthest, LIMIT, LIMIT) };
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
  const index = fingerExtended(hand.landmarks, LANDMARK.INDEX_TIP, LANDMARK.INDEX_PIP);
  if (!index) return NO;

  const others = [
    [LANDMARK.MIDDLE_TIP, LANDMARK.MIDDLE_PIP],
    [LANDMARK.RING_TIP, LANDMARK.RING_PIP],
    [LANDMARK.PINKY_TIP, LANDMARK.PINKY_PIP],
  ] as const;
  const curled = others.filter(([tip, pip]) => !fingerExtended(hand.landmarks, tip, pip)).length;
  if (curled < 3) return NO;

  // How far the index reaches past the curled fingers, as the margin: a
  // barely-straightened finger beside three curled ones is a weak point.
  const span = handSpan(hand.landmarks);
  const tip = hand.landmarks[LANDMARK.INDEX_TIP];
  const wrist = hand.landmarks[LANDMARK.WRIST];
  if (!tip || !wrist) return NO;
  const reach = distance(tip, wrist) / span;
  return { present: true, confidence: margin(reach, 1.4, 0.6, false) };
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
  const index = fingerExtended(hand.landmarks, LANDMARK.INDEX_TIP, LANDMARK.INDEX_PIP);
  const middle = fingerExtended(hand.landmarks, LANDMARK.MIDDLE_TIP, LANDMARK.MIDDLE_PIP);
  if (!index || !middle) return NO;

  const ring = fingerExtended(hand.landmarks, LANDMARK.RING_TIP, LANDMARK.RING_PIP);
  const pinky = fingerExtended(hand.landmarks, LANDMARK.PINKY_TIP, LANDMARK.PINKY_PIP);
  if (ring || pinky) return NO;

  const span = handSpan(hand.landmarks);
  const indexTip = hand.landmarks[LANDMARK.INDEX_TIP];
  const middleTip = hand.landmarks[LANDMARK.MIDDLE_TIP];
  const wrist = hand.landmarks[LANDMARK.WRIST];
  if (!indexTip || !middleTip || !wrist || span <= 0) return NO;

  /*
    The two fingers have to be together, not splayed.

    A peace sign and a rotation grip are the same four-finger pattern, and
    the thing that separates them is the gap between the two tips. Left in,
    every V-sign at the camera would turn whatever was selected.
  */
  const gap = distance(indexTip, middleTip) / span;
  if (gap > 0.55) return NO;

  // Both fingers genuinely out, measured the same way `readPoint` measures
  // its one, so a barely-straightened pair is a weak reading rather than a
  // confident one.
  const reach = (distance(indexTip, wrist) + distance(middleTip, wrist)) / (2 * span);
  return { present: true, confidence: margin(reach, 1.4, 0.6, false) };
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
  const knuckle = hand.landmarks[LANDMARK.INDEX_MCP];
  const indexTip = hand.landmarks[LANDMARK.INDEX_TIP];
  const middleTip = hand.landmarks[LANDMARK.MIDDLE_TIP];
  if (!knuckle || !indexTip || !middleTip) return null;
  const tip = midpoint(indexTip, middleTip);
  return Math.atan2(tip.y - knuckle.y, tip.x - knuckle.x);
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
  if (!open.present) return NO;

  const indexMcp = hand.landmarks[LANDMARK.INDEX_MCP];
  const pinkyMcp = hand.landmarks[LANDMARK.PINKY_MCP];
  if (!indexMcp || !pinkyMcp) return NO;

  const span = handSpan(hand.landmarks);
  const knuckleWidth = distance(indexMcp, pinkyMcp) / span;
  const FACING = 0.65;
  if (knuckleWidth <= FACING) return NO;

  return {
    present: true,
    confidence: Math.min(open.confidence, margin(knuckleWidth, FACING, 0.35, false)),
  };
}
