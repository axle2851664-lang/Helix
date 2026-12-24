/**
 * Giving the two assistants the same secret, by hand.
 *
 * In the protocol package because **both sides have to agree**, and not only
 * on the key: a fingerprint computed differently on each machine would
 * disagree for two identical keys, which is precisely the alarm it exists to
 * raise. One definition, imported twice.
 *
 * The link authenticates every message with an HMAC, which means both sides
 * must hold the same key. Nothing can establish that for them: there is no
 * third party to ask, no account to log into, and deliberately so — a key
 * that arrived over the network is a key the network could have supplied.
 * So a person carries it across, once.
 *
 * That makes the human factors the security factors, and the two failures
 * worth engineering against are both quiet ones.
 *
 * ## A mistyped key must not look like a working one
 *
 * One wrong character produces a valid-looking key that fails every transfer
 * with the same one-word refusal the protocol gives a forgery — correctly,
 * and unhelpfully, because the person who made a typo and the person being
 * attacked see exactly the same thing. So the transfer code carries a
 * checksum and is rejected before it is ever stored.
 *
 * ## Two different keys must not look like a pair
 *
 * A checksum catches a typo but not a paste from the wrong window, which
 * yields two keys that are each internally valid and not the same. Nothing
 * on either machine would notice until a transfer failed. So both sides show
 * a **fingerprint** of the key they hold, and a person who compares six
 * characters knows in a second whether they are paired.
 *
 * The fingerprint is a hash, not a prefix of the key. Showing even part of
 * the key to confirm the key is a trade nobody needs to make.
 */

/** Bytes of shared secret. Matches what `importLinkKey` expects. */
export const KEY_BYTES = 32;

/** Characters of checksum appended to a transfer code. */
export const CHECKSUM_CHARS = 4;

/** Characters shown when two sides compare what they hold. */
export const FINGERPRINT_CHARS = 6;

/** A fresh shared secret. */
export function newLinkKey(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(KEY_BYTES));
}

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array | null {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/');
  try {
    const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}

async function digest(label: string, bytes: Uint8Array): Promise<Uint8Array> {
  const prefix = new TextEncoder().encode(label);
  const input = new Uint8Array(prefix.length + bytes.length);
  input.set(prefix, 0);
  input.set(bytes, prefix.length);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', input as BufferSource));
}

/**
 * Six characters that two sides compare to confirm they hold the same key.
 *
 * Hashed with its own label so this value cannot be confused with, or
 * substituted for, the checksum below — they are derived from the same key
 * and must not collide in meaning. Neither label names a side, because both
 * sides compute both values and a label that named one would be a lie on the
 * other.
 */
export async function fingerprint(key: Uint8Array): Promise<string> {
  const hash = await digest('link:pairing:fingerprint:', key);
  return toBase64Url(hash).slice(0, FINGERPRINT_CHARS).toUpperCase();
}

async function checksumOf(key: Uint8Array): Promise<string> {
  const hash = await digest('link:pairing:checksum:', key);
  return toBase64Url(hash).slice(0, CHECKSUM_CHARS);
}

/** The key as something a person can carry to the other machine. */
export async function encodeKey(key: Uint8Array): Promise<string> {
  if (key.length !== KEY_BYTES) {
    throw new TypeError(`A link key is ${KEY_BYTES} bytes, not ${key.length}.`);
  }
  return `${toBase64Url(key)}.${await checksumOf(key)}`;
}

export type PairingFault = 'empty' | 'malformed' | 'wrong-length' | 'checksum';

export interface Decoded {
  readonly key: Uint8Array | null;
  readonly fault: PairingFault | null;
  /** What to tell the person, naming what they can do about it. */
  readonly message: string;
}

/**
 * Read a transfer code, refusing anything that is not exactly one.
 *
 * Each fault gets its own sentence. "Invalid key" would be true of all four
 * and useful for none: a code that is too short, one with a character
 * mistyped and one pasted from the wrong place call for three different
 * actions.
 */
export async function decodeKey(text: string): Promise<Decoded> {
  const trimmed = text.trim();
  if (trimmed === '') {
    return { key: null, fault: 'empty', message: 'Paste the code from the other machine.' };
  }

  const parts = trimmed.split('.');
  if (parts.length !== 2 || parts[0] === '' || parts[1] === '') {
    return {
      key: null,
      fault: 'malformed',
      message: 'That is not a pairing code. It ends with a full stop and four more characters.',
    };
  }

  const key = fromBase64Url(parts[0] as string);
  if (key === null) {
    return {
      key: null,
      fault: 'malformed',
      message: 'That code has characters in it that a pairing code cannot contain.',
    };
  }
  if (key.length !== KEY_BYTES) {
    return {
      key: null,
      fault: 'wrong-length',
      message: `A pairing code holds ${KEY_BYTES} bytes and that one holds ${key.length}. It is probably cut short.`,
    };
  }

  if ((await checksumOf(key)) !== parts[1]) {
    return {
      key: null,
      fault: 'checksum',
      message:
        'That code does not check out, so a character is wrong somewhere. Copy it again rather than retyping it.',
    };
  }

  return { key, fault: null, message: 'Paired.' };
}

/**
 * Whether an address is one this can actually talk to.
 *
 * Checked before it is stored rather than at the first transfer, because a
 * typed address that is wrong fails identically to a machine that is off, and
 * the two want different responses from the person.
 *
 * `peer` is required and not defaulted. Each side calls the other something
 * different, and a sentence naming one of them would be wrong on the other
 * — the same reason the register's vocabulary is passed in rather than
 * assumed. There is no neutral default that reads well: "the other side" is
 * what you write when you have not decided who is reading.
 */
export function readOrigin(
  text: string,
  peer: string,
): { origin: string | null; message: string } {
  const trimmed = text.trim();
  if (trimmed === '') return { origin: null, message: `Give the address ${peer} is listening on.` };

  let url: URL;
  try {
    url = new URL(trimmed.includes('://') ? trimmed : `http://${trimmed}`);
  } catch {
    return { origin: null, message: 'That is not an address I can reach.' };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { origin: null, message: 'An address has to begin with http:// or https://.' };
  }
  /**
   * A path is dropped rather than refused.
   *
   * The link has one endpoint and appends it itself, so a pasted address with
   * `/link` already on the end would otherwise become `/link/link`. Someone
   * pasting what they see in a browser is doing the reasonable thing.
   */
  return { origin: url.origin, message: `${peer} at ${url.origin}.` };
}
