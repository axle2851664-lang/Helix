import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon.js';
import type { GestureController, ControllerState } from '../../spatial/GestureController.js';
import { objectSize, type SpatialObject, type SpatialScene } from '../../spatial/SpatialScene.js';
import type { ActionDefinition } from '../../actions/action.js';
import { AimDwell, boxAt, toClient } from './aim.js';

/**
 * The spatial stage: objects laid over the camera view.
 *
 * Gesture and mouse input drive the *same* scene operations. The mouse is a
 * genuine fallback rather than a parallel implementation - dragging with a
 * mouse calls `scene.move`, exactly as a pinch does, and right-clicking opens
 * the same action menu an open palm reveals.
 *
 * The menu's contents come from the action registry, filtered to what applies
 * to a stage object. That is the specification's rule - only show actions
 * compatible with the selected object - held by construction: an action that
 * does not declare itself compatible cannot appear, and one that does needs no
 * change here to show up. Choosing an item runs it through the action runner,
 * so Delete gets its confirmation from the same pipeline as everything else
 * rather than from a check written into this file.
 */

/**
 * How long a finger must rest on a menu item before it presses.
 *
 * Short enough to feel like a tap, long enough that a finger crossing the
 * menu on its way somewhere else does not fire everything it passes over.
 */

interface SpatialStageProps {
  scene: SpatialScene;
  controller: GestureController;
  /** Live camera element to show behind the objects, when running. */
  videoRef: React.RefObject<HTMLVideoElement | null>;
  cameraLive: boolean;
  /** Where the hands are drawn, over everything but the menu. */
  overlayRef: React.RefObject<HTMLCanvasElement | null>;
  /** What the registry says applies to a stage object. */
  actions: readonly ActionDefinition[];
  /**
   * The object an index finger is over. Separate from the selection on
   * purpose: pointing suggests, a pinch commits.
   */
  highlightedId?: string | null;
  /**
   * Where a pointing finger is, in fractions of the stage, or null.
   *
   * Used to press menu items: a finger resting on one for a moment presses
   * it, the same way a palm resting on an object opens the menu. The dwell
   * is the whole safety margin - a finger sweeping across a menu on its way
   * somewhere else must not fire every item it crosses.
   */
  pointAt?: { x: number; y: number } | null;
  /** Runs one, through the permission and confirmation pipeline. */
  onRun: (actionId: string, objectId: string) => void;
}

