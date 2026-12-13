/**
 * The passcode that locks Victor, and the only form it is ever stored in.
 *
 * WHAT THIS PROTECTS, AND WHAT IT DOES NOT. Victor is a single-user desktop
 * application with no server, no accounts and no network login. There is
 * nothing here to brute-force remotely and nothing to steal a cookie from, so
 * this is not a login in the web sense and does not pretend to be one. It is a
 * lock on the front of the application, for the ordinary case of a machine
 * other people can sit down at.
 *
 * It gates the interface. It does not encrypt the database. Someone with your
 * Windows account and a text editor can read Victor's data on disk whatever
 * this says, and can delete this record to clear the lock. That is a real
 * limit, it is stated in the interface and not only here, and the fix for it
 * is encryption rather than a stronger hash - which is why the stored record
 * carries its own algorithm and parameters, so a key can be derived from the
 * same material later without guessing at what produced the hash.
 *
 * WHY PBKDF2 AND NOT ARGON2ID. Argon2id is the better algorithm and the brief
 * asks for it first. Reaching it from here means either a Rust crate, which
 * cannot be compiled or tested in this environment, or a WebAssembly
 * dependency, against a brief that also asks for no unnecessary dependencies.
 * PBKDF2-SHA256 at 600,000 iterations is OWASP's own recommendation for this
 * algorithm, is in WebCrypto already, and is verifiable here. The record names
 * what hashed it, so moving to Argon2id later is a re-hash on next unlock
 * rather than a migration.
 *
 * THE PASSWORD IS NEVER STORED, LOGGED OR RETURNED. Nothing in this module
 * writes the password anywhere, puts it in an error, or hands it back. The
 * only thing that leaves is a boolean and, on failure, how long to wait.
 */

import type { KeyValueStore } from '../storage/KeyValueStore.js';
import type { Logger } from '../core/Logger.js';
import { VictorError } from '../core/VictorError.js';

/**
 * Deliberately not in `ARCHIVABLE`, so a passcode never travels in a backup.
 *
 * A hash is not a password, but a backup is a file that leaves the machine -
 * onto a USB stick, by the project's own design - and a credential artefact
 * has no business on one. Exclusion is by construction: `archive.ts` carries
 * an allow-list, so a namespace absent from it cannot be exported.
 */
const NAMESPACE = 'security';
const KEY = 'passcode';

/** OWASP's recommended minimum for PBKDF2-SHA256. */
export const ITERATIONS = 600_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;

/** Short enough to be typed, long enough to be worth hashing. */
export const MIN_LENGTH = 6;
export const MAX_LENGTH = 256;

/**
 * Wrong attempts before Victor starts waiting, and how long it waits.
 *
 * Escalating rather than fixed, and capped: a lockout that grows without
 * limit locks out the owner, who is overwhelmingly the person getting it
 * wrong. Persisted with the record, so closing and reopening Victor does not
 * clear the penalty - which would make the delay decorative.
 */
export const FREE_ATTEMPTS = 3;
const BACKOFF_MS = [5_000, 15_000, 60_000, 300_000];

interface StoredPasscode {
  /** What produced the hash. Read before verifying, never assumed. */
  algorithm: 'PBKDF2-SHA256';
  iterations: number;
  /** Base64. Unique per passcode, so two identical ones hash differently. */
  salt: string;
  /** Base64 of the derived bits. Never the password. */
  hash: string;
  createdAt: number;
  updatedAt: number;
  /** Consecutive failures since the last success. */
  failures: number;
  /** Epoch ms before which no attempt is accepted. */
  lockedUntil: number;
}

export type UnlockResult =
  | { ok: true }
  | { ok: false; reason: 'not-set' }
  | { ok: false; reason: 'wrong'; retryAfterMs: number }
  | { ok: false; reason: 'too-many'; retryAfterMs: number };

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/**
 * Compare without leaking where two values first differ.
 *
 * A `===` on the encoded hash returns as soon as it finds a difference, and
 * the time that takes is a measurement of how much of the hash was right.
 * Against a local attacker this is close to theoretical - but it costs one
 * loop, and the alternative has to be argued for.
 */
function equalInConstantTime(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index]! ^ b[index]!;
  return difference === 0;
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    key,
    HASH_BITS,
  );
  return new Uint8Array(bits);
}

export interface PasscodeOptions {
  store: KeyValueStore;
  logger: Logger;
  /** Injectable for tests. */
  now?: () => number;
  /** How long an unlock lasts before Victor locks itself again. */
  sessionMs?: number;
}

/** Four hours: long enough for an evening's use, short enough to matter. */
export const DEFAULT_SESSION_MS = 4 * 60 * 60 * 1000;

export class Passcode {
  readonly #store: KeyValueStore;
  readonly #logger: Logger;
  readonly #now: () => number;
  readonly #sessionMs: number;

  /**
   * When the current unlock expires, or null while locked.
   *
   * In memory, never stored. A persisted "unlocked" flag would survive a
   * restart and the lock would stop being one.
   */
  #unlockedUntil: number | null = null;

