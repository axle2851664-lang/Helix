import { GestureStability, type GestureEvent, type GestureTuning } from '../gestures/stability.js';
import type { GestureFrame } from '../gestures/types.js';
import { readTwoHandPinch } from '../gestures/vocabulary.js';
import type { GestureController } from './GestureController.js';
import type { SpatialScene } from './SpatialScene.js';

/**
 * Gestures to interface state (spec 11, 12).
 *
 * The split here is deliberate, and it is the whole design.
 *
 * **Continuous manipulation** - dragging an object with a pinch - stays with
 * `GestureController`, which is driven by the recognizer's own two-threshold
 * pinch. A grab has to engage the instant the fingers close; routing it
 * through the stability layer would add the confirmation frames and the hold
 * to every pick-up, and a drag that starts a fifth of a second late feels
 * broken in a way that no amount of accuracy makes up for. Hysteresis is the
 * right guard for a sustained gesture: it stops a hand hovering at the
 * threshold from dropping what it is holding.
 *
 * **Discrete commands** - resize, rotate, point, pause, swipe, magnify, open
 * the interface - go through `GestureStability`. These are the ones where a
 * false positive costs something: a workspace that switches itself, a menu
 * that opens over whatever the hand drifted across. They can afford to wait
 * for several frames of agreement, because nothing is following the hand
 * while they are being confirmed.
 *
 * So the two paths are not duplicate pinch detection. They are a continuous
 * channel and a command channel, guarded by what each kind of gesture
 * actually needs.
 *
 * Scale and rotation are a third case: the *gesture* is confirmed once, as a
 * command, and then tracked continuously from the live hand separation until
 * it ends. Confirming each frame would make resizing stutter; not confirming
 * at all would let two hands that happen to be pinching resize the scene.
 *
 * Nothing here reads the clock or touches the DOM. Frames carry their own
 * timestamps, and everything outside the scene leaves as a callback, so the
 * whole mapping is testable without a camera.
 */

export interface GestureBridgeHandlers {
  /** A hand swipe asks for the next or previous workspace. */
  onSwitchWorkspace?: (direction: 'left' | 'right') => void;
  /** A double pinch asks to magnify, or to be told more about, an object. */
  onMagnify?: (objectId: string | null) => void;
  /** A palm facing the camera asks for Victor's main interface. */
  onOpenInterface?: () => void;
  /** Pointing highlights an object without selecting it. */
  onHighlight?: (objectId: string | null) => void;
  /** Gesture interaction was paused or resumed by a closed fist. */
  onPausedChange?: (paused: boolean) => void;
  /** Every confirmed gesture, for the on-screen read-out. */
  onGesture?: (event: GestureEvent) => void;
}

export interface GestureBridgeOptions {
  scene: SpatialScene;
  controller: GestureController;
  handlers?: GestureBridgeHandlers;
  tuning?: Partial<GestureTuning>;
  /** Matches the mirrored selfie-view preview, as the controller does. */
  mirrored?: boolean;
}

/** A resize or rotation in progress, with the state it started from. */
interface Manipulation {
  objectId: string;
  separation: number;
  scale: number;
  rotation: number;
}

export class GestureBridge {
  readonly #scene: SpatialScene;
  readonly #controller: GestureController;
  readonly #handlers: GestureBridgeHandlers;
  readonly #stability: GestureStability;
  readonly #mirrored: boolean;

  #manipulation: Manipulation | null = null;
  #highlighted: string | null = null;
  #paused = false;

  constructor(options: GestureBridgeOptions) {
    this.#scene = options.scene;
    this.#controller = options.controller;
    this.#handlers = options.handlers ?? {};
    this.#mirrored = options.mirrored ?? true;
    this.#stability = new GestureStability(options.tuning ?? {});
  }

  get paused(): boolean {
    return this.#paused;
  }

  set tuning(next: Partial<GestureTuning>) {
    this.#stability.tuning = next;
  }

  #toScreen(point: { x: number; y: number }): { x: number; y: number } {
    return { x: this.#mirrored ? 1 - point.x : point.x, y: point.y };
  }

