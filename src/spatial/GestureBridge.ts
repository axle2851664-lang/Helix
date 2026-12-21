import { GestureStability, type GestureEvent, type GestureTuning } from '../gestures/stability.js';
import type { GestureFrame } from '../gestures/types.js';
import { readTwoHandPinch } from '../gestures/vocabulary.js';
import type { GestureController } from './GestureController.js';
import type { SpatialScene } from './SpatialScene.js';
import type { PanelLayout } from '../windows/PanelLayout.js';
import type { Viewport } from '../windows/geometry.js';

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
  /**
   * A double pinch whose second pinch is still held: tell me about this.
   *
   * Separate from `onMagnify` because they are different requests. Magnify
   * is "show me this bigger", which Victor can do on its own; explain is
   * "say something about this", which costs a model call. Collapsing them
   * would mean every magnify asked a model a question nobody wanted.
   */
  onExplain?: (objectId: string | null) => void;
  /** A palm facing the camera asks for Victor's main interface. */
  onOpenInterface?: () => void;
  /** Pointing highlights an object without selecting it. */
  onHighlight?: (objectId: string | null) => void;
  /**
   * Where the index finger is pointing, in screen fractions, or null.
   *
   * Separate from `onHighlight`, which names a scene object. A finger can
   * also be over a menu, and the menu is laid out by the browser rather than
   * by the scene, so what it needs is the position - not an object id.
   */
  onPointAt?: (point: { x: number; y: number } | null) => void;
  /** Gesture interaction was paused or resumed by a closed fist. */
  onPausedChange?: (paused: boolean) => void;
  /** Every confirmed gesture, for the on-screen read-out. */
  onGesture?: (event: GestureEvent) => void;
}

export interface GestureBridgeOptions {
  scene: SpatialScene;
  controller: GestureController;
  /**
   * Victor's floating panels, when there are any to move.
   *
   * Optional because the scene works without them; a hand over the stage
   * manipulates objects, and a hand over a panel moves the panel.
   */
  panels?: PanelLayout;
  /** The pixel space the panels live in. Passed in, never read from window. */
  viewport?: () => Viewport;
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

  readonly #panels: PanelLayout | undefined;
  readonly #viewport: () => Viewport;

  #manipulation: Manipulation | null = null;
  /** The panel a pinch picked up, and where it was grabbed. */
  #heldPanel: { name: string; dx: number; dy: number; width: number } | null = null;
  #highlighted: string | null = null;
  #paused = false;
  /** Whether the current held second pinch has already asked its question. */
  #explained = false;

