import { describe, expect, it } from 'vitest';

import { AxumStartup } from '../startup.js';
import { CONFIG_PATH, PROFILE_PATH, browserEffects, createBrowserHost } from './effects.js';
import type { Storage } from './storage.js';
import { MINIMUM_ITERATIONS } from './vault.js';

/** Storage in a Map, so the whole unlock runs with real cryptography. */
function memoryStorage(seed: Record<string, string> = {}): Storage & { files: Map<string, string> } {
  const files = new Map(Object.entries(seed));
  return {
    files,
    read: async (path) => files.get(path) ?? null,
    write: async (path, contents) => {
      files.set(path, contents);
    },
    remove: async (path) => {
      files.delete(path);
    },
    persisted: async () => false,
  };
}

function startupWith(storage: Storage) {
  return new AxumStartup(browserEffects({ storage, appVersion: '0.1.0' }));
}

describe('a first unlock creates the profile', () => {
  it('writes a sealed profile and opens it', async () => {
    const storage = memoryStorage();
    const startup = startupWith(storage);

    await startup.open();
    const state = await startup.unlock('correct horse battery staple');

    expect(state.reached).toBe('start-engine');
    expect(state.profile).toEqual({
      preferences: {},
      linkKey: null,
      tailnetAuthKey: null,
      victorOrigin: null,
    });

    const stored = storage.files.get(PROFILE_PATH);
    expect(stored).toBeDefined();
    // Sealed, not stored in the clear. The passphrase appears nowhere in it.
    expect(stored).not.toContain('correct horse');
    expect(JSON.parse(stored as string).kdf).toBe('PBKDF2-SHA256');
  }, 60_000);

  it('writes a config a locked screen can name a version from', async () => {
    const storage = memoryStorage();
    const startup = startupWith(storage);
    await startup.open();

    expect(JSON.parse(storage.files.get(CONFIG_PATH) as string).appVersion).toBe('0.1.0');
    // And still knows nothing about the person.
    expect(startup.describe().knowsUser).toBe(false);
    expect(startup.describe().identity).toBe('AXUM 0.1.0');
  });
});

describe('a second unlock needs the same passphrase', () => {
  it('opens with the right one and refuses the wrong one', async () => {
    const storage = memoryStorage();
    const first = startupWith(storage);
    await first.open();
    await first.unlock('correct horse battery staple');

    const wrong = startupWith(storage);
    await wrong.open();
    expect((await wrong.unlock('wrong passphrase')).failure).toBe('profile-undecryptable');

    const right = startupWith(storage);
    await right.open();
    expect((await right.unlock('correct horse battery staple')).reached).toBe('start-engine');
  }, 60_000);

  /**
   * The property the whole design turns on. The ciphertext is right there in
   * storage; reading the file is not the hard part and was never meant to be.
   * Without the passphrase it is bytes.
   */
  it('leaves nothing readable in storage to someone without the passphrase', async () => {
    const storage = memoryStorage();
    const startup = startupWith(storage);
    await startup.open();
    await startup.unlock('correct horse battery staple');

    const everything = [...storage.files.values()].join('\n');
    expect(everything).not.toContain('correct horse');
    // The config is deliberately in the clear, and carries nothing personal.
    expect(everything).toContain('appVersion');
  }, 60_000);
});

