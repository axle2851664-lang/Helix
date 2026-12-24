import type { HardwareProfile } from '@hx/platform';

import type { BuildEntry, CatalogueEntry, DriveCatalogue } from './catalogue.js';
import { buildFor, footprintOf } from './catalogue.js';
import type { FitAssessment, FitVerdict } from './resources.js';
import { assessFit } from './resources.js';

/**
 * Choose which of the carried models to start on this machine.
 *
 * The brief for this was "scan what type of computer it is and send out the
 * model that fits that computer best". The first half of that sentence is a
 * trap worth naming: what a machine *is* — its make, its model number, its
 * marketing tier — predicts almost nothing about what it can run. The five
 * largest PC makers each sell machines from four gigabytes of memory to a
 * hundred and twenty-eight, and two laptops with the same badge and the same
 * year can differ by a factor of eight in the only number that matters here.
 *
 * So the choice is made on the specifications actually measured — free memory
 * first, then total memory, then the instruction set — and never on a name. An
 * identifier would need a lookup table that is wrong the week a new model
 * ships and cannot be corrected from a drive that is offline.
 *
 * Not to be confused with `largestComfortableModel`, which answers a different
 * question: what size of model *would* suit this machine, for recommending a
 * download. This function chooses among specific files that are already
 * present, and so works from their measured sizes rather than an estimate from
 * a parameter count. Both are wanted; collapsing them would lose the measured
 * figure, which is the better one wherever it exists.
 *
 * There is one exception, and it is about the *binary* rather than the model:
 * an Apple Silicon Mac and an Intel Mac need different builds, and that is a
 * genuine architectural fact rather than a brand. `buildFor` handles it.
 */
export interface ModelChoice {
  /** The model to start. Null when nothing carried will run here. */
  readonly entry: CatalogueEntry | null;
  /** The assessment behind the choice. Null when the catalogue was empty. */
  readonly fit: FitAssessment | null;
  /**
   * Models rejected, and why, largest first.
   *
   * Kept because the interesting question when a machine gets the small model
   * is "why not the big one", and the answer should be on hand rather than
   * recomputed. It is also what makes the choice auditable: a user can see the
   * reasoning rather than be told to trust it.
   */
  readonly rejected: ReadonlyArray<{ entry: CatalogueEntry; fit: FitAssessment }>;
  /** One sentence, always present, suitable for showing a person. */
  readonly message: string;
}

/**
 * Verdicts that mean "start this one", best first.
 *
 * `tight` is included deliberately. A model assessed as tight does run; it
 * runs with less headroom than one would like. Excluding it would mean a
 * machine that can just about manage the larger model is given the smaller one
 * instead, which is the wrong trade when the larger one is the reason the
 * drive carries two.
 *
 * `not-right-now` is excluded, and that is the distinction the fit assessment
 * was rebuilt to express: the memory exists but is spoken for at this instant.
 * Starting a model into that is how a machine appears to hang.
 */
const ACCEPTABLE: readonly FitVerdict[] = ['comfortable', 'tight'];

/**
 * How much of the machine to take.
 *
 * `use-what-fits` is the original behaviour and the default: the drive
 * carries the larger model in order to use it, so a machine that can just
 * about manage it gets it rather than being quietly stepped down.
 *
 * `leave-room` prefers the largest **comfortable** model and only accepts a
 * tight one when nothing comfortable exists. It is for the case the first
 * rule was not written against: a drive plugged into somebody else's
 * computer. `tight` means, in the assessment's own words, that little else
 * will run comfortably beside it — which is a reasonable trade on your own
 * machine and bad manners on a borrowed one, where the owner is still using
 * it for something.
 *
 * Neither is right in general, which is why this is an argument rather than a
 * revised default. The caller is the only one that knows whose computer it is.
 */
export type Headroom = 'use-what-fits' | 'leave-room';

export interface SelectOptions {
  readonly headroom?: Headroom;
}

