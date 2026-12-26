import { LINK_VERSION } from './envelope.js';
import { importLinkKey, macIsValid, signEnvelope } from './sign.js';
import { describe, expect, it } from 'vitest';

import {
  FINGERPRINT_CHARS,
  KEY_BYTES,
  decodeKey,
  encodeKey,
  fingerprint,
  newLinkKey,
  readOrigin,
} from './pairing.js';

describe('carrying a key to the other machine', () => {
  it('survives the round trip exactly', async () => {
    const key = newLinkKey();
    const decoded = await decodeKey(await encodeKey(key));
    expect(decoded.fault).toBeNull();
    expect(decoded.key).toEqual(key);
  });

  it('tolerates the whitespace a copy and paste collects', async () => {
    const key = newLinkKey();
    const decoded = await decodeKey(`  ${await encodeKey(key)}\n`);
    expect(decoded.key).toEqual(key);
  });

  it('makes a key of the length the protocol wants', async () => {
    expect(newLinkKey()).toHaveLength(KEY_BYTES);
    // And one the signer actually accepts.
    await expect(importLinkKey(newLinkKey())).resolves.toBeDefined();
  });

  it('never makes the same key twice', () => {
    const seen = new Set(Array.from({ length: 50 }, () => newLinkKey().join(',')));
    expect(seen.size).toBe(50);
  });
});

describe('a mistyped code must not become a working key', () => {
  /**
   * The failure this exists for. One wrong character produces a key that
   * looks fine and fails every transfer with the same one-word refusal the
   * protocol gives a forgery — so a typo and an attack look identical.
   */
  it('catches a single changed character', async () => {
    const code = await encodeKey(newLinkKey());
    const body = code.split('.')[0] as string;
    const swapped = (body[0] === 'A' ? 'B' : 'A') + body.slice(1);

    const decoded = await decodeKey(`${swapped}.${code.split('.')[1]}`);
    expect(decoded.key).toBeNull();
    expect(decoded.fault).toBe('checksum');
    expect(decoded.message).toContain('Copy it again');
  });

  it('catches a code cut short, and says that is what happened', async () => {
    const decoded = await decodeKey(await shortCode());
    expect(decoded.key).toBeNull();
    expect(decoded.fault).toBe('wrong-length');
    expect(decoded.message).toContain('cut short');
  });

  /** Truncated so badly there is no full stop left is a different fault. */
  it('catches a code with its structure gone', async () => {
    const decoded = await decodeKey((await encodeKey(newLinkKey())).slice(0, 20));
    expect(decoded.fault).toBe('malformed');
  });

  it('refuses something that is not a code at all', async () => {
    for (const text of ['hello', 'no-full-stop-here', 'a.', '.b']) {
      const decoded = await decodeKey(text);
      expect(decoded.key).toBeNull();
    }
  });

  it('asks for a code rather than complaining when given nothing', async () => {
    const decoded = await decodeKey('   ');
    expect(decoded.fault).toBe('empty');
    expect(decoded.message).toContain('Paste the code');
  });

  /**
   * Four different faults, four different sentences. "Invalid key" would be
   * true of all of them and useful for none.
   */
  it('says something different for each kind of fault', async () => {
    const said = new Set<string>();
    for (const text of ['', 'rubbish', await shortCode(), await typoCode()]) {
      said.add((await decodeKey(text)).message);
    }
    expect(said.size).toBe(4);
  });
});

