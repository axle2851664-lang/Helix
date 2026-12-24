import { assessBudget, buildFor, catalogueBytes, selectModel } from '@hx/modelfit';
import type { HardwareProfile } from '@hx/platform';
import { describe, expect, it } from 'vitest';

import {
  CARRIED_BUILDS,
  CARRIED_MODELS,
  DRIVE_BUDGET,
  DRIVE_BUDGET_BYTES,
  DRIVE_RESERVE_BYTES,
  OPTIONAL_VISION,
  carriedCatalogue,
  driveConfigJson,
  planForThisMachine,
  readCatalogue,
} from './manifest.js';

const GB = 1024 ** 3;

function machine(
  totalGB: number,
  freeGB: number,
  rest: Partial<HardwareProfile> = {},
): HardwareProfile {
  return {
    logicalCores: 8,
    operatingSystem: 'linux',
    cpuArchitecture: 'x64',
    totalMemoryBytes: totalGB * GB,
    memoryIsApproximate: false,
    availableMemoryBytes: freeGB * GB,
    gpuRenderer: null,
    gpuVendor: null,
    vramBytes: null,
    ...rest,
  };
}

describe('it fits on the drive', () => {
  /**
   * The test that catches a revised download size before it fills someone's
   * stick. The figures were read off the publisher's pages and will go stale;
   * this is what makes that a build failure rather than a surprise.
   */
  it('fits the budget with room reserved for everything else', () => {
    const assessment = assessBudget(carriedCatalogue(), DRIVE_BUDGET);
    expect(assessment.verdict).toBe('fits');
    expect(assessment.oversizedModels).toEqual([]);
  });

  it('leaves real room rather than only just fitting', () => {
    const used = catalogueBytes(carriedCatalogue());
    expect(DRIVE_BUDGET.totalBytes - used).toBeGreaterThan(5 * GB);
  });

  /**
   * The reserve has to be real. An earlier version passed `assessBudget` a
   * `reserveBytes` field it does not have: the tests passed, because an extra
   * property is ignored, and nothing was held back at all.
   */
  it('actually holds the reserve back', () => {
    expect(DRIVE_BUDGET.totalBytes).toBe(DRIVE_BUDGET_BYTES - DRIVE_RESERVE_BYTES);
  });

  /** A single model over the ceiling is wrong even when it is the only one. */
  it('refuses a model that is oversized on its own', () => {
    const heavy = assessBudget(
      { models: [{ ...CARRIED_MODELS[0], diskBytes: 11 * GB }], builds: [] },
      DRIVE_BUDGET,
    );
    expect(heavy.oversizedModels).toHaveLength(1);
  });

  /**
   * Image input is most of another rung for a capability a note-taking
   * assistant rarely needs. It is left off deliberately — but it has to be
   * affordable, or calling it "optional" is a fiction.
   */
  it('could still carry the vision projector if asked to', () => {
    const withVision = carriedCatalogue();
    const assessment = assessBudget(
      {
        ...withVision,
        models: [
          ...withVision.models,
          {
            id: 'vision',
            label: 'image input',
            parameters: 0,
            quantisation: 'q4',
            diskBytes: OPTIONAL_VISION.diskBytes,
            path: OPTIONAL_VISION.path,
          },
        ],
      },
      DRIVE_BUDGET,
    );
    expect(assessment.verdict).not.toBe('over');
  });
});

describe('each machine gets the rung it can actually run', () => {
  /** The whole point of carrying a ladder rather than one model. */
  it('gives a thin laptop the smallest, and a desktop the largest', () => {
    expect(selectModel(carriedCatalogue(), machine(8, 3)).entry?.id).toBe('qwen3.5-0.8b');
    expect(selectModel(carriedCatalogue(), machine(32, 22)).entry?.id).toBe('qwen3.5-9b');
  });

  /**
   * An ordinary 8 GB laptop with room to spare gets the middle rung, not the
   * smallest. It reads oddly only if you remember the figures this file had
   * before they were measured: a third-party listing put the 4B at 3.3 GB,
   * which did not fit 8 GB, and the publisher's own file is 2.55 GB, which
   * does.
   */
  it('gives a quiet 8 GB laptop the middle rung', () => {
    expect(selectModel(carriedCatalogue(), machine(8, 5)).entry?.id).toBe('qwen3.5-4b');
  });

  /**
   * The drive is a guest. On a machine where the largest rung would only just
   * manage, it takes the one that leaves the owner's laptop usable.
   */
  it('leaves room on a machine that is not yours', () => {
    // A 16 GB laptop with most of its memory already spoken for.
    const polite = planForThisMachine(machine(16, 4));
    expect(polite.fit?.verdict).toBe('comfortable');
    expect(polite.model?.id).toBe('qwen3.5-0.8b');

    // Where the default would have taken what was left.
    const greedy = selectModel(carriedCatalogue(), machine(16, 4));
    expect(greedy.entry?.id).toBe('qwen3.5-4b');
    expect(greedy.fit?.verdict).toBe('tight');
  });

  it('still speaks on a machine where nothing is comfortable', () => {
    expect(planForThisMachine(machine(8, 2.3)).model).not.toBeNull();
  });

  it('never chooses one the machine cannot run', () => {
    for (const [total, free] of [
      [8, 5],
      [12, 7],
      [16, 9],
      [24, 14],
      [32, 22],
      [64, 44],
    ] as const) {
      const choice = selectModel(carriedCatalogue(), machine(total, free));
      if (choice.entry === null) continue;
      expect(['comfortable', 'tight']).toContain(choice.fit?.verdict);
    }
  });

  /**
   * A machine too small for even the smallest rung is told so, rather than
   * being given something that will swap to disk and crawl.
   */
  it('offers nothing to a machine that cannot run the smallest', () => {
    const choice = selectModel(carriedCatalogue(), machine(4, 2));
    expect(choice.entry).toBeNull();
    expect(choice.message).not.toBe('');
  });

  /** Choosing on measured memory, never on what the machine is called. */
  it('gives two machines with the same badge different models', () => {
    const slim = machine(8, 5, { gpuRenderer: 'Apple M3' });
    const loaded = machine(32, 22, { gpuRenderer: 'Apple M3' });
    expect(selectModel(carriedCatalogue(), slim).entry?.id).not.toBe(
      selectModel(carriedCatalogue(), loaded).entry?.id,
    );
  });

  /** Free memory decides, not the total, so a busy machine steps down. */
  it('steps down when the machine is busy rather than small', () => {
    const idle = selectModel(carriedCatalogue(), machine(16, 11)).entry?.id;
    const busy = selectModel(carriedCatalogue(), machine(16, 3)).entry?.id;
    expect(idle).not.toBe(busy);
  });
});

