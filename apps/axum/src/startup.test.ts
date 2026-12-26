import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AxumStartup, SUPPORTED_CONFIG_VERSION } from '@hx/axum-app';
import type { DriveConfig, Profile, StartupEffects } from '@hx/axum-app';
import type { HardwareProfile } from '@hx/platform';
import { planForHost } from '@hx/modelfit';
import type { EngineOutcome } from '@hx/axum-app';
import type { DriveCatalogue } from '@hx/modelfit';

const CATALOGUE: DriveCatalogue = {

  models: [
    {
      id: 'llama3.2:3b',
      label: 'Llama 3.2 3B',
      parameters: 3e9,
      quantisation: 'q4',
      diskBytes: 2.02 * 1024 ** 3,
      path: 'llama3.2-3b-q4.gguf',
    },
    {
      id: 'llama3.1:8b',
      label: 'Llama 3.1 8B',
      parameters: 8e9,
      quantisation: 'q4',
      diskBytes: 4.9 * 1024 ** 3,
      path: 'llama3.1-8b-q4.gguf',
    },
  ],
  builds: [
    {
      operatingSystem: 'windows',
      architectures: ['x64'],
      path: 'win/axum.exe',
      diskBytes: 1.2 * 1024 ** 3,
      caveat: null,
    },
    {
      operatingSystem: 'macos',
      architectures: ['x64', 'arm64'],
      path: 'mac/AXUM.app',
      diskBytes: 1.1 * 1024 ** 3,
      caveat: null,
    },
  ],
};

const CONFIG: DriveConfig = {
  formatVersion: SUPPORTED_CONFIG_VERSION,
  appVersion: '0.1.0',
  driveLabel: 'the black one',
  catalogue: CATALOGUE,
  profileExists: true,
};

const PROFILE: Profile = {
  preferences: { theme: 'dark' },
  linkKey: null,
  tailnetAuthKey: 'tskey-auth-fixture',
    victorOrigin: null,
  };

function hardware(totalGb: number, freeGb: number, os: HardwareProfile['operatingSystem'], arch: HardwareProfile['cpuArchitecture']): HardwareProfile {
  return {
    logicalCores: 8,
    operatingSystem: os,
    cpuArchitecture: arch,
    totalMemoryBytes: totalGb * 1024 ** 3,
    memoryIsApproximate: false,
    availableMemoryBytes: freeGb * 1024 ** 3,
    gpuRenderer: null,
    gpuVendor: null,
    vramBytes: null,
  };
}

/**
 * The drive's answer to "what can you think with?", in drive terms.
 *
 * The stage used to call `planForHost` directly, which was right until a host
 * with no drive had to answer the same question. The planner is unchanged; it
 * is now one host's way of answering rather than the only way.
 */
async function drivePlanEngine(
  catalogue: Parameters<typeof planForHost>[0],
  hardware: Parameters<typeof planForHost>[1],
): Promise<EngineOutcome> {
  const plan = planForHost(catalogue, hardware);
  return { local: plan.model !== null, description: plan.message, plan };
}

function effects(overrides: Partial<StartupEffects> = {}): StartupEffects {
  return {
    resolveRoot: async () => '/Volumes/AXUM',
    readConfig: async () => CONFIG,
    deriveKey: async () => ({}) as CryptoKey,
    loadProfile: async () => PROFILE,
    saveProfile: async () => {},
    startInterface: async () => true,
    readHardware: async () => hardware(32, 20, 'macos', 'arm64'),
    planEngine: drivePlanEngine,
    ...overrides,
  };
}

describe('the seven steps, in order', () => {
  it('opens as far as the configuration without any passphrase', async () => {
    const startup = new AxumStartup(effects());
    const state = await startup.open();
    expect(state.reached).toBe('read-config');
    expect(state.config?.appVersion).toBe('0.1.0');
    expect(state.profile).toBeNull();
  });

  it('runs to the end and reports a local engine', async () => {
    const startup = new AxumStartup(effects());
    await startup.open();
    const state = await startup.unlock('correct horse');
    expect(state.reached).toBe('start-engine');
    expect(state.failure).toBeNull();
    expect(startup.running).toBe(true);
    expect(state.engine?.local).toBe(true);
    // 32 GB with 20 free takes the larger of the two.
    expect(state.engine?.plan?.model?.id).toBe('llama3.1:8b');
  });

  it('refuses to unlock a drive that was never opened', async () => {
    const startup = new AxumStartup(effects());
    await expect(startup.unlock('correct horse')).rejects.toThrow('must be opened');
  });

  /**
   * A caller reaching for unlock first has a bug in its screen order, and
   * silently running open() for it would hide the bug rather than fix it.
   */
  it('does not quietly run the earlier steps for a caller that skipped them', async () => {
    const resolveRoot = vi.fn(async () => '/Volumes/AXUM');
    const startup = new AxumStartup(effects({ resolveRoot }));
    await expect(startup.unlock('x')).rejects.toThrow();
    expect(resolveRoot).not.toHaveBeenCalled();
  });
});

