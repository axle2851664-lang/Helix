import { isClosed, measure, STRAIGHT, type HandShape } from './measure.js';
import type { GestureFrame, Handedness, Point2D, Point3D, TrackedHand } from './types.js';

/**
 * Gesture recognition from hand landmarks (spec 11).
 *
 * Deliberately pure: landmarks in, gesture state out. No camera, no MediaPipe,
 * no DOM. That separation is what makes the behaviour testable - the maths
 * below is verified against synthetic hands, so a pinch threshold or a palm
 * test can be checked without a webcam in the room.
 *
 * Landmark indices follow the MediaPipe hand model, which numbers 21 points
 * per hand. Only the ones used here are named.
 */

export const LANDMARK = {
  WRIST: 0,
  THUMB_MCP: 2,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_TIP: 12,
  RING_MCP: 13,
  RING_PIP: 14,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_PIP: 18,
  PINKY_TIP: 20,
} as const;

/**
 * How close thumb and finger have to come, in palms, and how far apart they
 * have to go again.
 *
 * Two, because with one a hand hovering at it flickers between holding and not
 * holding, and drops what it has. Fingers that touch measure 0.05 to 0.5, and
 * fingers an inch apart 0.6 to 0.9.
 */
export const PINCH_ENGAGE = 0.44;
export const PINCH_RELEASE = 0.6;

export function distance(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint(a: Point2D, b: Point2D): Point2D {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/**
 * A scale reference for the hand: wrist to middle-finger knuckle. Used to
 * normalise finger distances so gestures behave the same at any camera range.
 */
export function handSpan(landmarks: readonly Point3D[]): number {
  const wrist = landmarks[LANDMARK.WRIST];
  const middle = landmarks[LANDMARK.MIDDLE_MCP];
  if (!wrist || !middle) return 0;
  // Floor prevents a division blow-up when the hand is nearly edge-on.
  return Math.max(distance(wrist, middle), 0.001);
}

/** Centre of the palm, averaged over the knuckles and the wrist. */
export function palmCentre(landmarks: readonly Point3D[]): Point2D | null {
  const points = [
    landmarks[LANDMARK.WRIST],
    landmarks[LANDMARK.INDEX_MCP],
    landmarks[LANDMARK.MIDDLE_MCP],
    landmarks[LANDMARK.RING_MCP],
    landmarks[LANDMARK.PINKY_MCP],
  ].filter((point): point is Point3D => point !== undefined);

  if (points.length === 0) return null;
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
  };
}

/** Normalised thumb-to-index distance. Null when the landmarks are missing. */
export function pinchDistance(landmarks: readonly Point3D[]): number | null {
  return measure(landmarks, null, 1)?.gap ?? null;
}

/** How many of the four fingers (excluding thumb) are straight. */
export function extendedFingerCount(landmarks: readonly Point3D[]): number {
  return measure(landmarks, null, 1)?.reach.filter((reach) => reach >= STRAIGHT).length ?? 0;
}

/**
 * An open palm: all four fingers extended and the hand not pinching.
 * This is the gesture that reveals object actions, so it is deliberately
 * strict - a partially open hand mid-pinch must not trigger it.
 */
export function isOpenPalm(landmarks: readonly Point3D[]): boolean {
  return isOpen(measure(landmarks, null, 1));
}

/** All four straight, and the thumb clear: a pinch can have the rest out. */
export const isOpen = (shape: HandShape | null): boolean =>
  shape !== null && shape.reach.every((reach) => reach >= STRAIGHT) && shape.gap > PINCH_RELEASE;

export function buildHand(
  landmarks: readonly Point3D[],
  handedness: Handedness,
  confidence: number | null,
  more: { world?: readonly Point3D[] | null; aspect?: number; id?: number; seen?: boolean } = {},
): TrackedHand | null {
  const palm = palmCentre(landmarks);
  if (!palm) return null;
  return {
    handedness, confidence, landmarks: [...landmarks], palm,
    shape: measure(landmarks, more.world ?? null, more.aspect ?? 1),
    id: more.id ?? 0,
    seen: more.seen ?? true,
  };
}

/** Whether it is pinching, given whether it was. One frame, on its own. */
export function isPinching(shape: HandShape | null, was: boolean): boolean {
  return shape !== null && shape.gap < (was ? PINCH_RELEASE : PINCH_ENGAGE) && !isClosed(shape);
}

/**
 * Derive a full gesture frame from tracked hands, the one that matters first.
 *
 * `wasPinching` is for a hand nobody has settled the pinch of; `HandReader`
 * does, and says so on the hand.
 */
export function recognize(
  hands: readonly TrackedHand[],
  options: { wasPinching?: boolean; timestamp?: number; anchor?: Point2D } = {},
): GestureFrame {
  const timestamp = options.timestamp ?? Date.now();

  const first = hands[0];
  const second = hands[1];

  let pinchActive = false;
  let pinchValue: number | null = null;
  let pinchPosition: Point2D | null = null;

  if (first) {
    pinchValue = first.shape?.gap ?? null;
    if (first.pinching ?? isPinching(first.shape, options.wasPinching === true)) {
      pinchActive = true;
      const thumb = first.landmarks[LANDMARK.THUMB_TIP];
      const index = first.landmarks[LANDMARK.INDEX_TIP];
      pinchPosition = options.anchor ?? (thumb && index ? midpoint(thumb, index) : first.palm);
    }
  }

  let separation: number | null = null;
  let angle: number | null = null;
  if (first && second) {
    separation = distance(first.palm, second.palm);
    angle = Math.atan2(second.palm.y - first.palm.y, second.palm.x - first.palm.x);
  }

  return {
    hands: [...hands],
    pinch: { active: pinchActive, distance: pinchValue, position: pinchPosition },
    twoHand: { active: hands.length >= 2, separation, angle },
    // An open palm on any hand counts, so either hand can reveal actions.
    openHand: hands.some((hand) => isOpen(hand.shape)),
    timestamp,
  };
}
