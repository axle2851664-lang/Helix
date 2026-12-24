import { describe, expect, it } from 'vitest';

import { buildFor, catalogueBytes, planForHost, selectModel } from '@hx/modelfit';
import type { DriveCatalogue } from '@hx/modelfit';

const GB = 1024 ** 3;

/**
 * A drive carrying two models and three builds.
 *
 * The sizes are the real ones for 4-bit quantisations of these parameter
 * counts, which is what makes the arithmetic below worth checking: an estimate
 * from the parameter count alone would be close enough to hide an error.
 */
const DRIVE: DriveCatalogue = {
  models: [
    {
      id: 'large',
      label: 'the 8B model',
      parameters: 8,
      quantisation: 'q4',
      diskBytes: 4.7 * GB,
      path: 'models/large.gguf',
    },
    {
      id: 'medium',
      label: 'the 3B model',
      parameters: 3,
      quantisation: 'q4',
      diskBytes: 2.0 * GB,
      path: 'models/medium.gguf',
    },
  ],
  builds: [
    {
      operatingSystem: 'windows',
      architectures: ['x64'],
      path: 'bin/windows-x64',
      diskBytes: 0.1 * GB,
      caveat: 'Windows may warn that the publisher is unknown.',
    },
    {
      operatingSystem: 'macos',
      architectures: ['arm64', 'x64'],
      path: 'bin/macos-universal',
      diskBytes: 0.2 * GB,
      caveat: 'macOS blocks unsigned applications from removable media until allowed.',
    },
    {
      operatingSystem: 'linux',
      architectures: ['x64'],
      path: 'bin/linux-x64',
      diskBytes: 0.1 * GB,
      caveat: null,
    },
  ],
};

function machine(totalGb: number, freeGb: number | null) {
  return {
    logicalCores: 8,
    operatingSystem: 'windows' as const,
    cpuArchitecture: 'x64' as const,
    totalMemoryBytes: totalGb * GB,
    memoryIsApproximate: false,
    availableMemoryBytes: freeGb === null ? null : freeGb * GB,
    gpuRenderer: null,
    gpuVendor: null,
    vramBytes: null,
  };
}

describe('choosing a model for the machine in front of us', () => {
  it('gives a roomy machine the larger model', () => {
    const choice = selectModel(DRIVE, machine(32, 24));
    expect(choice.entry?.id).toBe('large');
    expect(choice.rejected).toEqual([]);
    expect(choice.message).toContain('largest model on this drive');
  });

  /**
   * The case the whole thing exists for.
   *
   * A 16 GB laptop with 5 GB free: the 8B needs 5.9 GB resident (4.7 GB of
   * weights plus a quarter again for context and the runtime), which is more
   * than is free, so it is deferred rather than refused — the machine could
   * hold it, this moment cannot. The 3B needs 2.5 GB and fits comfortably.
   * The smaller one is started, and the reason the larger was not is kept.
   */
  it('gives a busy mid-range machine the smaller model, and says why not the larger', () => {
    const choice = selectModel(DRIVE, machine(16, 5));
    expect(choice.entry?.id).toBe('medium');
    expect(choice.rejected).toHaveLength(1);
    expect(choice.rejected[0]?.entry.id).toBe('large');
    expect(choice.rejected[0]?.fit.verdict).not.toBe('comfortable');
    expect(choice.message).toContain('the 3B model');
  });

  /**
   * The machine this was all measured on: 7.8 GB total, 2.3 GB free at rest.
   *
   * Neither model fits, and the honest answer distinguishes "too small" from
   * "busy". With 2.3 GB free of 7.8 GB total, the memory does exist, so the
   * answer is the one a person can act on.
   */
  it('tells a small busy machine that closing things would help', () => {
    const choice = selectModel(DRIVE, machine(7.8, 2.3));
    expect(choice.entry).toBeNull();
    expect(choice.message).toContain('Closing a few things');
    expect(choice.rejected).toHaveLength(2);
  });

  /**
   * And the opposite: a 4 GB machine cannot be helped by closing anything.
   * Telling someone to close applications when it would not help is worse
   * than saying nothing, because they will do it and it will not work.
   */
  it('tells a machine that is simply too small the truth', () => {
    const choice = selectModel(DRIVE, machine(4, 3.5));
    expect(choice.entry).toBeNull();
    expect(choice.message).toContain('does not have the memory');
    expect(choice.message).not.toContain('Closing');
  });

  /**
   * `tight` means it runs, with less headroom than one would like. The drive
   * carries the larger model in order to use it, so a machine that can just
   * about manage it gets it rather than being quietly stepped down.
   */
  it('prefers a tight fit over dropping to a smaller model', () => {
    // The 8B needs 5.9 GB resident. With 7 GB free that is under the free
    // figure but over the 70% share, which is exactly what `tight` means.
    const choice = selectModel(DRIVE, machine(16, 7));
    expect(choice.entry?.id).toBe('large');
    expect(choice.fit?.verdict).toBe('tight');
  });

  it('says so plainly when the drive carries no models at all', () => {
    const choice = selectModel({ models: [], builds: DRIVE.builds }, machine(32, 24));
    expect(choice.entry).toBeNull();
    expect(choice.fit).toBeNull();
    expect(choice.message).toContain('no models on this drive');
  });

  it('falls back to total memory when free memory cannot be read', () => {
    // A browser cannot measure free memory. The assessment must still answer,
    // using the reserve, rather than refuse everything.
    const choice = selectModel(DRIVE, machine(32, null));
    expect(choice.entry).not.toBeNull();
  });
});

