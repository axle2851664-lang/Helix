import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { drawn, type Box } from '../../desktop/Feed.js';
import { messageFrom } from '../../ai/transport.js';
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

  const shown = useRef<HTMLImageElement | null>(null);
  const [drag, setDrag] = useState<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(null);
  const [words, setWords] = useState<string | null>(null);
  const [reading, setReading] = useState(false);

  useEffect(() => feed?.subscribe(setState), [feed]);
  // What was read belongs to what was looked at.
  const watched = state === null ? '' : JSON.stringify(state.target);
  useEffect(() => setWords(null), [watched]);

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
  const part = state.target.kind === 'region';
  const target = state.from ?? state.target;
  /** What the picture is a picture of, in the pixels of the screen. Asked for as it is now, since a window may have been moved. */
  const source = async (): Promise<Box | null> => {
    if (desktop === null) return null;
    if (target.kind === 'window') return (await desktop.port.windows()).find((one) => one.id === target.window) ?? null;
    return (await desktop.port.monitors()).find((one) => one.number === (target.monitor ?? 1)) ?? null;
  };
  const at = (event: PointerEvent) => ({ x: event.clientX, y: event.clientY });
  const finish = (event: PointerEvent) => {
    if (drag === null) return;
    const to = at(event);
    setDrag(null);
    const box = shown.current?.getBoundingClientRect();
    if (box === undefined || box.width === 0) return;
    void source().then((of) => { const area = of === null ? null : drawn(drag.from, to, box, of); if (area !== null) feed.part(area); }).catch(() => undefined);
  };
  const readIt = () => {
    if (desktop === null) return;
    setReading(true);
    void desktop.part(state.target).then((said) => setWords(said === '' ? 'I could not read any words in that part.' : said), (error: unknown) => setWords(messageFrom(error))).finally(() => setReading(false));
  };
  const frame = view.current?.getBoundingClientRect();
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
        {part ? <button type="button" className="hx-btn" onClick={() => feed.whole()}>All of it</button> : <button type="button" className="hx-btn" aria-pressed={state.choosing} disabled={state.picture === null} title={state.picture === null ? 'There has to be a picture to choose from' : 'Draw a box around a part of your screen'} onClick={() => feed.choose(!state.choosing)}>Choose a part</button>}
        {part ? <button type="button" className="hx-btn" disabled={reading} onClick={readIt}>{reading ? 'Reading...' : 'Read it'}</button> : null}
        <button type="button" className="hx-btn" onClick={onSize}>{large ? 'Smaller' : 'Larger'}</button>
        <button type="button" className="hx-btn" onClick={() => feed.close()}>Stop</button>
      </div>
      <div
        className={`hx-feed__view${state.choosing ? ' hx-feed__view--choosing' : ''}`}
        ref={view}
        {...(state.choosing ? {
          onPointerDown: (event: PointerEvent<HTMLDivElement>) => { event.currentTarget.setPointerCapture(event.pointerId); setDrag({ from: at(event), to: at(event) }); },
          onPointerMove: (event: PointerEvent<HTMLDivElement>) => { if (drag !== null) setDrag({ from: drag.from, to: at(event) }); },
          onPointerUp: finish,
          onPointerCancel: () => setDrag(null),
        } : {})}
      >
        {drag !== null && frame !== undefined ? <span className="hx-feed__box" style={{ left: Math.min(drag.from.x, drag.to.x) - frame.left, top: Math.min(drag.from.y, drag.to.y) - frame.top, width: Math.abs(drag.to.x - drag.from.x), height: Math.abs(drag.to.y - drag.from.y) }} /> : null}
        {state.picture !== null ? (
          <img ref={shown} src={state.picture} alt="Your screen, live" draggable={false} />
        ) : (
          <p className="hx-feed__none">{state.why || (state.paused ? 'Paused.' : 'Looking...')}</p>
        )}
      </div>
      {words === null ? null : (
        <div className="hx-feed__words">
          <pre tabIndex={0} aria-label="The words in that part">{words}</pre>
          <button type="button" className="hx-btn" onClick={() => void navigator.clipboard.writeText(words).catch(() => undefined)}>Copy</button>
        </div>
      )}
      <p className="hx-feed__note" role={state.choosing ? 'status' : undefined}>
        {state.choosing ? 'Draw a box around the part you mean. ' : part ? 'Only the part you chose. Ask me to explain this part, and I will. ' : ''}
        {state.covered > 0 ? `${state.covered} private ${state.covered === 1 ? 'area is' : 'areas are'} covered. ` : ''}
        Only you see this. Nothing is recorded.
      </p>
    </div>
  );
}
