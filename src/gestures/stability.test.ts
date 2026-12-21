import { describe, expect, it } from 'vitest';
import { buildHand } from './recognize.js';
import { makeHand, type SyntheticHand } from './hands.js';
import { GestureStability, DEFAULT_TUNING } from './stability.js';
import type { TrackedHand } from './types.js';

const hand = (options: SyntheticHand = {}): TrackedHand =>
  buildHand(makeHand(options), 'right', 0.9) as TrackedHand;

const PINCH: SyntheticHand = { pinchGap: 0.1 };
const PALM: SyntheticHand = { pinchGap: 1.2, knuckleWidth: 0.9 };
const FIST: SyntheticHand = { fingers: [false, false, false, false], pinchGap: 0.3 };

/** Feed the same shape for n frames, 16ms apart, collecting what fires. */
function hold(
  engine: GestureStability,
  shape: SyntheticHand | null,
  frames: number,
  start = 1000,
  step = 16,
) {
  const fired = [];
  for (let i = 0; i < frames; i += 1) {
    const hands = shape === null ? [] : [hand(shape)];
    fired.push(...engine.push(hands, start + i * step));
  }
  return fired;
}

/**
 * The rules that stop a hand being misread, tested as rules.
 *
 * These matter more than the classifiers. A classifier that is wrong once in
 * fifty frames is fine; an event source with the same error rate fires a
 * wrong command every second. Everything below is about the difference.
 */

describe('no gesture fires from a single frame', () => {
  /**
   * The brief's hard requirement, and it is structural rather than tuned:
   * there is no path from one frame to an event, at any sensitivity.
   */
  it('however sure the reading is', () => {
    const engine = new GestureStability();
    expect(engine.push([hand(PINCH)], 1000)).toEqual([]);
  });

  it('and not even at maximum sensitivity', () => {
    const engine = new GestureStability({ sensitivity: 1 });
    expect(engine.push([hand(PINCH)], 1000)).toEqual([]);
    // Two frames is the floor, so the second may fire but the first never can.
    expect(hold(engine, PINCH, 1).length).toBeLessThanOrEqual(1);
  });
});

describe('confirmation over consecutive frames', () => {
  it('fires once the shape has held long enough', () => {
    const engine = new GestureStability();
    const fired = hold(engine, PINCH, 10);
    expect(fired.filter((e) => e.name === 'pinch')).toHaveLength(1);
  });

  /**
   * A hand in transit is the case this exists for: it passes through a shape
   * on its way elsewhere, and every one of those frames is a correct
   * classification and a wrong command.
   */
  /**
   * Two short pinches with a gap between them is, by definition, a double
   * pinch, so that one fires - and must, or gesture 3 does not exist. What
   * this test is really about is the pose: neither pinch was held long
   * enough to be a pinch, and the second does not get to borrow the first's
   * frames. When double-pinch was unfireable this read `toEqual([])`, which
   * hid the defect rather than describing the rule.
   */
  it('does not fire a held shape that appears and vanishes', () => {
    const engine = new GestureStability();
    const fired = [
      ...hold(engine, PINCH, 2, 1000),
      ...hold(engine, null, 2, 1100),
      ...hold(engine, PINCH, 2, 1200),
    ];
    expect(fired.filter((e) => e.name === 'pinch')).toEqual([]);
    expect(fired.map((e) => e.name)).toEqual(['double-pinch']);
  });

  /** Consecutive means consecutive: a gap resets the run, it does not pause it. */
  it('restarts the count after a gap rather than resuming', () => {
    const engine = new GestureStability();
    hold(engine, PINCH, 3, 1000);
    hold(engine, null, 1, 1100);
    const after = hold(engine, PINCH, 3, 1200);
    expect(after.filter((e) => e.name === 'pinch')).toHaveLength(0);
  });
});

