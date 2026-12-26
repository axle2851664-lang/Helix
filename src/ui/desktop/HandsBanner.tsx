import { useEffect, useState } from 'react';
import { useVictor } from '../VictorProvider.js';

/**
 * Up while Victor has the mouse and keyboard, and the way to take them back.
 *
 * Across the top of whatever is open, because the moment it is needed is not
 * a moment to go looking for a screen. After a stop it stays a few seconds
 * and says why, so stopping is never something that silently did or did not
 * happen.
 */
export function HandsBanner() {
  const { desktop } = useVictor();
  const [state, setState] = useState(() => desktop?.hands ?? null);

  useEffect(() => desktop?.subscribe(setState), [desktop]);
  useEffect(() => {
    if (!state || state.active || state.stopped === '') return;
    const timer = window.setTimeout(() => setState({ active: false, doing: '', stopped: '' }), 6000);
    return () => window.clearTimeout(timer);
  }, [state]);

  if (!desktop || !state || (!state.active && state.stopped === '')) return null;
  return (
    <div className="hx-hands" role="alert">
      <span className="hx-camlive__dot" aria-hidden="true" />
      <span>{state.active ? `${state.doing}` : `Stopped, because ${state.stopped}.`}</span>
      {state.active && (
        <button type="button" className="hx-btn" onClick={() => void desktop.stop()}>
          Stop <kbd>Ctrl+Alt+Esc</kbd>
        </button>
      )}
    </div>
  );
}
