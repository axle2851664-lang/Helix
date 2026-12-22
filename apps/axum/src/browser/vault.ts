/**
 * The encrypted profile, and the passphrase that is the only thing protecting it.
 *
 * ## What this does and does not promise
 *
 * The profile's ciphertext sits in ordinary storage — browser storage here, a
 * file on a drive in the desktop build. Anyone with the computer has the
 * ciphertext. **The passphrase is the whole of the protection**, which is why
 * it derives the key rather than gating a window, and why the derivation is
 * deliberately slow.
 *
 * The brief's warning applies directly: do not promise that a drive is secure
 * merely because the files are on it. Nothing here makes storage safe. It makes
 * the contents unreadable without the passphrase, which is a different and much
 * narrower claim.
 *
 * ## A salt is not a key
 *
 * The brief also says not to store encryption keys beside encrypted data
 * without appropriate protection, and the envelope below stores a salt and an
 * IV next to the ciphertext. That is correct and is not a violation: a salt's
 * job is to make a precomputed-table attack useless and to make two profiles
 * with the same passphrase produce different keys. It is not secret and is
 * useless on its own. The same goes for the IV.
 *
 * **The key itself is never stored anywhere** — not in the envelope, not in
 * storage, not in a variable that outlives the session. It is derived on unlock
 * and held only as a non-extractable `CryptoKey`.
 *
 * ## Why PBKDF2 and not Argon2id
 *
 * Argon2id is the better choice and OWASP prefers it. It is not in WebCrypto,
 * so using it means shipping a WASM build, and the brief is explicit about not
 * introducing unnecessary dependencies. PBKDF2-HMAC-SHA-256 is native, and
 * OWASP's current figure for it is 600,000 iterations, which is what
 * `DEFAULT_ITERATIONS` is set to.
 *
 * This is a real trade and worth naming rather than burying: PBKDF2 is weaker
 * against GPU attack than Argon2id at equivalent cost. If the profile ever
 * warrants it, the envelope carries its own parameters and a second algorithm
 * can be added without locking anyone out of an existing profile.
 */

/** OWASP's current recommendation for PBKDF2-HMAC-SHA-256. */
export const DEFAULT_ITERATIONS = 600_000;

/**
 * The fewest iterations this code will accept from a stored envelope.
 *
 * The envelope carries its own iteration count so the default can be raised
 * later without locking anyone out of a profile written under the old one. That
 * forward-compatibility is also an attack surface: someone who can edit the
 * envelope could set the count to 1 and make the derivation instant, turning a
 * slow offline guessing attack into a fast one.
 *
 * So a count below this floor is refused outright. The floor is deliberately
 * well under the default — it exists to stop a downgrade, not to re-litigate
 * what the default should be.
 */
export const MINIMUM_ITERATIONS = 100_000;

export const SALT_BYTES = 16;
export const IV_BYTES = 12;

/** The current envelope format. */
export const ENVELOPE_VERSION = 1;

/**
 * The stored form. Every field here is non-secret.
 *
 * Base64 rather than raw bytes because this is written as JSON, and a JSON file
 * a person can open and inspect is worth more than a few saved bytes — someone
 * should be able to see for themselves that their profile is in fact encrypted.
 */
export interface ProfileEnvelope {
  readonly version: number;
  readonly kdf: 'PBKDF2-SHA256';
  readonly iterations: number;
  /** Base64. Not secret: see the note on salts above. */
  readonly salt: string;
  /** Base64. Not secret, and never reused across writes. */
  readonly iv: string;
  /** Base64 AES-GCM ciphertext, with its authentication tag. */
  readonly ciphertext: string;
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Derive the profile key.
 *
 * `extractable` is false, so the key cannot be read back out of the browser
 * even by this code. There is no legitimate reason to export it and several
 * illegitimate ones.
 */
export async function deriveKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  if (iterations < MINIMUM_ITERATIONS) {
    throw new Error(
      `Refusing to derive a key with ${iterations} iterations; the minimum is ${MINIMUM_ITERATIONS}.`,
    );
  }
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** A fresh salt for a profile that does not exist yet. */
export function newSalt(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(SALT_BYTES));
}

