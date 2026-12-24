import type { KeyValueStore } from '@hx/storage';

import type { Logger } from '@hx/core';

/**
 * The key Helix shares with the portable assistant, and where it lives.
 *
 * ## Not in the settings schema
 *
 * That file says, in capitals, that secrets are never added to it. `relaySecret`
 * is there with a reasoned exception, and a second exception is how a rule
 * stops being one — so this goes in its own namespace in the same store
 * instead. The practical trust boundary is identical: a file on this disk,
 * readable by this user's account. What differs is that nothing here appears
 * in the settings screen, the settings export, or anything that iterates the
 * schema expecting to find preferences.
 *
 * ## Where it should eventually live
 *
 * `docs/SECURITY.md` says keys belong in environment variables or OS
 * credential storage, and that remains right. Reaching the keychain means a
 * command in the Rust shell, which cannot be compiled or tested in every
 * environment this repository is worked on — so the interface is here and the
 * better home is a change of implementation rather than a change of design.
 *
 * Worth stating plainly rather than leaving as an aspiration: **this is a
 * file on disk, not a keychain entry.** Someone who can read this user's
 * files can read this key, and the honest consequence is that a machine
 * already compromised is a machine whose link is compromised too.
 */

const NAMESPACE = 'link-identity';
const KEY_FIELD = 'shared-key';

export interface LinkKeysOptions {
  readonly store: KeyValueStore;
  readonly logger: Logger;
}

export class LinkKeys {
  readonly #store: KeyValueStore;
  readonly #logger: Logger;

  constructor(options: LinkKeysOptions) {
    this.#store = options.store;
    this.#logger = options.logger.child('link');
  }

  /**
   * The key, or null when this side has never been paired.
   *
   * Stored as an array of numbers because that is what survives JSON: a
   * `Uint8Array` serialises to an object with numeric keys and reads back
   * empty, which looks like never having been paired rather than like a bug.
   */
  async get(): Promise<Uint8Array | null> {
    const stored = await this.#store.get<number[]>(NAMESPACE, KEY_FIELD);
    if (!Array.isArray(stored) || stored.length === 0) return null;
    if (!stored.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
      // Something wrote a shape this did not. Refusing beats handing a
      // half-read key to a signature check that will fail opaquely.
      this.#logger.warn('The stored link key is not bytes; treating this side as unpaired.');
      return null;
    }
    return new Uint8Array(stored);
  }

  async set(key: Uint8Array): Promise<void> {
    await this.#store.set<number[]>(NAMESPACE, KEY_FIELD, [...key]);
    // The key itself is never logged, here or anywhere.
    this.#logger.info('Paired with the portable assistant.');
  }

  async forget(): Promise<void> {
    await this.#store.delete(NAMESPACE, KEY_FIELD);
    this.#logger.info('Forgot the pairing with the portable assistant.');
  }

  async paired(): Promise<boolean> {
    return (await this.get()) !== null;
  }
}
