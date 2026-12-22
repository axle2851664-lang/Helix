import type {
  CpuArchitecture,
  HardwareProfile,
  OperatingSystem,
  PlatformAdapter,
  PlatformCapabilities,
  VolumeStats,
} from './PlatformAdapter.js';

/**
 * Browser implementation of the host boundary.
 *
 * This is a real implementation of what a browser can genuinely do, and an
 * explicit refusal for what it cannot. Notably it does NOT fake a filesystem
 * or disk statistics: those arrive with the Tauri shell in a later phase.
 */
export interface BrowserPlatformOptions {
  /**
   * The application's own name, for the one capability reason that needs a
   * subject. Required rather than defaulted, like every other name in these
   * packages: a default is the leak, deferred to whichever caller forgets.
   */
  appName: string;
}

export class BrowserPlatform implements PlatformAdapter {
  readonly kind = 'browser' as const;
  readonly capabilities: PlatformCapabilities;

  constructor(options: BrowserPlatformOptions) {
    const appName = options.appName?.trim() || 'This application';
    const hasMediaDevices =
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function';

    // A secure context is required for getUserMedia. localhost counts.
    const secure = typeof window !== 'undefined' && window.isSecureContext;

    const mediaStatus = !hasMediaDevices
      ? { available: false, reason: 'This browser exposes no mediaDevices API.' }
      : !secure
        ? { available: false, reason: 'Camera and microphone require a secure context (HTTPS or localhost).' }
        : { available: true };

    this.capabilities = {
      filesystem: {
        available: false,
        reason:
          `Browser hosts have no real filesystem access. ${appName} data is held in origin storage until the Tauri shell is added.`,
      },
      diskStats: {
        available: false,
        reason:
          'Browsers report an origin storage quota, not actual disk free space. Real volume statistics require the Tauri shell.',
      },
      camera: mediaStatus,
      microphone: mediaStatus,
      webgl2: BrowserPlatform.#detectWebGL2(),
      processSpawn: {
        available: false,
        reason: 'Browser hosts cannot spawn external processes. Local inference servers require the Tauri shell.',
      },
      removableMedia: {
        available: false,
        reason: 'Removable-media detection and safe eject require the Tauri shell.',
      },
    };
  }

