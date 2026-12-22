import { useCallback, useEffect, useRef, useState } from 'react';

import { answerChallenge } from '../../voice/challenge.js';
import { useVictor } from '../VictorProvider.js';

/**
 * "That did not sound like you. Passcode, please."
 *
 * Covers the window rather than sitting in a corner. A dismissible
 * notice would be no check at all: whoever is at the keyboard would
 * close it and carry on, which is precisely the person it exists for.
 * There is no close button for the same reason.
 *
 * The field is a password field, so it is masked and kept out of
 * autofill history and out of the accessibility tree's value.
 *
 * It says why it appeared. An assistant that silently demands a password
 * is indistinguishable from one that has been compromised, and a person
 * who cannot tell those apart learns to type their passcode into
 * whatever asks for it.
 */

export interface VoiceChallengeProps {
  reason: string;
  onContinue: () => void;
  onLocked: () => void;
}

export function VoiceChallenge({ reason, onContinue, onLocked }: VoiceChallengeProps) {
  const { passcode, voiceIdentity } = useVictor();
  const [entry, setEntry] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => field.current?.focus(), []);

  const submit = useCallback(async () => {
    const guard = voiceIdentity?.guard;
    if (!guard || busy) return;

    setBusy(true);
    setProblem(null);
    try {
      const result = await answerChallenge({ passcode, guard, entry });

      // Cleared whatever happens: it must not survive into the next render.
      setEntry('');

      if (result.outcome === 'locked') {
        onLocked();
        return;
      }
      onContinue();
    } catch {
      setProblem('Victor could not check that. Try again.');
    } finally {
      setBusy(false);
    }
  }, [passcode, voiceIdentity, entry, busy, onContinue, onLocked]);

  return (
    <div className="hx-challenge" role="dialog" aria-modal="true" aria-labelledby="hx-challenge-title">
      <div className="hx-challenge__card">
        <h2 className="hx-challenge__title" id="hx-challenge-title">
          Is that you?
        </h2>

        <p className="hx-challenge__why">{reason}</p>

        <p className="victor-settings__note">
          Enter the passcode you use to unlock Victor. If it is wrong, Victor locks and you
          will need to sign back in.
        </p>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <input
            ref={field}
            className="hx-input"
            type="password"
            autoComplete="current-password"
            placeholder="Passcode"
            value={entry}
            disabled={busy}
            onChange={(event) => setEntry(event.target.value)}
          />

          {problem !== null && (
            <p className="hx-code__problem" role="alert">
              {problem}
            </p>
          )}

          <div className="hx-field__actions">
            <button type="submit" className="hx-btn" disabled={busy || entry === ''}>
              {busy ? 'Checking…' : 'Continue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