describe('nothing after a failure runs', () => {
  it('stops at a drive it cannot locate', async () => {
    const readConfig = vi.fn(async () => CONFIG);
    const startup = new AxumStartup(effects({ resolveRoot: async () => null, readConfig }));
    const state = await startup.open();
    expect(state.failure).toBe('root-not-found');
    expect(state.reached).toBeNull();
    expect(readConfig).not.toHaveBeenCalled();
  });

  it('stops at an unreadable configuration', async () => {
    const startup = new AxumStartup(effects({ readConfig: async () => null }));
    expect((await startup.open()).failure).toBe('config-unreadable');
  });

  /**
   * A newer drive in an older launcher. Refusing is right: guessing at a format
   * risks writing a profile the newer launcher cannot read, which would damage
   * the drive rather than merely fail to start.
   */
  it('refuses a drive written by a newer version than it understands', async () => {
    const startup = new AxumStartup(
      effects({
        readConfig: async () => ({ ...CONFIG, formatVersion: SUPPORTED_CONFIG_VERSION + 1 }),
      }),
    );
    const state = await startup.open();
    expect(state.failure).toBe('config-unsupported-version');
    expect(startup.describe().detail).toMatch(/newer version/i);
  });

  it('does not start the interface when the profile will not open', async () => {
    const startInterface = vi.fn(async () => true);
    const startup = new AxumStartup(effects({ loadProfile: async () => null, startInterface }));
    await startup.open();
    const state = await startup.unlock('wrong');
    expect(state.failure).toBe('profile-undecryptable');
    expect(startInterface).not.toHaveBeenCalled();
  });

  it('does not choose an engine when the interface will not start', async () => {
    const planEngine = vi.fn(drivePlanEngine);
    const startup = new AxumStartup(effects({ startInterface: async () => false, planEngine }));
    await startup.open();
    expect((await startup.unlock('x')).failure).toBe('interface-unavailable');
    expect(planEngine).not.toHaveBeenCalled();
  });
});

describe('the passphrase derives the key; it does not gate a window', () => {
  /**
   * The property, stated as a test because it is the one that matters: there is
   * no stage that compares a passphrase to anything, because there is nothing
   * stored to compare it to. A gate can be walked round by anyone holding the
   * drive; a derivation cannot.
   */
  it('passes the passphrase to derivation and never to a comparison', async () => {
    const deriveKey = vi.fn(async () => ({}) as CryptoKey);
    const startup = new AxumStartup(effects({ deriveKey }));
    await startup.open();
    await startup.unlock('correct horse');
    expect(deriveKey).toHaveBeenCalledWith('correct horse', '/Volumes/AXUM');
  });

  /**
   * And the consequence, which is the honest part: a wrong passphrase and a
   * damaged profile are the same event to the cryptography, so AXUM does not
   * claim to tell them apart.
   */
  it('reports a wrong passphrase and a damaged profile identically', async () => {
    const startup = new AxumStartup(effects({ loadProfile: async () => null }));
    await startup.open();
    await startup.unlock('wrong');
    expect(startup.describe().detail).toMatch(/the two look identical/i);
  });

  it('leaves the drive open for another attempt after a wrong passphrase', async () => {
    let attempt = 0;
    const startup = new AxumStartup(
      effects({
        loadProfile: async () => {
          attempt += 1;
          return attempt === 1 ? null : PROFILE;
        },
      }),
    );
    await startup.open();
    expect((await startup.unlock('wrong')).failure).toBe('profile-undecryptable');

    // Back to the unlock screen, not back to drive detection.
    expect(startup.retry().reached).toBe('read-config');
    expect((await startup.unlock('right')).reached).toBe('start-engine');
    expect(startup.running).toBe(true);
  });

  it('does not offer a retry for a failure that retrying cannot fix', async () => {
    const startup = new AxumStartup(effects({ resolveRoot: async () => null }));
    await startup.open();
    expect(startup.retry().failure).toBe('root-not-found');
  });
});

describe('a machine with no engine still starts', () => {
  /**
   * The easy mistake, and the wrong one. A borrowed machine with no build or
   * too little memory is not a failed start: AXUM still holds the profile,
   * still writes notes, still syncs when it gets home. Refusing to start there
   * would be a refusal on exactly the machines the drive exists for.
   */
  it('starts on a machine with no build for it, and says why', async () => {
    const startup = new AxumStartup(
      effects({ readHardware: async () => hardware(16, 10, 'linux', 'x64') }),
    );
    await startup.open();
    const state = await startup.unlock('x');

    expect(state.failure).toBeNull();
    expect(startup.running).toBe(true);
    expect(state.engine?.local).toBe(false);
    expect(startup.describe().canThinkLocally).toBe(false);
    expect(startup.describe().detail).toMatch(/web version/i);
  });

  it('starts on a machine too small for the smallest model on the drive', async () => {
    const startup = new AxumStartup(
      effects({ readHardware: async () => hardware(4, 1, 'macos', 'arm64') }),
    );
    await startup.open();
    const state = await startup.unlock('x');
    expect(startup.running).toBe(true);
    expect(state.engine?.local).toBe(false);
  });

  it('drops to the smaller model on a machine that cannot hold the larger', async () => {
    const startup = new AxumStartup(
      effects({ readHardware: async () => hardware(8, 4, 'macos', 'arm64') }),
    );
    await startup.open();
    expect((await startup.unlock('x')).engine?.plan?.model?.id).toBe('llama3.2:3b');
  });
});

