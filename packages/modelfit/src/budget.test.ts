import { describe, expect, it } from 'vitest';

import { assessBudget, catalogueBytes } from '@hx/modelfit';
import type { DriveBudget, DriveCatalogue } from '@hx/modelfit';

const GB = 1024 ** 3;

/**
 * The budget the user set, in their own terms: under 20 GB for everything, and
 * about 8 GB or less for any one model.
 */
const BUDGET: DriveBudget = { totalBytes: 20 * GB, perModelBytes: 8 * GB };

/**
 * The drive as currently planned, with measured sizes rather than estimates.
 *
 * Model weights are the published 4-bit sizes: 4.9 GB for the 8B and 2.0 GB
 * for the 3B. They are carried **once**, not once per operating system —
 * GGUF weights are platform-independent, which is the single fact that makes
 * this budget comfortable rather than impossible.
 *
 * The runtime figures are the uncertain ones and are deliberately set at the
 * pessimistic end: a full inference runtime with GPU libraries is about a
 * gigabyte per operating system. If this test is the thing that fails when
 * those are measured for real, it has done its job.
 */
const PLANNED: DriveCatalogue = {
  models: [
    {
      id: 'llama3.1:8b',
      label: 'the 8B model',
      parameters: 8,
      quantisation: 'q4',
      diskBytes: 4.9 * GB,
      path: 'models/8b.gguf',
    },
    {
      id: 'llama3.2:3b',
      label: 'the 3B model',
      parameters: 3,
      quantisation: 'q4',
      diskBytes: 2.0 * GB,
      path: 'models/3b.gguf',
    },
  ],
  builds: [
    {
      operatingSystem: 'windows',
      architectures: ['x64'],
      path: 'bin/windows-x64',
      diskBytes: 1.1 * GB,
      caveat: 'Windows may warn that the publisher is unknown.',
    },
    {
      operatingSystem: 'macos',
      architectures: ['arm64', 'x64'],
      path: 'bin/macos-universal',
      diskBytes: 1.2 * GB,
      caveat: 'macOS blocks unsigned applications from removable media until allowed.',
    },
    {
      operatingSystem: 'linux',
      architectures: ['x64'],
      path: 'bin/linux-x64',
      diskBytes: 1.1 * GB,
      caveat: null,
    },
  ],
};

describe('the drive budget', () => {
  /**
   * The headline, and the reason this file exists: the plan as it stands fits
   * the budget with room to spare. If a later change breaks that, this fails
   * before anyone tries to copy it onto a drive.
   */
  it('fits the plan into the budget with room for the user', () => {
    const assessment = assessBudget(PLANNED, BUDGET);
    expect(assessment.verdict).toBe('fits');
    expect(assessment.usedBytes / GB).toBeCloseTo(10.3, 1);
    expect(assessment.spareBytes / GB).toBeGreaterThan(9);
  });

  it('keeps every single model under the per-model ceiling', () => {
    const assessment = assessBudget(PLANNED, BUDGET);
    expect(assessment.oversizedModels).toEqual([]);
    for (const model of PLANNED.models) {
      expect(model.diskBytes).toBeLessThanOrEqual(BUDGET.perModelBytes);
    }
  });

  /**
   * The weights are carried once for all three operating systems, which is
   * what makes the budget comfortable. GGUF is platform-independent, so this
   * costs nothing to get right and a great deal to get wrong.
   *
   * Carrying them twice does not break the 20 GB budget — it comes to 17.2 GB
   * — and that is precisely why it would go unnoticed. What it destroys is the
   * headroom: the spare room for the user's own notes and files drops from
   * nearly 10 GB to under 3. So the assertion is about the headroom, not the
   * verdict, because the verdict would not have caught it.
   */
  it('carries the weights once rather than once per operating system', () => {
    const weights = PLANNED.models.reduce((sum, model) => sum + model.diskBytes, 0);
    const duplicated = { ...PLANNED, models: [...PLANNED.models, ...PLANNED.models] };
    expect(catalogueBytes(duplicated) - catalogueBytes(PLANNED)).toBeCloseTo(weights, -6);

    const after = assessBudget(duplicated, BUDGET);
    expect(after.spareBytes / GB).toBeLessThan(3);
    expect(assessBudget(PLANNED, BUDGET).spareBytes / GB).toBeGreaterThan(9);
  });

  /**
   * The trim, costed. Three full runtimes are 3.4 GB of the 10.3, for software
   * that is substantially the same code three times over. One small
   * self-contained inference binary per platform is tens of megabytes.
   */
  it('shows what replacing the three runtimes would save', () => {
    const slim: DriveCatalogue = {
      ...PLANNED,
      builds: PLANNED.builds.map((build) => ({ ...build, diskBytes: 0.15 * GB })),
    };
    const before = assessBudget(PLANNED, BUDGET);
    const after = assessBudget(slim, BUDGET);
    expect((before.usedBytes - after.usedBytes) / GB).toBeGreaterThan(2.5);
    expect(after.usedBytes / GB).toBeLessThan(7.5);
  });

  /**
   * And the headroom is real: with 9 GB spare the 8B could be carried at a
   * better quantisation than 4-bit and still fit, which is a quality gain
   * inside the budget rather than a compromise against it.
   */
  it('leaves room to carry the larger model at a better quantisation', () => {
    const better: DriveCatalogue = {
      ...PLANNED,
      // q6_K of an 8B is about 6.6 GB — still under the 8 GB per-model limit.
      models: PLANNED.models.map((model) =>
        model.id === 'llama3.1:8b'
          ? { ...model, quantisation: 'q8' as const, diskBytes: 6.6 * GB }
          : model,
      ),
    };
    const assessment = assessBudget(better, BUDGET);
    expect(assessment.oversizedModels).toEqual([]);
    expect(assessment.verdict).not.toBe('over');
  });

  describe('when it does not fit', () => {
    it('names the model that is over the single-model ceiling', () => {
      const heavy: DriveCatalogue = {
        ...PLANNED,
        models: [{ ...PLANNED.models[0]!, label: 'the 70B model', diskBytes: 40 * GB }],
      };
      const assessment = assessBudget(heavy, BUDGET);
      expect(assessment.verdict).toBe('over');
      expect(assessment.message).toContain('the 70B model');
      expect(assessment.message).toContain('8.0 GB');
    });

    it('says how far over the total it is, not merely that it is over', () => {
      const crowded: DriveCatalogue = {
        ...PLANNED,
        builds: PLANNED.builds.map((build) => ({ ...build, diskBytes: 5 * GB })),
      };
      const assessment = assessBudget(crowded, BUDGET);
      expect(assessment.verdict).toBe('over');
      expect(assessment.message).toMatch(/over the 20\.0 GB budget/);
    });

    /**
     * A drive with nothing spare is not a drive that fits. The whole point is
     * to carry the user's own notes and files too, so reporting success at 99%
     * full would be true and useless.
     */
    it('calls a nearly-full drive tight rather than fitting', () => {
      const nearly: DriveCatalogue = {
        ...PLANNED,
        builds: PLANNED.builds.map((build) => ({ ...build, diskBytes: 3.8 * GB }),),
      };
      const assessment = assessBudget(nearly, BUDGET);
      expect(assessment.verdict).toBe('tight');
      expect(assessment.message).toContain('for your own files');
    });
  });
});
