/**
 * Where a window may be put, and how small it may be made.
 *
 * The same rules as `place_window` in `src-tauri/src/computer.rs`, for the
 * same reasons, because a window is a window: Victor's own floating panels
 * and the desktop's windows are both grabbed by a strip at the top, and both
 * become unreachable in exactly the same ways.
 *
 * Two copies of the rules is a cost. The alternative was worse: the desktop
 * clamp has to run in Rust, because the shell must not trust geometry handed
 * to it by the web view, and the panel clamp has to run here, because panels
 * never reach the shell at all. A shared implementation would mean one of
 * those two trusting the other. So they are written to the same numbers, and
 * a test in each place pins them.
 *
 * Pure. Nothing here reads the window object - the viewport is passed in -
 * so the rules can be argued about against numbers.
 */

/**
 * The smallest a window may be made.
 *
 * A window dragged down to nothing cannot be grabbed again, by hand or by
 * mouse. A resize that can destroy its own target is not a resize.
 */
export const MIN_WINDOW_SIZE = 120;

/**
 * How much of a window must stay inside the viewport.
 *
 * Not the whole window: hanging off an edge is ordinary and useful. But a
 * title bar pushed past the top is unreachable, and a window flung past the
 * right edge is gone.
 */
export const WINDOW_MARGIN = 80;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Viewport {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function placeWindow(box: Box, viewport: Viewport): Box {
  const width = Math.min(Math.max(box.width, MIN_WINDOW_SIZE), Math.max(viewport.width, MIN_WINDOW_SIZE));
  const height = Math.min(
    Math.max(box.height, MIN_WINDOW_SIZE),
    Math.max(viewport.height, MIN_WINDOW_SIZE),
  );

  const right = viewport.left + viewport.width;
  const bottom = viewport.top + viewport.height;

  // Leave a grabbable strip inside the left and right edges.
  const minX = viewport.left - Math.max(width - WINDOW_MARGIN, 0);
  const maxX = right - Math.min(WINDOW_MARGIN, width);
  // The top is not symmetrical: a title bar above the viewport cannot be
  // grabbed at all, so a window may never start higher than it.
  const minY = viewport.top;
  const maxY = bottom - Math.min(WINDOW_MARGIN, height);

  return {
    x: clamp(box.x, Math.min(minX, maxX), Math.max(maxX, minX)),
    y: clamp(box.y, Math.min(minY, maxY), Math.max(maxY, minY)),
    width,
    height,
  };
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

/**
 * Resize from a scale factor, keeping the centre where it is.
 *
 * Used by the two-handed gesture, which reports how far apart the hands are
 * rather than a corner position. Growing from the top left instead would walk
 * a window across the screen as it grew, which is not what the hands did.
 */
export function scaleAbout(box: Box, factor: number, viewport: Viewport): Box {
  const centreX = box.x + box.width / 2;
  const centreY = box.y + box.height / 2;
  const width = box.width * factor;
  const height = box.height * factor;
  return placeWindow(
    { x: centreX - width / 2, y: centreY - height / 2, width, height },
    viewport,
  );
}
