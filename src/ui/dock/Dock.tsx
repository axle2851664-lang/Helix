import { useCallback, useEffect, useState } from 'react';

import { hideDock, openMainWindow } from '../../platform/dock.js';
import { Core } from '../hero/Core.js';

/**
 * Victor at the edge of the screen, after his window is closed.
 *
 * The whole window is this component: no chrome, no background, no text.
 * It renders in a transparent always-on-top window that the shell docks to
 * the right edge, and clicking it brings the main window back.
 *
 * WHAT IT DELIBERATELY IS NOT.
 *
 * It is not a second Victor. There is no composer here, no conversation and
 * no model: a window floating over everything else with a text box in it is
 * a thing that catches keystrokes meant for whatever is underneath. It is a
 * doorway.
 *
 * It does not animate at rest. The sphere here is `idle` and the dock is
 * on screen all day, so a state that churns is a few percent of a CPU
 * forever, in a window nobody is looking at. `Core` already slows right
 * down when idle; what it is never given here is a reason not to.
 *
 * It does not show what Victor is doing. That would need the whole kernel
 * running in a second webview - two of everything, two sets of listeners,
 * two models probed - and the second would be a copy whose state could
 * drift from the first. A dock that is sometimes wrong about Victor is
 * worse than one that says nothing.
 */
export function Dock() {
  const [reduceMotion, setReduceMotion] = useState(false);

  // The window has no settings of its own - it is not the application - so
  // this reads the system preference directly.
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduceMotion(query.matches);

    const listen = (event: MediaQueryListEvent) => setReduceMotion(event.matches);
    query.addEventListener('change', listen);
    return () => query.removeEventListener('change', listen);
  }, []);

  const open = useCallback(() => {
    void openMainWindow();
  }, []);

  /**
   * Escape puts the dock away.
   *
   * The tray is how it comes back, and the tray is why hiding it is safe at
   * all: without one, a hidden dock and a hidden window would leave Victor
   * running with nothing to click.
   */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void hideDock();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="hx-edge">
      <Core
        state="idle"
        level={0}
        reduceMotion={reduceMotion}
        onActivate={open}
        label="Open Victor"
        size={112}
      />
    </div>
  );
}
