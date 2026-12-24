import { planForHost } from '@hx/modelfit';
import type { DriveBudget, DriveCatalogue, HostPlan } from '@hx/modelfit';
import type { HardwareProfile } from '@hx/platform';

/**
 * What the drive carries, and why these three.
 *
 * One model is the wrong answer to "plug it into any computer". A 4B is
 * unusable on a thin laptop and a waste of a workstation, and which machine
 * the drive meets next is not knowable when it is packed. So it carries a
 * ladder and `selectModel` picks the largest rung that the machine in front
 * of it will actually run — a decision made from measured memory at the
 * moment of plugging in, never from a model name or a brand.
 *
 * ## Why these rungs
 *
 * One family, so the licence is one licence, the prompt format is one format,
 * and a person who moves between rungs meets the same model behaving
 * differently in size rather than two models behaving differently in kind.
 *
 * The gaps are deliberate. Rungs a gigabyte apart would spend drive space to
 * express a distinction no one can feel; these three land on genuinely
 * different machines:
 *
 * | rung | on disk | resident | the machine it is for |
 * |---|---|---|---|
 * | 0.8B | 0.50 GB | ~0.6 GB | a thin or old laptop |
 * | 4B   | 2.55 GB | ~3.2 GB | an ordinary laptop |
 * | 9B   | 5.29 GB | ~6.6 GB | a good laptop or a desktop |
 *
 * ## What is deliberately not carried
 *
 * **Image input.** Qwen3.5 4B's vision projector is a separate 2.6 GB — most
 * of another rung — for a capability a note-taking assistant rarely needs. It
 * is an option, not a default, and the budget assessment is what should
 * decide it rather than enthusiasm.
 *
 * **Anything above 9B.** The next rung up is 27B, which at 4-bit is far past
 * what the drive can hold alongside three others, and the machines that could
 * run it are the machines most likely to have their own Ollama already.
 *
 * ## The sizes
 *
 * Measured against the publisher's own files on 2026-12-24, by asking the
 * host how large each one is — not read off a listing and not recalled.
 *
 * That distinction earned its keep immediately. The first version of this
 * file took its figures from third-party listings and **every one of them
 * was too high**: 1.3 against 0.50, 3.3 against 2.55, 6.6 against 5.29, for a
 * catalogue of 11.2 GB that is really 8.34. The numbers were not wild, which
 * is what made them worth checking rather than trusting.
 *
 * They will still go stale when the publisher re-quantises. `assessBudget` is
 * what catches a figure revised upwards, and the pack script verifies each
 * file's SHA-256, which catches one revised at all.
 */

const GB = 1024 ** 3;

/** Where the weights sit on the drive. */
export const MODELS_DIR = 'models';

/** Where the per-platform runtime binaries sit. */
export const BUILDS_DIR = 'bin';

/**
 * The drive's total budget.
 *
 * 20 GB is the working figure for the stick this was designed around. It is
 * here as a named constant so the assessment is against a stated number
 * rather than a guess buried in a test.
 */
export const DRIVE_BUDGET_BYTES = 20 * GB;

/**
 * Held back for everything that is not a model.
 *
 * The application, the profile, the helper binaries (measured at about
 * 105 MB across five platforms), and room for what accumulates between
 * handovers — which `ACCUMULATION_CAP_BYTES` caps at 256 MB. Two gigabytes is
 * generous against those figures, and being generous here is cheap next to
 * discovering on someone else's computer that the drive is full.
 */
export const DRIVE_RESERVE_BYTES = 2 * GB;

/**
 * The budget the models are measured against.
 *
 * The reserve is subtracted from the total rather than passed alongside it,
 * because `DriveBudget` has no field for one — and discovering that was the
 * point of expressing this as a typed value. The first version handed
 * `assessBudget` a `reserveBytes` it does not take: the tests passed, because
 * an extra property is ignored at runtime, and the 2 GB was never actually
 * held back. A reserve that only exists in a comment is not a reserve.
 *
 * `perModelBytes` is a separate ceiling because the two fail differently. A
 * total that is exceeded is fixed by carrying one model fewer; a single model
 * over the ceiling is wrong even alone, and usually means a heavier
 * quantisation was fetched than intended. Eight gigabytes sits above the
 * largest rung at 6.6 GB and below the 8-bit build of it, which is exactly
 * the mistake it should catch.
 */
export const DRIVE_BUDGET: DriveBudget = {
  totalBytes: DRIVE_BUDGET_BYTES - DRIVE_RESERVE_BYTES,
  perModelBytes: 8 * GB,
};

export const CARRIED_MODELS = [
  {
    id: 'qwen3.5-0.8b',
    label: 'Qwen3.5 0.8B',
    parameters: 0.8,
    quantisation: 'q4' as const,
    diskBytes: 532_517_120,
    path: `${MODELS_DIR}/qwen3.5-0.8b-q4_k_m.gguf`,
  },
  {
    id: 'qwen3.5-4b',
    label: 'Qwen3.5 4B',
    parameters: 4.21,
    quantisation: 'q4' as const,
    diskBytes: 2_740_937_888,
    path: `${MODELS_DIR}/qwen3.5-4b-q4_k_m.gguf`,
  },
  {
    id: 'qwen3.5-9b',
    label: 'Qwen3.5 9B',
    parameters: 9,
    quantisation: 'q4' as const,
    diskBytes: 5_680_522_464,
    path: `${MODELS_DIR}/qwen3.5-9b-q4_k_m.gguf`,
  },
] as const;

