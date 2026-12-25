import { BrowserPlatform } from './BrowserPlatform.js';
import type {
  CpuArchitecture,
  HardwareProfile,
  OperatingSystem,
  PlatformAdapter,
  PlatformCapabilities,
  VolumeStats,
} from './PlatformAdapter.js';

/**
 * The desktop shell implementation of the platform boundary.
 *
 * Written against the interface that has been waiting for it since the first
 * commit, which is the payoff for having had one: nothing in the feature code
 * changes when the application moves into the shell, and every screen that reported "the
 * Tauri shell would tell you this" starts telling you instead.
 *
 * It extends the browser implementation rather than replacing it. A Tauri
 * window is still a web view, so the camera, the microphone and WebGL work
 * exactly as they did and would be pointless to reimplement. What is added is
 * only what the page genuinely cannot do for itself.
 *
 * Two things this deliberately does not do:
 *
 * - **It does not open the page to the network.** The shell's own policy still
 *   forbids the web view from reaching outside origins. Requests will be made
 *   in Rust, where a credential can be held out of the browser context
 *   entirely. Moving into the shell is not the moment to relax that.
 *
 * - **It does not offer a filesystem.** Real paths become possible here, but
 *   possible is not the same as exposed. The standing rule that the application never
 *   writes outside its own folders survives the move only if the shell
 *   declines to offer the means, so filesystem access will arrive as narrow
 *   named commands or not at all.
 */

/** The narrow slice of the Tauri global this file relies on. */
interface TauriInvoke {
  <T>(command: string, args?: Record<string, unknown>): Promise<T>;
}

interface TauriGlobal {
  core?: { invoke?: TauriInvoke };
  invoke?: TauriInvoke;
}

/**
 * Is this actually running inside the shell?
 *
 * A probe for a global, which can be wrong - a page could define it, and a
 * future Tauri could move it. So this only decides which adapter to build; the
 * adapter then asks the shell to confirm itself, and reports honestly if the
 * answer never comes.
 */
export function detectTauri(): boolean {
  if (typeof window === 'undefined') return false;
  const candidate = (window as unknown as Record<string, unknown>)['__TAURI__'];
  return typeof candidate === 'object' && candidate !== null;
}

function invoker(): TauriInvoke | null {
  if (typeof window === 'undefined') return null;
  const global = (window as unknown as Record<string, unknown>)['__TAURI__'] as
    | TauriGlobal
    | undefined;

  return global?.core?.invoke ?? global?.invoke ?? null;
}

/**
 * Where the application is running from, or null when the shell will not say.
 *
 * Null rather than a throw: this decides which disk a storage figure is about,
 * and not knowing that is no reason to refuse to open.
 */
export async function installRoot(invoke: TauriInvoke | null = invoker()): Promise<string | null> {
  try {
    const root = await invoke?.<string | null>('install_root');
    return typeof root === 'string' && root.trim() !== '' ? root : null;
  } catch {
    return null;
  }
}

/**
 * Map Rust's `std::env::consts::OS` onto the family this package reports.
 *
 * Rust names more systems than the shell can be built for, and the extra names
 * are deliberately not enumerated: a system nobody ships a build for should
 * read as `unknown` rather than be quietly filed under something adjacent.
 */
function readOs(value: string): OperatingSystem {
  const mapped: Record<string, OperatingSystem> = {
    windows: 'windows',
    macos: 'macos',
    linux: 'linux',
    android: 'android',
    ios: 'ios',
  };
  return mapped[value] ?? 'unknown';
}

/** Map Rust's `std::env::consts::ARCH`. Same reasoning as above. */
function readArch(value: string): CpuArchitecture {
  const mapped: Record<string, CpuArchitecture> = {
    x86_64: 'x64',
    aarch64: 'arm64',
    x86: 'x86',
  };
  return mapped[value] ?? 'unknown';
}

export interface TauriPlatformOptions {
  /** The application's own name, passed through to the browser capabilities. */
  appName: string;
  /** Where the workspace keeps its data, used to pick the right volume. */
  dataRoot: string;
  /** Injected in tests. Falls back to the real global. */
  invoke?: TauriInvoke;
}

export class TauriPlatform implements PlatformAdapter {
  readonly kind = 'tauri' as const;
  readonly capabilities: PlatformCapabilities;

  readonly #invoke: TauriInvoke | null;
  readonly #dataRoot: string;
  readonly #browser: BrowserPlatform;

