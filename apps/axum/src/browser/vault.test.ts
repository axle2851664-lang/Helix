import { describe, expect, it } from 'vitest';

import {
  DEFAULT_ITERATIONS,
  ENVELOPE_VERSION,
  IV_BYTES,
  MINIMUM_ITERATIONS,
  SALT_BYTES,
  deriveKey,
  fromBase64,
  newSalt,
  open,
  seal,
} from '../browser/vault.js';

/**
 * A low iteration count, used only so the suite runs in reasonable time.
 *
 * Still above `MINIMUM_ITERATIONS`, because a test that passed under a count
 * the code refuses would be testing a code path the product never takes.
 */
const TEST_ITERATIONS = MINIMUM_ITERATIONS;

async function sealedWith(passphrase: string, plaintext: string) {
  const salt = newSalt();
  const key = await deriveKey(passphrase, salt, TEST_ITERATIONS);
  return seal(plaintext, key, salt, TEST_ITERATIONS);
}

describe('a profile opens with its passphrase and with nothing else', () => {
  it('round-trips', async () => {
    const envelope = await sealedWith('correct horse battery staple', '{"theme":"dark"}');
    expect(await open(envelope, 'correct horse battery staple')).toBe('{"theme":"dark"}');
  });

  it('returns null for a wrong passphrase', async () => {
    const envelope = await sealedWith('correct horse', 'secret');
    expect(await open(envelope, 'correct hors')).toBeNull();
    expect(await open(envelope, 'Correct horse')).toBeNull();
    expect(await open(envelope, '')).toBeNull();
  });

  /**
   * Null for every reason, and it does not say which. Distinguishing a wrong
   * passphrase from a damaged profile would turn the profile into an oracle.
   */
  it('returns null for tampering, truncation and corruption alike', async () => {
    const envelope = await sealedWith('correct horse', 'secret');

    const flipped = fromBase64(envelope.ciphertext);
    flipped[0] = (flipped[0] ?? 0) ^ 0xff;
    const { toBase64 } = await import('../browser/vault.js');
    expect(await open({ ...envelope, ciphertext: toBase64(flipped) }, 'correct horse')).toBeNull();

    const truncated = fromBase64(envelope.ciphertext).slice(0, -4);
    expect(await open({ ...envelope, ciphertext: toBase64(truncated) }, 'correct horse')).toBeNull();

    const wrongIv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    expect(await open({ ...envelope, iv: toBase64(wrongIv) }, 'correct horse')).toBeNull();
  });

  /**
   * AES-GCM authenticates, so a flipped bit in the ciphertext is detected
   * rather than producing garbage plaintext. This is the property that makes
   * "null" trustworthy: a profile either opens correctly or does not open.
   */
  it('never returns partially decrypted content', async () => {
    const envelope = await sealedWith('correct horse', '{"preferences":{"theme":"dark"}}');
    const { toBase64 } = await import('../browser/vault.js');
    for (let i = 0; i < 8; i += 1) {
      const bytes = fromBase64(envelope.ciphertext);
      const at = i % bytes.length;
      bytes[at] = (bytes[at] ?? 0) ^ 0x01;
      const result = await open({ ...envelope, ciphertext: toBase64(bytes) }, 'correct horse');
      expect(result).toBeNull();
    }
  });
});

