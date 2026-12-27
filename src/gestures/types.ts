/**
 * Hand tracking provider interface (spec 11).
 *
 * `MediaPipeGestureProvider` implements this against MediaPipe's hand
 * landmarker, with the runtime and model served from Victor's own origin. It
 * needs the model to have been fetched (`npm run fetch:models`), which is why
 * the contract still has a null implementation: a machine without the model,
 * without a camera, or on an insecure origin gets a provider that says so.
 *
 * What is deliberately absent is any simulation. A pinch synthesised from a
 * mouse click would look like working hand tracking while saying nothing
 * about whether this camera, in this light, can actually recognise one. The
 * mouse and keyboard remain the real fallback for manipulating spatial
 * objects - as a fallback, not as a disguise for gestures.
 */

import type { HandShape } from './measure.js';

/** Normalised 0..1 coordinates, so they survive any preview size. */
export interface Point2D {
  x: number;
  y: number;
}

export interface Point3D extends Point2D {
  /** Relative depth where the provider reports it; null when it does not. */
  z: number | null;
}

export type Handedness = 'left' | 'right' | 'unknown';

/** One tracked hand. Landmark order follows the provider's own convention. */
export interface TrackedHand {
  handedness: Handedness;
  /** 0..1 tracking confidence, or null when the provider does not report it. */
  confidence: number | null;
  landmarks: Point3D[];
  /** Centre of the palm, for coarse positioning. */
  palm: Point2D;
  /** What it measures, however it is held. Null when there was too little of it. */
  shape: HandShape | null;
  /** The same for as long as it is the same hand. */
  id: number;
  /** False while it has only just been lost, and may well be back. */
  seen: boolean;
  /** Whether it is pinching, once that is settled. Left out if nobody has. */
  pinching?: boolean;
}

export interface PinchState {
  active: boolean;
  /** Distance between thumb and index tip, normalised. Null when no hand. */
  distance: number | null;
  /** Midpoint of the pinch, used as the grab anchor. */
  position: Point2D | null;
}

/** Two-handed manipulation, for scale and rotation. */
export interface TwoHandState {
  active: boolean;
  /** Distance between hands, normalised. Drives scale. */
  separation: number | null;
  /** Angle between hands in radians. Drives rotation. */
  angle: number | null;
}

export interface GestureFrame {
  hands: TrackedHand[];
  pinch: PinchState;
  twoHand: TwoHandState;
  /** True when a hand is open, i.e. a release. */
  openHand: boolean;
  timestamp: number;
}

export interface GestureAvailability {
  available: boolean;
  reason?: string;
}

export interface GestureProvider {
  readonly id: string;
  readonly name: string;
  /** Whether frames are processed on the machine or sent elsewhere. */
  readonly processing: 'on-device' | 'remote' | 'unknown';

  isAvailable(): GestureAvailability;

  /**
   * Begin tracking from a live video element. Resolves once the model is
   * loaded and the first frame has been processed, so a "tracking" indicator
   * cannot appear before tracking is genuinely running.
   */
  start(video: HTMLVideoElement, onFrame: (frame: GestureFrame) => void): Promise<void>;
  stop(): void;
  readonly tracking: boolean;
}

/**
 * The provider in use when hand tracking cannot run here. It refuses rather
 * than emitting synthetic frames.
 */
export class NullGestureProvider implements GestureProvider {
  readonly id = 'none';
  readonly name = 'No hand tracking';
  readonly processing = 'unknown' as const;
  readonly tracking = false;

  static readonly REASON =
    'Hand tracking is not available on this machine. Gestures are deliberately not ' +
    'simulated from mouse input, so the mouse is the fallback rather than a stand-in.';

  isAvailable(): GestureAvailability {
    return { available: false, reason: NullGestureProvider.REASON };
  }

  async start(): Promise<void> {
    throw new Error(NullGestureProvider.REASON);
  }

  stop(): void {
    // Nothing is running.
  }
}
