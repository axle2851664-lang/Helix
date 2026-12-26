import { useCallback, useEffect, useState } from 'react';
import { tauriInvoke } from '../../platform/TauriPlatform.js';
import { useSettings, useVictor } from '../VictorProvider.js';

/** Things in the top strip that are for pressing, not for holding on to. */
const PRESSABLE = 'button, a, input, textarea, select, [role="button"], [role="dialog"], canvas';
const STRIP = 52;

const call = (command: string) => void tauriInvoke()?.<unknown>(command).catch(() => undefined);

/**
 * Whether pressing here takes hold of the window.
 *
 * The top strip, anywhere there is nothing to press. There is no title bar to
 * hold, and a visible one is what this replaced.
 */
export function holdsWindow(y: number, button: number, onSomething: boolean): boolean {
  return button === 0 && y >= 0 && y < STRIP && !onSomething;
}

/**
 * Minimise, maximise and close, in the corner of Victor's own window.
 *
 * Usable before he has started, while he is locked, and after he has failed
 * to start: a window that cannot be closed until it is working is the wrong
 * way round. What closing does is passed in, because only a started Victor
 * knows whether anything is still running.
 */
export function WindowControls({ onClose }: { onClose: () => void }) {
  const [maximised, setMaximised] = useState(false);
  const shell = tauriInvoke() !== null;

  const toggle = useCallback(() => {
    void tauriInvoke()?.<boolean>('frame_maximise').then(setMaximised).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!shell) return;
    // Windows can maximise it too, by dragging it to the top of the screen.
    const check = () => void tauriInvoke()?.<boolean>('frame_maximised').then(setMaximised).catch(() => undefined);
    check();
    // `mousedown` counts clicks and `pointerdown` does not. The second one has
    // to maximise rather than drag, or the drag swallows it.
    const hold = (event: MouseEvent) => {
      const on = event.target instanceof Element && event.target.closest(PRESSABLE) !== null;
      if (!holdsWindow(event.clientY, event.button, on)) return;
      event.preventDefault();
      if (event.detail === 2) toggle();
      else if (event.detail === 1) call('frame_drag');
    };
    window.addEventListener('resize', check);
    window.addEventListener('mousedown', hold);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('mousedown', hold);
    };
  }, [shell, toggle]);

  // Alt+F4 and the taskbar close it as well, and arrive here.
  useEffect(() => {
    if (!shell) return;
    let stop: (() => void) | undefined;
    let live = true;
    void import('@tauri-apps/api/event')
      .then(({ listen }) => listen('main:close-asked', () => { call('frame_close_heard'); onClose(); }))
      .then((unlisten) => { if (live) stop = unlisten; else unlisten(); })
      .catch(() => undefined);
    return () => { live = false; stop?.(); };
  }, [shell, onClose]);

  if (!shell) return null;
  return (
    <div className="hx-frame" role="group" aria-label="Window">
      <button type="button" className="hx-frame__btn" aria-label="Minimise" onClick={() => call('frame_minimise')}>
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h8" /></svg>
      </button>
      <button type="button" className="hx-frame__btn" aria-label={maximised ? 'Restore' : 'Maximise'} onClick={toggle}>
        <svg viewBox="0 0 12 12" aria-hidden="true">
          {maximised ? <path d="M2 4.5h5.5V10H2zM4.5 4.5V2H10v5.5H7.5" /> : <path d="M2.5 2.5h7v7h-7z" />}
        </svg>
      </button>
      <button type="button" className="hx-frame__btn hx-frame__btn--close" aria-label="Close" onClick={onClose}>
        <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" /></svg>
      </button>
    </div>
  );
}

/** Before Victor is running there is nothing to lose: put the window away. */
export function PlainWindowControls() {
  const hide = useCallback(() => call('frame_hide'), []);
  return <WindowControls onClose={hide} />;
}

/**
 * Closing, once there may be something running.
 *
 * Put away, nothing stops: he is in the tray and on the edge of the screen. So
 * only quitting asks, and only when quitting would cut something short.
 */
export function OwnWindowControls() {
  const { background, desktop } = useVictor();
  const { closeButton } = useSettings(['closeButton']);
  const [asking, setAsking] = useState<string | null>(null);

  const close = useCallback(() => {
    if (closeButton !== 'quit') return call('frame_hide');
    const running = background.running();
    if (running.length === 0 && desktop?.hands.active !== true) return call('dock_quit');
    setAsking(
      running.length === 0 ? 'I am in the middle of something on your desktop.'
        : running.length === 1 ? 'One job is still running.' : `${running.length} jobs are still running.`,
    );
  }, [background, desktop, closeButton]);

  return (
    <>
      <WindowControls onClose={close} />
      {asking !== null && (
        <div className="hx-leaving" role="alertdialog" aria-label="Quit Victor?">
          <p>{asking} Quitting stops it.</p>
          <div>
            <button type="button" className="hx-btn" onClick={() => { setAsking(null); call('frame_hide'); }}>Close the window, keep it running</button>
            <button type="button" className="hx-btn" onClick={() => call('dock_quit')}>Quit anyway</button>
            <button type="button" className="hx-btn hx-btn--quiet" onClick={() => setAsking(null)}>Cancel</button>
          </div>
        </div>
      )}
    </>
  );
}