  static #detectWebGL2(): { available: boolean; reason?: string } {
    if (typeof document === 'undefined') {
      return { available: false, reason: 'No DOM available in this environment.' };
    }
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2');
      if (!gl) {
        return {
          available: false,
          reason: 'WebGL2 is unavailable, so nothing that renders in 3D can run.',
        };
      }
      return { available: true };
    } catch {
      return { available: false, reason: 'WebGL2 context creation threw.' };
    }
  }

  /**
   * Which operating system, from the user-agent string.
   *
   * `navigator.userAgentData.platform` is the modern answer and would be
   * preferred, but it is Chromium-only; the user-agent string is present
   * everywhere and, for the family alone, is still reliable. Order matters:
   * every iPad since iPadOS 13 says "Macintosh", so iOS is tested by the touch
   * points before macOS is considered, and Android says "Linux" so it is
   * tested first too.
   */
  #readOperatingSystem(): OperatingSystem {
    const data = (navigator as { userAgentData?: { platform?: string } }).userAgentData;
    const declared = data?.platform?.toLowerCase();
    if (declared) {
      if (declared.includes('win')) return 'windows';
      if (declared.includes('mac')) return 'macos';
      if (declared.includes('android')) return 'android';
      if (declared.includes('linux')) return 'linux';
    }

    const agent = typeof navigator.userAgent === 'string' ? navigator.userAgent : '';
    if (/android/i.test(agent)) return 'android';
    if (/iphone|ipod/i.test(agent)) return 'ios';
    // An iPad reports itself as a Mac. The giveaway is that no Mac has a
    // touchscreen, so a "Macintosh" reporting touch points is an iPad.
    if (/ipad/i.test(agent)) return 'ios';
    if (/macintosh|mac os x/i.test(agent)) {
      return navigator.maxTouchPoints > 1 ? 'ios' : 'macos';
    }
    if (/windows/i.test(agent)) return 'windows';
    if (/linux|x11|cros/i.test(agent)) return 'linux';
    return 'unknown';
  }

  /**
   * Which instruction set, if the browser will say.
   *
   * It usually will not. `userAgentData.getHighEntropyValues` can answer but is
   * asynchronous, Chromium-only and gated; Safari on Apple Silicon reports an
   * Intel platform string deliberately, to avoid being fingerprinted. So this
   * reads the few cases a user-agent states outright and returns `unknown`
   * for the rest, which is most of them. The shell knows exactly; a page does
   * not, and should not pretend to.
   */
  #readCpuArchitecture(): CpuArchitecture {
    const agent = typeof navigator.userAgent === 'string' ? navigator.userAgent : '';
    if (/aarch64|arm64/i.test(agent)) return 'arm64';
    if (/x86_64|win64|wow64|x64/i.test(agent)) return 'x64';
    if (/i686|i386/i.test(agent)) return 'x86';
    return 'unknown';
  }

  async getHardwareProfile(): Promise<HardwareProfile> {
    const cores =
      typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
        ? navigator.hardwareConcurrency
        : null;

    // navigator.deviceMemory is a coarse, deliberately-capped hint (max 8 GB)
    // and is absent in several browsers. It is flagged as approximate so that
    // ModelManager never treats it as a real memory reading.
    const deviceMemoryGb = (navigator as { deviceMemory?: number }).deviceMemory;
    const totalMemoryBytes =
      typeof deviceMemoryGb === 'number' ? deviceMemoryGb * 1024 ** 3 : null;

    const { renderer, vendor } = this.#readGpuStrings();

    return {
      logicalCores: cores,
      operatingSystem: this.#readOperatingSystem(),
      cpuArchitecture: this.#readCpuArchitecture(),
      totalMemoryBytes,
      memoryIsApproximate: totalMemoryBytes !== null,
      // A page cannot see how much memory the machine has free. Null, rather
      // than a fraction of the total dressed up as a measurement.
      availableMemoryBytes: null,
      gpuRenderer: renderer,
      gpuVendor: vendor,
      // Not exposed to web content by any browser. Reported honestly as unknown
      // rather than estimated from the renderer string.
      vramBytes: null,
    };
  }

  #readGpuStrings(): { renderer: string | null; vendor: string | null } {
    if (typeof document === 'undefined') return { renderer: null, vendor: null };
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return { renderer: null, vendor: null };
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      if (!info) return { renderer: null, vendor: null };
      return {
        renderer: gl.getParameter(info.UNMASKED_RENDERER_WEBGL) as string,
        vendor: gl.getParameter(info.UNMASKED_VENDOR_WEBGL) as string,
      };
    } catch {
      return { renderer: null, vendor: null };
    }
  }

  async getVolumeStats(): Promise<VolumeStats | null> {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
    try {
      const estimate = await navigator.storage.estimate();
      if (estimate.quota === undefined || estimate.usage === undefined) return null;
      return {
        freeBytes: Math.max(0, estimate.quota - estimate.usage),
        totalBytes: estimate.quota,
        usedByAppBytes: estimate.usage,
        // Critical: this is an origin quota, not the disk. Tagged so
        // StorageManager cannot mistake it for real free space.
        source: 'origin-quota',
      };
    } catch {
      return null;
    }
  }

  isOnline(): boolean {
    return typeof navigator === 'undefined' ? false : navigator.onLine;
  }

  onConnectivityChange(handler: (online: boolean) => void): () => void {
    if (typeof window === 'undefined') return () => {};
    const onOnline = () => handler(true);
    const onOffline = () => handler(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }
}