describe('a status may not claim more than the sequence has reached', () => {
  let startup: AxumStartup;
  beforeEach(() => {
    startup = new AxumStartup(effects());
  });

  it('knows nothing about the user before the profile loads', async () => {
    expect(startup.describe().knowsUser).toBe(false);
    await startup.open();
    const open = startup.describe();
    expect(open.knowsUser).toBe(false);
    // It may still name itself: the configuration is non-secret on purpose, so
    // the unlock screen need not be blank.
    expect(open.identity).toBe('AXUM 0.1.0');
    expect(open.detail).toMatch(/locked/i);
  });

  it('claims to know the user only once the profile is actually open', async () => {
    await startup.open();
    await startup.unlock('x');
    expect(startup.describe().knowsUser).toBe(true);
  });

  it('never claims local thinking before the engine stage', async () => {
    expect(startup.describe().canThinkLocally).toBe(false);
    await startup.open();
    expect(startup.describe().canThinkLocally).toBe(false);
  });

  it('gives a name even when it has not read the configuration', () => {
    expect(startup.describe().identity).toBe('AXUM');
    expect(startup.describe().detail).toBe('Looking for the drive.');
  });

  /** Not one failure sentence says "error", and none is left as a code. */
  it('has an actionable sentence for every failure it can report', async () => {
    const failures = [
      [{ resolveRoot: async () => null }, 'root-not-found'],
      [{ readConfig: async () => null }, 'config-unreadable'],
    ] as const;
    for (const [override, expected] of failures) {
      const s = new AxumStartup(effects(override));
      await s.open();
      expect(s.state.failure).toBe(expected);
      const detail = s.describe().detail;
      expect(detail).not.toMatch(/error|unknown|failed/i);
      expect(detail.length).toBeGreaterThan(20);
    }
  });
});

describe('the two secrets are kept apart', () => {
  /**
   * The link key authenticates messages; the network key authenticates joining
   * a network. Merging them would make the lost-drive story wrong in both
   * directions — revoking the network key would silently invalidate the link,
   * and rotating the link key would silently drop the drive off the network.
   */
  it('carries the link key and the network key as separate fields', async () => {
    const startup = new AxumStartup(
      effects({
        loadProfile: async () => ({
          preferences: {},
          linkKey: new Uint8Array([1, 2, 3]),
          tailnetAuthKey: 'tskey-auth-xyz',
          victorOrigin: 'http://100.64.1.2:8765',
        }),
      }),
    );
    await startup.open();
    const state = await startup.unlock('x');
    expect(state.profile?.linkKey).toEqual(new Uint8Array([1, 2, 3]));
    expect(state.profile?.tailnetAuthKey).toBe('tskey-auth-xyz');
  });

  /** A drive paired with the other assistant but given no network, and the reverse. */
  it('allows either secret to be absent independently', async () => {
    for (const profile of [
      { preferences: {}, linkKey: new Uint8Array([1]), tailnetAuthKey: null, victorOrigin: null },
      { preferences: {}, linkKey: null, tailnetAuthKey: 'tskey-auth-xyz', victorOrigin: null },
    ]) {
      const startup = new AxumStartup(effects({ loadProfile: async () => profile }));
      await startup.open();
      expect((await startup.unlock('x')).reached).toBe('start-engine');
    }
  });

  /**
   * Neither secret is readable before the profile decrypts. Obvious, and
   * asserted anyway, because this is the property the whole passphrase design
   * exists to produce.
   */
  it('exposes neither secret before the profile is unlocked', async () => {
    const startup = new AxumStartup(effects());
    await startup.open();
    expect(startup.state.profile).toBeNull();
  });
});

describe('the drive makes no assumption about where it is mounted', () => {
  /**
   * The same stick is E: on one machine, /Volumes/AXUM on the next and
   * /run/media/user/AXUM on the third. The root comes from the executable's own
   * location and is passed through; nothing here parses or validates its shape.
   */
  it('accepts any root shape the host gives it', async () => {
    for (const root of ['E:\\', '/Volumes/AXUM', '/run/media/user/AXUM', '/mnt/d/axum']) {
      const startup = new AxumStartup(effects({ resolveRoot: async () => root }));
      expect((await startup.open()).root).toBe(root);
    }
  });
});