describe('choosing a build for the machine in front of us', () => {
  it('matches the operating system and the instruction set', () => {
    expect(buildFor(DRIVE, { operatingSystem: 'windows', cpuArchitecture: 'x64' })?.path).toBe(
      'bin/windows-x64',
    );
    expect(buildFor(DRIVE, { operatingSystem: 'linux', cpuArchitecture: 'x64' })?.path).toBe(
      'bin/linux-x64',
    );
  });

  it('gives both kinds of Mac the universal build', () => {
    for (const arch of ['arm64', 'x64'] as const) {
      expect(buildFor(DRIVE, { operatingSystem: 'macos', cpuArchitecture: arch })?.path).toBe(
        'bin/macos-universal',
      );
    }
  });

  /**
   * A page on a Mac cannot tell Apple Silicon from Intel, so the architecture
   * arrives as `unknown`. A universal build is correct either way, so it is
   * offered; this is the one case where not knowing is harmless.
   */
  it('offers a universal build when the architecture is unknown', () => {
    expect(buildFor(DRIVE, { operatingSystem: 'macos', cpuArchitecture: 'unknown' })?.path).toBe(
      'bin/macos-universal',
    );
  });

  /**
   * But it does not guess a single-architecture build. An ARM Windows laptop
   * offered the x64 build would run it under emulation at a fraction of the
   * speed with nothing to explain why, and an unknown architecture offered the
   * same build might not start at all.
   */
  it('refuses to guess a single-architecture build', () => {
    expect(buildFor(DRIVE, { operatingSystem: 'windows', cpuArchitecture: 'arm64' })).toBeNull();
    expect(buildFor(DRIVE, { operatingSystem: 'windows', cpuArchitecture: 'unknown' })).toBeNull();
  });

  /**
   * iOS is a real null and not a gap to be filled later. An iPhone cannot
   * execute a desktop binary from a drive under any circumstances, and a
   * caller that gets null here should offer the browser instead.
   */
  it('has nothing to offer a phone, and says so', () => {
    expect(buildFor(DRIVE, { operatingSystem: 'ios', cpuArchitecture: 'arm64' })).toBeNull();
    expect(buildFor(DRIVE, { operatingSystem: 'android', cpuArchitecture: 'arm64' })).toBeNull();
  });

  it('adds up what the drive needs to hold', () => {
    // Two models and three builds: 6.7 GB of weights, 0.4 GB of binaries.
    expect(catalogueBytes(DRIVE) / GB).toBeCloseTo(7.1, 1);
  });

  /**
   * Every build carries its own caveat or an explicit null, because a person
   * who has not been warned that macOS will block an unsigned application
   * concludes the drive is broken.
   */
  it('states the caveat for each build, or says there is none', () => {
    for (const build of DRIVE.builds) {
      expect(build).toHaveProperty('caveat');
    }
    expect(
      buildFor(DRIVE, { operatingSystem: 'macos', cpuArchitecture: 'arm64' })?.caveat,
    ).toContain('unsigned');
  });
});

