import type { HardwareProfile } from '@hx/platform';

import { assessFit, largestComfortableModel } from './resources.js';

/**
 * A shortlist of models worth suggesting, and why each one is on it.
 *
 * `largestComfortableModel` answers "what size suits this machine". It does
 * not answer "so which one should I fetch", and a size with no name is not
 * actionable — the person is left to go and research it, which is the part
 * they wanted help with.
 *
 * This is deliberately a **shortlist with reasons attached**, not a single
 * hard-coded default. Nothing in the engine is bound to any entry here: the
 * runtime takes whatever model it is given, the interface lets a person pick
 * any model they have, and removing this file would cost a suggestion and
 * nothing else. That is the line the brief draws — no hard-coding to one
 * model — and a recommendation stays on the right side of it as long as it
 * can be ignored.
 *
 * ## What is recorded, and why those fields
 *
 * `licence` is here because a model that cannot be redistributed cannot be
 * carried on a drive handed to someone else, and that is a property of the
 * licence rather than of the weights.
 *
 * `tools` is here because routing simple commands to native tools is only
 * half the design; the other half needs the model to be able to ask for one,
 * and models of this size differ enormously in whether they can.
 *
 * `vision` carries its own download. Noting it separately stops a 3.3 GB
 * model being planned as 3.3 GB when it is actually 6 GB with the projector.
 *
 * ## These figures move
 *
 * Every number here was measured against the publisher's own file rather
 * than read off a listing, after a listing-derived figure for this very model
 * turned out to be 3.3 GB against a real 2.55, and every one will go stale. `checkedOn` says when, so a reader can
 * weigh it rather than trust it, and the test alongside asserts the shape
 * rather than the rankings — a benchmark score baked into a test is a test
 * that fails for being out of date rather than for being wrong.
 */

export interface RecommendedModel {
  /** The tag to pull, as the runtime names it. */
  readonly tag: string;
  readonly label: string;
  /** Billions of parameters, as the publisher states them. */
  readonly parameters: number;
  /** Bytes of the default quantised build, without any extras. */
  readonly diskBytes: number;
  /** Extra bytes for image input, when it is a separate download. */
  readonly visionBytes: number | null;
  readonly licence: string;
  /** Whether the licence permits carrying the weights on a drive to others. */
  readonly redistributable: boolean;
  readonly tools: boolean;
  readonly contextTokens: number;
  /** One sentence on why it is on the list. */
  readonly why: string;
  /** When these details were last read from the publisher. */
  readonly checkedOn: string;
}

const GB = 1024 ** 3;

/**
 * The shortlist, smallest first.
 *
 * Short on purpose. A list of thirty is a research project handed back to the
 * person who asked for a recommendation.
 */
export const SHORTLIST: readonly RecommendedModel[] = [
  {
    tag: 'qwen3.5:4b',
    label: 'Qwen3.5 4B',
    parameters: 4.21,
    diskBytes: 2_740_937_888,
    visionBytes: Math.round(2.6 * GB),
    licence: 'Apache-2.0',
    redistributable: true,
    tools: true,
    contextTokens: 256_000,
    why: 'The strongest tool-calling of its size, and a licence that allows carrying it.',
    checkedOn: '2026-12-24',
  },
];

export interface Recommendation {
  /** The model to suggest. Null when nothing on the list suits this machine. */
  readonly model: RecommendedModel | null;
  /** The largest size that would suit, whether or not the list has one. */
  readonly comfortableParameters: number | null;
  readonly message: string;
}

/**
 * Suggest a model to fetch for this machine.
 *
 * Judged by `assessFit` against each candidate's **measured** download size,
 * not by comparing parameter counts against `largestComfortableModel`.
 *
 * The first version did compare counts, and it was wrong in a way worth
 * recording. `largestComfortableModel` returns a bucket from a fixed list —
 * 1, 2, 3, 4, 7, 8 and so on — because it exists to phrase a sentence like
 * "this machine suits about a 4B model". The shortlist records what
 * publishers actually state, and Qwen3.5 4B states 4.21B. So `4.21 <= 4` was
 * false and the one model on the list was never suggested to the machines it
 * was chosen for. Both functions were right; comparing their outputs was not.
 *
 * The bucket is still used, for the sentence it was built for.
 */
export function recommendFor(
  hardware: Pick<
    HardwareProfile,
    'totalMemoryBytes' | 'memoryIsApproximate' | 'availableMemoryBytes'
  >,
  shortlist: readonly RecommendedModel[] = SHORTLIST,
): Recommendation {
  const comfortable = largestComfortableModel(hardware);

  if (comfortable === null) {
    return {
      model: null,
      comfortableParameters: null,
      message:
        'There is no reading of this machine\u2019s memory, so there is nothing to base a suggestion on.',
    };
  }

  const suitable = [...shortlist]
    .filter((entry) => {
      const verdict = assessFit(
        { parameters: entry.parameters, quantisation: 'q4', diskBytes: entry.diskBytes },
        hardware,
      ).verdict;
      // `tight` counts: it runs, and saying so is more use than silence. A
      // model the machine has no room for at all does not.
      return verdict === 'comfortable' || verdict === 'tight';
    })
    .sort((a, b) => a.parameters - b.parameters);
  const model = suitable.at(-1) ?? null;

  if (model === null) {
    const smallest = [...shortlist].sort((a, b) => a.parameters - b.parameters)[0];
    return {
      model: null,
      comfortableParameters: comfortable,
      message:
        smallest === undefined
          ? 'There is nothing on the list to suggest.'
          : `This machine suits a model of about ${comfortable}B, and the smallest on the list is ${smallest.label}. Nothing here is small enough.`,
    };
  }

  return {
    model,
    comfortableParameters: comfortable,
    message: `${model.label} \u2014 ${model.why}`,
  };
}

/** What a person types to fetch it. */
export function fetchCommand(model: RecommendedModel): string {
  return `ollama pull ${model.tag}`;
}

/** Bytes to allow for it on a drive, image input included. */
export function carriedBytes(model: RecommendedModel): number {
  return model.diskBytes + (model.visionBytes ?? 0);
}
