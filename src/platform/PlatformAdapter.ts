/**
 * The Victor platform boundary.
 *
 * Victor is being developed browser-first and will later be wrapped in a Tauri
 * shell (see docs/ARCHITECTURE.md, "Shell strategy"). Every capability that
 * differs between those two hosts is declared here, so feature code depends on
 * this interface and never on `window.__TAURI__` or on a browser global
 * directly. Swapping BrowserPlatform for TauriPlatform must not require
 * touching feature modules.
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
  /** True free-space figures for the volume Victor lives on. Browser: no. */
  diskStats: CapabilityStatus;
  /** Camera capture via getUserMedia. */
  camera: CapabilityStatus;
  /** Microphone capture via getUserMedia. */
  microphone: CapabilityStatus;
  /** WebGL2, required by the 3D viewer, Spatial Mode and Victor Earth. */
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
export interface HardwareProfile {
  logicalCores: number | null;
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

export interface VolumeStats {
  /** Bytes free on the volume holding Victor data. */
  freeBytes: number;
  /** Total size of that volume. */
  totalBytes: number;
  /** Bytes currently consumed by Victor itself. */
  usedByVictorBytes: number;
  /**
   * Whether these figures describe the real volume or a sandbox quota.
   * A browser reports its origin quota, which is NOT the disk. StorageManager
   * must not present a quota figure as though it were free disk space.
   */
  source: 'volume' | 'origin-quota';
}

/** A note read off disk, shaped to match what the graph builder takes. */
export interface VaultFile {
  path: string;
  fileName: string;
  content: string;
  sizeBytes: number;
}

export interface CatalogueRequest {
  /** Folders to catalogue. Nothing outside these is listed. */
  roots: readonly string[];
  /** Directory names never descended into, alongside hidden ones. */
  ignoredDirectories: readonly string[];
}

/** One file, as the catalogue knows it. There is no content field. */
export interface CatalogueFile {
  path: string;
  fileName: string;
  /** Lowercased, no dot. Empty when the file has none. */
  extension: string;
  sizeBytes: number;
  /** Milliseconds since the epoch, or 0 when unknown. */
  modifiedMs: number;
}

export interface FileCatalogue {
  files: readonly CatalogueFile[];
  /**
   * True when the scan hit its limit, so this is not everything.
   *
   * Reported rather than swallowed: a partial catalogue presented as
   * complete turns "I could not find your passport" into a lie.
   */
  truncated: boolean;
}

export interface VaultReadRequest {
  /** Folders to index. Nothing outside these is opened. */
  roots: readonly string[];
  /** Files above this are skipped rather than read. */
  maxFileBytes: number;
  /** Directory names never descended into, alongside hidden ones. */
  ignoredDirectories: readonly string[];
}

export interface PlatformAdapter {
  readonly kind: PlatformKind;
  readonly capabilities: PlatformCapabilities;

  /** Resolve hardware facts. Unknown values come back as null, never guessed. */
  getHardwareProfile(): Promise<HardwareProfile>;

  /**
   * Volume statistics for the Victor data location.
   * Returns null when the host cannot determine them at all.
   */
  getVolumeStats(): Promise<VolumeStats | null>;

  /**
   * Every indexable note under `roots`.
   *
   * The one filesystem capability Victor offers, and read-only by
   * construction: there is no counterpart that writes. A host that cannot
   * reach a filesystem returns an empty array rather than throwing, so a
   * caller can ask without first checking which host it is on.
   */
  readVaultDocuments(request: VaultReadRequest): Promise<VaultFile[]>;

  /**
   * Every file under `roots`, by name and size, with no content read.
   *
   * The counterpart to `readVaultDocuments`, and deliberately a separate
   * capability rather than an option on it. That one reads prose out of
   * notes; this one only establishes that a file exists and where. A
   * passport scan has no prose in it, and its name is the only handle
   * anyone has on it.
   *
   * Unfiltered by size or type on purpose: excluding the big ones and
   * the unreadable ones would exclude exactly the documents people go
   * looking for.
   */
  readFileCatalogue(request: CatalogueRequest): Promise<FileCatalogue>;

  /**
   * This user's home directory, or null where there is none to report.
   *
   * Only used to offer Documents, Desktop, Downloads and Pictures. Null
   * means the offer cannot be made - never a path to fall back on,
   * because a guessed home directory would point Victor at somebody
   * else's folders or at nothing.
   */
  homeDirectory(): Promise<string | null>;

  /** Current connectivity, used to drive ONLINE / OFFLINE / HYBRID (spec 27). */
  isOnline(): boolean;
  onConnectivityChange(handler: (online: boolean) => void): () => void;
}
