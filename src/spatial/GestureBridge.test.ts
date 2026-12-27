import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GestureBridge, type GestureBridgeHandlers } from './GestureBridge.js';
import { GestureController } from './GestureController.js';
import { SpatialScene } from './SpatialScene.js';
import { PanelLayout } from '../windows/PanelLayout.js';
import { buildHand, recognize } from '../gestures/recognize.js';
import { makeHand, type SyntheticHand } from '../gestures/hands.js';
import { pointTarget } from '../gestures/vocabulary.js';
import type { GestureFrame, TrackedHand } from '../gestures/types.js';

/**
 * Gestures reaching real state, tested as such.
 *
 * Unlike GestureController.test.ts, these frames carry real landmarks: the
 * bridge runs the classifiers and the stability layer itself, so handing it a
 * pre-decided `pinch.active` would test nothing. The hands come from the same
 * synthetic builder the vocabulary tests use.
 *
 * The screen is mirrored, so a hand at gesture x appears at 1 - x. Objects are
 * placed in screen coordinates and hands in gesture coordinates, flipped here,
 * so each test reads in terms of what the user would see.
 */
const hand = (options: SyntheticHand = {}): TrackedHand =>
  buildHand(makeHand(options), 'right', 0.9) as TrackedHand;

const mirrored = (screen: { x: number; y: number }) => ({ x: 1 - screen.x, y: screen.y });

/**
 * Frames exactly as the provider builds them.
 *
 * `recognize` is what decides `pinch.active`, and the controller's drag
 * depends on it, so writing `active: false` into these frames by hand would
 * quietly excuse the bridge from ever having to keep a resize and a drag
 * apart. The pinch hysteresis needs the previous frame's answer, which the
 * provider threads through; this does the same.
 */
let wasPinching = false;

function frame(hands: TrackedHand[], timestamp: number): GestureFrame {
  const built = recognize(hands, { wasPinching, timestamp });
  wasPinching = built.pinch.active;
  return built;
}

const POINT: SyntheticHand = { fingers: [true, false, false, false], pinchGap: 1.1 };

/**
 * A pointing hand whose *fingertip* lands on a screen point.
 *
 * What points is the finger, not the hand: `pointTarget` returns the index
 * tip, which sits better than a tenth of the frame from the palm centre. The
 * offset is measured from the builder rather than written down, so this keeps
 * working if the synthetic hand's proportions change.
 */
function pointingAt(screen: { x: number; y: number }): SyntheticHand {
  const probe = { x: 0.5, y: 0.5 };
  const tip = pointTarget(hand({ ...POINT, centre: probe }));
  const offset = tip ? { x: tip.x - probe.x, y: tip.y - probe.y } : { x: 0, y: 0 };
  const wanted = mirrored(screen);
  return { ...POINT, centre: { x: wanted.x - offset.x, y: wanted.y - offset.y } };
}
const FIST: SyntheticHand = { fingers: [false, false, false, false], pinchGap: 0.3 };
const PALM: SyntheticHand = { pinchGap: 1.2, knuckleWidth: 0.9 };
const PINCH: SyntheticHand = { pinchGap: 0.1 };

function run(
  bridge: GestureBridge,
  shapes: (SyntheticHand | null)[],
  start = 1000,
  step = 16,
) {
  shapes.forEach((shape, i) => {
    bridge.update(frame(shape === null ? [] : [hand(shape)], start + i * step));
  });
}

/** The same shape for n frames. */
const repeat = (shape: SyntheticHand | null, n: number) => Array.from({ length: n }, () => shape);

