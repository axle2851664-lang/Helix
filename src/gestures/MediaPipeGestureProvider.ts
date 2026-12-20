import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type {
  GestureAvailability,
  GestureFrame,
  GestureProvider,
  Handedness,
  Point3D,
  TrackedHand,
} from './types.js';
import { buildHand, recognize } from './recognize.js';
import { frameInterval, type PacingTuning } from './pacing.js';

/**
 * Hand tracking via MediaPipe Hand Landmarker (spec 11).
 *
 * Runs entirely on the machine: the WASM runtime and the model are served from
 * Victor's own origin, not a CDN. That is required by the application's content
 * security policy, which permits no external origins, and it means camera
 * frames never leave the device - unlike speech recognition, this genuinely is
 * on-device.
 *
 * The model is not committed to the repository. `npm run fetch:models`
 * downloads it into `public/models/`, and this provider reports the file as
 * missing rather than failing obscurely if that step has not been run.
 */

const WASM_PATH = './mediapipe/wasm';
const MODEL_PATH = './models/hand_landmarker.task';

export class MediaPipeGestureProvider implements GestureProvider {
  readonly id = 'mediapipe';
  readonly name = 'MediaPipe Hands';
  // Frames are processed in WASM on this machine and never transmitted.
  readonly processing = 'on-device' as const;

  #landmarker: HandLandmarker | null = null;
  #running = false;
  #rafId: number | null = null;
  #lastVideoTime = -1;
  /** Carried between frames so pinch hysteresis works across the stream. */
  #wasPinching = false;
  /** When a hand was last in view, which decides the detection rate. */
  #lastHandAt: number | null = null;
  #lastDetectionAt = 0;
  #performanceMode = false;
  #pacing: PacingTuning | null = null;

  get tracking(): boolean {
    return this.#running;
  }

  isAvailable(): GestureAvailability {
    if (typeof WebAssembly === 'undefined') {
      return { available: false, reason: 'This browser has no WebAssembly support.' };
    }
    if (typeof window === 'undefined' || !window.isSecureContext) {
      return {
        available: false,
        reason: 'Hand tracking requires a secure context (HTTPS or localhost).',
      };
    }
    return { available: true };
  }

  /** Load the model. Separated so the UI can show progress before tracking. */
  async load(): Promise<void> {
    if (this.#landmarker) return;

    let vision;
    try {
      vision = await FilesetResolver.forVisionTasks(WASM_PATH);
    } catch (error) {
      throw new Error(
        'The hand tracking runtime could not be loaded. Run "npm run fetch:models" to install it.',
        { cause: error },
      );
    }

    try {
      this.#landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: 2,
        // Raised from the defaults: a false hand causes objects to jump, which
        // is worse than briefly losing tracking.
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6,
        minTrackingConfidence: 0.6,
      });
    } catch (error) {
      throw new Error(
        'The hand tracking model could not be loaded. Run "npm run fetch:models" to download it.',
        { cause: error },
      );
    }
  }

  async start(video: HTMLVideoElement, onFrame: (frame: GestureFrame) => void): Promise<void> {
    const availability = this.isAvailable();
    if (!availability.available) {
      throw new Error(availability.reason ?? 'Hand tracking is unavailable.');
    }

    await this.load();
    if (this.#running) return;
    this.#running = true;

    const tick = () => {
      if (!this.#running || !this.#landmarker) return;

      const now = performance.now();
      // Two separate savings. The first is free: re-running on the same video
      // frame costs GPU time and returns an identical answer. The second is a
      // choice - detection is paced down when no hand has been in view, and
      // further down in performance mode, rather than running at the
      // display's rate regardless of whether there is anything to see.
      const due = now - this.#lastDetectionAt >= this.#interval(now);

      if (due && video.currentTime !== this.#lastVideoTime && video.readyState >= 2) {
        this.#lastVideoTime = video.currentTime;
        this.#lastDetectionAt = now;

        try {
          const result = this.#landmarker.detectForVideo(video, performance.now());
          const hands: TrackedHand[] = [];

          result.landmarks.forEach((landmarks, index) => {
            const points: Point3D[] = landmarks.map((point) => ({
              x: point.x,
              y: point.y,
              z: typeof point.z === 'number' ? point.z : null,
            }));

            const category = result.handedness[index]?.[0];
            const handedness: Handedness =
              category?.categoryName === 'Left'
                ? 'left'
                : category?.categoryName === 'Right'
                  ? 'right'
                  : 'unknown';

            const hand = buildHand(points, handedness, category?.score ?? null);
            if (hand) hands.push(hand);
          });

          const frame = recognize(hands, {
            wasPinching: this.#wasPinching,
            timestamp: performance.now(),
          });
          this.#wasPinching = frame.pinch.active;
          if (hands.length > 0) this.#lastHandAt = now;
          onFrame(frame);
        } catch {
          // A single dropped frame is not worth stopping tracking for.
        }
      }

      this.#rafId = requestAnimationFrame(tick);
    };

    this.#rafId = requestAnimationFrame(tick);
  }

  /**
   * Performance mode, for when the machine's attention is wanted elsewhere.
   *
   * Tracking keeps running, slowly, rather than stopping: see the note in
   * pacing.ts about why idle must never mean off.
   */
  set performanceMode(on: boolean) {
    this.#performanceMode = on;
  }

  get performanceMode(): boolean {
    return this.#performanceMode;
  }

  set pacing(tuning: PacingTuning) {
    this.#pacing = tuning;
  }

  #interval(now: number): number {
    return frameInterval({
      lastHandAt: this.#lastHandAt,
      now,
      performanceMode: this.#performanceMode,
      ...(this.#pacing ? { tuning: this.#pacing } : {}),
    });
  }

  stop(): void {
    this.#running = false;
    if (this.#rafId !== null) {
      cancelAnimationFrame(this.#rafId);
      this.#rafId = null;
    }
    this.#lastVideoTime = -1;
    this.#wasPinching = false;
    this.#lastHandAt = null;
    this.#lastDetectionAt = 0;
  }

  /** Release the model. The landmarker holds GPU resources. */
  dispose(): void {
    this.stop();
    this.#landmarker?.close();
    this.#landmarker = null;
  }
}
