import type { CpuArchitecture, OperatingSystem } from '@hx/platform';

import type { ModelFootprint, Quantisation } from './resources.js';

/**
 * What a portable drive is actually carrying.
 *
 * The fit assessment in `resources.ts` answers "will this model run here"
 * about a model the machine already has. A portable drive asks the question
 * the other way round: several models are present, and exactly one should be
 * started. That needs the set to be declared rather than discovered, because
 * the choice has to be made before anything is loaded — a drive that found out
 * by trying would spend minutes and gigabytes learning what it could have been
 * told.
 *
 * Sizes here are the real file sizes of the weights, which the packaging step
 * verifies against the files on the drive. They are not estimates from the
 * parameter count: `estimateResidentBytes` prefers a measured size for exactly
 * this reason, and a catalogue is the one place a measured size is available
 * before loading.
 */
export interface CatalogueEntry {
  /** The runtime's own name for it, e.g. `llama3.1:8b`. */
  readonly id: string;
  /** What a person should see. */
  readonly label: string;
  readonly parameters: number;
  readonly quantisation: Quantisation;
  /** Measured size of the weights on disk, in bytes. */
  readonly diskBytes: number;
  /**
   * Where the weights live, relative to the drive's model directory.
   *
   * Relative because a drive has no fixed letter or mount point; resolving it
   * is `PathManager`'s job, not this catalogue's.
   */
  readonly path: string;
}

/** A build of the application itself, for one operating system and chip. */
export interface BuildEntry {
  readonly operatingSystem: OperatingSystem;
  /**
   * The instruction sets this build runs on natively.
   *
   * A list rather than one value because macOS universal binaries genuinely
   * carry both, and flattening that to a single architecture would mean either
   * shipping two copies or claiming one of them does not work.
   */
  readonly architectures: readonly CpuArchitecture[];
  readonly path: string;
  readonly diskBytes: number;
  /**
   * What the person has to do that they would not have to do for an installed
   * application. Null when there is nothing.
   *
   * This is not decoration. An unsigned macOS bundle run from removable media
   * is refused by Gatekeeper with a message that does not explain itself, and
   * a person who has not been warned concludes the drive is broken. Saying so
   * before they double-click costs one sentence.
   */
  readonly caveat: string | null;
}

export interface DriveCatalogue {
  readonly models: readonly CatalogueEntry[];
  readonly builds: readonly BuildEntry[];
}

/** The footprint of a catalogue entry, in the shape the fit assessment wants. */
export function footprintOf(entry: CatalogueEntry): ModelFootprint {
  return {
    parameters: entry.parameters,
    quantisation: entry.quantisation,
    diskBytes: entry.diskBytes,
  };
}

/** Total bytes a catalogue occupies, which is what decides the drive's size. */
export function catalogueBytes(catalogue: DriveCatalogue): number {
  const models = catalogue.models.reduce((sum, entry) => sum + entry.diskBytes, 0);
  const builds = catalogue.builds.reduce((sum, entry) => sum + entry.diskBytes, 0);
  return models + builds;
}

/**
 * The build this machine can actually execute, or null.
 *
 * Null is a real answer and the honest one for iOS: an iPhone cannot run a
 * desktop binary from a drive under any circumstances, and the operating
 * system is not going to change its mind about that. A caller that gets null
 * should offer the browser, not a download.
 *
 * An architecture of `unknown` matches a build that covers more than one, on
 * the grounds that a universal binary is correct either way; it does not match
 * a single-architecture build, because picking wrong there means either a
 * binary that will not start or one running under emulation at a fraction of
 * the speed with nothing on screen to explain why.
 */
export function buildFor(
  catalogue: DriveCatalogue,
  host: { operatingSystem: OperatingSystem; cpuArchitecture: CpuArchitecture },
): BuildEntry | null {
  const forThisSystem = catalogue.builds.filter(
    (build) => build.operatingSystem === host.operatingSystem,
  );
  if (forThisSystem.length === 0) return null;

  const exact = forThisSystem.find((build) => build.architectures.includes(host.cpuArchitecture));
  if (exact) return exact;

  if (host.cpuArchitecture === 'unknown') {
    return forThisSystem.find((build) => build.architectures.length > 1) ?? null;
  }

  return null;
}
