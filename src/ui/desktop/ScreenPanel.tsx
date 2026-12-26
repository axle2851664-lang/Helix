import { useEffect, useRef, useState } from 'react';
import { useVictor } from '../VictorProvider.js';
import { appName, subject } from '../../desktop/find.js';
import type { Monitor, OpenWindow } from '../../desktop/port.js';

/**
 * The live view of the screen, and what to watch.
 *
 * It says LIVE while it is and not otherwise, and closing the panel ends the
 * looking, because the panel being open is what keeps it going.
 */
export function ScreenPanel({ large, onSize }: { large: boolean; onSize: () => void }) {
  const { feed, desktop } = useVictor();
  const [state, setState] = useState(() => feed?.state ?? null);
  const [monitors, setMonitors] = useState<readonly Monitor[]>([]);
  const [windows, setWindows] = useState<readonly OpenWindow[]>([]);
  const view = useRef<HTMLDivElement | null>(null);

  useEffect(() => feed?.subscribe(setState), [feed]);

  const refresh = () => {
    if (desktop === null) return;
    void desktop.port.monitors().then(setMonitors).catch(() => undefined);
    void desktop.windows().then(setWindows).catch(() => undefined);
  };
  useEffect(refresh, [desktop]);

  // No more is asked of the screen than the panel has room to show.
  useEffect(() => {
    const element = view.current;
    if (!element || !feed) return;
    const watch = new ResizeObserver(() => feed.detail(element.clientWidth * (window.devicePixelRatio || 1)));
    watch.observe(element);
    return () => watch.disconnect();
  }, [feed]);

  if (!feed || !state) return null;
  const { target } = state;
  const chosen = target.kind === 'window' ? `w${target.window}` : `m${target.monitor ?? 1}`;

  return (
    <div className="hx-feed">
      <div className="hx-feed__bar">
        <span className={`hx-feed__live${state.paused ? '' : ' hx-feed__live--on'}`} role="status">
          {state.paused ? 'PAUSED' : 'LIVE'}
        </span>
        <select
          className="victor-select hx-feed__pick"
          aria-label="What to watch"
          value={chosen}
          onPointerDown={refresh}
          onChange={(event) => {
            const id = Number(event.target.value.slice(1));
            feed.watch(event.target.value.startsWith('w') ? { kind: 'window', window: id } : { kind: 'monitor', monitor: id });
          }}
        >
          <optgroup label="Monitors">
            {(monitors.length > 0 ? monitors : [{ number: 1, width: 0, height: 0 }]).map((monitor) => (
              <option key={monitor.number} value={`m${monitor.number}`}>
                Monitor {monitor.number}{monitor.width > 0 ? ` (${monitor.width} x ${monitor.height})` : ''}
              </option>
            ))}
          </optgroup>
          <optgroup label="Windows">
            {windows.filter((window) => window.state !== 'minimised').map((window) => (
              <option key={window.id} value={`w${window.id}`}>
                {appName(window)}{subject(window) !== '' ? `: ${subject(window).slice(0, 50)}` : ''}
              </option>
            ))}
          </optgroup>
        </select>
        <button type="button" className="hx-btn" onClick={() => (state.paused ? feed.resume() : feed.pause())}>
          {state.paused ? 'Resume' : 'Pause'}
        </button>
        <button type="button" className="hx-btn" onClick={onSize}>{large ? 'Smaller' : 'Larger'}</button>
        <button type="button" className="hx-btn" onClick={() => feed.close()}>Stop</button>
      </div>
      <div className="hx-feed__view" ref={view}>
        {state.picture !== null ? (
          <img src={state.picture} alt="Your screen, live" draggable={false} />
        ) : (
          <p className="hx-feed__none">{state.why || (state.paused ? 'Paused.' : 'Looking...')}</p>
        )}
      </div>
      <p className="hx-feed__note">
        {state.covered > 0 ? `${state.covered} private ${state.covered === 1 ? 'area is' : 'areas are'} covered. ` : ''}
        Only you see this. Nothing is recorded.
      </p>
    </div>
  );
}
