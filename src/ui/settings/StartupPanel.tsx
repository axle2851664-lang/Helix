import { useCallback, useEffect, useState } from 'react';

import {
  autostartStatus,
  setAutostart,
  type AutostartStatus,
} from '../../platform/dock.js';

/**
 * Whether Victor is there when you log in.
 *
 * WHY THIS IS NOT AN ORDINARY SETTING. Everything in Appearance is a value
 * in Victor's own store, and the store is the truth. This one is a value in
 * the Windows registry, and the registry is the truth: Victor does not get
 * to decide whether he started, Windows does. So nothing is remembered here
 * at all - the state is read from the shell on mount and re-read after every
 * change, and if somebody deletes the key in regedit this panel agrees with
 * them the next time it is opened.
 *
 * It also says what it wrote. A feature that edits the registry and will not
 * tell you which value it touched is asking for trust it has not earned,
 * and the line it writes is the one thing somebody would want to check
 * before allowing it.
 */
export function StartupPanel() {
  const [status, setStatus] = useState<AutostartStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void autostartStatus().then((read) => {
      if (alive) setStatus(read);
    });
    return () => {
      alive = false;
    };
  }, []);

  const toggle = useCallback(async () => {
    if (status === null || busy) return;
    setBusy(true);
    setFailure(null);

    try {
      const next = await setAutostart(!status.enabled);
      // null is the shell not being there, which the panel below already
      // reports; it is not a failure to announce a second time.
      if (next !== null) setStatus(next);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
      // Re-read rather than assume. A write that threw may still have
      // happened, and a switch that disagrees with the registry is worse
      // than one that reports an error.
      setStatus(await autostartStatus());
    } finally {
      setBusy(false);
    }
  }, [busy, status]);

  if (status === null) return null;

  return (
    <section className="victor-panel">
      <h2 className="victor-panel__title">Startup</h2>

      {!status.supported ? (
        <p className="victor-setting__desc">
          Starting at login is a Windows feature of the desktop app. This build
          cannot register one.
        </p>
      ) : (
        <>
          <div className="victor-setting">
            <div className="victor-setting__text">
              <label className="victor-setting__label" htmlFor="victor-autostart">
                Start with Windows
              </label>
              <p className="victor-setting__desc">
                Victor starts when you sign in and waits at the edge of the
                screen. He does not open his window over what you were doing.
              </p>
            </div>

            <div className="victor-setting__control">
              <label className="victor-switch">
                <input
                  id="victor-autostart"
                  type="checkbox"
                  checked={status.enabled}
                  disabled={busy}
                  onChange={() => void toggle()}
                />
                <span className="victor-switch__track" aria-hidden="true" />
              </label>
            </div>
          </div>

          {status.command !== null && (
            <p className="victor-setting__desc">
              {status.enabled ? 'Registered as' : 'Would register'}{' '}
              <code>{status.command}</code> under{' '}
              <code>HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run</code> -
              the per-user key, so nothing here needs administrator rights or
              touches another account.
            </p>
          )}

          {failure !== null && (
            <p className="victor-notice">Windows refused that change: {failure}</p>
          )}
        </>
      )}
    </section>
  );
}
