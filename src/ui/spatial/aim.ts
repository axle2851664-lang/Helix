/**
 * Pressing a control by pointing at it.
 *
 * This is the arithmetic behind the index-finger press, kept out of the
 * component so it can be tested. The component owns the DOM: it measures
 * where the menu items actually are and does the clicking. Everything that
 * can be got wrong - which item the finger is over, and whether it has been
 * there long enough - lives here.
 */

/** How long the finger must rest on an item before it counts as a press. */
export const POINT_PRESS_MS = 550;

/** A rectangle in client coordinates, as `getBoundingClientRect` gives it. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The stage's own rectangle: the frame the normalised point is measured in. */
export interface Frame {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Where a normalised (0..1) point from the camera lands on the screen. */
export function toClient(point: Point, frame: Frame): Point {
  return {
    x: frame.left + point.x * frame.width,
    y: frame.top + point.y * frame.height,
  };
}

/**
 * Which of a list of boxes contains a point.
 *
 * Deliberately not `document.elementFromPoint`: that would also find
 * whatever sits behind the menu, so a finger crossing the stage would press
 * things it was never over. Only the boxes handed in are candidates, and the
 * first match wins - menu items do not overlap.
 */
export function boxAt(at: Point, boxes: readonly Box[]): number {
  return boxes.findIndex(
    (box) => at.x >= box.left && at.x <= box.right && at.y >= box.top && at.y <= box.bottom,
  );
}

export type Verdict = 'aiming' | 'press';

/**
 * The dwell: an item is pressed once the finger has rested on it long enough.
 *
 * A hold is a span of time, not a count of frames, so it is measured against
 * a clock passed in. That matters because the thing driving this only
 * reports when the finger *moves*: holding perfectly still produces no
 * updates at all, and a dwell counted in updates would never complete for
 * the steadiest hand. The caller asks again on a timer; `remaining` says
 * when.
 */
export class AimDwell {
  #on: { id: string; since: number } | null = null;

  /** The item the finger is currently resting on, or null. */
  get aimedAt(): string | null {
    return this.#on?.id ?? null;
  }

  /**
   * Report where the finger is. Returns 'press' exactly once per dwell:
   * the dwell is cleared by a press, so holding still does not repeat it.
   */
  aim(id: string, now: number, holdMs: number = POINT_PRESS_MS): Verdict {
    if (this.#on?.id !== id) {
      this.#on = { id, since: now };
      return 'aiming';
    }
    if (now - this.#on.since < holdMs) return 'aiming';
    this.#on = null;
    return 'press';
  }

  /** Milliseconds left before the current dwell presses, or null if idle. */
  remaining(now: number, holdMs: number = POINT_PRESS_MS): number | null {
    if (!this.#on) return null;
    return Math.max(0, holdMs - (now - this.#on.since));
  }

  clear(): void {
    this.#on = null;
  }
}
