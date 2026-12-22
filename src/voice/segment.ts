import { SPEECH_FLOOR } from './silence.js';
import { rms } from './voiceprint.js';

/**
 * Cutting a stream of audio blocks into utterances.
 *
 * Pure, so the rules below can be tested without a microphone - the same
 * reason the turn-taking module next door is pure. What is left in
 * VoiceWatch is device handling, which cannot be tested here and should
 * therefore contain no decisions.
 */

/** A gap this long ends the utterance being measured. */
export const GAP_MS = 600;

/** Longest stretch measured as one utterance, so memory cannot grow. */
export const MAX_UTTERANCE_MS = 15_000;

export interface Utterance {
  samples: Float32Array;
  durationMs: number;
}

export class Segmenter {
  #blocks: Float32Array[] = [];
  #startedAt = 0;
  #lastVoiceAt = 0;

  /** True while speech is being collected. */
  get collecting(): boolean {
    return this.#blocks.length > 0;
  }

  /** Offer one block. Returns an utterance when one has just ended. */
  block(samples: Float32Array, now: number): Utterance | null {
    if (rms(samples) >= SPEECH_FLOOR) {
      if (this.#blocks.length === 0) this.#startedAt = now;
      this.#lastVoiceAt = now;
      this.#blocks.push(samples);

      /*
        A stretch this long is a television or a meeting, not a sentence.
        Cutting it keeps the buffer bounded, which matters because this
        runs for as long as Victor is open.
      */
      return now - this.#startedAt >= MAX_UTTERANCE_MS ? this.#settle() : null;
    }

    if (this.#blocks.length > 0 && now - this.#lastVoiceAt >= GAP_MS) return this.#settle();
    return null;
  }

  /** Throw away anything part-collected, e.g. when the microphone stops. */
  reset(): void {
    this.#blocks = [];
  }

  #settle(): Utterance {
    const blocks = this.#blocks;
    this.#blocks = [];

    let total = 0;
    for (const block of blocks) total += block.length;

    const samples = new Float32Array(total);
    let at = 0;
    for (const block of blocks) {
      samples.set(block, at);
      at += block.length;
    }

    return { samples, durationMs: this.#lastVoiceAt - this.#startedAt };
  }
}