describe('the salt and the IV', () => {
  /**
   * Two profiles with the same passphrase must not share a key, which is the
   * salt's whole job.
   */
  it('gives two profiles with one passphrase different ciphertexts', async () => {
    const a = await sealedWith('same passphrase', 'identical plaintext');
    const b = await sealedWith('same passphrase', 'identical plaintext');
    expect(a.salt).not.toBe(b.salt);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  /**
   * Reusing an IV with one key in AES-GCM does not weaken the cipher, it breaks
   * it — leaking the XOR of the two plaintexts and the authentication subkey.
   * So `seal` generates the IV itself and takes no IV argument; there is no
   * caller who should be choosing one.
   */
  it('uses a fresh IV on every seal, even with the same key', async () => {
    const salt = newSalt();
    const key = await deriveKey('one passphrase', salt, TEST_ITERATIONS);
    const ivs = new Set<string>();
    for (let i = 0; i < 12; i += 1) {
      ivs.add((await seal('same plaintext', key, salt, TEST_ITERATIONS)).iv);
    }
    expect(ivs.size).toBe(12);
  });

  it('produces a salt and IV of the expected length', async () => {
    const envelope = await sealedWith('p', 'x');
    expect(fromBase64(envelope.salt)).toHaveLength(SALT_BYTES);
    expect(fromBase64(envelope.iv)).toHaveLength(IV_BYTES);
  });
});

describe('the key is never stored and never extractable', () => {
  it('puts no key material in the envelope', async () => {
    const envelope = await sealedWith('a very distinctive passphrase', 'secret');
    const serialised = JSON.stringify(envelope);
    expect(serialised).not.toContain('a very distinctive passphrase');
    // The envelope's fields are exactly the non-secret ones, and no others.
    expect(Object.keys(envelope).sort()).toEqual([
      'ciphertext',
      'iterations',
      'iv',
      'kdf',
      'salt',
      'version',
    ]);
  });

  it('derives a key that cannot be exported', async () => {
    const key = await deriveKey('p', newSalt(), TEST_ITERATIONS);
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
  });
});

describe('an envelope it refuses rather than tries', () => {
  /**
   * The envelope carries its own iteration count so the default can be raised
   * without locking anyone out of an older profile. That is also an attack
   * surface: someone who can edit the file could set the count to 1 and turn a
   * slow offline guessing attack into a fast one.
   */
  it('refuses a downgraded iteration count', async () => {
    const envelope = await sealedWith('correct horse', 'secret');
    for (const iterations of [1, 1000, MINIMUM_ITERATIONS - 1]) {
      await expect(open({ ...envelope, iterations }, 'correct horse')).rejects.toThrow(
        /minimum is/,
      );
    }
  });

  it('refuses to derive below the floor at all', async () => {
    await expect(deriveKey('p', newSalt(), 1)).rejects.toThrow(/minimum is/);
  });

  /** Throwing, not null: these are reasons not to attempt the unlock. */
  it('refuses a newer envelope format and an unknown derivation', async () => {
    const envelope = await sealedWith('p', 'x');
    await expect(open({ ...envelope, version: ENVELOPE_VERSION + 1 }, 'p')).rejects.toThrow(
      /format/,
    );
    await expect(
      open({ ...envelope, kdf: 'scrypt' as 'PBKDF2-SHA256' }, 'p'),
    ).rejects.toThrow(/Unknown key derivation/);
  });

  it('still opens an older envelope written under a lower count', async () => {
    // The forward-compatibility the floor exists to protect: a profile written
    // under an older default must keep opening after the default is raised.
    const envelope = await sealedWith('correct horse', 'secret');
    expect(envelope.iterations).toBe(TEST_ITERATIONS);
    expect(await open(envelope, 'correct horse')).toBe('secret');
  });
});

describe('the default is the current published recommendation', () => {
  it('derives at 600,000 iterations by default', () => {
    // OWASP's current figure for PBKDF2-HMAC-SHA-256. Argon2id would be better
    // but is not in WebCrypto, and shipping a WASM build for it is a dependency
    // the brief rules out.
    expect(DEFAULT_ITERATIONS).toBe(600_000);
    expect(DEFAULT_ITERATIONS).toBeGreaterThan(MINIMUM_ITERATIONS);
  });

  /**
   * Not a benchmark — a floor. A derivation that returns instantly is a
   * derivation that is not doing its job, and on a slow machine the real figure
   * will be much higher than this.
   */
  it('takes measurable time at the real default', async () => {
    const started = performance.now();
    await deriveKey('correct horse', newSalt(), DEFAULT_ITERATIONS);
    expect(performance.now() - started).toBeGreaterThan(50);
  });
});