describe('nothing opens until the passphrase is typed', () => {
  /**
   * The existing version of this used an empty profile, which proved the
   * mechanism and not the thing anyone actually cares about. This one puts
   * both real secrets in and checks they are nowhere in storage — the link key
   * that authenticates messages to the other assistant, and the network key
   * that joins the private network.
   */
  it('seals both keys, and neither appears anywhere on disk', async () => {
    const storage = memoryStorage();
    const host = browserEffects({ storage, appVersion: '0.1.0' });
    const startup = new AxumStartup(host);

    await startup.open();
    await startup.unlock('correct horse battery staple');

    // Write a profile carrying both secrets, the way a paired drive would.
    const key = await host.deriveKey('correct horse battery staple', 'opfs:/axum');
    const { seal } = await import('./vault.js');
    const { newSalt, DEFAULT_ITERATIONS } = await import('./vault.js');
    const sealed = await seal(
      JSON.stringify({
        preferences: {},
        linkKey: [11, 22, 33, 44],
        tailnetAuthKey: 'tskey-auth-kSecretValue123',
      }),
      key,
      newSalt(),
      DEFAULT_ITERATIONS,
    );
    await storage.write(PROFILE_PATH, JSON.stringify(sealed));

    const everything = [...storage.files.values()].join('\n');
    expect(everything).not.toContain('tskey-auth-kSecretValue123');
    expect(everything).not.toContain('tskey');
    expect(everything).not.toContain('linkKey');
    expect(everything).not.toContain('correct horse');
  }, 120_000);

  /** And before any unlock, the startup state holds no profile at all. */
  it('exposes no profile, and so no keys, before unlocking', async () => {
    const storage = memoryStorage();
    const first = startupWith(storage);
    await first.open();
    await first.unlock('correct horse battery staple');

    // A second launch over the same storage: opened, not unlocked.
    const second = startupWith(storage);
    const state = await second.open();
    expect(state.profile).toBeNull();
    expect(second.describe().knowsUser).toBe(false);
    expect(second.running).toBe(false);
  }, 60_000);

  /** Every launch, not just the first: there is no "remember me". */
  it('requires the passphrase on every launch', async () => {
    const storage = memoryStorage();
    const first = startupWith(storage);
    await first.open();
    await first.unlock('correct horse battery staple');

    for (let launch = 0; launch < 3; launch += 1) {
      const next = startupWith(storage);
      await next.open();
      // Reaching the engine without a passphrase is not an option the API offers.
      expect(next.running).toBe(false);
      expect((await next.unlock('')).failure).toBe('profile-undecryptable');
      next.retry();
      expect((await next.unlock('correct horse battery staple')).reached).toBe('start-engine');
    }
  }, 180_000);
});

describe('what a page honestly cannot do', () => {
  /**
   * A browser build carries no weights. It still starts — a start with no local
   * engine is a working start, not a failure — and says so rather than claiming
   * a model it has not got.
   */
  it('starts with no local engine and reports that', async () => {
    const storage = memoryStorage();
    const startup = startupWith(storage);
    await startup.open();
    const state = await startup.unlock('correct horse battery staple');

    expect(startup.running).toBe(true);
    expect(state.engine?.local).toBe(false);
    expect(startup.describe().canThinkLocally).toBe(false);
  }, 60_000);

  /**
   * Only the fallback path depends on the browser. A caller that hands in a
   * storage has supplied the storage, and gating the root on whether *this*
   * engine implements OPFS as well was the first version's bug.
   */
  it('reports no root when it has to fall back and the browser cannot host it', async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'storage');
    // A browser with no storage API: an old engine, or a hardened private mode.
    Object.defineProperty(navigator, 'storage', { value: undefined, configurable: true });
    try {
      const startup = new AxumStartup(browserEffects({ appVersion: '0.1.0' }));
      expect((await startup.open()).failure).toBe('root-not-found');
    } finally {
      if (original) Object.defineProperty(navigator, 'storage', original);
    }
  });

  it('takes an injected storage as the storage, whatever the browser supports', async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'storage');
    Object.defineProperty(navigator, 'storage', { value: undefined, configurable: true });
    try {
      const startup = startupWith(memoryStorage());
      expect((await startup.open()).reached).toBe('read-config');
    } finally {
      if (original) Object.defineProperty(navigator, 'storage', original);
    }
  });
});

