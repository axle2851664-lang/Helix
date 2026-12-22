import { useCallback, useEffect, useState } from 'react';

import {
  describe,
  linkStatus,
  startLink,
  stopLink,
  type LinkStatus,
} from '../../platform/link.js';

/**
 * Joining your private network, from inside Victor.
 *
 * There is no Tailscale to install and nothing to sign into separately:
 * Victor carries the helper himself. What is left for a person to do is
 * the one thing no engineering removes - approving this machine on an
 * account, once.
 *
 * The approval link is shown rather than opened. Victor sending someone
 * to a sign-in page they did not ask for, in a browser, is the shape of
 * every credential-phishing flow there is; the address is on screen to
 * be read before it is followed.
 */

export interface LinkPanelProps {
  /** Victor's own listener, so the helper knows where to forward. */
  localPort: number;
}

export function LinkPanel({ localPort }: LinkPanelProps) {
  const [status, setStatus] = useState<LinkStatus>({ state: 'off' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void linkStatus().then(setStatus);
  }, []);

  // The helper reports as it goes: approval can take as long as it takes.
  useEffect(() => {
    let live = true;
    let off: (() => void) | undefined;

    void (async () => {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        const stop = await listen<unknown>('victor://link-status', () => {
          void linkStatus().then((next) => live && setStatus(next));
        });
        if (live) off = stop;
        else stop();
      } catch {
        // No desktop here. The panel below says so.
      }
    })();

    return () => {
      live = false;
      off?.();
    };
  }, []);

  const join = useCallback(async () => {
    setBusy(true);
    try {
      setStatus(await startLink(localPort));
    } finally {
      setBusy(false);
    }
  }, [localPort]);

  const leave = useCallback(async () => {
    setBusy(true);
    try {
      await stopLink();
      setStatus(await linkStatus());
    } finally {
      setBusy(false);
    }
  }, []);

  const on = status.state === 'up' || status.state === 'starting' || status.state === 'needs-login';

  return (
    <section className="victor-panel">
      <h2 className="victor-panel__title">Your private network</h2>

      <p className="victor-settings__note">{describe(status)}</p>

      {status.state === 'needs-login' && status.authUrl !== undefined && (
        <>
          <p className="victor-settings__note">
            Open this address and approve this machine. Victor shows it rather than opening
            it, so you can read where it goes first.
          </p>
          <p className="hx-code__reading">{status.authUrl}</p>
        </>
      )}

      <p className="victor-settings__note">
        Victor carries this himself — there is nothing to install. It needs a Tailscale
        account, which no amount of building around removes: a private network needs
        somewhere to decide which machines are yours. Nothing secret is stored here; the
        approval is interactive and happens once.
      </p>

      <div className="victor-keys__controls">
        {on ? (
          <button type="button" className="victor-btn" disabled={busy} onClick={() => void leave()}>
            Leave the network
          </button>
        ) : (
          <button type="button" className="victor-btn" disabled={busy} onClick={() => void join()}>
            {busy ? 'Joining…' : 'Join my private network'}
          </button>
        )}
      </div>
    </section>
  );
}