describe('two different keys must not look like a pair', () => {
  /**
   * A checksum catches a typo but not a paste from the wrong window, which
   * gives two keys that are each valid and not the same. Nothing would
   * notice until a transfer failed.
   */
  it('shows the same fingerprint on both sides of a real pair', async () => {
    const key = newLinkKey();
    const carried = (await decodeKey(await encodeKey(key))).key;
    expect(await fingerprint(key)).toBe(await fingerprint(carried as Uint8Array));
  });

  it('shows different fingerprints for different keys', async () => {
    expect(await fingerprint(newLinkKey())).not.toBe(await fingerprint(newLinkKey()));
  });

  it('is short enough for a person to compare at a glance', async () => {
    const shown = await fingerprint(newLinkKey());
    expect(shown).toHaveLength(FINGERPRINT_CHARS);
    expect(shown).toBe(shown.toUpperCase());
  });

  /** A fingerprint is a hash, not a glimpse of the key. */
  it('reveals no part of the key it describes', async () => {
    const key = newLinkKey();
    const shown = await fingerprint(key);
    const asText = (await encodeKey(key)).toUpperCase();
    expect(asText).not.toContain(shown);
  });

  /** And it is not the checksum wearing a different hat. */
  it('is not the same value as the code\u2019s checksum', async () => {
    const key = newLinkKey();
    const checksum = (await encodeKey(key)).split('.')[1] as string;
    expect((await fingerprint(key)).toLowerCase()).not.toContain(checksum.toLowerCase());
  });
});

describe('a key that is carried across actually signs', () => {
  /**
   * The point of all of it: a key encoded on one machine and decoded on the
   * other must verify a real envelope. Testing the round trip without this
   * would prove the encoding and not the purpose.
   */
  it('verifies an envelope signed with the original', async () => {
    const original = newLinkKey();
    const carried = (await decodeKey(await encodeKey(original))).key as Uint8Array;

    const envelope = await signEnvelope(
      {
        v: LINK_VERSION,
        id: 'e1',
        from: 'axum',
        to: 'victor',
        issued: Date.now(),
        nonce: 'n1',
        scope: 'notes.write',
        kind: 'data',
        body: { id: 'note-1' },
      },
      await importLinkKey(original),
    );

    expect(await macIsValid(envelope, await importLinkKey(carried))).toBe(true);
  });

  it('does not verify one signed with a different key', async () => {
    const envelope = await signEnvelope(
      {
        v: LINK_VERSION,
        id: 'e1',
        from: 'axum',
        to: 'victor',
        issued: Date.now(),
        nonce: 'n1',
        scope: 'notes.write',
        kind: 'data',
        body: {},
      },
      await importLinkKey(newLinkKey()),
    );
    expect(await macIsValid(envelope, await importLinkKey(newLinkKey()))).toBe(false);
  });
});

describe('where the other side is', () => {
  /** A name belonging to nobody, so this file does not adopt either side's. */
  const PEER = 'the other one';

  it('takes an address with or without a scheme', () => {
    expect(readOrigin('100.64.1.2:8765', PEER).origin).toBe('http://100.64.1.2:8765');
    expect(readOrigin('https://example.test:8765', PEER).origin).toBe('https://example.test:8765');
  });

  /** The link appends its own endpoint, so a pasted one would be doubled. */
  it('drops a path rather than doubling the endpoint', () => {
    expect(readOrigin('http://100.64.1.2:8765/link', PEER).origin).toBe('http://100.64.1.2:8765');
  });

  it('refuses something that is not an address', () => {
    expect(readOrigin('not an address', PEER).origin).toBeNull();
    expect(readOrigin('', PEER).message).toContain('listening on');
  });

  it('refuses a scheme it cannot speak', () => {
    const read = readOrigin('ftp://100.64.1.2', PEER);
    expect(read.origin).toBeNull();
    expect(read.message).toContain('http');
  });

  /**
   * Each side calls the other something different, so the name is the
   * caller's to give. A sentence naming one of them would be wrong on the
   * other.
   */
  it('speaks of whichever side it was told about', () => {
    expect(readOrigin('', 'Thing One').message).toContain('Thing One');
    expect(readOrigin('1.2.3.4', 'Thing Two').message).toContain('Thing Two');
  });
});

/** Structurally a code, but the key in it is cut short. */
async function shortCode(): Promise<string> {
  const [body, checksum] = (await encodeKey(newLinkKey())).split('.');
  return `${(body as string).slice(0, 20)}.${checksum as string}`;
}
async function typoCode(): Promise<string> {
  const code = await encodeKey(newLinkKey());
  const body = code.split('.')[0] as string;
  return `${(body[0] === 'A' ? 'B' : 'A') + body.slice(1)}.${code.split('.')[1]}`;
}
