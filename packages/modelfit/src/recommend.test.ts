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
   * And does not suggest it on 8 GB, which is the correction this file
   * produced.
   *
   * An estimate from the parameter count alone put a "4B" at 2.6 GB resident
   * and comfortable on an 8 GB machine. The measured download is 3.3 GB,
   * which is 4.1 GB resident, and an 8 GB machine keeps 4.5 GB back for the
   * system — so it does not fit, and no amount of closing things changes
   * that. Measured sizes beat estimates wherever they exist, and this is what
   * that is worth.
   */
  it('does not suggest it on 8 GB, where the real download will not fit', () => {
    const suggestion = recommendFor(machine(8, 5));
    expect(suggestion.model).toBeNull();
    expect(suggestion.message).toContain('Nothing here is small enough');
  });
});
