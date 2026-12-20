import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Icon } from '../components/Icon.js';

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
 * WHAT IT DELIBERATELY LACKS. No resize, no snapping, no minimise, no z-order
 * beyond the order they were opened. Each is easy to add and none is needed to
 * put a readout somewhere it is not in the way, which is the whole job.
 */

export interface FloatingPanelProps {
  title: string;
  /** Opening position, in pixels from the top left. */
  initial?: { x: number; y: number };
  onClose: () => void;
  children: ReactNode;
}

export function FloatingPanel({ title, initial, onClose, children }: FloatingPanelProps) {
  const [at, setAt] = useState(initial ?? { x: 120, y: 120 });
  const grip = useRef<{ dx: number; dy: number } | null>(null);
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
      const width = frame.current?.offsetWidth ?? 280;
      const height = frame.current?.offsetHeight ?? 160;
      // Kept on screen. A panel dragged off the edge cannot be dragged back:
      // its title bar is the only handle it has.
      setAt({
        x: Math.min(Math.max(0, event.clientX - held.dx), Math.max(0, window.innerWidth - width)),
        y: Math.min(Math.max(0, event.clientY - held.dy), Math.max(0, window.innerHeight - height)),
      });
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

  const grab = useCallback((event: ReactPointerEvent) => {
    const box = frame.current?.getBoundingClientRect();
    if (!box) return;
    grip.current = { dx: event.clientX - box.left, dy: event.clientY - box.top };
  }, []);

  return (
    <div
      ref={frame}
      className="hx-float"
      style={{ left: at.x, top: at.y }}
      role="dialog"
      aria-label={title}
    >
      <div className="hx-float__bar" onPointerDown={grab}>
        <span className="hx-float__title">{title}</span>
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
      <div className="hx-float__body">{children}</div>
    </div>
  );
}
