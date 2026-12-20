import { describe, expect, it } from 'vitest';
import { buildHand } from './recognize.js';
import { makeHand, type SyntheticHand } from './hands.js';
import {
  readFist,
  readOpenPalm,
  readPalmForward,
  readPinch,
  readPoint,
  readTwoHandPinch,
} from './vocabulary.js';
import type { Handedness, TrackedHand } from './types.js';

const hand = (options: SyntheticHand = {}, side: Handedness = 'right'): TrackedHand =>
  buildHand(makeHand(options), side, 0.9) as TrackedHand;

/** The shapes, one at a time, against geometry written by hand. */

describe('pinch', () => {
  it('reads a closed thumb and index as a pinch', () => {
    const reading = readPinch(hand({ pinchGap: 0.1 }));
    expect(reading.present).toBe(true);
    expect(reading.confidence).toBeGreaterThan(0.5);
  });

  it('does not read an open hand as one', () => {
    expect(readPinch(hand({ pinchGap: 1.2 })).present).toBe(false);
  });

  /**
   * The hysteresis, which is what stops a drag being dropped.
   *
   * A gap between the two thresholds reads as no pinch when starting one and
   * as a continuing pinch when already holding. Same hand, different answer,
   * and that difference is the whole point.
   */
  it('holds a pinch that has already started, at a gap that would not start one', () => {
    const borderline = hand({ pinchGap: 0.38 });
    expect(readPinch(borderline, false).present).toBe(false);
    expect(readPinch(borderline, true).present).toBe(true);
  });

  it('is scale invariant, so range does not change the answer', () => {
    const near = readPinch(hand({ pinchGap: 0.1, span: 0.25 }));
    const far = readPinch(hand({ pinchGap: 0.1, span: 0.06 }));
    expect(near.present).toBe(true);
    expect(far.present).toBe(true);
    expect(near.confidence).toBeCloseTo(far.confidence, 5);
  });
});

describe('two-hand pinch', () => {
  it('needs both hands pinching', () => {
    const both = readTwoHandPinch([
      hand({ pinchGap: 0.1, centre: { x: 0.3, y: 0.5 } }),
      hand({ pinchGap: 0.1, centre: { x: 0.7, y: 0.5 } }),
    ]);
    expect(both.present).toBe(true);
    expect(both.separation).toBeGreaterThan(0.3);
    expect(both.angle).not.toBeNull();
  });

  it('refuses when only one hand is pinching', () => {
    expect(
      readTwoHandPinch([
        hand({ pinchGap: 0.1, centre: { x: 0.3, y: 0.5 } }),
        hand({ pinchGap: 1.2, centre: { x: 0.7, y: 0.5 } }),
      ]).present,
    ).toBe(false);
  });

  /** The weaker hand sets the confidence, rather than the average hiding it. */
  it('is only as confident as the less certain hand', () => {
    const both = readTwoHandPinch([
      hand({ pinchGap: 0.02, centre: { x: 0.3, y: 0.5 } }),
      hand({ pinchGap: 0.3, centre: { x: 0.7, y: 0.5 } }),
    ]);
    const weaker = readPinch(hand({ pinchGap: 0.3 }));
    expect(both.confidence).toBeCloseTo(weaker.confidence, 5);
  });

  it('refuses with one hand in frame', () => {
    expect(readTwoHandPinch([hand({ pinchGap: 0.1 })]).present).toBe(false);
  });
});

describe('open palm', () => {
  it('reads four extended fingers and a clear thumb', () => {
    expect(readOpenPalm(hand({ pinchGap: 1.2 })).present).toBe(true);
  });

  it('refuses a hand that is pinching', () => {
    expect(readOpenPalm(hand({ pinchGap: 0.1 })).present).toBe(false);
  });

  it('refuses a hand with fingers curled', () => {
    expect(readOpenPalm(hand({ pinchGap: 1.2, fingers: [false, false, false, false] })).present)
      .toBe(false);
  });

  /** Three fingers out is a hand doing something else, not an open palm. */
  it('refuses three fingers', () => {
    expect(readOpenPalm(hand({ pinchGap: 1.2, fingers: [true, true, true, false] })).present)
      .toBe(false);
  });
});

describe('fist', () => {
  it('reads a closed hand', () => {
    const reading = readFist(hand({ fingers: [false, false, false, false], pinchGap: 0.3 }));
    expect(reading.present).toBe(true);
  });

  it('refuses an open hand', () => {
    expect(readFist(hand({ pinchGap: 1.2 })).present).toBe(false);
  });

  it('refuses a hand with one finger out', () => {
    expect(readFist(hand({ fingers: [true, false, false, false] })).present).toBe(false);
  });
});

describe('pointing', () => {
  it('reads index out and the rest curled', () => {
    expect(readPoint(hand({ fingers: [true, false, false, false] })).present).toBe(true);
  });

  it('refuses an open hand', () => {
    expect(readPoint(hand({ pinchGap: 1.2 })).present).toBe(false);
  });

  it('refuses a fist', () => {
    expect(readPoint(hand({ fingers: [false, false, false, false] })).present).toBe(false);
  });

  /** Two fingers out is not pointing; it is something else entirely. */
  it('refuses two fingers out', () => {
    expect(readPoint(hand({ fingers: [true, true, false, false] })).present).toBe(false);
  });
});

describe('palm facing the camera', () => {
  /**
   * Told apart from an edge-on open hand by projected knuckle width, not by
   * depth. MediaPipe's z is relative and noisy; the spread between the index
   * and pinky knuckles in the image is not.
   */
  it('reads a wide-open hand facing the lens', () => {
    expect(readPalmForward(hand({ pinchGap: 1.2, knuckleWidth: 0.9 })).present).toBe(true);
  });

  it('refuses the same hand turned edge-on', () => {
    expect(readPalmForward(hand({ pinchGap: 1.2, knuckleWidth: 0.2 })).present).toBe(false);
  });

  it('refuses a closed hand however it is turned', () => {
    expect(
      readPalmForward(hand({ knuckleWidth: 0.9, fingers: [false, false, false, false] })).present,
    ).toBe(false);
  });
});

/**
 * Nothing reads as two things at once.
 *
 * The expensive failure mode: a hand that satisfies both a pinch and an open
 * palm fires two commands from one movement, and the user sees a menu open
 * and a window grabbed from the same gesture. Checked across the static
 * shapes rather than asserted per-pair, so a new shape cannot quietly overlap
 * an old one.
 */
describe('the shapes are mutually exclusive', () => {
  const cases: Array<[string, SyntheticHand]> = [
    ['a pinch', { pinchGap: 0.1 }],
    ['an open palm', { pinchGap: 1.2 }],
    ['a fist', { fingers: [false, false, false, false], pinchGap: 0.3 }],
    ['pointing', { fingers: [true, false, false, false], pinchGap: 0.9 }],
  ];

  it.each(cases)('%s is read as exactly one shape', (_name, shape) => {
    const h = hand(shape);
    const matched = [
      readPinch(h).present && 'pinch',
      readOpenPalm(h).present && 'open-palm',
      readFist(h).present && 'fist',
      readPoint(h).present && 'point',
    ].filter(Boolean);

    expect(matched).toHaveLength(1);
  });
});
