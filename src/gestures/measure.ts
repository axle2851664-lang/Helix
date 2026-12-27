import type { Point2D, Point3D } from './types.js';

/**
 * What a hand measures, in units that mean the same thing however it is held.
 *
 * Everything used to be measured in the tracker's own numbers, which run from
 * 0 to 1 across the picture and from 0 to 1 down it. A picture is wider than it
 * is tall, so the same pinch read almost twice as wide in a hand turned on its
 * side. And it was measured flat, so a finger pointing at the camera was a
 * short finger.
 *
 * The figures here were chosen against a jointed 3D hand shown to the real
 * tracker in 420 poses, turned, tilted, near and far, where the true position
 * of every joint was known. `docs/SPATIAL-ACCURACY.md` has them.
 */
export interface HandShape {
  /** Thumb tip to index tip, in palms. About 0.2 touching, 0.75 just apart. */
  readonly gap: number;
  /**
   * How far each finger reaches past its knuckle, from the wrist: index,
   * middle, ring, little. Under about 1.1 folded, over about 1.5 straight.
   */
  readonly reach: readonly [number, number, number, number];
  /**
   * Whether the thumb is on the index tip or on the joints behind it: its
   * distance from the one over its distance from the other.
   */
  readonly onTip: number;
  /** Index tip to middle tip, in palms. */
  readonly tipsApart: number;
  /** Which way index and middle point together, in radians, in the picture. */
  readonly turn: number;
  /** 1 with the palm, or the back of the hand, square to the camera. */
  readonly facing: number;
  /** The palm in the picture, as a part of its height. Small is far away. */
  readonly size: number;
}

export const STRAIGHT = 1.3;
const FOLDED = 1.2;
/** Pinching it is under 1.8, and in a fist over: the thumb rests on the joints. */
const ON_TIP = 1.4;

type V = readonly [number, number, number];
const between = (a: V, b: V): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mean = (...values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * `world` is the hand in metres, where the tracker gives it. `aspect` is the
 * picture's width over its height.
 */
export function measure(landmarks: readonly Point3D[], world: readonly Point3D[] | null, aspect: number): HandShape | null {
  if (landmarks.length < 21) return null;
  const picture = landmarks.map((p): V => [p.x * aspect, p.y, (p.z ?? 0) * aspect]);
  const solid = world !== null && world.length >= 21 ? world.map((p): V => [p.x, p.y, p.z ?? 0]) : picture;
  const at = (points: readonly V[], index: number) => points[index] as V;
  const palm = (points: readonly V[]) => Math.max(1e-6, mean(between(at(points, 0), at(points, 5)), between(at(points, 0), at(points, 9)), between(at(points, 0), at(points, 17))));

  const reach = (knuckle: number) => between(at(solid, 0), at(solid, knuckle + 3)) / Math.max(1e-6, between(at(solid, 0), at(solid, knuckle)));
  // The gap as it is seen, over the palm as it is. Depth is the tracker's
  // weakest guess, and two fingertips that touch are not at different depths.
  const thumb = at(picture, 4);
  const index = at(picture, 8);
  const gap = Math.hypot(thumb[0] - index[0], thumb[1] - index[1]) / palm(picture);

  const a = at(solid, 0);
  const b = at(solid, 5);
  const c = at(solid, 17);
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
  const normal: V = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];

  return {
    gap,
    reach: [reach(5), reach(9), reach(13), reach(17)],
    onTip: between(at(solid, 4), at(solid, 8)) / Math.max(1e-6, Math.min(between(at(solid, 4), at(solid, 6)), between(at(solid, 4), at(solid, 10)))),
    tipsApart: between(at(solid, 8), at(solid, 12)) / palm(solid),
    turn: Math.atan2((index[1] + at(picture, 12)[1]) / 2 - at(picture, 5)[1], (index[0] + at(picture, 12)[0]) / 2 - at(picture, 5)[0]),
    facing: Math.abs(normal[2]) / Math.max(1e-9, Math.hypot(...normal)),
    size: palm(picture),
  };
}

/**
 * A closed hand. Its thumb is beside its index finger too, which is all a pinch
 * used to be, and ruling fists out by the index finger alone ruled out two real
 * pinches in three: a finger that comes down to meet the thumb is a bent one.
 * It is the other fingers that differ, and what the thumb is resting on.
 */
export const isClosed = ({ reach, onTip }: HandShape): boolean =>
  reach[0] < FOLDED && Math.max(reach[1], reach[2], reach[3]) < STRAIGHT && onTip > ON_TIP;

/** One point in units where across and down are the same. */
export const square = (point: Point2D, aspect: number): Point2D => ({ x: point.x * aspect, y: point.y });