  constructor(options: GestureBridgeOptions) {
    this.#scene = options.scene;
    this.#controller = options.controller;
    this.#handlers = options.handlers ?? {};
    this.#mirrored = options.mirrored ?? true;
    this.#panels = options.panels;
    this.#viewport =
      options.viewport ??
      (() => ({
        left: 0,
        top: 0,
        width: typeof window === 'undefined' ? 1440 : window.innerWidth,
        height: typeof window === 'undefined' ? 900 : window.innerHeight,
      }));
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
        this.#heldPanel = null;
        this.#setHighlight(null);
        this.#report(null);
        this.#controller.reset();
      }
      this.#handlers.onPausedChange?.(paused);
    }
    if (paused) return events;

    this.#trackManipulation(frame);
    this.#trackExplain(frame);
    this.#trackRotation(frame);
    this.#trackPointer(frame);
    if (this.#trackPanel(frame)) return events;

    // Dragging is the continuous channel; see the note at the top of the file.
    // It is skipped while two hands are manipulating one object, so a resize
    // does not also drag.
    if (!this.#manipulation) this.#controller.update(frame);

    return events;
  }

  /**
   * A pinch over one of Victor's panels moves it.
   *
   * Checked before the stage, and returning true stops the stage being
   * driven by the same hand: a pinch is one grab, and a hand that moved a
   * panel and dragged an object behind it at the same time would be two.
   *
   * Pixels here, not the normalised coordinates the scene uses, because a
   * panel is laid out in pixels over the whole window and the scene is laid
   * out in fractions of the stage. Converting one to the other is this
   * function's job and nothing else's.
   */
  #trackPanel(frame: GestureFrame): boolean {
    const panels = this.#panels;
    if (!panels) return false;

    if (!frame.pinch.active || !frame.pinch.position) {
      this.#heldPanel = null;
      return false;
    }

    const view = this.#viewport();
    const screen = this.#toScreen(frame.pinch.position);
    const point = { x: view.left + screen.x * view.width, y: view.top + screen.y * view.height };

    if (!this.#heldPanel) {
      const name = panels.at(point);
      if (!name) return false;
      const box = panels.get(name);
      if (!box) return false;
      panels.focus(name);
      // The offset from where it was grabbed, so the panel does not snap its
      // corner to the fingers the instant it is picked up.
      this.#heldPanel = { name, dx: box.x - point.x, dy: box.y - point.y, width: box.width };
      return true;
    }

    const held = this.#heldPanel;
    panels.move(held.name, point.x + held.dx, point.y + held.dy, view);
    return true;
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

    // A focused panel takes the resize. The alternative - always resizing
    // the stage object - would mean two hands over a panel resized something
    // behind it.
    const panels = this.#panels;
    const focused = panels?.focused;
    if (panels && focused && panels.get(focused)) {
      this.#manipulation = {
        objectId: `panel:${focused}`,
        separation: event.separation,
        scale: 1,
        rotation: 0,
      };
      return;
    }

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

    if (manipulation.objectId.startsWith('panel:')) {
      const name = manipulation.objectId.slice('panel:'.length);
      if (manipulation.separation > 0) {
        // Scaled from the separation at the moment the gesture was
        // confirmed, so the panel tracks the hands rather than compounding
        // a factor every frame.
        const factor = two.separation / manipulation.separation;
        this.#panels?.scale(name, factor / (manipulation.scale || 1), this.#viewport());
        manipulation.scale = factor;
      }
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
  /**
   * Two fingers turning the selected object.
   *
   * Only ever the *selected* object. A rotation grip carries no position the
   * way a pinch does - the hand turns where it is - so there is nothing to
   * hit-test against, and guessing at whatever happens to be under the palm
   * would turn things the person never chose. Point at it, or pinch it, and
   * then turn it.
   *
   * Skipped while two hands are manipulating, because that path already
   * rotates from the angle between the hands and two sources of rotation on
   * one object fight each other.
   */
  #trackRotation(frame: GestureFrame): void {
    if (this.#manipulation) return;
    const hand = frame.hands[0] ?? null;
    const turn = this.#stability.heldRotate(frame.timestamp, hand);
    if (!turn || turn.delta === undefined) return;

    const selected = this.#scene.selected;
    if (!selected) return;

    // Mirrored preview means a clockwise wrist reads as anticlockwise in
    // the landmarks, the same reversal the swipe handler makes.
    const delta = this.#mirrored ? -turn.delta : turn.delta;
    this.#scene.setRotation(selected.id, selected.rotation + delta);
    this.#handlers.onGesture?.(turn);
  }

  /**
   * The second pinch of a double pinch, held.
   *
   * Fires once per hold, on the edge, because the held pinch is reported
   * every frame and asking a model the same question sixty times a second
   * is not a feature. `#explained` is cleared when the hold ends, so doing
   * it again asks again.
   */
  #trackExplain(frame: GestureFrame): void {
    const held = this.#stability.heldPinch(frame.timestamp);
    if (!held?.explains) {
      this.#explained = false;
      return;
    }
    if (this.#explained) return;
    this.#explained = true;

    const point = frame.pinch.position;
    const target = point ? this.#scene.hitTest(this.#toScreen(point)) : null;
    this.#handlers.onExplain?.(target?.id ?? this.#scene.selectedId);
  }

  #trackPointer(frame: GestureFrame): void {
    const pointing = this.#stability.heldPoint(frame.timestamp);
    if (!pointing?.point) {
      this.#setHighlight(null);
      this.#report(null);
      return;
    }
    const screen = this.#toScreen(pointing.point);
    this.#report(screen);
    const hit = this.#scene.hitTest(screen);
    this.#setHighlight(hit?.id ?? null);
  }

  /** Only when it changes meaningfully, so the menu is not re-rendered at
   *  camera frame rate by a hand that is holding still. */
  #lastPoint: { x: number; y: number } | null = null;

  #report(point: { x: number; y: number } | null): void {
    const last = this.#lastPoint;
    if (point === null) {
      if (last === null) return;
      this.#lastPoint = null;
      this.#handlers.onPointAt?.(null);
      return;
    }
    if (last && Math.abs(last.x - point.x) < 0.002 && Math.abs(last.y - point.y) < 0.002) return;
    this.#lastPoint = point;
    this.#handlers.onPointAt?.(point);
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
    this.#heldPanel = null;
    this.#setHighlight(null);
    this.#paused = false;
    this.#controller.reset();
  }
}
