import { describe, expect, it } from 'vitest';

import { GAP_MS, MAX_UTTERANCE_MS, Segmenter } from './segment.js';
import { SPEECH_FLOOR } from './silence.js';

/** One block of audio at a given loudness. */
const block = (level: number, size = 128) => new Float32Array(size).fill(level);

const loud = () => block(SPEECH_FLOOR * 4);
const quiet = () => block(0);

describe('cutting speech into utterances', () => {
  it('collects while someone is speaking', () => {
    const segmenter = new Segmenter();

    expect(segmenter.block(loud(), 1000)).toBeNull();
    expect(segmenter.block(loud(), 1010)).toBeNull();
    expect(segmenter.collecting).toBe(true);
  });

  it('ends the utterance after a gap', () => {
    const segmenter = new Segmenter();
    segmenter.block(loud(), 1000);
    segmenter.block(loud(), 2000);

    expect(segmenter.block(quiet(), 2000 + GAP_MS)).not.toBeNull();
    expect(segmenter.collecting).toBe(false);
  });

  /** A short pause mid-sentence is not the end of the sentence. */
  it('speaks through a short pause', () => {
    const segmenter = new Segmenter();
    segmenter.block(loud(), 1000);

    expect(segmenter.block(quiet(), 1000 + GAP_MS - 100)).toBeNull();
    expect(segmenter.collecting).toBe(true);
  });

  it('reports how long the speech lasted, not the silence after it', () => {
    const segmenter = new Segmenter();
    segmenter.block(loud(), 1000);
    segmenter.block(loud(), 2200);

    const utterance = segmenter.block(quiet(), 2200 + GAP_MS);
    expect(utterance?.durationMs).toBe(1200);
  });

  it('joins the blocks in the order they arrived', () => {
    const segmenter = new Segmenter();
    segmenter.block(block(0.5, 4), 1000);
    segmenter.block(block(0.25, 4), 1100);

    const utterance = segmenter.block(quiet(), 1100 + GAP_MS);
    expect(Array.from(utterance!.samples)).toEqual([
      0.5, 0.5, 0.5, 0.5, 0.25, 0.25, 0.25, 0.25,
    ]);
  });

  it('ignores silence when nothing is being collected', () => {
    const segmenter = new Segmenter();

    expect(segmenter.block(quiet(), 1000)).toBeNull();
    expect(segmenter.block(quiet(), 9999)).toBeNull();
  });

  /**
   * This runs for as long as Victor is open, so an unbroken stretch -
   * a television, a meeting - must not grow the buffer without end.
   */
  it('cuts a stretch that never stops', () => {
    const segmenter = new Segmenter();
    segmenter.block(loud(), 1000);

    expect(segmenter.block(loud(), 1000 + MAX_UTTERANCE_MS)).not.toBeNull();
    expect(segmenter.collecting).toBe(false);
  });

  it('throws away a part-collected utterance when reset', () => {
    const segmenter = new Segmenter();
    segmenter.block(loud(), 1000);
    segmenter.reset();

    expect(segmenter.collecting).toBe(false);
    expect(segmenter.block(quiet(), 1000 + GAP_MS)).toBeNull();
  });
});
