import { useCallback, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

/**
 * Makes a glass surface's specular highlight follow the pointer.
 *
 * The highlight is drawn in CSS from `--vg-x` and `--vg-y`; this is the half
 * that knows where the pointer is. Written straight onto the element's style
 * rather than held in React state, because this fires on every pointermove and
 * a re-render per frame would cost more than the whole effect is worth.
 *
 * `--vg-lit` fades the highlight in and out, so a surface the pointer has
 * never touched is not quietly lit from a corner - which is what a static
 * gradient looks like, and the reason this hook exists at all.
 */
export function useGlassPointer<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T | null>(null);

  const onPointerMove = useCallback((event: ReactPointerEvent<T>) => {
    const node = ref.current;
    if (!node) return;
    const box = node.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;
    node.style.setProperty('--vg-x', `${((event.clientX - box.left) / box.width) * 100}%`);
    node.style.setProperty('--vg-y', `${((event.clientY - box.top) / box.height) * 100}%`);
    node.style.setProperty('--vg-lit', '1');
  }, []);

  const onPointerLeave = useCallback(() => {
    ref.current?.style.setProperty('--vg-lit', '0');
  }, []);

  return { ref, onPointerMove, onPointerLeave };
}