/**
 * Seal a profile.
 *
 * A fresh IV every time, without exception. Reusing an IV with the same key in
 * AES-GCM is not a weakness in the usual sense — it breaks the cipher outright,
 * leaking the XOR of the two plaintexts and, worse, the authentication subkey.
 * So the IV is generated here rather than accepted as an argument: there is no
 * caller who should be choosing it.
 */
export async function seal(
  plaintext: string,
  key: CryptoKey,
  salt: Uint8Array,
  iterations: number,
): Promise<ProfileEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    new TextEncoder().encode(plaintext),
  );
  return {
    version: ENVELOPE_VERSION,
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(sealed)),
  };
}

/**
 * Open a profile, or return null.
 *
 * **Null for every reason.** A wrong passphrase, a corrupted file, a truncated
 * ciphertext and a tampered authentication tag all return null, and this
 * function does not say which. That is not laziness: distinguishing them would
 * turn the profile into an oracle, and the startup sequence already tells the
 * user plainly that a wrong passphrase and a damaged profile are
 * indistinguishable from where it stands.
 *
 * It throws only for a refused envelope — an unsupported version or an
 * iteration count below the floor — because those are not failed attempts at
 * opening the profile, they are reasons not to try.
 */
export async function open(
  envelope: ProfileEnvelope,
  passphrase: string,
): Promise<string | null> {
  if (envelope.version > ENVELOPE_VERSION) {
    throw new Error(
      `This profile was written in format ${envelope.version}, and this version understands ${ENVELOPE_VERSION}.`,
    );
  }
  if (envelope.kdf !== 'PBKDF2-SHA256') {
    throw new Error(`Unknown key derivation: ${String(envelope.kdf)}.`);
  }

  // Throws rather than returning null: a downgraded iteration count is a reason
  // not to attempt the unlock at all, not a failed unlock.
  const key = await deriveKey(passphrase, fromBase64(envelope.salt), envelope.iterations);

  try {
    const opened = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(envelope.iv) as BufferSource },
      key,
      fromBase64(envelope.ciphertext) as BufferSource,
    );
    return new TextDecoder().decode(opened);
  } catch {
    return null;
  }
}

/**
 * A record sealed under a key that has already been derived.
 *
 * The profile envelope carries the derivation parameters because it is the
 * thing the passphrase opens. Everything *else* on the drive is sealed with the
 * key that profile unlock produced, and repeating the salt and iteration count
 * on every conversation would be noise at best — and at worst an invitation to
 * derive a second key from different parameters and wonder later why one file
 * will not open.
 *
 * So there is one set of KDF parameters per profile, and records carry only
 * what is unique to them: a fresh IV and the ciphertext.
 */
export interface RecordEnvelope {
  readonly version: number;
  readonly iv: string;
  readonly ciphertext: string;
}

/** Seal a record. Fresh IV, same rule and same reason as `seal`. */
export async function sealRecord(plaintext: string, key: CryptoKey): Promise<RecordEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    new TextEncoder().encode(plaintext),
  );
  return {
    version: ENVELOPE_VERSION,
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(sealed)),
  };
}

/** Open a record, or null. Null for every reason, as with the profile. */
export async function openRecord(
  envelope: RecordEnvelope,
  key: CryptoKey,
): Promise<string | null> {
  if (envelope.version > ENVELOPE_VERSION) return null;
  try {
    const opened = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(envelope.iv) as BufferSource },
      key,
      fromBase64(envelope.ciphertext) as BufferSource,
    );
    return new TextDecoder().decode(opened);
  } catch {
    return null;
  }
}

/** Shape-check a parsed record envelope without trusting it. */
export function asRecordEnvelope(value: unknown): RecordEnvelope | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record['iv'] !== 'string' || typeof record['ciphertext'] !== 'string') return null;
  if (typeof record['version'] !== 'number') return null;
  return record as unknown as RecordEnvelope;
}
