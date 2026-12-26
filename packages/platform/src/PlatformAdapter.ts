import type { VolumeStats } from '@hx/storage';

/**
 * The host boundary.
 *
 * Victor is developed browser-first and wrapped in a Tauri shell (see
 * docs/ARCHITECTURE.md, "Shell strategy"); AXUM is a portable desktop
 * application on the same shell. Every capability that differs between those
 * hosts is declared here, so feature code depends on this interface and never
 * on `window.__TAURI__` or on a browser global directly. Swapping
 * BrowserPlatform for TauriPlatform must not require touching feature
 * modules.
 *
 * Honesty rules baked into the shape of this interface (spec rules 1 and 15):
 *
 * - Capabilities are *reported*, never assumed. `capabilities` describes what
 *   this host can actually do right now.
 * - Anything unavailable must say so. There are no stub implementations that
 *   pretend to succeed.
 * - Values the host genuinely cannot determine are `null`, never a guess. A
 *   fabricated "8 GB VRAM" is worse than an honest `null`.
 */

export type PlatformKind = 'browser' | 'tauri';

/** Why a capability is missing, so the UI can explain rather than just grey out. */
export interface CapabilityStatus {
  available: boolean;
  /** Human-readable reason, present only when `available` is false. */
  reason?: string;
}

export interface PlatformCapabilities {
  /** Real filesystem paths and arbitrary read/write. Browser: no. Tauri: yes. */
  filesystem: CapabilityStatus;
  /** True free-space figures for the volume the workspace lives on. Browser: no. */
  diskStats: CapabilityStatus;
  /** Camera capture via getUserMedia. */
  camera: CapabilityStatus;
  /** Microphone capture via getUserMedia. */
  microphone: CapabilityStatus;
  /** WebGL2, required by anything that renders in 3D. */
  webgl2: CapabilityStatus;
  /** Spawning external processes, e.g. a local inference server. Browser: no. */
  processSpawn: CapabilityStatus;
  /** Safe-eject / removable-media control (spec 28). Browser: no. */
  removableMedia: CapabilityStatus;
}

/**
 * Hardware facts used to decide whether a local model may be offered at all
 * (spec 28: "Do not claim that every AI model can run on every computer").
 * Every field is nullable because a browser host genuinely cannot measure most
 * of them, and reporting `null` is required rather than estimating.
 */
/**
 * The operating system family, as far as the host will say.
 *
 * Not a brand and not a version. What a caller actually does with this is
 * choose a binary or a file layout, and those differ by family, not by
 * edition: Windows 10 and 11 take the same executable.
 */
export type OperatingSystem = 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'unknown';

/**
 * The CPU instruction set.
 *
 * `arm64` and `x64` need different binaries and, on macOS, different builds
 * entirely. A browser usually cannot tell - Safari on Apple Silicon reports
 * an Intel platform string on purpose - so this is `unknown` far more often
 * than the operating system is, and that is the honest answer rather than a
 * guess from a user-agent string.
 */
export type CpuArchitecture = 'x64' | 'arm64' | 'x86' | 'unknown';

export interface HardwareProfile {
  logicalCores: number | null;
  /**
   * Which operating system family this is.
   *
   * Added for the portable case: a drive carrying builds for three systems has
   * to know which one it woke up on before it can start anything.
   */
  operatingSystem: OperatingSystem;
  /** Which instruction set. `unknown` from a browser more often than not. */
  cpuArchitecture: CpuArchitecture;
  /** Total system RAM in bytes. Browsers expose at best a coarse, capped hint. */
  totalMemoryBytes: number | null;
  /** True when `totalMemoryBytes` is an approximation rather than a real reading. */
  memoryIsApproximate: boolean;
  /**
   * Memory free right now. Null where the host cannot measure it.
   *
   * Kept separate from the total because they answer different questions, and
   * only this one decides whether a model will actually run rather than swap.
   */
  availableMemoryBytes: number | null;
  gpuRenderer: string | null;
  gpuVendor: string | null;
  /** Dedicated VRAM in bytes. Not measurable from a browser; expect null. */
  vramBytes: number | null;
}

/**
 * Re-exported from the storage package, which owns the type: an adapter
 * reports volume figures, but the arithmetic on them is storage's. Kept
 * re-exported here so adapters and their callers import it from the interface
 * they implement rather than reaching across to storage for one field.
 */
export type { VolumeStats } from '@hx/storage';

export interface PlatformAdapter {
  readonly kind: PlatformKind;
  readonly capabilities: PlatformCapabilities;

  /** Resolve hardware facts. Unknown values come back as null, never guessed. */
  getHardwareProfile(): Promise<HardwareProfile>;

  /**
   * Volume statistics for the workspace's data location.
   * Returns null when the host cannot determine them at all.
   */
  getVolumeStats(): Promise<VolumeStats | null>;

  /** Current connectivity, used to drive ONLINE / OFFLINE / HYBRID (spec 27). */
  isOnline(): boolean;
  onConnectivityChange(handler: (online: boolean) => void): () => void;
}