function gigabytes(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

/**
 * Pick the largest model that fits, with its reasoning.
 *
 * Largest first, stopping at the first acceptable verdict: capability rises
 * with parameter count and there is no reason to run a smaller model on a
 * machine that can hold a bigger one.
 */
export function selectModel(
  catalogue: DriveCatalogue,
  hardware: HardwareProfile,
  options: SelectOptions = {},
): ModelChoice {
  const bySize = [...catalogue.models].sort((a, b) => b.parameters - a.parameters);

  if (bySize.length === 0) {
    return {
      entry: null,
      fit: null,
      rejected: [],
      message: 'There are no models on this drive to choose from.',
    };
  }

  const rejected: Array<{ entry: CatalogueEntry; fit: FitAssessment }> = [];

  /**
   * With `leave-room`, take comfortable over large.
   *
   * Done as a first pass rather than by narrowing `ACCEPTABLE`, so that when
   * nothing is comfortable the loop below still finds a tight fit. Narrowing
   * would have turned "no comfortable model" into "no model", which on a
   * modest machine is the difference between a slow assistant and none.
   */
  if (options.headroom === 'leave-room') {
    for (const entry of bySize) {
      const fit = assessFit(footprintOf(entry), hardware);
      if (fit.verdict === 'comfortable') {
        const larger = bySize.indexOf(entry);
        const because =
          larger === 0
            ? `${entry.label} is the largest model on this drive`
            : `${entry.label} is the largest that runs here with room to spare, and this is not your computer`;
        return { entry, fit, rejected: [], message: `${because}. ${fit.message}` };
      }
    }
  }

  for (const entry of bySize) {
    const fit = assessFit(footprintOf(entry), hardware);
    if (ACCEPTABLE.includes(fit.verdict)) {
      const smaller = bySize.length - rejected.length - 1;
      const because =
        rejected.length === 0
          ? `${entry.label} is the largest model on this drive`
          : `${entry.label} is the largest of the ${bySize.length} that will run here`;
      const andSmaller = smaller > 0 ? `, and there ${smaller === 1 ? 'is' : 'are'} ${smaller} smaller if this one proves heavy` : '';
      return {
        entry,
        fit,
        rejected,
        message: `${because}${andSmaller}. ${fit.message}`,
      };
    }
    rejected.push({ entry, fit });
  }

  /**
   * Nothing fits. Which kind of nothing matters: a machine that is merely busy
   * can be helped by closing something, and a machine that is too small cannot
   * be helped at all. Telling a person to close applications when it would not
   * help is worse than saying nothing.
   */
  const anyMomentary = rejected.some(({ fit }) => fit.verdict === 'not-right-now');
  const smallest = rejected[rejected.length - 1];
  const needed = smallest?.fit.estimatedBytes;

  return {
    entry: null,
    fit: smallest?.fit ?? null,
    rejected,
    message: anyMomentary
      ? `Nothing on this drive will start right now. The smallest model needs about ${needed === null || needed === undefined ? 'more memory than is free' : gigabytes(needed)}, and this machine has the memory but is using it. Closing a few things should be enough.`
      : `This machine does not have the memory for any model on this drive; the smallest needs about ${needed === null || needed === undefined ? 'more than is available' : gigabytes(needed)}. It can still reach a model over the network when there is a connection.`,
  };
}

/**
 * What this machine actually gets: a build, a model, and one honest sentence.
 *
 * `buildFor` and `selectModel` answer independently, and asking them separately
 * produced a wrong answer the first time this was tabulated: a phone was
 * reported as getting the smaller model while getting no build at all. Both
 * halves were right and the pair was a promise the drive cannot keep — there is
 * nothing on it to run a model *with* on that device.
 *
 * So the two are composed here, and the composition is the part that gets used.
 * A caller that wants only one half can still have it; a caller that wants to
 * tell a person what will happen should use this, because what will happen
 * depends on both.
 */
export interface HostPlan {
  readonly build: BuildEntry | null;
  /** Null when no model will run, *or* when there is nothing here to run it. */
  readonly model: CatalogueEntry | null;
  readonly fit: FitAssessment | null;
  readonly message: string;
}

export function planForHost(
  catalogue: DriveCatalogue,
  hardware: HardwareProfile,
  options: SelectOptions = {},
): HostPlan {
  const build = buildFor(catalogue, hardware);

  if (build === null) {
    /**
     * No build means no local model, whatever the memory says. A phone has
     * plenty of memory by the arithmetic and cannot execute anything from a
     * drive; saying "the 3B, tight" there would be true about the memory and
     * false about everything else.
     */
    return {
      build: null,
      model: null,
      fit: null,
      message:
        hardware.operatingSystem === 'ios' || hardware.operatingSystem === 'android'
          ? 'This drive cannot run anything on a phone or tablet — the operating system will not execute a program from it. Open the web version instead.'
          : 'This drive has no build for this machine, so nothing on it will start here. The web version will still work.',
    };
  }

  const choice = selectModel(catalogue, hardware, options);
  return {
    build,
    model: choice.entry,
    fit: choice.fit,
    message: choice.message,
  };
}