describe('committing gestures also need wall-clock time', () => {
  /**
   * Frames are not time. On a fast machine four frames is 50ms, which is not
   * a deliberate gesture - it is a hand passing by. Anything that opens a
   * menu or changes workspace needs the clock as well.
   */
  it('refuses an open palm held for enough frames but not enough milliseconds', () => {
    const engine = new GestureStability();
    // 20 frames at 1ms apart: frames satisfied, time nowhere near.
    const fired = hold(engine, PALM, 20, 1000, 1);
    expect(fired.filter((e) => e.name === 'open-palm')).toHaveLength(0);
  });

  it('accepts it once it has genuinely been held', () => {
    const engine = new GestureStability();
    const fired = hold(engine, PALM, 40, 1000, 16);
    expect(fired.filter((e) => e.name === 'open-palm')).toHaveLength(1);
  });

  /** A pinch is not committing: it should respond without the extra wait. */
  it('while a pinch responds on frames alone', () => {
    const engine = new GestureStability();
    const fired = hold(engine, PINCH, 20, 1000, 1);
    expect(fired.filter((e) => e.name === 'pinch')).toHaveLength(1);
  });
});

describe('cooldown', () => {
  /** Without it, a held palm opens the menu on every frame for as long as
   *  the hand is up. */
  it('fires once for a continuously held gesture', () => {
    const engine = new GestureStability();
    const fired = hold(engine, PALM, 60, 1000, 16);
    expect(fired.filter((e) => e.name === 'open-palm')).toHaveLength(1);
  });

  it('allows it again after the cooldown has passed', () => {
    // Longer than one hold, shorter than the gap between the two.
    const engine = new GestureStability({ cooldownMs: 2000 });
    const first = hold(engine, PALM, 40, 1000, 16);
    const second = hold(engine, PALM, 40, 9000, 16);
    expect(first.filter((e) => e.name === 'open-palm')).toHaveLength(1);
    expect(second.filter((e) => e.name === 'open-palm')).toHaveLength(1);
  });
});

describe('activation distance', () => {
  /**
   * A hand far from the camera is small in frame, and its landmarks are
   * mostly noise - which classifies as something. Dropped before it can
   * contribute even one frame towards a candidate.
   */
  it('ignores a hand too small in frame', () => {
    const engine = new GestureStability({ minHandSpan: 0.1 });
    const fired = hold(engine, { ...PINCH, span: 0.04 }, 20);
    expect(fired).toEqual([]);
  });

  it('accepts the same gesture made closer', () => {
    const engine = new GestureStability({ minHandSpan: 0.1 });
    const fired = hold(engine, { ...PINCH, span: 0.2 }, 20);
    expect(fired.filter((e) => e.name === 'pinch')).toHaveLength(1);
  });
});

describe('the fist pauses and resumes', () => {
  it('stops other gestures firing while paused', () => {
    const engine = new GestureStability();
    hold(engine, FIST, 40, 1000, 16);
    expect(engine.paused).toBe(true);

    const afterPause = hold(engine, PINCH, 20, 5000, 16);
    expect(afterPause.filter((e) => e.name === 'pinch')).toHaveLength(0);
  });

  /** And the fist itself still works, or there would be no way back. */
  it('and a second fist resumes', () => {
    const engine = new GestureStability();
    hold(engine, FIST, 40, 1000, 16);
    expect(engine.paused).toBe(true);
    hold(engine, FIST, 40, 9000, 16);
    expect(engine.paused).toBe(false);
  });
});

