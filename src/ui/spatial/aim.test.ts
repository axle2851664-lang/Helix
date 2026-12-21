import { describe, expect, it } from 'vitest';
import { AimDwell, boxAt, POINT_PRESS_MS, toClient, type Box } from './aim.js';

const frame = { left: 100, top: 50, width: 800, height: 400 };

const box = (left: number, top: number, w: number, h: number): Box => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
});

describe('toClient', () => {
  it('places a normalised point inside the frame', () => {
    expect(toClient({ x: 0.5, y: 0.5 }, frame)).toEqual({ x: 500, y: 250 });
  });

  it('puts the origin at the frame corner, not the screen corner', () => {
    expect(toClient({ x: 0, y: 0 }, frame)).toEqual({ x: 100, y: 50 });
  });
});

describe('boxAt', () => {
  const boxes = [box(0, 0, 100, 40), box(0, 40, 100, 40), box(0, 80, 100, 40)];

  it('finds the box the point is inside', () => {
    expect(boxAt({ x: 50, y: 60 }, boxes)).toBe(1);
  });

  it('reports nothing for a point outside every box', () => {
    expect(boxAt({ x: 300, y: 60 }, boxes)).toBe(-1);
  });

  it('counts the edge as inside, so a point on a border presses something', () => {
    expect(boxAt({ x: 0, y: 0 }, boxes)).toBe(0);
    expect(boxAt({ x: 100, y: 120 }, boxes)).toBe(2);
  });

  it('finds nothing among no boxes', () => {
    expect(boxAt({ x: 10, y: 10 }, [])).toBe(-1);
  });
});

describe('AimDwell', () => {
  it('does not press before the hold has elapsed', () => {
    const dwell = new AimDwell();
    expect(dwell.aim('delete', 0)).toBe('aiming');
    expect(dwell.aim('delete', POINT_PRESS_MS - 1)).toBe('aiming');
  });

  it('presses once the hold has elapsed', () => {
    const dwell = new AimDwell();
    dwell.aim('delete', 0);
    expect(dwell.aim('delete', POINT_PRESS_MS)).toBe('press');
  });

  it('presses once, not repeatedly, while the finger stays put', () => {
    const dwell = new AimDwell();
    dwell.aim('delete', 0);
    expect(dwell.aim('delete', POINT_PRESS_MS)).toBe('press');
    expect(dwell.aim('delete', POINT_PRESS_MS + 10)).toBe('aiming');
    expect(dwell.aim('delete', POINT_PRESS_MS + 20)).toBe('aiming');
  });

  it('restarts the hold when the finger moves to another item', () => {
    const dwell = new AimDwell();
    dwell.aim('delete', 0);
    expect(dwell.aim('duplicate', POINT_PRESS_MS - 10)).toBe('aiming');
    // The time already spent over 'delete' must not count towards this one.
    expect(dwell.aim('duplicate', POINT_PRESS_MS)).toBe('aiming');
    expect(dwell.aim('duplicate', POINT_PRESS_MS - 10 + POINT_PRESS_MS)).toBe('press');
  });

  it('restarts the hold after the finger leaves the menu entirely', () => {
    const dwell = new AimDwell();
    dwell.aim('delete', 0);
    dwell.clear();
    expect(dwell.aim('delete', POINT_PRESS_MS)).toBe('aiming');
  });

  it('reports how long is left, so a still finger can be asked again', () => {
    const dwell = new AimDwell();
    expect(dwell.remaining(0)).toBeNull();
    dwell.aim('delete', 0);
    expect(dwell.remaining(0)).toBe(POINT_PRESS_MS);
    expect(dwell.remaining(200)).toBe(POINT_PRESS_MS - 200);
    expect(dwell.remaining(10_000)).toBe(0);
  });

  it('names the item being aimed at', () => {
    const dwell = new AimDwell();
    expect(dwell.aimedAt).toBeNull();
    dwell.aim('delete', 0);
    expect(dwell.aimedAt).toBe('delete');
    dwell.clear();
    expect(dwell.aimedAt).toBeNull();
  });
});
