import { canonicalEncoding, LINK_VERSION } from './envelope.js';
import type { LinkEnvelope, UnsignedEnvelope } from './envelope.js';

/**
 * Signing and verifying, with HMAC-SHA-256 over the canonical encoding.
 *
 * Why a MAC over the message rather than a shared key carried in the body,
 * which is what `src-tauri/src/listen.rs` does today: a key in the body
 * authenticates the *sender* but does not bind that key to the *message*, so
 * anyone who observes one accepted request can replay it verbatim, forever.
 * Signing the content binds the two together, and `replay.ts` closes the
 * remaining window.
 *
 * This is the first use of `crypto.subtle` in the repository. It is available
 * in the browser, in the Tauri web view and in Node 20 and later, which is
 * every host either application runs on.
 */

const ALGORITHM = { name: 'HMAC', hash: 'SHA-256' } as const;

/**
 * A per-pair secret, imported once.
 *
 * Taking a `CryptoKey` rather than raw bytes at the call site is deliberate:
 * an imported key cannot be read back out, so a logger that stringifies its
 * arguments cannot print the secret. `importLinkKey` is the only way in.
 */
export type LinkKey = CryptoKey;

export async function importLinkKey(secret: ArrayBuffer | Uint8Array): Promise<LinkKey> {
  const bytes = secret instanceof Uint8Array ? secret : new Uint8Array(secret);
  if (bytes.byteLength < 32) {
    // A short secret is the most common way an HMAC design is defeated, and it
    // is the one thing that cannot be fixed later without re-pairing both ends.
    throw new TypeError('A link key must be at least 32 bytes.');
  }
  return crypto.subtle.importKey('raw', bytes as BufferSource, ALGORITHM, false, [
    'sign',
    'verify',
  ]);
}

/** base64url, so a MAC survives a URL, a header and a JSON string unchanged. */
function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function macOf(envelope: UnsignedEnvelope, key: LinkKey): Promise<string> {
  const encoded = new TextEncoder().encode(canonicalEncoding(envelope));
  const signature = await crypto.subtle.sign(ALGORITHM, key, encoded as BufferSource);
  return toBase64Url(new Uint8Array(signature));
}

/** Attach a MAC. The returned envelope is what goes on the wire. */
export async function signEnvelope(
  envelope: UnsignedEnvelope,
  key: LinkKey,
): Promise<LinkEnvelope> {
  if (envelope.v !== LINK_VERSION) {
    throw new TypeError('Refusing to sign an envelope of version ' + String(envelope.v) + '.');
  }
  if (envelope.from === envelope.to) {
    throw new TypeError('Refusing to sign an envelope addressed to its own sender.');
  }
  return { ...envelope, mac: await macOf(envelope, key) };
}

/**
 * Compare two MACs without leaking where they differ.
 *
 * `===` on strings returns at the first difference, and across many attempts
 * that timing is measurable. The same reasoning and the same shape as
 * `secretsMatch` in `src/relay/command.ts`.
 */
export function macsMatch(given: string, expected: string): boolean {
  if (expected.length === 0) return false;
  if (given.length !== expected.length) return false;

  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= given.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

/** True when the envelope's MAC is the one this key produces for its content. */
export async function macIsValid(envelope: LinkEnvelope, key: LinkKey): Promise<boolean> {
  const { mac, ...unsigned } = envelope;
  let expected: string;
  try {
    expected = await macOf(unsigned, key);
  } catch {
    // An unsignable body (a NaN that survived parsing, say) cannot have a valid
    // MAC. Treated as a failed check rather than thrown, so one malformed
    // envelope cannot take down the receiving loop.
    return false;
  }
  return macsMatch(mac, expected);
}