/**
 * The runtime binaries, one per platform the drive claims to start on.
 *
 * Sizes measured by building them, not estimated. Windows on ARM is listed
 * because the helper builds for it cleanly; whether the whole application
 * does is a separate question and not one this file should imply an answer
 * to.
 *
 * Every one carries a caveat, and none of them is decoration. All three
 * platforms treat an unsigned binary on removable media as suspicious, each
 * in its own way, and a person who has not been warned concludes the drive
 * is broken rather than that the operating system is being careful. Saying so
 * before they double-click costs one sentence.
 */
export const CARRIED_BUILDS = [
  {
    operatingSystem: 'windows' as const,
    architectures: ['x64', 'arm64'] as const,
    path: `${BUILDS_DIR}/windows`,
    diskBytes: Math.round(41.9 * 1024 ** 2),
    caveat:
      'Windows will warn that it does not recognise the publisher. The warning is correct — these builds are unsigned — and the way past it is "More info", then "Run anyway".',
  },
  {
    operatingSystem: 'macos' as const,
    architectures: ['arm64', 'x64'] as const,
    path: `${BUILDS_DIR}/macos`,
    diskBytes: Math.round(41.5 * 1024 ** 2),
    caveat:
      'macOS refuses unsigned applications run from a removable drive, with a message that does not explain itself. Right-click and choose Open, then confirm, and it will start from then on.',
  },
  {
    operatingSystem: 'linux' as const,
    architectures: ['x64'] as const,
    path: `${BUILDS_DIR}/linux`,
    diskBytes: Math.round(21.7 * 1024 ** 2),
    caveat:
      'A drive formatted for Windows carries no Unix permissions, so the file arrives without its executable bit. `chmod +x` on the copy, or run it from a copy on the machine.',
  },
] as const;

/** The catalogue as the drive's config records it. */
export function carriedCatalogue(): DriveCatalogue {
  return { models: [...CARRIED_MODELS], builds: [...CARRIED_BUILDS] };
}

/**
 * The vision projector, as an option rather than a default.
 *
 * Named so the choice to leave it off is visible and reversible, instead of
 * being an absence nobody can see.
 */
export const OPTIONAL_VISION = {
  forModel: 'qwen3.5-4b',
  diskBytes: Math.round(2.6 * GB),
  path: `${MODELS_DIR}/qwen3.5-4b-mmproj.gguf`,
} as const;

/**
 * What this drive will start on the machine in front of it.
 *
 * `leave-room`, always, and that is the policy this whole file exists to
 * express. A drive gets plugged into other people's computers, and `tight`
 * means — in the fit assessment's own words — that little else will run
 * comfortably beside it. Taking a machine to its limit is a fair trade on
 * your own desk and a rude one on someone else's, where the owner is still
 * working. A smaller model that leaves the laptop usable is the better guest,
 * and when nothing is comfortable it still takes the tight fit rather than
 * refusing to speak.
 */
export function planForThisMachine(hardware: HardwareProfile): HostPlan {
  return planForHost(carriedCatalogue(), hardware, { headroom: 'leave-room' });
}

/**
 * The drive's own `config/drive.json`, generated rather than hand-kept.
 *
 * Two copies of a catalogue — one in this file and one typed into JSON on a
 * stick — is one copy too many: they agree the day they are written and drift
 * every day after. Generating it means the drive's contents and the code's
 * belief about them cannot disagree, and `readCatalogue` is what checks the
 * file still says what this wrote.
 */
export function driveConfigJson(options: {
  appVersion: string;
  driveLabel?: string | null;
}): string {
  return `${JSON.stringify(
    {
      formatVersion: 1,
      appVersion: options.appVersion,
      driveLabel: options.driveLabel ?? null,
      catalogue: carriedCatalogue(),
    },
    null,
    2,
  )}\n`;
}

/**
 * Read a catalogue back off a drive, trusting none of it.
 *
 * A file on removable media is a file that has been through a filesystem that
 * may not have flushed, a copy that may not have finished, and possibly a
 * text editor. Returning null for anything unexpected lets the caller say the
 * drive is unreadable, which is true and actionable; believing a half-written
 * entry would mean trying to load a model that is not there.
 */
export function readCatalogue(raw: string): DriveCatalogue | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;

  const catalogue = (parsed as Record<string, unknown>)['catalogue'];
  if (typeof catalogue !== 'object' || catalogue === null) return null;

  const { models, builds } = catalogue as Record<string, unknown>;
  if (!Array.isArray(models) || !Array.isArray(builds)) return null;
  if (!models.every(isModel) || !builds.every(isBuild)) return null;

  return { models, builds } as DriveCatalogue;
}

function isModel(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry['id'] === 'string' &&
    typeof entry['label'] === 'string' &&
    typeof entry['parameters'] === 'number' &&
    typeof entry['path'] === 'string' &&
    typeof entry['diskBytes'] === 'number' &&
    entry['diskBytes'] > 0
  );
}

function isBuild(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry['operatingSystem'] === 'string' &&
    Array.isArray(entry['architectures']) &&
    typeof entry['path'] === 'string' &&
    typeof entry['diskBytes'] === 'number'
  );
}
