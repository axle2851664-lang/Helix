import type { CatalogueEntry, DriveCatalogue } from './catalogue.js';
import { catalogueBytes } from './catalogue.js';

/**
 * Does everything fit on the drive the user actually has?
 *
 * A separate question from whether a model fits in *memory*, and a harder one
 * to notice going wrong: memory pressure announces itself by being slow, while
 * a drive budget is only discovered when a copy fails at 94%.
 *
 * It is expressed as a check rather than a paragraph because a size written in
 * prose is a claim that rots. The figures in this repository have rotted twice
 * already — the dependency count in `docs/SECURITY.md` says so at length — and
 * a budget is exactly the kind of number that drifts one model at a time.
 */
export interface DriveBudget {
  /** Everything on the drive must come under this. */
  readonly totalBytes: number;
  /**
   * No single model may exceed this.
   *
   * A per-model ceiling as well as a total, because they fail differently. A
   * total that is exceeded can be fixed by carrying one less model; a single
   * model over the ceiling is wrong even alone, and is usually a sign that a
   * heavier quantisation was picked than intended.
   */
  readonly perModelBytes: number;
}

export type BudgetVerdict = 'fits' | 'tight' | 'over';

export interface BudgetAssessment {
  readonly verdict: BudgetVerdict;
  readonly usedBytes: number;
  readonly spareBytes: number;
  /** Models over the per-model ceiling, if any. */
  readonly oversizedModels: readonly CatalogueEntry[];
  /** One sentence. Always present. */
  readonly message: string;
}

/**
 * Within this fraction of the total, a budget is called tight rather than met.
 *
 * Not arbitrary: a drive with nothing spare has no room for the user's own
 * notes, files and profile, which is what the drive is for. Reporting "fits"
 * at 99% would be true and useless.
 */
const TIGHT_SHARE = 0.9;

function gigabytes(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

export function assessBudget(catalogue: DriveCatalogue, budget: DriveBudget): BudgetAssessment {
  const usedBytes = catalogueBytes(catalogue);
  const spareBytes = budget.totalBytes - usedBytes;
  const oversizedModels = catalogue.models.filter(
    (entry) => entry.diskBytes > budget.perModelBytes,
  );

  if (oversizedModels.length > 0) {
    const names = oversizedModels.map((entry) => entry.label).join(', ');
    return {
      verdict: 'over',
      usedBytes,
      spareBytes,
      oversizedModels,
      message: `${names} ${oversizedModels.length === 1 ? 'is' : 'are'} over the ${gigabytes(budget.perModelBytes)} limit for a single model.`,
    };
  }

  if (usedBytes > budget.totalBytes) {
    return {
      verdict: 'over',
      usedBytes,
      spareBytes,
      oversizedModels,
      message: `This comes to ${gigabytes(usedBytes)}, which is ${gigabytes(-spareBytes)} over the ${gigabytes(budget.totalBytes)} budget.`,
    };
  }

  if (usedBytes > budget.totalBytes * TIGHT_SHARE) {
    return {
      verdict: 'tight',
      usedBytes,
      spareBytes,
      oversizedModels,
      message: `This comes to ${gigabytes(usedBytes)} of ${gigabytes(budget.totalBytes)}, leaving only ${gigabytes(spareBytes)} for your own files.`,
    };
  }

  return {
    verdict: 'fits',
    usedBytes,
    spareBytes,
    oversizedModels,
    message: `This comes to ${gigabytes(usedBytes)} of ${gigabytes(budget.totalBytes)}, leaving ${gigabytes(spareBytes)} spare.`,
  };
}