describe('the iteration count is authenticated by being an input to the key', () => {
  /**
   * Found by writing a bad test helper, which is the honest way to say it.
   *
   * The helper rewrote the stored count to speed the suite up, and the profile
   * then would not open. That is not a bug, it is the point: the count is an
   * *input to the derivation*, so changing it changes the key. An attacker who
   * edits the envelope to ask for one iteration does not get a fast crack on
   * this profile — they get a profile that no longer opens at all.
   *
   * So the floor in `vault.ts` guards the case the envelope is *rebuilt* around
   * a weak count, and this property guards the case it is merely *edited*. Two
   * different attacks, and the second needs no code to defend against.
   */
  it('stops opening when the stored count is edited, even to an accepted value', async () => {
    const storage = memoryStorage();
    const first = startupWith(storage);
    await first.open();
    await first.unlock('correct horse battery staple');

    const envelope = JSON.parse(storage.files.get(PROFILE_PATH) as string);
    await storage.write(
      PROFILE_PATH,
      JSON.stringify({ ...envelope, iterations: MINIMUM_ITERATIONS }),
    );

    const after = startupWith(storage);
    await after.open();
    expect((await after.unlock('correct horse battery staple')).failure).toBe(
      'profile-undecryptable',
    );
  }, 60_000);

  /** And the same for the salt, for the same reason. */
  it('stops opening when the stored salt is edited', async () => {
    const storage = memoryStorage();
    const first = startupWith(storage);
    await first.open();
    await first.unlock('correct horse battery staple');

    const envelope = JSON.parse(storage.files.get(PROFILE_PATH) as string);
    const salt = [...atob(envelope.salt)].map((c) => c.charCodeAt(0));
    salt[0] = (salt[0] ?? 0) ^ 0xff;
    await storage.write(
      PROFILE_PATH,
      JSON.stringify({
        ...envelope,
        salt: btoa(String.fromCharCode(...salt)),
      }),
    );

    const after = startupWith(storage);
    await after.open();
    expect((await after.unlock('correct horse battery staple')).failure).toBe(
      'profile-undecryptable',
    );
  }, 60_000);
});

describe('a malformed stored profile', () => {
  it('refuses an unreadable config rather than inventing one', async () => {
    const storage = memoryStorage({ [CONFIG_PATH]: 'not json' });
    const startup = startupWith(storage);
    expect((await startup.open()).failure).toBe('config-unreadable');
  });

  it('treats an unparseable envelope as a first unlock, not a crash', async () => {
    const storage = memoryStorage({ [PROFILE_PATH]: '{ broken' });
    const startup = startupWith(storage);
    await startup.open();
    // A fresh salt is derived and the profile is written over the rubbish.
    expect((await startup.unlock('correct horse battery staple')).reached).toBe('start-engine');
  }, 60_000);

  it('refuses to load a profile before a key has been derived', async () => {
    const effects = browserEffects({ storage: memoryStorage(), appVersion: '0.1.0' });
    await expect(
      effects.loadProfile('opfs:/axum', {} as CryptoKey),
    ).rejects.toThrow('before a key has been derived');
  });
});

describe('the unlock screen is told which of the two it is doing', () => {
  /**
   * Found by opening the built page, reloading it, and reading the label: it
   * still offered to *create* a profile that already existed. The screen had
   * been inferring "first run" from `state.profile === null`, which is true
   * before every unlock by design.
   *
   * It is on the config because that is the non-secret, pre-unlock layer, and
   * because the question is genuinely about the drive rather than the session.
   */
  it('reports no profile before one is written', async () => {
    const startup = startupWith(memoryStorage());
    expect((await startup.open()).config?.profileExists).toBe(false);
  });

  it('reports a profile once one has been written', async () => {
    const storage = memoryStorage();
    const first = startupWith(storage);
    await first.open();
    await first.unlock('correct horse battery staple');

    const second = startupWith(storage);
    expect((await second.open()).config?.profileExists).toBe(true);
  }, 60_000);

  /** Derived every time, never stored, so the file and the facts cannot drift. */
  it('does not write the flag into the config file', async () => {
    const storage = memoryStorage();
    await startupWith(storage).open();
    expect(storage.files.get(CONFIG_PATH)).not.toContain('profileExists');
  });
});

describe('the config is read, not assumed', () => {
  it('keeps a drive label it finds and tolerates one it does not', async () => {
    const labelled = memoryStorage({
      [CONFIG_PATH]: JSON.stringify({ formatVersion: 1, appVersion: '0.2.0', driveLabel: 'home' }),
    });
    expect((await startupWith(labelled).open()).config?.driveLabel).toBe('home');

    const unlabelled = memoryStorage({
      [CONFIG_PATH]: JSON.stringify({ formatVersion: 1, appVersion: '0.2.0' }),
    });
    expect((await startupWith(unlabelled).open()).config?.driveLabel).toBeNull();
  });

  it('refuses a config written by a newer format', async () => {
    const storage = memoryStorage({
      [CONFIG_PATH]: JSON.stringify({ formatVersion: 99, appVersion: '9.9.9' }),
    });
    expect((await startupWith(storage).open()).failure).toBe('config-unsupported-version');
  });
});

