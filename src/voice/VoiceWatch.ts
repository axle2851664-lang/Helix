import type { EventBus } from '../core/EventBus.js';
import type { Logger } from '../core/Logger.js';
import { Segmenter } from './segment.js';
import type { VoiceIdentity } from './VoiceIdentity.js';
import { MIN_UTTERANCE_MS, profileFrom } from './voiceprint.js';

/**
 * Listening for whether it still sounds like you.
 *
 * WHY THIS NEEDS ITS OWN MICROPHONE. Recognition hands back a transcript
 * and nothing else - no audio is captured or buffered anywhere in that
 * path, by design and by the spec. There is no sample to measure. So
 * this opens its own capture alongside, analyses each utterance as it
 * goes, and keeps nothing.
 *
 * Whether two readers of one microphone coexist on a given machine is a
 * property of that machine, not of this code, and it has not been tried
 * on the real one. If the second capture is refused, this gives up
 * quietly and Victor behaves exactly as it did before: no check, no
 * challenge, no error in the user's face about a feature they did not
 * ask to fail.
 *
 * ONLY WHILE VICTOR IS LISTENING. It is started when the microphone goes
 * live after a tap on the sphere and stopped when that ends. It used to
 * start with Victor, which held a microphone open all day.
 *
 * NOTHING IS KEPT. Blocks accumulate in memory for the length of one
 * utterance, become a handful of numbers, and are dropped. Nothing is
 * written, and nothing is sent anywhere.
 */

const WORKLET = `
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) this.port.postMessage(new Float32Array(channel));
    return true;
  }
}
registerProcessor('victor-voice-tap', Tap);
`;

export interface VoiceWatchOptions {
  identity: VoiceIdentity;
  logger: Logger;
  bus: EventBus;
  now?: () => number;
}

export class VoiceWatch {
  readonly #identity: VoiceIdentity;
  readonly #logger: Logger;
  readonly #bus: EventBus;
  readonly #now: () => number;

  readonly #segmenter = new Segmenter();
  #stream: MediaStream | null = null;
  #context: AudioContext | null = null;
  #rate = 48000;
  /** Bumped by every start and stop, so a late device knows it is unwanted. */
  #run = 0;

  constructor(options: VoiceWatchOptions) {
    this.#identity = options.identity;
    this.#logger = options.logger;
    this.#bus = options.bus;
    this.#now = options.now ?? (() => Date.now());
  }

  get listening(): boolean {
    return this.#stream !== null;
  }

  /**
   * Begin watching. Safe to call when there is nothing to watch for.
   *
   * Returns whether it started, so a caller can say so rather than
   * assume. It does not throw: a microphone this cannot have is not an
   * error worth interrupting anyone over.
   */
  async start(): Promise<boolean> {
    if (this.#stream !== null) return true;
    if (!this.#identity.active) return false;
    if (typeof navigator === 'undefined' || navigator.mediaDevices?.getUserMedia === undefined) {
      return false;
    }

    const run = ++this.#run;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (run !== this.#run) {
        // Stopped while the device was opening. It must not stay open.
        for (const track of stream.getTracks()) track.stop();
        return false;
      }
      this.#stream = stream;
      const context = new AudioContext();
      this.#context = context;
      this.#rate = context.sampleRate;

      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      try {
        await context.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }

      const tap = new AudioWorkletNode(context, 'victor-voice-tap');
      tap.port.onmessage = (event: MessageEvent<Float32Array>) => {
        this.#block(event.data);
      };
      context.createMediaStreamSource(this.#stream).connect(tap);

      this.#logger.info('Listening for whether the voice still matches.');
      return true;
    } catch (error) {
      this.#logger.warn('Could not listen for the voice. Carrying on without the check.', {
        reason: error instanceof Error ? error.message : String(error),
      });
      await this.stop();
      return false;
    }
  }

  async stop(): Promise<void> {
    this.#run += 1;
    // The microphone closes first, whatever else fails after it.
    for (const track of this.#stream?.getTracks() ?? []) track.stop();
    this.#stream = null;
    this.#segmenter.reset();

    const context = this.#context;
    this.#context = null;
    if (context) await context.close().catch(() => undefined);
  }

  #block(samples: Float32Array): void {
    const utterance = this.#segmenter.block(samples, this.#now());
    if (utterance === null) return;
    if (utterance.durationMs < MIN_UTTERANCE_MS) return;

    const guard = this.#identity.guard;
    if (guard === null) return;

    const verdict = guard.heard(
      profileFrom([utterance.samples], this.#rate),
      utterance.durationMs,
    );

    if (verdict.action === 'challenge') {
      this.#bus.emit('VOICE_CHALLENGED', { reason: verdict.why });
    }
  }
}
