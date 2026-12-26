/**
 * @hx/storage — the storage primitives Victor and Axum both need.
 *
 * What belongs here: path algebra, key-value persistence, and the arithmetic
 * of "how much room is left". All of it is pure or host-agnostic, and none of
 * it knows which application is calling. What does NOT belong here is the
 * wiring that decides *what* gets stored: Victor's own StorageManager stays in
 * the application, because it reaches into projects, conversations, memory and
 * the knowledge index, which are Victor's, not Axum's.
 */
export {
  WORKSPACE_DIRECTORIES,
  normalizePath,
  joinPath,
  PathManager,
} from './PathManager.js';
export type { WorkspaceDirectory, PathManagerOptions } from './PathManager.js';

export { MemoryKeyValueStore } from './KeyValueStore.js';
export type { KeyValueStore } from './KeyValueStore.js';
export { IndexedDbStore } from './IndexedDbStore.js';
export type { IndexedDbStoreOptions } from './IndexedDbStore.js';

export { inspectDatabase, importFrom } from './importFrom.js';
export type { DatabaseContents, ImportOutcome, ImportOptions } from './importFrom.js';

export type { VolumeStats } from './volume.js';

export {
  BYTES_PER_GB,
  gigabytesToBytes,
  formatBytes,
  headroom,
  admit,
  fillRatio,
  pressure,
  pressureNotice,
  PRESSURE_THRESHOLDS,
} from './budget.js';
export type { HeadroomBasis, Headroom, BudgetState, Admission, Pressure } from './budget.js';

export {
  assessDiskPressure,
  thresholdWarning,
  TOO_LATE_TO_HELP_BYTES,
} from './pressure.js';
export type { PressureLevel, PressureAssessment } from './pressure.js';