describe('changing the profile after it is open', () => {
  /**
   * Until pairing needed somewhere to put a key, the profile could only be
   * created and read. That was a real gap rather than a simplification: a
   * profile that cannot be written is one whose preferences, persona and
   * keys can never change.
   */
  it('writes a pairing back and reads it again on the next launch', async () => {
    const storage = memoryStorage();
    const first = startupWith(storage);
    await first.open();
    const opened = await first.unlock('correct horse battery staple');

    const host = browserEffects({ storage, appVersion: '0.1.0' });
    const key = await host.deriveKey('correct horse battery staple', 'opfs:/axum');
    await host.saveProfile('opfs:/axum', key, {
      ...(opened.profile as NonNullable<typeof opened.profile>),
      linkKey: new Uint8Array([1, 2, 3, 4]),
      victorOrigin: 'http://127.0.0.1:8765',
    });

    const next = startupWith(storage);
    await next.open();
    const reopened = await next.unlock('correct horse battery staple');

    expect(reopened.profile?.linkKey).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(reopened.profile?.victorOrigin).toBe('http://127.0.0.1:8765');
  }, 180_000);

  /**
   * The key has to survive JSON. A `Uint8Array` serialises to an object with
   * numeric keys and reads back as nothing, which would look like a pairing
   * that did not take rather than a bug.
   */
  it('keeps the key as bytes rather than losing it to JSON', async () => {
    const storage = memoryStorage();
    const first = startupWith(storage);
    await first.open();
    const opened = await first.unlock('correct horse battery staple');

    const host = browserEffects({ storage, appVersion: '0.1.0' });
    const key = await host.deriveKey('correct horse battery staple', 'opfs:/axum');
    const linkKey = crypto.getRandomValues(new Uint8Array(32));
    await host.saveProfile('opfs:/axum', key, {
      ...(opened.profile as NonNullable<typeof opened.profile>),
      linkKey,
    });

    const reopened = await startupWith(storage).open();
    const unlocked = await startupWith(storage);
    await unlocked.open();
    expect((await unlocked.unlock('correct horse battery staple')).profile?.linkKey).toEqual(
      linkKey,
    );
    expect(reopened.failure).toBeNull();
  }, 180_000);

  /** The passphrase still opens it afterwards: the salt was not reshuffled. */
  it('does not make the profile unopenable by re-sealing it', async () => {
    const storage = memoryStorage();
    const first = startupWith(storage);
    await first.open();
    const opened = await first.unlock('correct horse battery staple');

    const host = browserEffects({ storage, appVersion: '0.1.0' });
    const key = await host.deriveKey('correct horse battery staple', 'opfs:/axum');
    await host.saveProfile('opfs:/axum', key, {
      ...(opened.profile as NonNullable<typeof opened.profile>),
      victorOrigin: 'http://127.0.0.1:8765',
    });

    const next = startupWith(storage);
    await next.open();
    expect((await next.unlock('correct horse battery staple')).failure).toBeNull();
    expect((await startupWith(storage).open()).failure).toBeNull();
  }, 180_000);
});

describe('two changes to the profile at once', () => {
  /** Pasting a code and saving an address in quick succession lost the key. */
  it('keeps both', async () => {
    const storage = memoryStorage();
    const host = createBrowserHost({ storage, appVersion: '0.1.0' });
    const startup = new AxumStartup(host.effects);
    expect(await host.updateProfile({ victorOrigin: 'http://127.0.0.1:1' })).toBeNull();
    await startup.open();
    await startup.unlock('correct horse battery staple');

    await Promise.all([
      host.updateProfile({ linkKey: new Uint8Array([1, 2, 3]) }),
      host.updateProfile({ victorOrigin: 'http://127.0.0.1:8766' }),
    ]);

    const next = startupWith(storage);
    await next.open();
    const { profile } = await next.unlock('correct horse battery staple');
    expect(profile?.linkKey).toEqual(new Uint8Array([1, 2, 3]));
    expect(profile?.victorOrigin).toBe('http://127.0.0.1:8766');
  }, 60_000);
});