export function SpatialStage({
  scene,
  controller,
  videoRef,
  cameraLive,
  overlayRef,
  actions,
  highlightedId = null,
  pointAt = null,
  onRun,
}: SpatialStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [objectPx, setObjectPx] = useState(scene.layout.object);

  // The scene is told how big it is drawn, so that what is picked up is what is
  // under the hand and not something of a size decided somewhere else.
  useEffect(() => {
    const stage = stageRef.current;
    if (stage === null) return;
    const fit = () => {
      const { clientWidth: width, clientHeight: height } = stage;
      if (width === 0 || height === 0) return;
      const object = objectSize(width, height);
      scene.layout = { width, height, object };
      setObjectPx(object);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(stage);
    return () => watch.disconnect();
  }, [scene]);

  const [objects, setObjects] = useState<readonly SpatialObject[]>(scene.objects);
  const [selectedId, setSelectedId] = useState<string | null>(scene.selectedId);
  const [control, setControl] = useState<ControllerState>(controller.state);
  const [mouseDragId, setMouseDragId] = useState<string | null>(null);
  const mouseOffset = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const sync = () => {
      setObjects([...scene.objects]);
      setSelectedId(scene.selectedId);
    };
    sync();
    return scene.subscribe(sync);
  }, [scene]);

  useEffect(() => controller.subscribe(setControl), [controller]);

  // Escape is "never mind", here as everywhere.
  const menuOpen = control.menu !== null;
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      controller.dismissMenu();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [controller, menuOpen]);

  /** Convert a pointer event to normalised stage coordinates. */
  const toNormalised = useCallback((event: { clientX: number; clientY: number }) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0.5, y: 0.5 };
    return {
      x: (event.clientX - rect.left) / rect.width,
      y: (event.clientY - rect.top) / rect.height,
    };
  }, []);

  // Mouse dragging uses the same scene.move as a pinch, so the two inputs
  // cannot drift apart in behaviour.
  useEffect(() => {
    if (!mouseDragId) return;

    const onMove = (event: PointerEvent) => {
      const point = toNormalised(event);
      scene.move(mouseDragId, point.x + mouseOffset.current.x, point.y + mouseOffset.current.y);
    };
    const onUp = () => setMouseDragId(null);

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [mouseDragId, scene, toNormalised]);

  const startMouseDrag = (event: React.PointerEvent, object: SpatialObject) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const point = toNormalised(event);
    mouseOffset.current = { x: object.x - point.x, y: object.y - point.y };
    scene.select(object.id);
    scene.bringToFront(object.id);
    controller.dismissMenu();
    setMouseDragId(object.id);
  };

  const menu = control.menu;
  const menuObject = menu ? scene.get(menu.objectId) : null;

  /**
   * Pressing a menu item by pointing at it.
   *
   * The item is found by measuring where the items actually are, rather than
   * by hit-testing the document: `elementFromPoint` would also find whatever
   * is behind the menu, and a finger that happened to cross the stage would
   * press things it was never over.
   */
  const menuRef = useRef<HTMLDivElement | null>(null);
  const dwell = useRef(new AimDwell());
  const [aimedAt, setAimedAt] = useState<string | null>(null);

  useEffect(() => {
    const menu = menuRef.current;
    const stage = stageRef.current?.getBoundingClientRect();
    if (!pointAt || !menu || !stage) {
      dwell.current.clear();
      setAimedAt(null);
      return;
    }

    const at = toClient(pointAt, stage);
    const items = [...menu.querySelectorAll<HTMLButtonElement>('[data-action]')];
    const index = boxAt(
      at,
      items.map((item) => item.getBoundingClientRect()),
    );
    const over = index === -1 ? null : items[index];

    if (!over) {
      dwell.current.clear();
      setAimedAt(null);
      return;
    }

    const id = over.getAttribute('data-action') ?? '';
    setAimedAt(id);

    if (dwell.current.aim(id, performance.now()) === 'press') {
      over.click();
      return;
    }

    // Nothing else will wake this effect while the finger holds still - the
    // bridge only reports movement - so finish the dwell on a clock of our
    // own. Moving away cancels it, because the effect re-runs and this
    // timer is cleared.
    const left = dwell.current.remaining(performance.now()) ?? 0;
    const timer = setTimeout(() => {
      if (dwell.current.aim(id, performance.now()) === 'press') over.click();
    }, left);
    return () => clearTimeout(timer);
  }, [pointAt]);

  return (
    <div
      className={`hx-stage${cameraLive ? ' hx-stage--camera' : ''}`}
      ref={stageRef}
      style={{ ['--hx-obj' as string]: `${objectPx}px` }}
      onPointerDown={(event) => {
        // A click on empty space clears the selection and any open menu.
        if (event.target === stageRef.current) {
          scene.select(null);
          controller.dismissMenu();
        }
      }}
    >
      <video
        ref={videoRef}
        className="hx-stage__video"
        playsInline
        muted
        aria-hidden="true"
        style={{ opacity: cameraLive ? 1 : 0 }}
      />

      {objects.length === 0 && (
        <div className="hx-stage__empty">
          <Icon name="image" size={26} />
          <p>No objects on the stage.</p>
          <p className="hx-muted">Add one with the buttons below, or place a project&rsquo;s images.</p>
        </div>
      )}

      {objects.map((object) => {
        const isSelected = object.id === selectedId;
        const isDragging = control.draggingId === object.id || mouseDragId === object.id;
        const isDwelling = control.dwellProgress > 0 && menu === null && isSelected;

        return (
          <div
            key={object.id}
            className={`hx-obj${isSelected ? ' hx-obj--selected' : ''}${
              isDragging ? ' hx-obj--dragging' : ''
            }${object.id === highlightedId ? ' hx-obj--pointed' : ''}`}
            style={{
              left: `${object.x * 100}%`,
              top: `${object.y * 100}%`,
              transform: `translate(-50%, -50%) scale(${object.scale}) rotate(${object.rotation}rad)`,
            }}
            onPointerDown={(event) => startMouseDrag(event, object)}
            onContextMenu={(event) => {
              // Right-click is the mouse equivalent of holding a palm over it.
              event.preventDefault();
              scene.select(object.id);
              controller.openMenuFor(object.id);
            }}
          >
            {object.src ? (
              <img className="hx-obj__image" src={object.src} alt={object.label} draggable={false} />
            ) : (
              <div className="hx-obj__placeholder">{object.test === true ? 'For practice' : object.label}</div>
            )}
            <span className="hx-obj__label">{object.label}</span>

            {isDwelling && (
              <span
                className="hx-obj__dwell"
                style={{ ['--hx-dwell' as string]: String(control.dwellProgress) }}
                aria-hidden="true"
              />
            )}
          </div>
        );
      })}

      <canvas ref={overlayRef} className="hx-stage__hands" aria-hidden="true" />

      {menu && menuObject && (
        <div
          ref={menuRef}
          className="hx-objmenu"
          // Beside it, on whichever side has room, so that what it is about can
          // still be seen. Kept clear of the edges and of both bars.
          style={{ left: `clamp(120px, calc(${menuObject.x * 100}% ${menuObject.x < 0.55 ? '+' : '-'} ${Math.round((objectPx * menuObject.scale) / 2 + 108)}px), calc(100% - 120px))`, top: `clamp(230px, ${menuObject.y * 100}%, calc(100% - 250px))` }}
          role="menu"
          aria-label={`Actions for ${menuObject.label}`}
        >
          <div className="hx-objmenu__title">{menuObject.label}</div>

          {actions.length === 0 && (
            <p className="hx-objmenu__empty">Nothing can be done to this yet.</p>
          )}

          {actions.map((action) => (
            <button
              key={action.id}
              type="button"
              role="menuitem"
              data-action={action.id}
              className={`hx-objmenu__item${
                action.reversible ? '' : ' hx-objmenu__item--danger'
              }${aimedAt === action.id ? ' hx-objmenu__item--aimed' : ''}`}
              onClick={() => onRun(action.id, menuObject.id)}
            >
              {action.reversible ? null : <Icon name="close" size={14} />}
              {action.label}
            </button>
          ))}

          <button
            type="button"
            role="menuitem"
            data-action="dismiss"
            className={`hx-objmenu__item hx-objmenu__item--quiet${
              aimedAt === 'dismiss' ? ' hx-objmenu__item--aimed' : ''
            }`}
            onClick={() => controller.dismissMenu()}
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
