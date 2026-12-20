/**
 * How often hand detection should run (spec 11, performance).
 *
 * Detection is the expensive part of gesture tracking: it runs a model on the
 * GPU for every frame it is given. Running it at the display's refresh rate
 * when nobody's hands are in view burns that budget for nothing, and on a
 * machine also running a game it is budget taken from the game.
 *
 * So the rate is decided rather than assumed, by three states:
 *
 * - **Active** - a hand was seen recently. Full rate; this is the state where
 *   latency is the only thing that matters.
 * - **Idle** - no hand for a while. Detection keeps running, at a rate just
 *   high enough to notice a hand arriving, because stopping entirely would
 *   mean the user has to press something to start gesturing again.
 * - **Performance mode** - the user has asked for the machine's attention to
 *   go elsewhere. Lowest rate.
 *
 * Idle never means off. A tracker that quietly stopped would be worse than one
 * that is honestly slower: the hand would be there and nothing would happen.
 *
 * Pure, and takes the clock as an argument, so the states can be tested
 * without waiting for any of them.
 */

export interface PacingTuning {
  /** Detections per second while hands are in view. */
  activeHz: number;
  /** Detections per second once no hand has been seen for `idleAfterMs`. */
  idleHz: number;
  /** Detections per second while performance mode is on. */
  performanceHz: number;
  /** How long after the last hand before idling. */
  idleAfterMs: number;
}

export const DEFAULT_PACING: PacingTuning = {
  activeHz: 60,
  idleHz: 8,
  performanceHz: 4,
  idleAfterMs: 2500,
};

export type PacingState = 'active' | 'idle' | 'performance';

export interface PacingInput {
  /** When a hand was last seen, or null if none has been. */
  lastHandAt: number | null;
  now: number;
  performanceMode: boolean;
  tuning?: PacingTuning;
}

export function pacingState(input: PacingInput): PacingState {
  const tuning = input.tuning ?? DEFAULT_PACING;
  if (input.performanceMode) return 'performance';
  if (input.lastHandAt === null) return 'idle';
  return input.now - input.lastHandAt <= tuning.idleAfterMs ? 'active' : 'idle';
}

/** The minimum gap between detections, in milliseconds. */
export function frameInterval(input: PacingInput): number {
  const tuning = input.tuning ?? DEFAULT_PACING;
  const hz = {
    active: tuning.activeHz,
    idle: tuning.idleHz,
    performance: tuning.performanceHz,
  }[pacingState(input)];
  // A rate of zero would mean never, which is the one answer this must not
  // give: see the note above about idle never meaning off.
  return 1000 / Math.max(1, hz);
}
