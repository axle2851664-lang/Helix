import { useCallback, useEffect, useState } from 'react';

import { decodeKey, encodeKey, fingerprint, newLinkKey } from '@hx/link';

import type { LinkKeys } from '../../link/LinkKeys.js';

/**
 * Pairing with the portable assistant, from this side.
 *
 * The other side has the same screen, and deliberately not the same code:
 * the primitives are shared because both sides must compute identical
 * values, and the words are not, because they belong to whichever assistant
 * is speaking. A pairing panel that read the same on both machines would be
 * one of them borrowing the other's voice.
 *
 * What it is careful about is the pair of quiet failures:
 *
 *   - **A mistyped code** would become a key that fails every transfer with
 *     the same single word a forgery gets, so a typo and an attack would be
 *     indistinguishable. The code carries a checksum and is refused before it
 *     is kept.
 *   - **Two different keys** each pass their own checksum. Both machines
 *     therefore show six characters of fingerprint, and comparing them takes
 *     a second and settles it.
 *
 * It does not claim a working link. Holding a key says the two sides *can*
 * authenticate each other; whether anything is listening is a separate
 * question, and this panel says so rather than implying otherwise.
 */
export function LinkPairingPanel({ keys }: { keys: LinkKeys | null }) {
  const [mark, setMark] = useState<string | null>(null);
  const [paired, setPaired] = useState(false);
  const [code, setCode] = useState('');
  const [typed, setTyped] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (keys === null) return;
    const key = await keys.get();
    setPaired(key !== null);
    setMark(key === null ? null : await fingerprint(key));
  }, [keys]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const make = useCallback(async () => {
    if (keys === null) return;
    const key = newLinkKey();
    await keys.set(key);
    setCode(await encodeKey(key));
    setProblem(null);
    setMessage('Carry this across to the portable assistant. It is the only copy.');
    await refresh();
  }, [keys, refresh]);

  const accept = useCallback(async () => {
    if (keys === null) return;
    const decoded = await decodeKey(typed);
    if (decoded.key === null) {
      setMessage(null);
      setProblem(decoded.message);
      return;
    }
    await keys.set(decoded.key);
    setTyped('');
    setCode('');
    setProblem(null);
    setMessage('Done. Check the six characters below match the ones on the other machine.');
    await refresh();
  }, [keys, refresh, typed]);

  const forget = useCallback(async () => {
    if (keys === null) return;
    await keys.forget();
    setCode('');
    setProblem(null);
    setMessage('Forgotten. Nothing from the portable assistant will be accepted until it is paired again.');
    await refresh();
  }, [keys, refresh]);

  if (keys === null) return null;

  return (
    <div className="helix-settings__note">
      {problem === null ? null : (
        <p role="alert" className="helix-settings__problem">
          {problem}
        </p>
      )}

      {paired ? (
        <p>
          Paired. The key here reads <strong>{mark ?? '…'}</strong> — the portable assistant
          should be showing the same six characters. If it is not, one of us has the wrong key,
          and nothing will go between us until that is put right.
        </p>
      ) : (
        <p>
          Not paired yet. Make a key here and carry it across, or paste in one the portable
          assistant has made. Either way it travels by hand: a key that arrived over the network
          is a key the network could have supplied.
        </p>
      )}

      {code === '' ? null : (
        <p>
          <input
            readOnly
            aria-label="Pairing code"
            value={code}
            onFocus={(event) => event.target.select()}
          />
        </p>
      )}

      <p>
        <input
          aria-label="Pairing code from the portable assistant"
          placeholder="paste a code"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </p>

      <div className="helix-settings__actions">
        <button type="button" className="helix-btn" onClick={() => void make()}>
          {paired ? 'Make a new key' : 'Make a key'}
        </button>
        <button
          type="button"
          className="helix-btn helix-btn--quiet"
          disabled={typed.trim() === ''}
          onClick={() => void accept()}
        >
          Use a pasted code
        </button>
        {paired ? (
          <button type="button" className="helix-btn helix-btn--quiet" onClick={() => void forget()}>
            Forget
          </button>
        ) : null}
      </div>

      {message === null ? null : <p>{message}</p>}

      <p>
        Holding a key means we can prove who each other is. It does not mean anything is
        listening yet — that is the listener, and it is a separate switch.
      </p>
    </div>
  );
}
