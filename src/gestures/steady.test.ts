import { describe, expect, it } from 'vitest';
import { makeHand } from './hands.js';
import { LOST_MS, SteadyHands, type RawHand } from './steady.js';
import type { Handedness } from './types.js';

const at = (x: number, y = 0.5, handedness: Handedness = 'right'): RawHand => ({ handedness, confidence: 0.9, landmarks: makeHand({ centre: { x, y } }), world: null });
const middle = (hand: { landmarks: readonly { x: number }[] } | undefined) => hand?.landmarks[9]?.x ?? NaN;

describe('the same hand', () => {
  it('stays the same whatever order they are listed in', () => {
    const steady = new SteadyHands();
    const [left, right] = steady.push([at(0.2, 0.5, 'left'), at(0.8)], 0, 1);
    for (let i = 1; i < 20; i += 1) {
      const both = [at(0.2 + i * 0.005, 0.5, 'left'), at(0.8 - i * 0.005)];
      const now = steady.push(i % 2 === 0 ? both : both.reverse(), i * 33, 1);
      expect(now.map((hand) => hand.id)).toEqual([left?.id, right?.id]);
      expect(middle(now[0])).toBeLessThan(middle(now[1]));
    }
  });

  it('is kept through a blink and let go of after that', () => {
    const steady = new SteadyHands();
    const [hand] = steady.push([at(0.5)], 0, 1);
    expect(steady.push([], 100, 1)).toMatchObject([{ id: hand?.id, seen: false }]);
    expect(steady.push([at(0.51)], 133, 1)).toMatchObject([{ id: hand?.id, seen: true }]);
    expect(steady.push([], 133 + LOST_MS + 1, 1)).toEqual([]);
  });

  it('is not one that turns up on the other side', () => {
    const steady = new SteadyHands();
    const [hand] = steady.push([at(0.1)], 0, 1);
    expect(steady.push([at(0.9)], 33, 1).find((one) => one.seen)?.id).not.toBe(hand?.id);
  });

  it('is not renamed by one bad frame', () => {
    const steady = new SteadyHands();
    for (let i = 0; i < 5; i += 1) steady.push([at(0.5)], i * 33, 1);
    expect(steady.push([at(0.5, 0.5, 'left')], 200, 1)[0]?.handedness).toBe('right');
  });
});

describe('shaking and lagging', () => {
  // As much as the real tracker moves for a hand that does not.
  const noise = (i: number) => Math.sin(i * 12.9898) * 0.002;

  it('takes most of the shake out of a hand held still', () => {
    const steady = new SteadyHands();
    const seen: number[] = [];
    for (let i = 0; i < 90; i += 1) seen.push(middle(steady.push([at(0.5 + noise(i))], i * 33, 1)[0]));
    const moved = (values: number[]) => values.slice(1).reduce((sum, value, i) => sum + Math.abs(value - (values[i] ?? 0)), 0);
    expect(moved(seen.slice(30))).toBeLessThan(moved(Array.from({ length: 60 }, (_, i) => 0.5 + noise(i + 30))) / 2);
  });

  it('is hardly behind one that is moving', () => {
    const steady = new SteadyHands();
    let behind = 0;
    for (let i = 0; i < 30; i += 1) {
      const real = 0.2 + i * 0.02;
      behind = real - middle(steady.push([at(real)], i * 33, 1)[0]);
    }
    // In a hand's own size it is well under the width of a finger.
    expect(behind).toBeLessThan(0.02);
  });
});