describe('what the drive says about starting here', () => {
  it('has a build for each desktop platform it claims', () => {
    for (const operatingSystem of ['windows', 'macos', 'linux'] as const) {
      const build = buildFor(carriedCatalogue(), machine(16, 9, { operatingSystem }));
      expect(build?.operatingSystem).toBe(operatingSystem);
    }
  });

  it('has no build for a phone, and does not pretend otherwise', () => {
    expect(buildFor(carriedCatalogue(), machine(6, 3, { operatingSystem: 'ios' }))).toBeNull();
    expect(buildFor(carriedCatalogue(), machine(6, 3, { operatingSystem: 'android' }))).toBeNull();
  });

  /**
   * Every platform refuses an unsigned binary from removable media in its own
   * way. A person who has not been warned concludes the drive is broken.
   */
  it('warns about every platform rather than none', () => {
    for (const build of CARRIED_BUILDS) {
      expect(build.caveat).not.toBeNull();
      expect((build.caveat ?? '').length).toBeGreaterThan(40);
    }
  });

  it('carries one family, so one licence and one prompt format', () => {
    const families = new Set(CARRIED_MODELS.map((model) => model.id.split('-')[0]));
    expect(families.size).toBe(1);
  });

  /** Rungs close together would spend drive space on a difference nobody feels. */
  it('spaces the rungs far enough apart to be worth carrying', () => {
    const sizes = CARRIED_MODELS.map((model) => model.parameters).sort((a, b) => a - b);
    for (let index = 1; index < sizes.length; index += 1) {
      expect(sizes[index]! / sizes[index - 1]!).toBeGreaterThan(1.8);
    }
  });
});

describe('the drive\u2019s own config file', () => {
  it('round-trips the catalogue it was generated from', () => {
    const json = driveConfigJson({ appVersion: '0.1.0', driveLabel: 'AXUM' });
    expect(readCatalogue(json)).toEqual(carriedCatalogue());
  });

  it('records the version and the label', () => {
    const parsed = JSON.parse(driveConfigJson({ appVersion: '0.1.0', driveLabel: 'AXUM' }));
    expect(parsed.formatVersion).toBe(1);
    expect(parsed.appVersion).toBe('0.1.0');
    expect(parsed.driveLabel).toBe('AXUM');
  });

  it('allows a drive with no label', () => {
    expect(JSON.parse(driveConfigJson({ appVersion: '0.1.0' })).driveLabel).toBeNull();
  });

  /**
   * A file on removable media has been through a filesystem that may not have
   * flushed and a copy that may not have finished. Believing a half-written
   * entry means trying to load a model that is not there.
   */
  it('refuses anything it cannot read, rather than guessing', () => {
    expect(readCatalogue('{ half-writ')).toBeNull();
    expect(readCatalogue('null')).toBeNull();
    expect(readCatalogue('{}')).toBeNull();
    expect(readCatalogue('{"catalogue":{"models":"some","builds":[]}}')).toBeNull();
  });

  it('refuses a model entry with a piece missing', () => {
    const json = JSON.parse(driveConfigJson({ appVersion: '0.1.0' }));
    delete json.catalogue.models[0].path;
    expect(readCatalogue(JSON.stringify(json))).toBeNull();
  });

  /** A zero-byte model is a copy that did not finish. */
  it('refuses a model that claims no size', () => {
    const json = JSON.parse(driveConfigJson({ appVersion: '0.1.0' }));
    json.catalogue.models[1].diskBytes = 0;
    expect(readCatalogue(JSON.stringify(json))).toBeNull();
  });

  /** What comes back must still select correctly, not merely parse. */
  it('still chooses a rung after a round trip', () => {
    const read = readCatalogue(driveConfigJson({ appVersion: '0.1.0' }));
    expect(read).not.toBeNull();
    expect(selectModel(read!, machine(32, 22)).entry?.id).toBe('qwen3.5-9b');
  });
});
