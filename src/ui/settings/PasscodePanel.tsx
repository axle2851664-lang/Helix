import { useCallback, useEffect, useState } from 'react';
import { useVictor } from '../VictorProvider.js';
import { MIN_LENGTH } from '../../security/passcode.js';

/**
 * Setting the passcode that locks Victor.
 *
 * The field is write-only in the same sense the Keys panel's is: the password
 * goes in, a hash comes out of it, and nothing here can read one back. There is
 * no reveal button and no placeholder standing in for a stored value, because
 * there is no stored value to stand in for.
 *
 * The limitation is stated on the panel itself, not only in the documentation.
 * Someone turning a lock on deserves to know what it locks, and finding out
 * later from a file that the database was readable all along is the kind of
 * surprise this project exists not to produce.
 */
export function PasscodePanel() {
  const { passcode } = useVictor();

  const [isSet, setIsSet] = useState<boolean | null>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setIsSet(await passcode.isSet());
  }, [passcode]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Clear every field. Nothing typed here outlives the action it was for. */
  const clear = () => {
    setCurrent('');
    setNext('');
    setConfirm('');
  };

  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    setNote(null);
    try {
      await action();
      clear();
      setNote(success);
      await refresh();
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  };

  const mismatch = next !== '' && confirm !== '' && next !== confirm;
  const tooShort = next !== '' && next.length < MIN_LENGTH;
  const ready = next !== '' && next === confirm && !tooShort && (isSet === false || current !== '');

  if (isSet === null) return null;

  return (
    <section className="victor-panel victor-settings__section">
      <h2 className="victor-panel__title">Passcode</h2>
      <p className="victor-settings__note">
        {isSet === true
          ? 'Victor asks for this before it opens.'
          : 'Lock Victor behind a passcode. It is stored as a hash - never the passcode itself.'}
      </p>

      {/*
        Said here, where the decision is made. A lock that turns out to have
        locked less than someone assumed is worse than no lock, because they
        relied on it.
      */}
      <p className="victor-keys__note">
        This locks the screen. It does <strong>not</strong> encrypt Victor&rsquo;s data: anyone
        signed in to this Windows account can still read the files on disk. Use it to keep
        other people at this machine out, not to protect the data itself.
      </p>

      {note !== null && <p className="victor-keys__note">{note}</p>}

      <div className="victor-keys__row">
        {isSet === true && (
          <div className="victor-keys__controls">
            <input
              className="hx-input victor-keys__input"
              type="password"
              autoComplete="current-password"
              placeholder="Current passcode"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
              aria-label="Current passcode"
            />
          </div>
        )}

        <div className="victor-keys__controls">
          <input
            className="hx-input victor-keys__input"
            type="password"
            autoComplete="new-password"
            placeholder={isSet === true ? 'New passcode' : 'Choose a passcode'}
            value={next}
            onChange={(event) => setNext(event.target.value)}
            aria-label="New passcode"
          />
          <input
            className="hx-input victor-keys__input"
            type="password"
            autoComplete="new-password"
            placeholder="Again"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            aria-label="Confirm the new passcode"
          />
        </div>

        {/* Said while it can still be acted on, rather than after a failed save. */}
        {tooShort && (
          <div className="victor-keys__var">At least {MIN_LENGTH} characters.</div>
        )}
        {mismatch && <div className="victor-keys__var">Those two do not match.</div>}

        <div className="victor-keys__controls">
          <button
            type="button"
            className="hx-btn"
            disabled={busy || !ready}
            onClick={() =>
              void run(
                () =>
                  isSet === true ? passcode.change(current, next) : passcode.set(next),
                isSet === true ? 'Passcode changed.' : 'Passcode set. Victor will ask for it.',
              )
            }
          >
            {isSet === true ? 'Change it' : 'Set it'}
          </button>

          {isSet === true && (
            <button
              type="button"
              className="hx-btn hx-btn--quiet"
              disabled={busy || current === ''}
              onClick={() =>
                void run(() => passcode.remove(current), 'Passcode removed. Victor opens freely.')
              }
            >
              Remove it
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
