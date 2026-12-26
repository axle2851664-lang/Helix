import { BrowserPlatform } from '@hx/platform';
import type { DriveCatalogue } from '@hx/modelfit';
import { DEFAULT_ORIGIN, probe } from '@hx/ollama';

import type { DriveConfig, EngineOutcome, Profile, StartupEffects } from '../startup.js';
import { SUPPORTED_CONFIG_VERSION } from '../startup.js';
import { BROWSER_ROOT, browserStorage, supported } from './storage.js';
import type { Storage } from './storage.js';
import { Journal } from './journal.js';
import { Notes } from './notes.js';
import { DEFAULT_ITERATIONS, deriveKey, newSalt, open, seal } from './vault.js';
import type { ProfileEnvelope } from './vault.js';

/**
 * The six effects the startup sequence declares, implemented for a browser.
 *
 * The sequence itself never changes: the same six questions get the same six
 * answers whether they come from a drive, a browser or a desktop shell. That is
 * what the injected-effects shape was for, and this is the first time it has
 * been cashed in.
 *
 * ## The one that is genuinely different
 *
 * `startInterface` is trivially true here — the interface is the page that is
 * already running. On the desktop build it has real work to do. Returning a
 * constant looks like a stub and is not one: there is nothing to start.
 *
 * ## What a browser build cannot do
 *
 * It cannot run a local model from a file. The catalogue on a drive is a list
 * of weights a bundled runtime loads; a page cannot load a 5 GB GGUF and would
 * not want to. So `readHardware` reports the machine honestly and the engine
 * decision comes out as "nothing local" on most machines — which the sequence
 * already treats as a working start rather than a failure.
 *
 * Where a local runtime *is* already on the machine, that is the opening: the
 * other assistant speaks to one over HTTP on this same computer, and AXUM can
 * reuse it rather than shipping a second copy.
 */

const CONFIG_PATH = 'config/drive.json';
const PROFILE_PATH = 'profile/profile.json';

/** The catalogue a browser build starts with: no bundled weights, no builds. */
export const EMPTY_CATALOGUE: DriveCatalogue = { models: [], builds: [] };

export interface BrowserEffectsOptions {
  readonly storage?: Storage;
  readonly appVersion: string;
  /**
   * What this build can run locally, if anything.
   *
   * Defaults to empty, which is the truthful default for a page: it carries no
   * weights. A caller that has found a local runtime on the machine passes what
   * that runtime actually has.
   */
  readonly catalogue?: DriveCatalogue;
}

/**
 * The effects, plus a way to reach the conversation store.
 *
 * The journal needs the profile key, and the key must not go into a React
 * state tree to get there — a secret in component state is a secret in every
 * dev-tools inspector and every error report that serialises props.
 *
 * So the key stays in this closure, where the derivation already put it, and
 * callers receive a `Journal` that holds it rather than the key itself. The
 * interface can keep conversations without ever being able to name the key
 * that protects them.
 */
export interface BrowserHost {
  readonly effects: StartupEffects;
  /** Null until the profile has been unlocked. */
  journal(): Journal | null;
  /** Null until the profile has been unlocked. */
  notes(): Notes | null;
  /**
   * Write a changed profile back.
   *
   * Takes the profile and not the key, for the same reason `journal()` hands
   * out a store rather than a key: the interface has to be able to save a
   * pairing without ever being able to name the secret that protects it.
   *
   * Takes only what changed and applies changes in turn. When callers passed
   * whole profiles, pasting a pairing code and saving an address in quick
   * succession lost the key: the second write had been built before the first.
   *
   * Resolves to the profile as saved, or null before unlock.
   */
  updateProfile(change: Partial<Profile>): Promise<Profile | null>;
}

export function createBrowserHost(options: BrowserEffectsOptions): BrowserHost {
  const storage = options.storage ?? browserStorage();
  let journal: Journal | null = null;
  let notes: Notes | null = null;
  let profileKey: CryptoKey | null = null;

  let writing: Promise<unknown> = Promise.resolve();

  let current: Profile | null = null;
  const base = browserEffects({ ...options, storage }, (key) => {
    journal = new Journal(storage, key);
    notes = new Notes(storage, key);
    profileKey = key;
  });
  const effects: StartupEffects = {
    ...base,
    loadProfile: async (root, key) => (current = await base.loadProfile(root, key)),
  };

  return {
    effects,
    journal: () => journal,
    notes: () => notes,
    updateProfile: (change) => {
      const next = writing.then(async () => {
        if (profileKey === null || current === null) return null;
        const profile = { ...current, ...change };
        await base.saveProfile(BROWSER_ROOT, profileKey, profile);
        current = profile;
        return profile;
      });
      writing = next.catch(() => {});
      return next;
    },
  };
}

