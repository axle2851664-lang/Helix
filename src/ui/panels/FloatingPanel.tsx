import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Icon } from '../components/Icon.js';
import type { PanelLayout } from '../../windows/PanelLayout.js';

/**
 * A pane of glass that floats over whatever is open, and can be moved.
 *
 * WHY THIS IS NOT `SpatialScene`. That is a real positioning system and it was
 * read before this was written, but its objects are images: they carry an
 * asset id, a source URL, a scale and a rotation, and they live inside the
 * Spatial workspace under gesture control. An information panel has content
 * rather than a source, a size rather than a scale, no rotation, and belongs
 * over the main screen. Bending one model into the other would make both
 * harder to read than keeping forty lines of drag here.
 *
 * WHERE ITS POSITION LIVES. In `PanelLayout`, not in this component. It was
 * `useState` here while a pointer on the title bar was the only thing that
 * could move a panel. A hand pinching one is another, and so is Victor being
 * asked to tidy the screen; state only one of them can see is state the
 * others will fight with.
 *
 * WHAT IT STILL LACKS. No snapping, and no z-order beyond the order
 * they were opened. None is needed to put a readout somewhere it is not in
 * the way, which is the whole job.
 */

export interface FloatingPanelProps {
  /** The key this panel's geometry is stored under. */
  name: string;
  title: string;
  layout: PanelLayout;
  /** Opening position, in pixels from the top left. Used only once. */
  initial?: { x: number; y: number; width?: number; height?: number };
  onClose: () => void;
  /** Told when it is folded to its title and unfolded. Without it, it cannot be. */
  onFold?: (folded: boolean) => void;
  children: ReactNode;
}

const viewport = () => ({
  left: 0,
  top: 0,
  width: typeof window === 'undefined' ? 1440 : window.innerWidth,
  height: typeof window === 'undefined' ? 900 : window.innerHeight,
});

export function FloatingPanel({
  name,
  title,
  layout,
  initial,
  onClose,
  onFold,
  children,
}: FloatingPanelProps) {
  const [folded, setFolded] = useState(false);
  const [, bump] = useState(0);
  useEffect(() => layout.subscribe(() => bump((n) => n + 1)), [layout]);

  // Registered on first render and never again, so reopening a panel leaves
  // it where the user put it.
  const opened = useRef(false);
  if (!opened.current) {
    opened.current = true;
    layout.open(name, initial ?? {}, viewport());
  }
  useEffect(() => {
    // Again, though the first render did it. In development React takes a
    // component down and puts it back once, and the closing below had left a
    // panel with no place: the wrong size, and nothing to move.
    layout.open(name, initial ?? {}, viewport());
    return () => layout.close(name);
    // `initial` is only ever the first position, and is a new object each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, name]);

  const at = layout.get(name) ?? { x: 120, y: 120, width: 320, height: 240 };

  /** What a press started: moving the whole panel, or dragging its corner. */
  const grip = useRef<{ mode: 'move' | 'resize'; dx: number; dy: number } | null>(null);
  const frame = useRef<HTMLDivElement | null>(null);

  /**
   * Dragging is tracked on the window, not on the panel.
   *
   * A pointer leaves the panel mid-drag - it moves faster than React
   * re-renders - and then stops sending events to the element it started on.
   * Listening on the window is what keeps the panel under the cursor instead
   * of dropping it the first time someone moves quickly.
   *
   * Bound once rather than per drag: adding and removing listeners on every
   * press is more moving parts than one pair that checks whether a drag is in
   * progress.
   */
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const held = grip.current;
      if (!held) return;
      const box = layout.get(name);
      if (!box) return;

      // Clamping is the layout's job, not this component's: the same rules
      // have to hold whether a pointer, a hand or Victor moved the panel.
      if (held.mode === 'move') {
        layout.move(name, event.clientX - held.dx, event.clientY - held.dy, viewport());
        return;
      }

      layout.place(
        name,
        {
          ...box,
          width: event.clientX - box.x + held.dx,
          height: event.clientY - box.y + held.dy,
        },
        viewport(),
      );
    };
    const release = () => {
      grip.current = null;
    };

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
  }, []);

  const grab = useCallback(
    (event: ReactPointerEvent) => {
      const box = frame.current?.getBoundingClientRect();
      if (!box) return;
      layout.focus(name);
      grip.current = { mode: 'move', dx: event.clientX - box.left, dy: event.clientY - box.top };
    },
    [layout, name],
  );

  const grabCorner = useCallback(
    (event: ReactPointerEvent) => {
      const box = frame.current?.getBoundingClientRect();
      if (!box) return;
      event.stopPropagation();
      layout.focus(name);
      // The offset from the corner, so the corner does not jump to the
      // pointer the instant it is grabbed.
      grip.current = { mode: 'resize', dx: box.right - event.clientX, dy: box.bottom - event.clientY };
    },
    [layout, name],
  );

  return (
    <div
      ref={frame}
      className="hx-float"
      style={{ left: at.x, top: at.y, width: at.width, height: folded ? 'auto' : at.height }}
      role="dialog"
      aria-label={title}
      onPointerDown={() => layout.focus(name)}
    >
      <div className="hx-float__bar" onPointerDown={grab}>
        <span className="hx-float__title">{title}</span>
        {onFold && (
          <button
            type="button"
            className="hx-iconbtn hx-float__fold"
            aria-label={`${folded ? 'Unfold' : 'Minimise'} ${title}`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => {
              setFolded(!folded);
              onFold(!folded);
            }}
          >
            {folded ? '+' : '\u2013'}
          </button>
        )}
        <button
          type="button"
          className="hx-iconbtn"
          aria-label={`Close ${title}`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onClose}
        >
          <Icon name="close" size={13} />
        </button>
      </div>
      {!folded && <div className="hx-float__body">{children}</div>}
      {/*
        The resize corner.

        A button rather than a bare div so it is reachable by keyboard and
        announced; the arrow keys resize in steps, because a corner that can
        only be dragged is a control a keyboard cannot use at all.
      */}
      <button
        type="button"
        className="hx-float__corner"
        aria-label={`Resize ${title}`}
        onPointerDown={grabCorner}
        onKeyDown={(event) => {
          const box = layout.get(name);
          if (!box) return;
          const step = event.shiftKey ? 40 : 10;
          const by = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowDown: [0, step], ArrowUp: [0, -step] }[
            event.key
          ];
          if (!by) return;
          event.preventDefault();
          layout.place(
            name,
            { ...box, width: box.width + (by[0] ?? 0), height: box.height + (by[1] ?? 0) },
            viewport(),
          );
        }}
      />
    </div>
  );
}