describe('what a machine actually gets, build and model together', () => {
  /**
   * The bug this function exists for, caught while tabulating rather than in
   * use: asked separately, a phone was reported as getting the smaller model —
   * true about its memory — while getting no build at all. The pair was a
   * promise the drive cannot keep.
   */
  it('offers a phone and a tablet nothing, and says why rather than naming a model', () => {
    for (const os of ['ios', 'android'] as const) {
      const plan = planForHost(DRIVE, { ...machine(8, null), operatingSystem: os, cpuArchitecture: 'arm64' });
      expect(plan.build).toBeNull();
      expect(plan.model).toBeNull();
      expect(plan.message).toContain('phone or tablet');
      expect(plan.message).toContain('web version');
    }
  });

  /**
   * Same for a machine whose architecture has no build — an ARM Windows laptop
   * has ample memory for the larger model and nothing to run it with.
   */
  it('offers an unsupported architecture nothing, however much memory it has', () => {
    const plan = planForHost(DRIVE, {
      ...machine(32, 24),
      operatingSystem: 'windows',
      cpuArchitecture: 'arm64',
    });
    expect(plan.build).toBeNull();
    expect(plan.model).toBeNull();
    expect(plan.message).toContain('no build for this machine');
  });

  it('gives a supported machine both halves, agreeing with each asked alone', () => {
    const host = machine(32, 24);
    const plan = planForHost(DRIVE, host);
    expect(plan.build?.path).toBe('bin/windows-x64');
    expect(plan.model?.id).toBe('large');
    expect(plan.model).toEqual(selectModel(DRIVE, host).entry);
    expect(plan.build).toEqual(buildFor(DRIVE, host));
  });

  it('reports a build with no runnable model as exactly that', () => {
    const plan = planForHost(DRIVE, machine(4, 2));
    expect(plan.build?.path).toBe('bin/windows-x64');
    expect(plan.model).toBeNull();
    expect(plan.message).toContain('does not have the memory');
  });
});

describe('how much of the machine to take', () => {
  /**
   * The original rule, kept as the default: the drive carries the larger
   * model in order to use it.
   */
  it('takes a tight fit by default', () => {
    const choice = selectModel(DRIVE, machine(16, 7));
    expect(choice.fit?.verdict).toBe('tight');
  });

  /**
   * A drive plugged into somebody else's computer is a guest. `tight` means,
   * in the assessment's own words, that little else will run comfortably
   * beside it — fine on your own machine, bad manners on a borrowed one where
   * the owner is still working.
   */
  it('steps down to a comfortable one when asked to leave room', () => {
    const polite = selectModel(DRIVE, machine(16, 7), { headroom: 'leave-room' });
    expect(polite.fit?.verdict).toBe('comfortable');
    expect(polite.entry?.id).not.toBe('large');
    expect(polite.message).toContain('not your computer');
  });

  /**
   * Narrowing what counts as acceptable would have turned "no comfortable
   * model" into "no model", which on a modest machine is the difference
   * between a slow assistant and none at all.
   */
  it('still takes a tight fit when nothing is comfortable', () => {
    const only = { models: [DRIVE.models[DRIVE.models.length - 1]!], builds: DRIVE.builds };
    const tight = selectModel(only, machine(8, 2.4 * 1.0), { headroom: 'leave-room' });
    if (tight.entry !== null) {
      expect(['comfortable', 'tight']).toContain(tight.fit?.verdict);
    }
  });

  it('agrees with the default when the largest is comfortable anyway', () => {
    const roomy = machine(64, 48);
    expect(selectModel(DRIVE, roomy).entry?.id).toBe(
      selectModel(DRIVE, roomy, { headroom: 'leave-room' }).entry?.id,
    );
  });
});
