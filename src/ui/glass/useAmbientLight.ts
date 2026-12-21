import { useEffect } from 'react';

/**
 * One light source for the whole interface.
 *
 * Glass only looks like glass when the highlight on it moves, and it only
 * looks like *one room* when every surface is lit from the same place. This
 * writes the pointer's position, as a percentage of the viewport, onto the
 * document element; the stylesheet draws each surface's sheen from it with
 * `background-attachment: fixed`, so the gradient is anchored to the screen
 * rather than to the element. Move the pointer and the highlight slides
 * across every panel at once, as a reflection does.
 *
 * This replaced a per-element hook that lit each surface from its own local
 * pointer position. That was wrong twice over: nothing ever imported it, so
 * no highlight was ever drawn at all, and had anything used it, each panel
 * would have carried its own private sun.
 *
 * One listener for the entire application, throttled to a frame. The
 * position is written straight onto the element's style rather than held in
 * React state - a re-render per pointermove would cost more than the whole
 * effect is worth.
 */
export function useAmbientLight(): void {
  useEffect(() => {
    const root = document.documentElement;
    let frame = 0;
    let next: { x: number; y: number } | null = null;

    const flush = () => {
      frame = 0;
      if (!next) return;
      root.style.setProperty('--vg-px', `${next.x}%`);
      root.style.setProperty('--vg-py', `${next.y}%`);
      next = null;
    };

    const onMove = (event: PointerEvent) => {
      next = {
        x: (event.clientX / window.innerWidth) * 100,
        y: (event.clientY / window.innerHeight) * 100,
      };
      if (frame === 0) frame = requestAnimationFrame(flush);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, []);
}
