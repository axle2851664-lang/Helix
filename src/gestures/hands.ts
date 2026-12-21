import { LANDMARK } from './recognize.js';
import type { Point3D } from './types.js';

/**
 * Builds a synthetic 21-landmark hand.
 *
 * Shared by the gesture tests, and the only honest substitute for a camera
 * that this project has. The geometry is deliberately explicit: a hand span
 * of `span`, knuckles spread across `knuckleWidth`, fingers extended or
 * curled, and the thumb and index tips a chosen distance apart. Every
 * threshold in `vocabulary.ts` can then be argued about against numbers
 * rather than against a hand waved at a webcam.
 *
 * What it cannot substitute for: whether a real hand, at a real angle, in
 * real light, produces landmarks anywhere near these. That is what testing on
 * the actual machine is for, and no amount of synthetic geometry replaces it.
 */
export interface SyntheticHand {
  centre?: { x: number; y: number };
  /** Wrist to middle knuckle. The scale everything else is measured against. */
  span?: number;
  /**
   * Index knuckle to pinky knuckle, as a fraction of span. Wide means the
   * palm faces the camera; narrow means the hand is turned edge-on, which is
   * how `readPalmForward` tells the two apart without trusting z.
   */
  knuckleWidth?: number;
  /** Thumb-to-index tip gap, as a fraction of span. */
  pinchGap?: number;
  /** Which of index, middle, ring, pinky are extended. */
  fingers?: [boolean, boolean, boolean, boolean];
  /**
   * Draw a realistic pinch: the index curled *down towards the thumb*.
   *
   * Without this the builder drew a pinch by leaving the index fully
   * extended and sliding the thumb across to its tip, which is not how
   * anyone pinches. Code written against that model rejected every real
   * pinch, and the tests agreed with it, because the model of a hand was
   * wrong in the same way the code was. This exists so a test can ask for
   * the hand people actually make.
   */
  pinching?: boolean;
}

export function makeHand(options: SyntheticHand = {}): Point3D[] {
  const centre = options.centre ?? { x: 0.5, y: 0.5 };
  const span = options.span ?? 0.12;
  const knuckleWidth = (options.knuckleWidth ?? 0.8) * span;
  const gap = (options.pinchGap ?? 0.8) * span;
  const fingers = options.fingers ?? [true, true, true, true];

  const points: Point3D[] = Array.from({ length: 21 }, () => ({
    x: centre.x,
    y: centre.y,
    z: null,
  }));
  const set = (index: number, x: number, y: number) => {
    points[index] = { x, y, z: null };
  };

  // Wrist below the knuckles, exactly `span` away from the middle knuckle.
  set(LANDMARK.WRIST, centre.x, centre.y + span);
  set(LANDMARK.MIDDLE_MCP, centre.x, centre.y);

  // Knuckles spread across the palm, index to pinky.
  const half = knuckleWidth / 2;
  set(LANDMARK.INDEX_MCP, centre.x - half, centre.y);
  set(LANDMARK.RING_MCP, centre.x + half * 0.45, centre.y);
  set(LANDMARK.PINKY_MCP, centre.x + half, centre.y);

  const joints = [
    [LANDMARK.INDEX_TIP, LANDMARK.INDEX_PIP, -half],
    [LANDMARK.MIDDLE_TIP, LANDMARK.MIDDLE_PIP, 0],
    [LANDMARK.RING_TIP, LANDMARK.RING_PIP, half * 0.45],
    [LANDMARK.PINKY_TIP, LANDMARK.PINKY_PIP, half],
  ] as const;

  joints.forEach(([tip, pip, offsetX], index) => {
    const extended = fingers[index] ?? true;
    // Extended: the tip reaches well past the middle joint. Curled: the tip
    // folds back towards the palm, so it is nearer the wrist than the joint.
    // A pinching index is bent forward from the knuckle but not folded
    // back: its tip is still further from the wrist than its middle joint,
    // which is what separates it from a fist.
    const pinchingIndex = options.pinching === true && index === 0;
    const pipY = centre.y - (extended ? span * 0.45 : span * 0.5);
    const tipY =
      centre.y -
      (pinchingIndex ? span * 0.55 : extended ? span * 0.95 : span * 0.15);
    set(pip, centre.x + offsetX, pipY);
    set(tip, centre.x + offsetX, tipY);
  });

  // The thumb sits off the index side, its tip `gap` from the index tip.
  const indexTip = points[LANDMARK.INDEX_TIP] as Point3D;
  set(LANDMARK.THUMB_MCP, centre.x - half * 1.2, centre.y + span * 0.3);
  set(LANDMARK.THUMB_TIP, indexTip.x - gap, indexTip.y);

  return points;
}
