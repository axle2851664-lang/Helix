import { describe, expect, it } from 'vitest';

import {
  SHORTLIST,
  carriedBytes,
  fetchCommand,
  recommendFor,
  type RecommendedModel,
} from './recommend.js';

const GB = 1024 ** 3;

function machine(totalGB: number, freeGB: number) {
  return {
    totalMemoryBytes: totalGB * GB,
    availableMemoryBytes: freeGB * GB,
    memoryIsApproximate: false,
  };
}

const tiny: RecommendedModel = {
  tag: 'test:1b',
  label: 'Test 1B',
  parameters: 1,
  diskBytes: GB,
  visionBytes: null,
  licence: 'Apache-2.0',
  redistributable: true,
  tools: false,
  contextTokens: 8192,
  why: 'a fixture',
  checkedOn: '2026-12-24',
};
const middling: RecommendedModel = {
  ...tiny,
  tag: 'test:8b',
  label: 'Test 8B',
  parameters: 8,
  diskBytes: 5 * GB,
};
const huge: RecommendedModel = {
  ...tiny,
  tag: 'test:70b',
  label: 'Test 70B',
  parameters: 70,
  diskBytes: 40 * GB,
};

describe('suggesting something to fetch', () => {
  it('suggests a model that fits an ordinary laptop', () => {
    const suggestion = recommendFor(machine(16, 9));
    expect(suggestion.model?.parameters).toBeLessThanOrEqual(
      suggestion.comfortableParameters ?? 0,
    );
    expect(suggestion.message).toContain(suggestion.model?.label ?? 'nothing');
  });

  it('picks the largest that fits, not the first', () => {
    const suggestion = recommendFor(machine(64, 44), [tiny, middling]);
    expect(suggestion.model?.label).toBe('Test 8B');
  });

  it('falls back to the smaller one on a smaller machine', () => {
    const suggestion = recommendFor(machine(8, 4), [tiny, middling]);
    expect(suggestion.model?.label).toBe('Test 1B');
  });

  /**
   * The bug this file was written with. `largestComfortableModel` reports in
   * buckets (1, 2, 3, 4, 7, 8...) because it phrases a sentence; publishers
   * state real counts, and Qwen3.5 4B states 4.21B. Comparing the two meant
   * `4.21 <= 4` was false and the model was never suggested. Judging by
   * measured size instead is what fixes it, so the test uses a model whose
   * stated count sits just above its bucket.
   */
  it('does not reject a model for stating its size precisely', () => {
    const precise: RecommendedModel = {
      ...tiny,
      tag: 'test:4b',
      label: 'Test 4.21B',
      parameters: 4.21,
      diskBytes: Math.round(3.3 * GB),
    };
    const suggestion = recommendFor(machine(16, 9), [precise]);
    expect(suggestion.model?.label).toBe('Test 4.21B');
  });

  /**
   * A machine too small for anything listed gets an explanation rather than
   * a suggestion it cannot use.
   */
  it('suggests nothing, and says so, when nothing is small enough', () => {
    const suggestion = recommendFor(machine(2, 1), [huge]);
    expect(suggestion.model).toBeNull();
    expect(suggestion.message).toContain('Test 70B');
  });

  it('says when there is no memory reading to go on', () => {
    const suggestion = recommendFor({
      totalMemoryBytes: null,
      availableMemoryBytes: null,
      memoryIsApproximate: true,
    });
    expect(suggestion.model).toBeNull();
    expect(suggestion.comfortableParameters).toBeNull();
    expect(suggestion.message).toContain('nothing to base a suggestion on');
  });

  it('gives a command a person can actually type', () => {
    expect(fetchCommand(tiny)).toBe('ollama pull test:1b');
  });
});

describe('what the shortlist has to say about itself', () => {
  /**
   * The shape, not the rankings. A benchmark score baked into a test is a
   * test that fails for being out of date rather than for being wrong.
   */
  it('records a licence, a size and a date for every entry', () => {
    expect(SHORTLIST.length).toBeGreaterThan(0);
    for (const model of SHORTLIST) {
      expect(model.tag).toMatch(/^[a-z0-9.:_-]+$/);
      expect(model.parameters).toBeGreaterThan(0);
      expect(model.diskBytes).toBeGreaterThan(0);
      expect(model.licence).not.toBe('');
      expect(model.why).not.toBe('');
      expect(model.checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  /**
   * A model that cannot be redistributed cannot be carried on a drive handed
   * to someone else. If one is ever shortlisted, this is where that has to be
   * noticed rather than discovered later.
   */
  it('marks whether each one may be carried on a drive', () => {
    for (const model of SHORTLIST) {
      expect(typeof model.redistributable).toBe('boolean');
      if (model.licence.startsWith('Apache')) expect(model.redistributable).toBe(true);
    }
  });

  /**
   * Image input is a separate download. Counting only the model would plan
   * 3.3 GB of drive for something that takes 6.
   */
  it('counts the vision download when there is one', () => {
    for (const model of SHORTLIST) {
      expect(carriedBytes(model)).toBeGreaterThanOrEqual(model.diskBytes);
      if (model.visionBytes !== null) {
        expect(carriedBytes(model)).toBe(model.diskBytes + model.visionBytes);
      }
    }
  });

  /** The point of this size: it has to fit an ordinary laptop. */
  it('suggests something that fits a 16 GB machine, and can call tools', () => {
    const suggestion = recommendFor(machine(16, 9));
    expect(suggestion.model).not.toBeNull();
    expect(suggestion.model?.tools).toBe(true);
  });

  /**
   * It does fit an 8 GB machine, and getting here took two corrections.
   *
   * An estimate from the parameter count put a 4B at 2.6 GB resident and
   * comfortable on 8 GB. A third-party listing then said the download was
   * 3.3 GB, which is 4.1 GB resident against a 3.5 GB ceiling, so this test
   * was written to assert it did *not* fit. Asking the publisher's own host
   * how big the file is gives 2.55 GB — so the first estimate was close and
   * the listing was wrong, and the model fits after all.
   *
   * The lesson is not "trust estimates". It is that a number copied from
   * somewhere is not a measurement however precise it looks, and this is the
   * test that now holds the measured answer.
   */
  it('suggests it on an 8 GB machine, where it genuinely fits', () => {
    const suggestion = recommendFor(machine(8, 5));
    expect(suggestion.model?.label).toBe('Qwen3.5 4B');
  });

  /** A busy 8 GB machine is a different question from a small one. */
  it('still suggests it when the same machine is busy, because it runs', () => {
    expect(recommendFor(machine(8, 4)).model?.label).toBe('Qwen3.5 4B');
  });
});
