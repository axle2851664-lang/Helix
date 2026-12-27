import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GestureBridge } from '../spatial/GestureBridge.js';
import { GestureController } from '../spatial/GestureController.js';
import { objectSize, SpatialScene } from '../spatial/SpatialScene.js';
import { HandReader } from './reader.js';
import { buildHand } from './recognize.js';
import type { RawHand } from './steady.js';
import type { Handedness, Point3D, TrackedHand } from './types.js';
import { readFist, readOpenPalm, readPinch, readPoint, readTwoFinger } from './vocabulary.js';

/**
 * How accurate it is, against what the real tracker said.
 *
 * `recorded/hands.json` is the tracker's own output for a jointed 3D hand, held
 * at every angle and then doing things, with the true place of its fingertips.
 * A hand made up in code cannot test this: the last one agreed with every
 * mistake in the code it was made for. See docs/SPATIAL-ACCURACY.md.
 */
interface Recorded { side: string; p: number[][]; w: number[][] }
interface Moment { at: number; hands: Recorded[]; open: number | null; truth: number[][] }
const recorded = JSON.parse(readFileSync(join(__dirname, 'recorded', 'hands.json'), 'utf8')) as {
  aspect: number; poses: Array<{ shape: string; hand: Recorded }>; carry: Moment[]; turn: Moment[];
};
const point = ([x = 0, y = 0, z = 0]: number[]): Point3D => ({ x, y, z });
const raw = (hand: Recorded): RawHand => ({ handedness: hand.side as Handedness, confidence: 0.9, landmarks: hand.p.map(point), world: hand.w.map(point) });
const built = (hand: Recorded): TrackedHand => {
  const { landmarks, handedness, world } = raw(hand);
  return buildHand(landmarks, handedness, 0.9, { world, aspect: recorded.aspect }) as TrackedHand;
};
const STAGE = { width: 1920, height: 1080, object: objectSize(1920, 1080) };

const READ = { pinch: readPinch, point: readPoint, fist: readFist, open: readOpenPalm, two: readTwoFinger };

describe('shapes, at every angle', () => {
  const of = (shape: string) => recorded.poses.filter((pose) => pose.shape === shape).map((pose) => built(pose.hand));

  it.each(['pinch', 'point', 'fist', 'open', 'two'] as const)('knows a %s nine times in ten and more', (shape) => {
    const hands = of(shape);
    expect(hands.length).toBeGreaterThan(12);
    expect(hands.filter((hand) => READ[shape](hand).present).length / hands.length).toBeGreaterThan(0.92);
  });

  it('does not take fingers an inch apart for a pinch', () => {
    expect(of('nearly').filter((hand) => readPinch(hand).present)).toHaveLength(0);
  });

  it('hardly ever takes one shape for another', () => {
    const wrong = recorded.poses.flatMap((pose) => (pose.shape === 'nearly' ? [] : Object.entries(READ).filter(([name, read]) => name !== pose.shape && read(built(pose.hand)).present)));
    expect(wrong.length / recorded.poses.length).toBeLessThan(0.03);
  });
});

/** Everything from the tracker to the stage, as the app has it. */
function stage() {
  const scene = new SpatialScene();
  scene.layout = STAGE;
  const controller = new GestureController({ scene });
  const bridge = new GestureBridge({ scene, controller });
  const reader = new HandReader();
  return { scene, controller, see: (frame: { at: number; hands: Recorded[] }) => bridge.update(reader.read(frame.hands.map(raw), frame.at, recorded.aspect)) };
}
const across = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot((a.x - b.x) * STAGE.width, (a.y - b.y) * STAGE.height);
const seenAt = ([x = 0, y = 0]: number[]) => ({ x: 1 - x, y });

describe('carrying something across the stage', () => {
  const frames = recorded.carry;
  const shut = frames.findIndex((frame) => frame.open === 0);
  const opens = frames.findIndex((frame, i) => i > shut && (frame.open ?? 0) > 0);

  it('picks it up once, keeps hold of it, and goes where the fingers go', () => {
    const { scene, controller, see } = stage();
    const start = seenAt(frames[shut]?.truth[0] ?? []);
    const { id } = scene.add({ label: 'Poster', ...start, scale: 1, rotation: 0 });
    let grabs = 0;
    let held = false;
    let from = { x: 0, y: 0 };
    let worst = 0;
    let shaking = 0;
    let last = start;
    frames.forEach((frame, i) => {
      see(frame);
      const now = controller.state.draggingId === id;
      if (now && !held) grabs += 1;
      held = now;
      const object = scene.get(id) ?? start;
      const truth = seenAt(frame.truth[0] ?? []);
      if (i === shut + 3) from = { x: object.x - truth.x, y: object.y - truth.y };
      if (i > shut + 3 && i < opens) {
        expect(held).toBe(true);
        worst = Math.max(worst, across(object, { x: truth.x + from.x, y: truth.y + from.y }));
      }
      if (i > opens - 14 && i < opens) shaking += across(object, last) / 13;
      if (i === opens - 1) from = { x: object.x, y: object.y };
      last = { x: object.x, y: object.y };
    });
    expect(grabs).toBe(1);
    expect(held).toBe(false);
    // Of 1920. The tracker itself is out by about ten.
    expect(worst).toBeLessThan(25);
    expect(shaking).toBeLessThan(1.5);
    // Putting it down leaves it where it was.
    expect(across(scene.get(id) ?? start, from)).toBeLessThan(10);
  });

  it('is not dropped by a blink, nor handed to whoever is listed first', () => {
    const { scene, controller, see } = stage();
    const start = seenAt(frames[shut]?.truth[0] ?? []);
    const { id } = scene.add({ label: 'Poster', ...start, scale: 1, rotation: 0 });
    const other = recorded.poses.find((pose) => pose.shape === 'open')?.hand as Recorded;
    const away = { ...other, side: 'left', p: other.p.map(([x = 0, y = 0, z = 0]) => [x * 0.5 - 0.1, y, z]) };
    frames.forEach((frame, i) => {
      const lost = i === shut + 20 || i === shut + 21;
      see({ at: frame.at, hands: lost ? [] : i % 2 === 0 ? [away, ...frame.hands] : [...frame.hands, away] });
      if (i > shut + 3 && i < opens) expect(controller.state.draggingId, `frame ${i}`).toBe(id);
    });
    const end = seenAt(frames[opens - 1]?.truth[0] ?? []);
    expect(across(scene.get(id) ?? start, end)).toBeLessThan(80);
  });
});

it('turns something as far as two hands turn, and no larger', () => {
  const { scene, see } = stage();
  const { id } = scene.add({ label: 'Poster', x: 0.5, y: 0.55, scale: 1, rotation: 0 });
  scene.select(id);
  recorded.turn.forEach(see);
  // 0.86 is what the hands really did, by the true place of their fingertips.
  expect(Math.abs(scene.get(id)?.rotation ?? 0)).toBeCloseTo(0.86, 1);
  expect(scene.get(id)?.scale).toBeCloseTo(1, 1);
});
