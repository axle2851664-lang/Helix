import { useCallback, useEffect, useState } from 'react';

import { decodeKey, encodeKey, fingerprint, newLinkKey } from '@hx/link';

import { useVictor, useSettings } from '../VictorProvider.js';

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
export function LinkPairingPanel() {
  const { link, linkListener } = useVictor();
  const { keys } = link;
  const privacy = useSettings(['allowLongTermMemory', 'saveConversationHistory']);
  const [listening, setListening] = useState(linkListener?.status ?? null);
  const [mark, setMark] = useState<string | null>(null);
  const [paired, setPaired] = useState(false);
  const [code, setCode] = useState('');
  const [typed, setTyped] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const key = await keys.get();
    setPaired(key !== null);
    setMark(key === null ? null : await fingerprint(key));
  }, [keys]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(
    () => linkListener?.subscribe(() => setListening(linkListener.status)),
    [linkListener],
  );

  const make = useCallback(async () => {
    const key = newLinkKey();
    await keys.set(key);
    setCode(await encodeKey(key));
    setProblem(null);
    setMessage('Carry this across to the portable assistant. It is the only copy.');
    await refresh();
  }, [keys, refresh]);

  const accept = useCallback(async () => {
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
    await keys.forget();
    setCode('');
    setProblem(null);
    setMessage('Forgotten. Nothing from the portable assistant will be accepted until it is paired again.');
    await refresh();
  }, [keys, refresh]);

  return (
    <div className="victor-settings__note">
      {problem === null ? null : (
        <p role="alert" className="victor-settings__problem">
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
            className="victor-input"
            aria-label="Pairing code"
            value={code}
            onFocus={(event) => event.target.select()}
          />
        </p>
      )}

      <p>
        <input
          className="victor-input"
          aria-label="Pairing code from the portable assistant"
          placeholder="paste a code"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </p>

      <div className="victor-settings__actions">
        <button type="button" className="victor-btn" onClick={() => void make()}>
          {paired ? 'Make a new key' : 'Make a key'}
        </button>
        <button
          type="button"
          className="victor-btn victor-btn--quiet"
          disabled={typed.trim() === ''}
          onClick={() => void accept()}
        >
          Use a pasted code
        </button>
        {paired ? (
          <button type="button" className="victor-btn victor-btn--quiet" onClick={() => void forget()}>
            Forget
          </button>
        ) : null}
      </div>

      {message === null ? null : <p>{message}</p>}

      <p>
        {listening === null
          ? 'Listening needs the desktop shell, sir. Paired or not, nothing can reach me in a browser.'
          : listening.state === 'listening'
            ? `Listening on port ${listening.port}.`
            : listening.state === 'failed'
              ? `I could not start listening. ${listening.reason}`
              : 'Not listening. The switch above starts it.'}
      </p>

      {/* Said here because the other side is only ever told "refused". */}
      {privacy.allowLongTermMemory ? null : (
        <p>Long-term memory is off, so notes will be declined and will stay with AXUM.</p>
      )}
      {privacy.saveConversationHistory ? null : (
        <p>
          Conversation history is not being kept, so conversations will be declined and will stay
          with AXUM. Accepting one would mean losing it when I next close.
        </p>
      )}
    </div>
  );
}