describe('swipe', () => {
  /** A hand travelling across the frame, rather than one sitting still. */
  it('reports direction for a hand sweeping sideways', () => {
    const engine = new GestureStability();
    const fired = [];
    for (let i = 0; i < 24; i += 1) {
      fired.push(
        ...engine.push([hand({ ...PALM, centre: { x: 0.2 + i * 0.03, y: 0.5 } })], 1000 + i * 16),
      );
    }
    const swipes = fired.filter((e) => e.name === 'swipe');
    expect(swipes.length).toBeGreaterThan(0);
    expect(swipes[0]?.direction).toBe('right');
  });

  it('does not fire for a hand held still', () => {
    const engine = new GestureStability();
    const fired = hold(engine, PALM, 40, 1000, 16);
    expect(fired.filter((e) => e.name === 'swipe')).toHaveLength(0);
  });

  /** A diagonal drift is somebody moving their hand, not sweeping it. */
  it('does not fire for a diagonal drift', () => {
    const engine = new GestureStability();
    const fired = [];
    for (let i = 0; i < 24; i += 1) {
      const at = 0.2 + i * 0.03;
      fired.push(...engine.push([hand({ ...PALM, centre: { x: at, y: at } })], 1000 + i * 16));
    }
    expect(fired.filter((e) => e.name === 'swipe')).toHaveLength(0);
  });
});

describe('pinch and hold', () => {
  it('reports nothing until the pinch has been held', () => {
    const engine = new GestureStability();
    engine.push([hand(PINCH)], 1000);
    expect(engine.heldPinch(1010)).toBeNull();
  });

  it('reports once the hold time has passed', () => {
    const engine = new GestureStability();
    for (let i = 0; i < 40; i += 1) engine.push([hand(PINCH)], 1000 + i * 16);
    expect(engine.heldPinch(1000 + 40 * 16)).not.toBeNull();
  });

  it('stops reporting as soon as the hand opens', () => {
    const engine = new GestureStability();
    for (let i = 0; i < 40; i += 1) engine.push([hand(PINCH)], 1000 + i * 16);
    engine.push([hand(PALM)], 2000);
    expect(engine.heldPinch(2010)).toBeNull();
  });
});

describe('reset', () => {
  /**
   * Tracking stops and starts again - the camera is switched off, or the
   * workspace is left. A shape still part-confirmed from before must not
   * carry across and fire on the first frame back.
   */
  it('drops a part-confirmed shape', () => {
    const engine = new GestureStability();
    hold(engine, PINCH, 3, 1000);
    engine.reset();
    const after = hold(engine, PINCH, 2, 2000);
    expect(after).toEqual([]);
  });
});

describe('tuning', () => {
  it('has a sane default confirmation window', () => {
    expect(DEFAULT_TUNING.confirmFrames).toBeGreaterThanOrEqual(2);
    expect(DEFAULT_TUNING.holdMs).toBeGreaterThan(0);
    expect(DEFAULT_TUNING.cooldownMs).toBeGreaterThan(0);
  });

  it('lower sensitivity demands more frames than higher', () => {
    const timid = new GestureStability({ sensitivity: 0 });
    const eager = new GestureStability({ sensitivity: 1 });
    const timidFired = hold(timid, PINCH, 3, 1000, 1);
    const eagerFired = hold(eager, PINCH, 3, 1000, 1);
    expect(eagerFired.length).toBeGreaterThanOrEqual(timidFired.length);
  });
});

/**
 * A swipe is a movement, not a pose.
 *
 * It was briefly in the set of gestures that must be held, which made it
 * impossible: the hand had to stay still for a third of a second to count as
 * having swept. Kept as a test because the mistake is an easy one to repeat -
 * "require a hold" reads like a safety measure everywhere it is applied.
 */
describe('transient gestures are not required to be held', () => {
  it('a swipe fires within the time a swipe actually takes', () => {
    const engine = new GestureStability();
    const fired = [];
    for (let i = 0; i < 16; i += 1) {
      fired.push(
        ...engine.push([hand({ ...PALM, centre: { x: 0.2 + i * 0.03, y: 0.5 } })], 1000 + i * 16),
      );
    }
    // 16 frames at 16ms is 256ms - less than the hold a pose would need.
    expect(fired.filter((e) => e.name === 'swipe').length).toBeGreaterThan(0);
  });
});