  /** Feed one frame. Returns the gestures confirmed by it. */
  update(frame: GestureFrame): GestureEvent[] {
    const events = this.#stability.push(frame.hands, frame.timestamp);

    for (const event of events) {
      this.#handlers.onGesture?.(event);
      this.#apply(event, frame);
    }

    // The fist is the one gesture that works while paused, because it is what
    // unpauses. Everything else stops here.
    const paused = this.#stability.paused;
    if (paused !== this.#paused) {
      this.#paused = paused;
      if (paused) {
        this.#manipulation = null;
        this.#setHighlight(null);
        this.#controller.reset();
      }
      this.#handlers.onPausedChange?.(paused);
    }
    if (paused) return events;

    this.#trackManipulation(frame);
    this.#trackPointer(frame);

    // Dragging is the continuous channel; see the note at the top of the file.
    // It is skipped while two hands are manipulating one object, so a resize
    // does not also drag.
    if (!this.#manipulation) this.#controller.update(frame);

    return events;
  }

  #apply(event: GestureEvent, frame: GestureFrame): void {
    switch (event.name) {
      case 'two-hand-pinch': {
        this.#beginManipulation(event);
        break;
      }
      case 'swipe': {
        // Only sideways swipes change workspace. Up and down are reported but
        // not bound to anything, rather than being quietly rounded to a side.
        if (event.direction === 'left' || event.direction === 'right') {
          const direction = this.#mirrored
            ? event.direction === 'left'
              ? 'right'
              : 'left'
            : event.direction;
          this.#handlers.onSwitchWorkspace?.(direction);
        }
        break;
      }
      case 'double-pinch': {
        const target = event.point ? this.#scene.hitTest(this.#toScreen(event.point)) : null;
        this.#handlers.onMagnify?.(target?.id ?? this.#scene.selectedId);
        break;
      }
      case 'palm-forward': {
        this.#handlers.onOpenInterface?.();
        break;
      }
      default:
        break;
    }
    void frame;
  }

  /**
   * Both hands pinching starts a resize of the selected object, or of whatever
   * is between the hands when nothing is selected.
   */
  #beginManipulation(event: GestureEvent): void {
    if (event.separation === undefined) return;

    const selected = this.#scene.selected;
    const target =
      selected ??
      (event.point ? this.#scene.hitTest(this.#toScreen(event.point), 0.2) : null);
    if (!target) return;

    this.#scene.select(target.id);
    this.#manipulation = {
      objectId: target.id,
      separation: event.separation,
      scale: target.scale,
      rotation: target.rotation,
    };
  }

  /** Resize and rotate from the live hand positions, once confirmed. */
  #trackManipulation(frame: GestureFrame): void {
    const manipulation = this.#manipulation;
    if (!manipulation) return;

    const two = readTwoHandPinch(frame.hands, true);
    if (!two.present || two.separation === null) {
      this.#manipulation = null;
      return;
    }

    const object = this.#scene.get(manipulation.objectId);
    if (!object) {
      this.#manipulation = null;
      return;
    }

    if (manipulation.separation > 0) {
      this.#scene.setScale(
        manipulation.objectId,
        manipulation.scale * (two.separation / manipulation.separation),
      );
    }

    const delta = this.#stability.rotationDelta(frame.hands);
    if (delta !== null && delta !== 0) {
      this.#scene.setRotation(manipulation.objectId, object.rotation + delta);
    }
  }

  /**
   * An extended index finger highlights what it is over.
   *
   * Highlighting is not selecting. Pointing moves around constantly, and a
   * selection that followed it would mean the next gesture acted on whatever
   * the finger last crossed. The highlight is a hint; a pinch is what commits.
   */
  #trackPointer(frame: GestureFrame): void {
    const pointing = this.#stability.heldPoint(frame.timestamp);
    if (!pointing?.point) {
      this.#setHighlight(null);
      return;
    }
    const hit = this.#scene.hitTest(this.#toScreen(pointing.point));
    this.#setHighlight(hit?.id ?? null);
  }

  #setHighlight(id: string | null): void {
    if (this.#highlighted === id) return;
    this.#highlighted = id;
    this.#handlers.onHighlight?.(id);
  }

  get highlighted(): string | null {
    return this.#highlighted;
  }

  /**
   * True while a pinch has been held long enough to count as a deliberate
   * grab, so the interface can show that the hold is what keeps an object
   * selected rather than leaving the user guessing when they may let go.
   */
  holding(now: number): boolean {
    return this.#stability.heldPinch(now) !== null;
  }

  /** Drop all interaction state, e.g. when the camera stops. */
  reset(): void {
    this.#stability.reset();
    this.#manipulation = null;
    this.#setHighlight(null);
    this.#paused = false;
    this.#controller.reset();
  }
}