  constructor(options: PasscodeOptions) {
    this.#store = options.store;
    this.#logger = options.logger;
    this.#now = options.now ?? Date.now;
    this.#sessionMs = options.sessionMs ?? DEFAULT_SESSION_MS;
  }

  async isSet(): Promise<boolean> {
    return (await this.#read()) !== undefined;
  }

  /** True while an unlock is still within its session. */
  get unlocked(): boolean {
    return this.#unlockedUntil !== null && this.#now() < this.#unlockedUntil;
  }

  /** Lock immediately, without touching the stored passcode. */
  lock(): void {
    this.#unlockedUntil = null;
  }

  /**
   * Set a passcode where there is none.
   *
   * Refuses to replace one: changing it requires knowing it, which is
   * `change`. Without that split, anything that could call `set` could
   * silently take the lock over.
   */
  async set(password: string): Promise<void> {
    if (await this.isSet()) {
      throw new VictorError(
        'VALIDATION_FAILED',
        'A passcode is already set. Change it with the current one.',
        { technical: 'set() called while a passcode exists.' },
      );
    }
    await this.#write(password, { createdAt: this.#now() });
    this.#unlockedUntil = this.#now() + this.#sessionMs;
    this.#logger.info('Passcode set.');
  }

  async change(current: string, next: string): Promise<void> {
    const check = await this.unlock(current);
    if (!check.ok) {
      throw new VictorError('PERMISSION_DENIED', 'That is not the current passcode.', {
        technical: `change() refused: ${check.reason}`,
      });
    }
    const existing = await this.#read();
    await this.#write(next, { createdAt: existing?.createdAt ?? this.#now() });
    this.#logger.info('Passcode changed.');
  }

  /** Remove the lock. Requires the current passcode, for the same reason. */
  async remove(current: string): Promise<void> {
    const check = await this.unlock(current);
    if (!check.ok) {
      throw new VictorError('PERMISSION_DENIED', 'That is not the current passcode.', {
        technical: `remove() refused: ${check.reason}`,
      });
    }
    await this.#store.delete(NAMESPACE, KEY);
    this.#unlockedUntil = null;
    this.#logger.info('Passcode removed.');
  }

  /**
   * Try a passcode.
   *
   * Every failure is counted and every count is written back before the answer
   * is returned, so a caller cannot get a free attempt by closing Victor
   * mid-guess.
   */
  async unlock(password: string): Promise<UnlockResult> {
    const stored = await this.#read();
    if (!stored) return { ok: false, reason: 'not-set' };

    const now = this.#now();
    if (stored.lockedUntil > now) {
      return { ok: false, reason: 'too-many', retryAfterMs: stored.lockedUntil - now };
    }

    const candidate = await derive(password, fromBase64(stored.salt), stored.iterations);
    const matches = equalInConstantTime(candidate, fromBase64(stored.hash));

    if (!matches) {
      const failures = stored.failures + 1;
      const over = failures - FREE_ATTEMPTS;
      const wait = over > 0 ? BACKOFF_MS[Math.min(over - 1, BACKOFF_MS.length - 1)]! : 0;
      await this.#store.set(NAMESPACE, KEY, {
        ...stored,
        failures,
        lockedUntil: wait > 0 ? now + wait : 0,
      } satisfies StoredPasscode);

      // The attempt is never logged, only that there was one.
      this.#logger.warn('Passcode attempt failed.', { failures });
      return wait > 0
        ? { ok: false, reason: 'too-many', retryAfterMs: wait }
        : { ok: false, reason: 'wrong', retryAfterMs: 0 };
    }

    if (stored.failures !== 0 || stored.lockedUntil !== 0) {
      await this.#store.set(NAMESPACE, KEY, {
        ...stored,
        failures: 0,
        lockedUntil: 0,
      } satisfies StoredPasscode);
    }

    this.#unlockedUntil = now + this.#sessionMs;
    return { ok: true };
  }

  async #read(): Promise<StoredPasscode | undefined> {
    try {
      return await this.#store.get<StoredPasscode>(NAMESPACE, KEY);
    } catch (error) {
      this.#logger.error('Could not read the passcode record.', error);
      return undefined;
    }
  }

  async #write(password: string, meta: { createdAt: number }): Promise<void> {
    if (password.length < MIN_LENGTH) {
      throw new VictorError(
        'VALIDATION_FAILED',
        `A passcode needs at least ${MIN_LENGTH} characters.`,
        { technical: 'Passcode below the minimum length.' },
      );
    }
    if (password.length > MAX_LENGTH) {
      throw new VictorError('VALIDATION_FAILED', 'That passcode is too long.', {
        technical: 'Passcode above the maximum length.',
      });
    }

    const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const hash = await derive(password, salt, ITERATIONS);

    await this.#store.set(NAMESPACE, KEY, {
      algorithm: 'PBKDF2-SHA256',
      iterations: ITERATIONS,
      salt: toBase64(salt),
      hash: toBase64(hash),
      createdAt: meta.createdAt,
      updatedAt: this.#now(),
      failures: 0,
      lockedUntil: 0,
    } satisfies StoredPasscode);
  }
}
