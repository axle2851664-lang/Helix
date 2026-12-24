import { useCallback, useEffect, useState } from 'react';

import { LinkClient } from '@hx/wire';
import { importLinkKey } from '@hx/link';

import { decodeKey, encodeKey, fingerprint, newLinkKey, readOrigin } from '../link/pairing.js';
import type { Profile } from '../startup.js';

/**
 * Pairing with the other assistant.
 *
 * The whole of it is two things a person carries between two machines: a
 * code and an address. Nothing here can be done for them — a key that
 * arrived over the network is a key the network could have supplied — so the
 * interface's job is to make the two quiet failures loud.
 *
 * A **mistyped code** is rejected before it is stored, by its checksum,
 * rather than becoming a key that fails every transfer with the same word a
 * forgery gets. A **pair of different keys** is caught by showing a
 * fingerprint on both sides: six characters that match, or do not.
 *
 * ## What a browser can reach
 *
 * This build runs under a content security policy that lists the origins the
 * page may connect to, and it lists loopback — so Helix on the same machine
 * works, and Helix across a private network does not. That is a real limit
 * of running in a browser rather than something to be worked around: the way
 * round it is a wider policy, and a page allowed to connect anywhere is a
 * page whose protection has been spent on convenience.
 *
 * It is said on screen rather than left for someone to discover as a
 * connection that silently never works. The desktop build has no such limit.
 */
export function Pairing({
  profile,
  onSave,
}: {
  profile: Profile | null;
  onSave: (profile: Profile) => Promise<boolean>;
}): React.ReactElement | null {
  const [code, setCode] = useState('');
  const [typed, setTyped] = useState('');
  const [address, setAddress] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const [mark, setMark] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const paired = profile?.linkKey != null;

  useEffect(() => {
    setAddress(profile?.helixOrigin ?? '');
    if (profile?.linkKey == null) {
      setMark(null);
      return;
    }
    let current = true;
    void fingerprint(profile.linkKey).then((shown) => {
      if (current) setMark(shown);
    });
    return () => {
      current = false;
    };
  }, [profile]);

  /**
   * Make a key here and show it for carrying across.
   *
   * It is stored immediately rather than when the other side confirms,
   * because there is nothing to confirm with until it exists — and a key
   * generated but not kept would leave the two machines holding different
   * secrets with no way to tell.
   */
  const generate = useCallback(async () => {
    if (profile === null) return;
    const key = newLinkKey();
    setCode(await encodeKey(key));
    await onSave({ ...profile, linkKey: key });
    setSaid('Carry this code to the other machine. It is the only copy.');
  }, [onSave, profile]);

  const accept = useCallback(async () => {
    if (profile === null) return;
    const decoded = await decodeKey(typed);
    if (decoded.key === null) {
      setSaid(decoded.message);
      return;
    }
    await onSave({ ...profile, linkKey: decoded.key });
    setTyped('');
    setSaid('Paired. Check the six characters below match the other machine.');
  }, [onSave, profile, typed]);

  const saveAddress = useCallback(async () => {
    if (profile === null) return;
    const read = readOrigin(address);
    setSaid(read.message);
    if (read.origin !== null) await onSave({ ...profile, helixOrigin: read.origin });
  }, [address, onSave, profile]);

  /**
   * Ask whether anything is listening, before it matters.
   *
   * A refusal still counts as present: it proves something is there speaking
   * this protocol, which is a different problem from an address that reaches
   * nothing, and it wants a different answer from the person.
   */
  const check = useCallback(async () => {
    if (profile?.linkKey == null || profile.helixOrigin === null) return;
    setChecking(true);
    try {
      const client = new LinkClient({
        origin: profile.helixOrigin,
        self: 'axum',
        peer: 'helix',
        key: await importLinkKey(profile.linkKey),
        timeoutMs: 5000,
      });
      setSaid(
        (await client.reachable('notes.write'))
          ? 'Helix answered.'
          : 'Nothing answered at that address. Helix may not be running, or the address may be wrong.',
      );
    } finally {
      setChecking(false);
    }
  }, [profile]);

  const forget = useCallback(async () => {
    if (profile === null) return;
    await onSave({ ...profile, linkKey: null, helixOrigin: null });
    setCode('');
    setSaid('Forgotten. Nothing can reach Helix from here until it is paired again.');
  }, [onSave, profile]);

  if (profile === null) return null;

  return (
    <section className="pairing">
      <h2>Helix</h2>

      {paired ? (
        <p>
          Paired · <code>{mark ?? '…'}</code>{' '}
          <span className="caveat">
            — these six characters should match the ones Helix shows. If they do not, one of the
            machines has the wrong key.
          </span>
        </p>
      ) : (
        <p className="caveat">
          Not paired. Make a code here and carry it to Helix, or paste one Helix made.
        </p>
      )}

      <p className="caveat">
        In a browser AXUM can only reach Helix on this same machine. An address on a private
        network needs the desktop build — the page is not allowed to connect beyond loopback,
        and widening that would spend the protection it exists for.
      </p>

      <label htmlFor="helix-address">Address</label>
      <div className="runtime-controls">
        <input
          id="helix-address"
          value={address}
          placeholder="100.64.1.2:8765"
          onChange={(event) => setAddress(event.target.value)}
        />
        <button type="button" onClick={() => void saveAddress()}>
          Save
        </button>
        <button
          type="button"
          onClick={() => void check()}
          disabled={checking || !paired || profile.helixOrigin === null}
        >
          {checking ? 'Checking' : 'Check'}
        </button>
      </div>

      {code === '' ? null : (
        <>
          <label htmlFor="pairing-code">Carry this across</label>
          <input id="pairing-code" readOnly value={code} onFocus={(e) => e.target.select()} />
        </>
      )}

      <div className="runtime-controls">
        <button type="button" onClick={() => void generate()}>
          {paired ? 'Make a new code' : 'Make a code'}
        </button>
        {paired ? (
          <button type="button" onClick={() => void forget()}>
            Forget
          </button>
        ) : null}
      </div>

      <label htmlFor="pairing-paste">Or paste one from Helix</label>
      <div className="runtime-controls">
        <input
          id="pairing-paste"
          value={typed}
          placeholder="code from the other machine"
          onChange={(event) => setTyped(event.target.value)}
        />
        <button type="button" onClick={() => void accept()} disabled={typed.trim() === ''}>
          Use it
        </button>
      </div>

      {said === null ? null : <p className="caveat">{said}</p>}
    </section>
  );
}
