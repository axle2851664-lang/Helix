import { expect, it } from 'vitest';
import { onStage } from './fit.js';

const HD = { width: 1280, height: 720 };

it('is the mirror image when they are the same shape', () => {
  expect(onStage({ x: 0.25, y: 0.4 }, HD, { width: 1920, height: 1080 })).toEqual({ x: 0.75, y: 0.4 });
});

it('allows for what was cut off the sides, or the top and bottom', () => {
  // A square stage shows the middle 720 of 1280 across.
  const square = { width: 900, height: 900 };
  expect(onStage({ x: 0.5, y: 0.1 }, HD, square).y).toBeCloseTo(0.1);
  expect(onStage({ x: 280 / 1280, y: 0.5 }, HD, square).x).toBeCloseTo(1);
  expect(onStage({ x: 1000 / 1280, y: 0.5 }, HD, square).x).toBeCloseTo(0);
  // An old camera on a wide stage loses its top and bottom.
  const old = { width: 640, height: 480 };
  expect(onStage({ x: 0.5, y: 0.125 }, old, { width: 1920, height: 1080 }).y).toBeCloseTo(0);
  // A hand just out of what is shown is off the edge, and still somewhere.
  expect(onStage({ x: 0.5, y: 0.02 }, old, { width: 1920, height: 1080 }).y).toBeLessThan(0);
});

it('does not divide by a camera that has not started', () => {
  expect(onStage({ x: 0.2, y: 0.3 }, { width: 0, height: 0 }, HD)).toEqual({ x: 0.8, y: 0.3 });
});
