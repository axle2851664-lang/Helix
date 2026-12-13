import { useEffect, useRef, useState } from 'react';
import { useVictor } from './VictorProvider.js';

/**
 * The screen Victor shows when it is locked.
 *
 * Deliberately almost empty: the core, one field, and whatever Victor has to
 * say about the last attempt. Nothing about the state of the machine, no
 * account name, nothing that would tell someone at the keyboard anything they
 * did not already know.
 *
 * The waiting message counts down rather than saying "try later", because a
 * wait with no end is indistinguishable from a lock-out, and the person
 * reading it is almost always the owner who mistyped.
 */
export function LockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const { passcode } = useVictor();
  const [entry, setEntry] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [waitMs, setWaitMs] = useState(0);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    field.current?.focus();
  }, []);

  // Tick the wait down so the field becomes usable again on its own.
  useEffect(() => {
    if (waitMs <= 0) return;
    const timer = window.setInterval(() => {
      setWaitMs((left) => Math.max(0, left - 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [waitMs]);

  const attempt = async () => {
    if (entry === '' || busy || waitMs > 0) return;
    setBusy(true);
    try {
      const result = await passcode.unlock(entry);
      // Cleared whatever happened: this component has no business holding it.
      setEntry('');

      if (result.ok) {
        onUnlocked();
        return;
      }
      if (result.reason === 'too-many') {
        setWaitMs(result.retryAfterMs);
        setMessage(null);
        return;
      }
      setMessage(result.reason === 'not-set' ? 'No passcode is set.' : 'Not that one.');
    } finally {
      setBusy(false);
    }
  };

  const seconds = Math.ceil(waitMs / 1000);

  return (
    <div className="victor-lock">
      <div className="victor-lock__face">
        <div className="victor-lock__mark" aria-hidden="true" />
        <h1 className="victor-lock__title">Victor</h1>

        <input
          ref={field}
          className="hx-input victor-lock__input"
          type="password"
          autoComplete="current-password"
          placeholder="Passcode"
          value={entry}
          disabled={busy || waitMs > 0}
          onChange={(event) => {
            setEntry(event.target.value);
            setMessage(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void attempt();
          }}
          aria-label="Passcode"
        />

        <button
          type="button"
          className="hx-btn victor-lock__button"
          disabled={busy || waitMs > 0 || entry === ''}
          onClick={() => void attempt()}
        >
          Unlock
        </button>

        <p className="victor-lock__note" role="status" aria-live="polite">
          {waitMs > 0
            ? `Too many attempts. ${seconds} second${seconds === 1 ? '' : 's'}.`
            : (message ?? '')}
        </p>
      </div>
    </div>
  );
}