export function browserEffects(
  options: BrowserEffectsOptions,
  onUnlocked?: (key: CryptoKey) => void,
): StartupEffects {
  /**
   * An injected storage *is* the storage.
   *
   * The first version gated `resolveRoot` on the browser's own support for the
   * origin private file system even when a storage had been handed in, so a
   * caller that supplied one got `root-not-found` anyway. Wrong on its face:
   * whether this engine implements OPFS has nothing to do with whether storage
   * was provided. The desktop shell will hand in its own, and so does the test
   * suite.
   */
  const provided = options.storage !== undefined;
  const storage = options.storage ?? browserStorage();
  const platform = new BrowserPlatform({ appName: 'AXUM' });

  /**
   * The parameters the current key was derived from.
   *
   * `deriveKey` and `loadProfile` are separate stages — the derivation is the
   * slow part and the interface wants to say so while it runs — but AES-GCM
   * decryption needs the IV, and a first unlock needs the salt the derivation
   * invented. Rather than derive twice (1.2 million iterations to open one
   * file), the first stage records what it used and the second reads it.
   *
   * Held in the closure, not exported, and overwritten on every derivation, so
   * it cannot outlive the unlock it belongs to. It holds no key material: a
   * salt and a count, both already stored in the clear beside the ciphertext.
   */
  let derivedFrom: { salt: Uint8Array; iterations: number } | null = null;

  return {
    async resolveRoot() {
      // With no storage provided, this falls back to the browser's own, and a
      // browser that cannot host it has no root — which the sequence reports as
      // `root-not-found`. Accurate, if differently caused than a missing drive.
      return provided || supported() ? BROWSER_ROOT : null;
    },

    async readConfig(): Promise<DriveConfig | null> {
      const raw = await storage.read(CONFIG_PATH);
      // Existence only. The contents are not read and could not be used here.
      const profileExists = (await storage.read(PROFILE_PATH)) !== null;

      if (raw === null) {
        // First run. The config is non-secret by design, so writing a default
        // here costs nothing and means the unlock screen can name a version.
        const fresh: DriveConfig = {
          formatVersion: SUPPORTED_CONFIG_VERSION,
          appVersion: options.appVersion,
          driveLabel: null,
          catalogue: options.catalogue ?? EMPTY_CATALOGUE,
          profileExists,
        };
        // `profileExists` is derived, not stored: writing it would let the file
        // and the facts drift apart.
        const { profileExists: _derived, ...stored } = fresh;
        await storage.write(CONFIG_PATH, JSON.stringify(stored, null, 2));
        return fresh;
      }

      try {
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null) return null;
        const record = parsed as Record<string, unknown>;
        const formatVersion = record['formatVersion'];
        const appVersion = record['appVersion'];
        if (typeof formatVersion !== 'number' || typeof appVersion !== 'string') return null;

        return {
          formatVersion,
          appVersion,
          driveLabel: typeof record['driveLabel'] === 'string' ? record['driveLabel'] : null,
          catalogue: options.catalogue ?? EMPTY_CATALOGUE,
          profileExists,
        };
      } catch {
        return null;
      }
    },

    /**
     * Derivation needs the stored salt, and the stored salt lives with the
     * profile — so this reads the envelope to get it, and `loadProfile` reads
     * it again to decrypt.
     *
     * Reading twice rather than threading the envelope through: the sequence's
     * two stages are separate because the derivation is the slow part and the
     * interface wants to say so while it runs. Collapsing them to save one
     * small read would cost that.
     */
    async deriveKey(passphrase) {
      const raw = await storage.read(PROFILE_PATH);
      const envelope = raw === null ? null : parseEnvelope(raw);

      // No profile yet, or an unreadable one: derive against a fresh salt, so
      // this unlock becomes the passphrase. `loadProfile` writes the profile.
      const salt = envelope === null ? newSalt() : base64(envelope.salt);
      const iterations = envelope === null ? DEFAULT_ITERATIONS : envelope.iterations;

      derivedFrom = { salt, iterations };
      return deriveKey(passphrase, salt, iterations);
    },

    /**
     * Open the profile, or create it on a first unlock.
     *
     * A first unlock *setting* the passphrase rather than failing is the right
     * behaviour for a fresh install and the wrong one for a stolen drive — but
     * there is nothing to steal on a fresh install, so the risk is only that
     * someone else sets up a profile on a computer the user walked away from.
     * The interface says which of the two is about to happen, so nobody types a
     * passphrase into a box that means something other than they think.
     */
    async loadProfile(_root, key): Promise<Profile | null> {
      const parameters = derivedFrom;
      if (parameters === null) {
        throw new Error('A profile cannot be loaded before a key has been derived.');
      }

      const raw = await storage.read(PROFILE_PATH);
      const envelope = raw === null ? null : parseEnvelope(raw);

      if (envelope === null) {
        const fresh: Profile = {
          preferences: {},
          linkKey: null,
          tailnetAuthKey: null,
          victorOrigin: null,
        };
        const sealed = await seal(
          JSON.stringify(fresh),
          key,
          parameters.salt,
          parameters.iterations,
        );
        await storage.write(PROFILE_PATH, JSON.stringify(sealed, null, 2));
        onUnlocked?.(key);
        return fresh;
      }

      let plaintext: string;
      try {
        const opened = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: base64(envelope.iv) as BufferSource },
          key,
          base64(envelope.ciphertext) as BufferSource,
        );
        plaintext = new TextDecoder().decode(opened);
      } catch {
        // A wrong passphrase, a damaged file, a tampered tag — one answer for
        // all of them, so the profile is not an oracle.
        return null;
      }
      // Only past the decryption: a key that did not open the profile is not a
      // key the conversations were sealed with either.
      onUnlocked?.(key);

      try {
        const parsed: unknown = JSON.parse(plaintext);
        if (typeof parsed !== 'object' || parsed === null) return null;
        const record = parsed as Record<string, unknown>;
        const preferences = record['preferences'];
        return {
          preferences:
            typeof preferences === 'object' && preferences !== null
              ? (preferences as Readonly<Record<string, unknown>>)
              : {},
          victorOrigin: typeof record['victorOrigin'] === 'string' ? record['victorOrigin'] : null,
          linkKey: Array.isArray(record['linkKey'])
            ? new Uint8Array(record['linkKey'] as number[])
            : null,
          tailnetAuthKey:
            typeof record['tailnetAuthKey'] === 'string' ? record['tailnetAuthKey'] : null,
        };
      } catch {
        // Decryption succeeded, so the passphrase was right and the file is
        // genuinely malformed. Still null: the sequence has one word for a
        // profile that will not open, and inventing a second here would make
        // the interface claim to know more than it does.
        return null;
      }
    },

    /**
     * Write the profile back, sealed with the same parameters it was opened
     * with.
     *
     * Deliberately not fresh ones. The salt and iteration count are inputs to
     * the key, so re-sealing under new ones with the old key produces a file
     * that will never open again — and it would fail silently, at the next
     * launch, long after the write that caused it.
     *
     * `linkKey` becomes an array of numbers because that is what survives
     * `JSON.stringify`; a `Uint8Array` serialises to an object with numeric
     * keys and reads back as an empty key, which is the kind of loss that
     * looks like a pairing that did not take.
     */
    async saveProfile(_root, key, profile) {
      const parameters = derivedFrom ?? { salt: newSalt(), iterations: DEFAULT_ITERATIONS };
      const sealed = await seal(
        JSON.stringify({
          preferences: profile.preferences,
          victorOrigin: profile.victorOrigin,
          linkKey: profile.linkKey === null ? null : [...profile.linkKey],
          tailnetAuthKey: profile.tailnetAuthKey,
        }),
        key,
        parameters.salt,
        parameters.iterations,
      );
      await storage.write(PROFILE_PATH, JSON.stringify(sealed, null, 2));
    },

    async startInterface() {
      // The interface is the page that is already running.
      return true;
    },

    async readHardware() {
      return platform.getHardwareProfile();
    },

    /**
     * What a page can think with, which is never the drive.
     *
     * The first version handed this to the drive planner, and the page then
     * announced "this drive has no build for this machine, so nothing on it
     * will start here" — at the top of a page that was visibly running, and
     * directly above a line reporting two models. Correct code, wrong
     * question: a browser has no drive, so the drive's answer could only ever
     * be a confident falsehood.
     *
     * What a page *can* reach is a runtime already on the machine, so that is
     * what it asks about.
     */
    async planEngine(): Promise<EngineOutcome> {
      const found = await probe({ origin: DEFAULT_ORIGIN });
      if (found.reachability === 'reachable' && found.models.length > 0) {
        const count = found.models.length;
        return {
          local: true,
          description: `Running, with ${count} local model${count === 1 ? '' : 's'} on this machine.`,
          plan: null,
        };
      }
      return {
        local: false,
        // Deliberately not a diagnosis. The conversation panel probes again and
        // says precisely which of the three states it found; saying it twice,
        // from two probes that could disagree, is how a page contradicts
        // itself.
        description: 'Running. No local model is reachable from this page yet.',
        plan: null,
      };
    },
  };
}

function base64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function parseEnvelope(raw: string): ProfileEnvelope | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (typeof record['salt'] !== 'string' || typeof record['iterations'] !== 'number') return null;
    return parsed as ProfileEnvelope;
  } catch {
    return null;
  }
}

export { CONFIG_PATH, PROFILE_PATH, open, seal, parseEnvelope };