  constructor(options: TauriPlatformOptions) {
    this.#browser = new BrowserPlatform({ appName: options.appName });
    this.#invoke = options.invoke ?? invoker();
    this.#dataRoot = options.dataRoot;

    const media = this.#browser.capabilities;

    this.capabilities = {
      // Possible here, and deliberately not exposed yet. Saying "available"
      // because the host could would be the same overstatement the browser
      // build spent ten phases avoiding.
      filesystem: {
        available: false,
        reason:
          `The shell can reach the filesystem, but ${options.appName} exposes no general file access. Anything it needs arrives as a named command, so the rule that it never writes outside its own folders is kept by the shell rather than by the browser.`,
      },
      diskStats: this.#invoke
        ? { available: true }
        : {
            available: false,
            reason: 'The shell is present but its command bridge did not load.',
          },
      camera: media.camera,
      microphone: media.microphone,
      webgl2: media.webgl2,
      processSpawn: {
        available: false,
        reason:
          'Not implemented. The shell could spawn a local inference server, and nothing has been written to do it yet.',
      },
      removableMedia: {
        available: false,
        reason: 'Not implemented. Removable-media detection is possible here and is not written.',
      },
    };
  }

  /** Ask the shell to confirm itself, rather than trusting the probe. */
  async shellVersion(): Promise<string | null> {
    if (!this.#invoke) return null;
    try {
      return await this.#invoke<string>('shell_version');
    } catch {
      return null;
    }
  }

  /**
   * Real volume figures.
   *
   * This is the one that matters. Every storage figure so far has carried a
   * qualifier saying it described a browser quota rather than a disk; from
   * here `source` is `volume` and those qualifiers become true statements
   * about a real disk instead of warnings about an absent one.
   *
   * The application's own footprint still comes from the storage layer, which knows what
   * belongs to it. The shell reports the disk; it does not guess at the share.
   */
  async getVolumeStats(): Promise<VolumeStats | null> {
    if (!this.#invoke) return this.#browser.getVolumeStats();

    try {
      const stats = await this.#invoke<{
        freeBytes: number;
        totalBytes: number;
        usedByAppBytes: number;
        source: string;
      } | null>('volume_stats', { path: this.#dataRoot });

      if (!stats) return null;

      return {
        freeBytes: stats.freeBytes,
        totalBytes: stats.totalBytes,
        usedByAppBytes: stats.usedByAppBytes,
        // Pinned rather than trusted from the wire. A shell that answered
        // anything else would silently turn a disk figure into a quota figure
        // in every screen that reads this.
        source: 'volume',
      };
    } catch {
      // Falling back to the browser's own estimate keeps the storage screen
      // working and, crucially, keeps it labelled as a quota.
      return this.#browser.getVolumeStats();
    }
  }

  /**
   * Hardware, with memory now genuinely measured.
   *
   * Everything else still comes from the web view, because that is where the
   * GPU strings live. VRAM stays null: the shell could read it with another
   * dependency, and until it does, null remains the honest answer.
   */
  async getHardwareProfile(): Promise<HardwareProfile> {
    const base = await this.#browser.getHardwareProfile();
    if (!this.#invoke) return base;

    try {
      const [totalMemoryBytes, availableMemoryBytes, host] = await Promise.all([
        this.#invoke<number>('total_memory'),
        this.#invoke<number>('available_memory'),
        // Older shells do not have this command. A missing one must not cost
        // the memory readings, which are the figures that matter most, so it
        // is tolerated individually rather than failing the whole call.
        this.#invoke<{ os: string; arch: string }>('host_platform').catch(() => null),
      ]);
      return {
        ...base,
        totalMemoryBytes,
        // No longer a capped browser hint.
        memoryIsApproximate: false,
        // The figure that decides whether a model runs or swaps.
        availableMemoryBytes,
        // The shell reads these from the compiler's own constants, so unlike
        // the browser's user-agent guess they are facts. Where the command is
        // absent the browser's reading stands.
        ...(host ? { operatingSystem: readOs(host.os), cpuArchitecture: readArch(host.arch) } : {}),
      };
    } catch {
      return base;
    }
  }

  isOnline(): boolean {
    return this.#browser.isOnline();
  }

  onConnectivityChange(handler: (online: boolean) => void): () => void {
    return this.#browser.onConnectivityChange(handler);
  }
}
