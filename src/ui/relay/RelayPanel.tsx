import { useEffect, useState } from 'react';
import { useVictor, useSettings } from '../VictorProvider.js';
import { googleProblem } from './googleProblem.js';

/**
 * Connecting the Google account, and proving the relay works.
 *
 * The settings fields above this panel store the client id and secret; they
 * cannot do anything on their own, and for a while nothing did - the Rust
 * command and the transport method both existed and no button called either,
 * so a fully configured relay dead-ended silently. This is that button.
 *
 * Two things it is careful about:
 *
 *   - **It never claims a connection it has not confirmed.** Status comes from
 *     asking the shell, not from whether the fields are filled in. A populated
 *     client id says nothing about whether consent was ever granted.
 *   - **"Check now" is not decoration.** Waiting up to a minute to discover a
 *     wrong shared key is a miserable way to set this up, so one poll can be
 *     run on demand and reports exactly what it found.
 */
export function RelayPanel() {
  const { google, relay } = useVictor();
  const config = useSettings([
    'googleClientId',
    'googleClientSecret',
    'relayEnabled',
  ]);

  const [account, setAccount] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState<'connect' | 'disconnect' | 'poll' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** What to do about the last failure, when Google's wording does not say. */
  const [remedy, setRemedy] = useState<string | null>(null);

  useEffect(() => {
    if (!google) return;
    void google.refreshStatus().then((status) => {
      setConnected(status.connected);
      setAccount(status.account);
    });
  }, [google]);

  // The browser cannot hold a refresh token, so there is nothing to offer here
  // beyond saying why. This is the same wall Gmail hits everywhere else.
  if (!google) {
    return (
      <p className="victor-settings__note">
        Connecting a Google account needs the desktop shell. A web page cannot hold a mailbox
        token safely, so these fields save here but cannot be used until Victor is running as the
        desktop app.
      </p>
    );
  }

  const connect = async () => {
    setBusy('connect');
    setRemedy(null);
    setMessage('Your browser should open Google’s consent page.');
    try {
      const address = await google.connect(config.googleClientId, config.googleClientSecret);
      setConnected(true);
      setAccount(address);
      setMessage(address === '' ? 'Connected.' : `Connected to ${address}.`);
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error);
      setConnected(false);
      // Google's message is kept exactly as it came, and the remedy sits
      // beside it. A translation that turns out to be the wrong guess must
      // not hide the evidence that would have shown it was wrong.
      setMessage(said);
      setRemedy(googleProblem(said).remedy);
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    setBusy('disconnect');
    try {
      await google.disconnect();
      setConnected(false);
      setAccount(null);
      setMessage('Disconnected. The stored token has been removed from this machine.');
    } finally {
      setBusy(null);
    }
  };

  /**
   * One poll, now, reporting exactly what it found.
   *
   * The three outcomes are kept apart on purpose. "Nothing new" and "I could
   * not look" are different answers, and a message that blurs them is how a
   * broken relay looks like a quiet one.
   */
  const checkNow = async () => {
    if (!relay) return;
    setBusy('poll');
    try {
      const outcome = await relay.poll();
      if (outcome.failure !== null) setMessage(outcome.failure);
      else if (outcome.executed > 0)
        setMessage(`Ran ${outcome.executed} ${outcome.executed === 1 ? 'instruction' : 'instructions'}.`);
      else if (outcome.rejected > 0)
        setMessage(
          `Found ${outcome.rejected} message${outcome.rejected === 1 ? '' : 's'} that did not pass the checks. Wrong sender or wrong key.`,
        );
      else setMessage('Nothing new in the mailbox.');
    } finally {
      setBusy(null);
    }
  };

  const ready =
    config.googleClientId.trim() !== '' && config.googleClientSecret.trim() !== '';
  const canConnect = config.googleClientId.trim() !== '' && busy === null;

  return (
    <div className="victor-settings__note">
      {/*
        The instruction has to match what is actually missing. Telling
        somebody to fill in fields they have already filled in reads as "you
        have not done step one" when the truth is "press the button", and
        that is where this got stuck in practice.
      */}
      <p>
        {connected
          ? `Connected${account ? ` to ${account}` : ''}.`
          : ready
            ? 'Not connected yet. Press Connect and approve it in the browser window that opens.'
            : 'Not connected. Fill in the client ID and secret above, then connect.'}
      </p>

      <div className="victor-settings__actions">
        {connected ? (
          <button
            type="button"
            className="victor-btn victor-btn--quiet"
            disabled={busy !== null}
            onClick={() => void disconnect()}
          >
            {busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}
          </button>
        ) : (
          <button
            type="button"
            className="victor-btn"
            disabled={!canConnect}
            onClick={() => void connect()}
          >
            {busy === 'connect' ? 'Waiting for Google…' : 'Connect Google account'}
          </button>
        )}

        <button
          type="button"
          className="victor-btn victor-btn--quiet"
          disabled={!connected || busy !== null || !relay}
          onClick={() => void checkNow()}
        >
          {busy === 'poll' ? 'Checking…' : 'Check for messages now'}
        </button>
      </div>

      {message && <p role="status">{message}</p>}
      {remedy && (
        <p className="victor-settings__remedy" role="status">
          {remedy}
        </p>
      )}
    </div>
  );
}