describe('GestureBridge', () => {
  let scene: SpatialScene;
  let controller: GestureController;
  let bridge: GestureBridge;
  type Spied = {
    [K in keyof Required<GestureBridgeHandlers>]: ReturnType<
      typeof vi.fn<Required<GestureBridgeHandlers>[K]>
    >;
  };
  let handlers: Pick<
    Spied,
    | 'onSwitchWorkspace'
    | 'onMagnify'
    | 'onExplain'
    | 'onOpenInterface'
    | 'onHighlight'
    | 'onPausedChange'
  >;

  beforeEach(() => {
    scene = new SpatialScene();
    controller = new GestureController({ scene });
    handlers = {
      onSwitchWorkspace: vi.fn<Required<GestureBridgeHandlers>['onSwitchWorkspace']>(),
      onMagnify: vi.fn<Required<GestureBridgeHandlers>['onMagnify']>(),
      onExplain: vi.fn<Required<GestureBridgeHandlers>['onExplain']>(),
      onOpenInterface: vi.fn<Required<GestureBridgeHandlers>['onOpenInterface']>(),
      onHighlight: vi.fn<Required<GestureBridgeHandlers>['onHighlight']>(),
      onPausedChange: vi.fn<Required<GestureBridgeHandlers>['onPausedChange']>(),
    };
    bridge = new GestureBridge({ scene, controller, handlers });
    wasPinching = false;
  });

  describe('double pinch, and holding the second', () => {
    const OPEN: SyntheticHand = { pinchGap: 1.2 };

    /** Pinch, let go, pinch again inside the window. */
    const doublePinch = (second: number) => [
      ...repeat(PINCH, 2),
      ...repeat(OPEN, 2),
      ...repeat(PINCH, second),
    ];

    it('magnifies on a double pinch, and asks nothing', () => {
      scene.add({ label: 'Chart', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      run(bridge, doublePinch(2));
      expect(handlers.onMagnify).toHaveBeenCalledTimes(1);
      expect(handlers.onExplain).not.toHaveBeenCalled();
    });

    it('asks to be told about it when the second pinch is held', () => {
      const object = scene.add({ label: 'Chart', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      scene.select(object.id);
      run(bridge, doublePinch(40));
      expect(handlers.onExplain).toHaveBeenCalledWith(object.id);
    });

    it('asks once per hold, not once per frame', () => {
      scene.add({ label: 'Chart', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      run(bridge, doublePinch(60));
      expect(handlers.onExplain).toHaveBeenCalledTimes(1);
    });

    it('asks again when the hold is released and repeated', () => {
      scene.add({ label: 'Chart', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      run(bridge, doublePinch(40));
      run(bridge, repeat(OPEN, 4), 4000);
      run(bridge, doublePinch(40), 5000);
      expect(handlers.onExplain).toHaveBeenCalledTimes(2);
    });

    it('does not ask when an ordinary pinch is held', () => {
      // The sustained grab. Same shape, same duration, different history -
      // and the difference has to survive, or every drag asks a question.
      scene.add({ label: 'Chart', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      run(bridge, repeat(PINCH, 60));
      expect(handlers.onExplain).not.toHaveBeenCalled();
    });
  });

  describe('two-finger rotation', () => {
    const GRIP: SyntheticHand = { fingers: [true, true, false, false], pinchGap: 1.1 };

    /** The grip, turned by `turn`, held for `n` frames. */
    const turning = (turns: number[]) => turns.map((rotate) => ({ ...GRIP, rotate }));

    it('turns the selected object as the wrist turns', () => {
      const object = scene.add({ label: 'Model', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      scene.select(object.id);
      // Held still first, so the grip is confirmed and a bearing recorded.
      run(bridge, turning([0, 0, 0, 0, 0.3]));
      const after = scene.get(object.id)?.rotation ?? 0;
      expect(Math.abs(after)).toBeGreaterThan(0.2);
    });

    it('turns the other way when the wrist does', () => {
      const object = scene.add({ label: 'Model', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      scene.select(object.id);
      run(bridge, turning([0, 0, 0, 0, 0.3]));
      const clockwise = scene.get(object.id)?.rotation ?? 0;

      scene.setRotation(object.id, 0);
      wasPinching = false;
      run(bridge, turning([0, 0, 0, 0, -0.3]), 5000);
      const other = scene.get(object.id)?.rotation ?? 0;
      expect(Math.sign(other)).toBe(-Math.sign(clockwise));
    });

    it('turns nothing when no object is selected', () => {
      const object = scene.add({ label: 'Model', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      run(bridge, turning([0, 0, 0, 0, 0.3]));
      expect(scene.get(object.id)?.rotation).toBe(0);
    });

    it('does not turn on a single frame of the shape', () => {
      const object = scene.add({ label: 'Model', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      scene.select(object.id);
      run(bridge, [{ ...GRIP, rotate: 0 }, { ...GRIP, rotate: 0.4 }]);
      expect(scene.get(object.id)?.rotation).toBe(0);
    });

    it('does not turn when a pointing finger moves across the view', () => {
      // One finger is not two. The neighbouring shape must not rotate things.
      const object = scene.add({ label: 'Model', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      scene.select(object.id);
      run(bridge, [
        { ...POINT, rotate: 0 },
        { ...POINT, rotate: 0 },
        { ...POINT, rotate: 0 },
        { ...POINT, rotate: 0 },
        { ...POINT, rotate: 0.5 },
      ]);
      expect(scene.get(object.id)?.rotation).toBe(0);
    });

    it('forgets the bearing when the hand leaves, so returning does not spin it', () => {
      const object = scene.add({ label: 'Model', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      scene.select(object.id);
      run(bridge, turning([0, 0, 0, 0]));
      run(bridge, repeat(null, 4), 3000);
      // Back, at a very different wrist angle. Without forgetting, the whole
      // difference would be applied in one frame.
      run(bridge, turning([1.2, 1.2, 1.2, 1.2]), 6000);
      expect(Math.abs(scene.get(object.id)?.rotation ?? 0)).toBeLessThan(0.05);
    });

    it('forgets the bearing when the grip is dropped, hand still in view', () => {
      /*
        Distinct from the hand leaving, and a different line of code. Here
        the hand never goes away - it stops making the shape, turns while
        pointing, and makes the shape again. Without forgetting, the whole
        angle it turned through while pointing lands on the object in one
        frame the moment the grip is recognised again.
      */
      const object = scene.add({ label: 'Model', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      scene.select(object.id);
      run(bridge, turning([0, 0, 0, 0]));
      run(bridge, [
        { ...POINT, rotate: 0.4 },
        { ...POINT, rotate: 0.8 },
        { ...POINT, rotate: 1.2 },
      ], 3000);
      run(bridge, turning([1.2, 1.2, 1.2, 1.2]), 4000);
      expect(Math.abs(scene.get(object.id)?.rotation ?? 0)).toBeLessThan(0.05);
    });

    it('does nothing while gestures are paused', () => {
      const object = scene.add({ label: 'Model', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      scene.select(object.id);
      run(bridge, repeat(FIST, 60));
      expect(bridge.paused).toBe(true);
      run(bridge, turning([0, 0, 0, 0, 0.5]), 5000);
      expect(scene.get(object.id)?.rotation).toBe(0);
    });
  });

  describe('pointing', () => {
    it('highlights the object the finger is over, without selecting it', () => {
      const object = scene.add({ label: 'Poster', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      run(bridge, repeat(pointingAt({ x: 0.5, y: 0.5 }), 10));

      expect(bridge.highlighted).toBe(object.id);
      expect(handlers.onHighlight).toHaveBeenCalledWith(object.id);
      // A highlight is a hint. Selecting from it would mean the next gesture
      // acted on whatever the finger last drifted across.
      expect(scene.selectedId).toBeNull();
    });

    it('drops the highlight when the hand leaves', () => {
      scene.add({ label: 'Poster', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      run(bridge, repeat(pointingAt({ x: 0.5, y: 0.5 }), 10));
      expect(bridge.highlighted).not.toBeNull();

      run(bridge, repeat(null, 4), 2000);
      expect(bridge.highlighted).toBeNull();
      expect(handlers.onHighlight).toHaveBeenLastCalledWith(null);
    });

    it('highlights nothing when the finger is over empty space', () => {
      scene.add({ label: 'Poster', x: 0.1, y: 0.1, scale: 1, rotation: 0 });
      run(bridge, repeat(pointingAt({ x: 0.8, y: 0.8 }), 10));
      expect(bridge.highlighted).toBeNull();
    });
  });

  describe('a closed fist pauses interaction', () => {
    it('reports the pause and stops acting on gestures', () => {
      const object = scene.add({ label: 'Poster', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      run(bridge, repeat(pointingAt({ x: 0.5, y: 0.5 }), 10));
      expect(bridge.highlighted).toBe(object.id);

      run(bridge, repeat(FIST, 60), 2000);
      expect(bridge.paused).toBe(true);
      expect(handlers.onPausedChange).toHaveBeenCalledWith(true);
      // Pausing clears what was active, rather than freezing it mid-gesture.
      expect(bridge.highlighted).toBeNull();

      handlers.onHighlight.mockClear();
      run(bridge, repeat(pointingAt({ x: 0.5, y: 0.5 }), 20), 10_000);
      expect(bridge.highlighted).toBeNull();
      expect(handlers.onHighlight).not.toHaveBeenCalled();
    });

    it('a second fist resumes', () => {
      run(bridge, repeat(FIST, 60), 2000);
      expect(bridge.paused).toBe(true);
      run(bridge, repeat(FIST, 60), 20_000);
      expect(bridge.paused).toBe(false);
      expect(handlers.onPausedChange).toHaveBeenLastCalledWith(false);
    });
  });

  describe('a palm facing the camera opens the interface', () => {
    it('calls the handler once the palm has been held', () => {
      // Held, and not merely passing: an open hand is also just a hand.
      run(bridge, repeat(PALM, 40));
      expect(handlers.onOpenInterface).not.toHaveBeenCalled();
      run(bridge, repeat(PALM, 120), 1640);
      expect(handlers.onOpenInterface).toHaveBeenCalledTimes(1);
    });

    it('is asking about an object when there is one, and not for the panel', () => {
      const object = scene.add({ label: 'Poster', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      run(bridge, repeat(PALM, 160));
      expect(handlers.onOpenInterface).not.toHaveBeenCalled();
      bridge.reset();
      scene.move(object.id, 0.05, 0.05);
      scene.select(object.id);
      run(bridge, repeat(PALM, 160), 20_000);
      expect(handlers.onOpenInterface).not.toHaveBeenCalled();
    });

    it('does not fire for a palm turned edge-on', () => {
      run(bridge, repeat({ pinchGap: 1.2, knuckleWidth: 0.2 }, 160));
      expect(handlers.onOpenInterface).not.toHaveBeenCalled();
    });
  });

  describe('a sideways swipe changes workspace', () => {
    it('reports the direction the user saw, not the raw camera direction', () => {
      // The hand moves towards increasing gesture x. The preview is mirrored,
      // so on screen it travels the other way - and the workspace must follow
      // the screen, or swiping feels inverted.
      const shapes = Array.from({ length: 16 }, (_, i) => ({
        ...PALM,
        centre: { x: 0.2 + i * 0.03, y: 0.5 },
      }));
      run(bridge, shapes);

      expect(handlers.onSwitchWorkspace).toHaveBeenCalledWith('left');
    });

    it('is not what carrying something quickly is', () => {
      const object = scene.add({ label: 'Poster', x: 0.8, y: 0.5, scale: 1, rotation: 0 });
      run(bridge, Array.from({ length: 16 }, (_, i) => ({ ...PINCH, centre: { x: 0.2 + i * 0.03, y: 0.55 } })));
      expect(handlers.onSwitchWorkspace).not.toHaveBeenCalled();
      expect(scene.get(object.id)?.x).toBeLessThan(0.5);
    });

    it('ignores a vertical sweep rather than rounding it to a side', () => {
      const shapes = Array.from({ length: 16 }, (_, i) => ({
        ...PALM,
        centre: { x: 0.5, y: 0.2 + i * 0.03 },
      }));
      run(bridge, shapes);
      expect(handlers.onSwitchWorkspace).not.toHaveBeenCalled();
    });
  });

  describe('two hands resize the selected object', () => {
    const twoHands = (separation: number, timestamp: number): GestureFrame => {
      const hands = [
        buildHand(
          makeHand({ ...PINCH, centre: { x: 0.5 - separation / 2, y: 0.5 } }),
          'left',
          0.9,
        ) as TrackedHand,
        buildHand(
          makeHand({ ...PINCH, centre: { x: 0.5 + separation / 2, y: 0.5 } }),
          'right',
          0.9,
        ) as TrackedHand,
      ];
      return frame(hands, timestamp);
    };

    it('scales with the distance between the hands', () => {
      const object = scene.add({ label: 'Poster', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      scene.select(object.id);

      for (let i = 0; i < 8; i += 1) bridge.update(twoHands(0.25, 1000 + i * 16));
      const confirmed = scene.get(object.id)?.scale ?? 0;

      for (let i = 0; i < 8; i += 1) bridge.update(twoHands(0.5, 1200 + i * 16));
      const widened = scene.get(object.id)?.scale ?? 0;

      expect(widened).toBeGreaterThan(confirmed);
    });

    it('resizes without also dragging the object away', () => {
      // Both hands are pinching, so the recognizer reports a pinch and the
      // controller would happily grab and drag with it. A resize that also
      // slid the object across the screen is not a resize. The object is
      // large enough that the left hand's pinch lands inside it, which is
      // what puts the controller in a position to grab.
      const object = scene.add({ label: 'Poster', x: 0.5, y: 0.5, scale: 2, rotation: 0 });
      scene.select(object.id);

      for (let i = 0; i < 8; i += 1) bridge.update(twoHands(0.25, 1000 + i * 16));
      const settled = scene.get(object.id);
      for (let i = 0; i < 12; i += 1) bridge.update(twoHands(0.45, 1200 + i * 16));

      const after = scene.get(object.id);
      expect(after?.scale).not.toBe(settled?.scale);
      // Nothing is being dragged, so there is no grab to slide the object
      // the moment the hands move again.
      expect(controller.state.draggingId).toBeNull();
      expect(after?.x).toBe(0.5);
      expect(after?.y).toBe(0.5);
    });

    it('does not resize before the gesture is confirmed', () => {
      const object = scene.add({ label: 'Poster', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      scene.select(object.id);

      bridge.update(twoHands(0.25, 1000));
      expect(scene.get(object.id)?.scale).toBe(1);
    });
  });

  describe('reset', () => {
    it('clears the pause, so a fist cannot outlive the camera', () => {
      run(bridge, repeat(FIST, 60), 2000);
      expect(bridge.paused).toBe(true);

      bridge.reset();
      expect(bridge.paused).toBe(false);

      // And gestures work again straight away.
      const object = scene.add({ label: 'Poster', x: 0.5, y: 0.5, scale: 1, rotation: 0 });
      run(bridge, repeat(pointingAt({ x: 0.5, y: 0.5 }), 10), 30_000);
      expect(bridge.highlighted).toBe(object.id);
    });
  });
});

/**
 * Victor's own floating panels, moved by hand.
 *
 * A panel is laid out in pixels over the whole window; the stage is laid out
 * in fractions of itself. The bridge converts between them, and that
 * conversion is most of what these check - a panel that moved by the wrong
 * amount, or in the wrong direction, is the failure to expect.
 */
describe('GestureBridge: floating panels', () => {
  const VIEW = { left: 0, top: 0, width: 1000, height: 1000 };

  let scene: SpatialScene;
  let controller: GestureController;
  let panels: PanelLayout;
  let bridge: GestureBridge;

  beforeEach(() => {
    scene = new SpatialScene();
    controller = new GestureController({ scene });
    panels = new PanelLayout();
    panels.open('system', { x: 300, y: 300, width: 200, height: 200 }, VIEW);
    bridge = new GestureBridge({ scene, controller, panels, viewport: () => VIEW });
    wasPinching = false;
  });

  /**
   * A pinching hand whose *pinch point* lands on a screen fraction.
   *
   * What grabs is where the fingers meet, not the palm centre, and the two
   * are a tenth of the frame apart. Measured from the builder rather than
   * written down, so this survives a change to the synthetic hand.
   */
  const pinchAt = (screenX: number, screenY: number) => {
    const probe = { x: 0.5, y: 0.5 };
    const built = recognize([hand({ ...PINCH, centre: probe })], { timestamp: 0 });
    const point = built.pinch.position ?? probe;
    const offset = { x: point.x - probe.x, y: point.y - probe.y };
    const wanted = mirrored({ x: screenX, y: screenY });
    return hand({ ...PINCH, centre: { x: wanted.x - offset.x, y: wanted.y - offset.y } });
  };

  it('a pinch over a panel picks it up and it follows the hand', () => {
    // 0.4, 0.4 of a 1000px viewport is 400, 400 - inside the panel.
    bridge.update(frame([pinchAt(0.4, 0.4)], 1000));
    bridge.update(frame([pinchAt(0.5, 0.5)], 1016));

    const box = panels.get('system');
    // The hand moved 100px right and down, so the panel did too.
    expect(box?.x).toBeCloseTo(400, 0);
    expect(box?.y).toBeCloseTo(400, 0);
  });

  it('keeps the grab offset, so the panel does not snap to the fingers', () => {
    bridge.update(frame([pinchAt(0.49, 0.49)], 1000));
    // Grabbed near its bottom-right; the panel must not jump its corner up.
    expect(panels.get('system')).toMatchObject({ x: 300, y: 300 });
  });

  it('a pinch over empty space moves no panel', () => {
    bridge.update(frame([pinchAt(0.9, 0.9)], 1000));
    bridge.update(frame([pinchAt(0.8, 0.8)], 1016));
    expect(panels.get('system')).toMatchObject({ x: 300, y: 300 });
  });

  /**
   * The panel and the stage must not both follow one hand. A pinch is one
   * grab; moving a panel and dragging an object behind it would be two.
   */
  it('does not also drag a stage object behind the panel', () => {
    const object = scene.add({ label: 'Poster', x: 0.4, y: 0.4, scale: 1, rotation: 0 });
    bridge.update(frame([pinchAt(0.4, 0.4)], 1000));
    bridge.update(frame([pinchAt(0.5, 0.5)], 1016));

    expect(controller.state.draggingId).toBeNull();
    expect(scene.get(object.id)).toMatchObject({ x: 0.4, y: 0.4 });
  });

  it('lets go when the hand opens', () => {
    bridge.update(frame([pinchAt(0.4, 0.4)], 1000));
    bridge.update(frame([hand({ ...PALM, centre: mirrored({ x: 0.4, y: 0.4 }) })], 1016));
    bridge.update(frame([pinchAt(0.9, 0.9)], 1032));
    // A new pinch somewhere else must not still be holding the panel.
    expect(panels.get('system')).toMatchObject({ x: 300, y: 300 });
  });

  it('pausing with a fist drops the panel', () => {
    bridge.update(frame([pinchAt(0.4, 0.4)], 1000));
    run(bridge, repeat(FIST, 60), 2000);
    expect(bridge.paused).toBe(true);

    run(bridge, repeat(null, 2), 9000);
    bridge.update(frame([pinchAt(0.9, 0.9)], 9100));
    expect(panels.get('system')).toMatchObject({ x: 300, y: 300 });
  });
});
