/**
 * @hx/platform — what the host can actually do, reported rather than assumed.
 *
 * Both applications ask the same questions of a host: how much memory is
 * there, is there a real filesystem, can this machine render WebGL2, how much
 * room is on the volume. The answers do not depend on which application is
 * asking, which is what makes this shareable. What it never contains is a
 * judgement about what to *do* with the answers — `@hx/storage` decides
 * whether a file fits, and each application's own AI layer decides whether a
 * model does.
 */
export type {
  PlatformKind,
  CapabilityStatus,
  PlatformCapabilities,
  HardwareProfile,
  OperatingSystem,
  CpuArchitecture,
  PlatformAdapter,
  VolumeStats,
} from './PlatformAdapter.js';

export { BrowserPlatform } from './BrowserPlatform.js';
export type { BrowserPlatformOptions } from './BrowserPlatform.js';
export { TauriPlatform, detectTauri, installRoot } from './TauriPlatform.js';
export type { TauriPlatformOptions } from './TauriPlatform.js';
