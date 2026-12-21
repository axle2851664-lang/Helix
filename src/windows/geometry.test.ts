import { describe, expect, it } from 'vitest';
import { MIN_WINDOW_SIZE, WINDOW_MARGIN, placeWindow, scaleAbout, type Viewport } from './geometry.js';

const SCREEN: Viewport = { left: 0, top: 0, width: 1920, height: 1080 };

/**
 * These mirror the Rust tests in `src-tauri/src/computer.rs` on purpose.
 *
 * Two clamps exist because the shell must not trust geometry from the web
 * view and panels never reach the shell. Written to the same numbers, pinned
 * in both places: if one drifts, one of these two suites goes red.
 */
describe('placing a window', () => {
  it('will not shrink one until it cannot be grabbed', () => {
    const box = placeWindow({ x: 100, y: 100, width: 2, height: 2 }, SCREEN);
    expect(box.width).toBe(MIN_WINDOW_SIZE);
    expect(box.height).toBe(MIN_WINDOW_SIZE);
  });

  it('will not grow one past the viewport', () => {
    const box = placeWindow({ x: 0, y: 0, width: 99_999, height: 99_999 }, SCREEN);
    expect(box.width).toBe(SCREEN.width);
    expect(box.height).toBe(SCREEN.height);
  });

  it('keeps a grabbable strip on screen at either side', () => {
    const right = placeWindow({ x: 5000, y: 100, width: 400, height: 300 }, SCREEN);
    expect(SCREEN.width - right.x).toBeGreaterThanOrEqual(WINDOW_MARGIN);

    const left = placeWindow({ x: -5000, y: 100, width: 400, height: 300 }, SCREEN);
    expect(left.x + 400).toBeGreaterThanOrEqual(WINDOW_MARGIN);
  });

  it('never pushes one above the viewport', () => {
    // Asymmetric with the sides, deliberately: a title bar above the top
    // cannot be grabbed at all, so this is a floor rather than a margin.
    expect(placeWindow({ x: 100, y: -400, width: 400, height: 300 }, SCREEN).y).toBe(SCREEN.top);
  });

  it('leaves a position that is already fine alone', () => {
    const box = { x: 300, y: 200, width: 400, height: 300 };
    expect(placeWindow(box, SCREEN)).toEqual(box);
  });
});

describe('resizing about the centre', () => {
  it('keeps the centre still while the size changes', () => {
    const box = { x: 500, y: 400, width: 400, height: 200 };
    const grown = scaleAbout(box, 1.5, SCREEN);

    expect(grown.width).toBe(600);
    expect(grown.height).toBe(300);
    // Growing from the top left would walk the window across the screen as
    // it grew, which is not what two hands moving apart did.
    expect(grown.x + grown.width / 2).toBe(box.x + box.width / 2);
    expect(grown.y + grown.height / 2).toBe(box.y + box.height / 2);
  });

  it('still obeys the minimum when shrunk hard', () => {
    const tiny = scaleAbout({ x: 500, y: 400, width: 400, height: 200 }, 0.01, SCREEN);
    expect(tiny.width).toBe(MIN_WINDOW_SIZE);
    expect(tiny.height).toBe(MIN_WINDOW_SIZE);
  });
});
