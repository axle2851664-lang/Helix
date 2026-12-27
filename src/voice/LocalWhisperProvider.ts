import { LiveTurn } from './turn.js';
import type { FromEars, ToEars } from './whisper.worker.js';
import type { TalkOver } from './overlap.js';
import type {
  ProviderAvailability,
  RecognitionHandlers,
  SpeechToTextProvider,
} from './types.js';

/**
 * Speech recognition using Whisper, running on this machine.
 *
 * Unlike the browser's Web Speech API, no audio leaves the device: the model
 * runs in WebAssembly and its weights are served from Victor's own origin. That
 * is why `processing` is 'on-device' and `requiresNetwork` is false - this
 * works offline, and nothing is sent to a third party.
 *
 * How a turn works, and why:
 *
 * - Audio is captured with `MediaRecorder` and transcribed once the turn ends.
 *   Whisper is a batch model, not a streaming one; pretending otherwise would
 *   mean re-running it per frame for no benefit.
 * - The turn ends on measured microphone level, via an `AnalyserNode` and
 *   SilenceDetector, so it responds to the speaker actually stopping rather
 *   than to a fixed timer.
 * - The level loop runs on `setInterval`, deliberately not
 *   `requestAnimationFrame`. RAF is throttled to a standstill in a background
 *   tab, which would leave the microphone open and silently deaf - the single
 *   most confusing failure this design can have.
 */


/** Whisper expects 16 kHz mono. */
const TARGET_SAMPLE_RATE = 16_000;

export type WhisperModelSize = 'tiny' | 'base';

const MODEL_IDS: Record<WhisperModelSize, string> = {
  tiny: 'Xenova/whisper-tiny.en',
  base: 'Xenova/whisper-base.en',
};

/** Minimal shape of the transformers.js pipeline, to avoid a hard import. */
type TranscribeFn = (
  audio: Float32Array,
  options?: Record<string, unknown>,
) => Promise<{ text: string }>;

export interface LocalWhisperOptions {
  size?: WhisperModelSize;
  /** Injectable for tests. */
  mediaDevices?: MediaDevices;
}

export class LocalWhisperProvider implements SpeechToTextProvider {
  readonly id = 'local';
  readonly name = 'Whisper (on this machine)';
  readonly processing = 'on-device' as const;
  // The model is served locally, so a turn can be transcribed with no network.
  readonly requiresNetwork = false;

  readonly #size: WhisperModelSize;
  readonly #mediaDevices: MediaDevices | undefined;

  #transcribe: TranscribeFn | null = null;
  #loading: Promise<void> | null = null;

  #turn: LiveTurn | null = null;
  #handlers: RecognitionHandlers | null = null;
  #listening = false;

  /** Latest measured level, 0..1, for the UI meter. */
  #level = 0;
  #onLevel: ((level: number) => void) | null = null;

  constructor(options: LocalWhisperOptions = {}) {
    this.#size = options.size ?? 'tiny';
    this.#mediaDevices =
      options.mediaDevices ??
      (typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined);
  }

  get listening(): boolean {
    return this.#listening;
  }

  get level(): number {
    return this.#level;
  }

  /** Subscribe to the live microphone level, for the on-screen meter. */
  onLevel(handler: (level: number) => void): () => void {
    this.#onLevel = handler;
    return () => {
      this.#onLevel = null;
    };
  }

  isAvailable(): ProviderAvailability {
    if (typeof MediaRecorder === 'undefined') {
      return { available: false, reason: 'This browser has no MediaRecorder support.' };
    }
    if (!this.#mediaDevices?.getUserMedia) {
      return { available: false, reason: 'This browser exposes no microphone API.' };
    }
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      return {
        available: false,
        reason: 'Microphone access requires a secure context (HTTPS or localhost).',
      };
    }
    if (typeof WebAssembly === 'undefined') {
      return { available: false, reason: 'This browser has no WebAssembly support.' };
    }
    return { available: true };
  }

  /**
   * Load the model. Separated from `start` so the UI can show progress: the
   * first load reads tens of megabytes and takes noticeable time.
   */
  async load(onProgress?: (fraction: number) => void): Promise<void> {
    if (this.#transcribe) return;
    if (this.#loading) return this.#loading;

    this.#loading = new Promise<void>((resolve, reject) => {
      const worker = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
      const waiting = new Map<number, { resolve: (said: { text: string }) => void; reject: (error: Error) => void }>();
      let next = 0;
      const broken = (why: string) => {
        worker.terminate();
        // So that the next thing said has it start again.
        this.#transcribe = null;
        this.#loading = null;
        for (const one of waiting.values()) one.reject(new Error(why));
        waiting.clear();
        reject(new Error(why));
      };
      worker.onerror = (event) => broken(event.message || 'Its worker stopped.');
      worker.onmessage = ({ data }: MessageEvent<FromEars>) => {
        if (data.is === 'loading') return onProgress?.(data.part);
        if (data.is === 'broken') return broken(data.why);
        if (data.is === 'ready') {
          this.#transcribe = (samples) => new Promise((said, failed) => {
            const id = (next += 1);
            waiting.set(id, { resolve: said, reject: failed });
            // A copy of its own, which can then be handed over.
            const copy = Float32Array.from(samples);
            worker.postMessage({ do: 'hear', id, samples: copy } satisfies ToEars, [copy.buffer]);
          });
          return resolve();
        }
        const one = waiting.get(data.id);
        waiting.delete(data.id);
        if (data.is === 'heard') one?.resolve({ text: data.text });
        else one?.reject(new Error(data.why));
      };
      // Two or three cores where the page is allowed them. See `ISOLATED` in
      // vite.config.ts. Not all: he may be speaking at the time.
      const many = typeof crossOriginIsolated === 'boolean' && crossOriginIsolated;
      const threads = many ? Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency ?? 2) / 2))) : 1;
      worker.postMessage({ do: 'load', base: document.baseURI, model: MODEL_IDS[this.#size], threads } satisfies ToEars);
    });

    try {
      await this.#loading;
    } catch (error) {
      this.#loading = null;
      // Name the actual cause rather than blaming the weights for every
       // failure - a missing runtime and missing weights need different fixes.
      const detail = error instanceof Error ? error.message : String(error);
      const runtimeMissing = /backend|wasm|dynamically imported module/i.test(detail);
      throw new Error(
        runtimeMissing
          ? 'The speech runtime could not start. Run "npm run fetch:models" to install the ONNX runtime, then reload.'
          : 'The speech model could not be loaded. Run "npm run fetch:models" to install it, then reload.',
        { cause: error },
      );
    }
  }

  readonly canTalkOver = true;

  /** The words in a recording that something else made. */
  async hear(recording: Blob): Promise<string> {
    await this.load();
    const samples = await this.#decode(recording);
    if (samples.length < TARGET_SAMPLE_RATE / 4 || this.#transcribe === null) return '';
    return (await this.#transcribe(samples)).text.trim();
  }

  async start(handlers: RecognitionHandlers, over?: TalkOver): Promise<void> {
    const availability = this.isAvailable();
    if (!availability.available) {
      throw new Error(availability.reason ?? 'Speech recognition is unavailable.');
    }
    if (this.#listening) return;

    await this.load();

    let stream: MediaStream;
    try {
      stream = await (this.#mediaDevices as MediaDevices).getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
        video: false,
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : 'AbortError';
      throw new Error(
        name === 'NotAllowedError'
          ? 'Microphone access was declined. Allow it from the icon in your browser address bar.'
          : name === 'NotFoundError'
            ? 'No microphone was found on this system.'
            : 'The microphone could not be started.',
      );
    }

    this.#handlers = handlers;
    this.#turn = new LiveTurn(stream, {
      over,
      level: (level) => {
        this.#level = level;
        this.#onLevel?.(level);
      },
      ended: (why) => {
        if (why === 'no-speech') handlers.onError({ code: 'no-speech', message: 'I did not hear anything.' });
        this.stop();
      },
    });
    this.#listening = true;
  }

  /** Transcribe the captured audio and report the result. */
  async #finish(chunks: readonly Blob[], handlers: RecognitionHandlers): Promise<void> {
    try {
      if (chunks.length === 0 || !this.#transcribe) {
        handlers.onEnd();
        return;
      }

      const blob = new Blob([...chunks], { type: chunks[0]?.type ?? 'audio/webm' });
      const samples = await this.#decode(blob);

      // Too short to contain a word; transcribing would return noise.
      if (samples.length < TARGET_SAMPLE_RATE / 4) {
        handlers.onEnd();
        return;
      }

      const output = await this.#transcribe(samples);
      const text = output.text.trim();

      if (text !== '') {
        handlers.onResult({
          transcript: text,
          isFinal: true,
          // Whisper does not report a usable per-utterance confidence, and an
          // invented number would be worse than none.
          confidence: null,
        });
      }
    } catch (error) {
      // The cause used to be discarded here, which made this the one failure
      // in the voice path that could not be diagnosed: the log said
      // "transcription-failed" and nothing else, however many times it
      // happened. The user-facing message stays calm and unchanged; the
      // reason now travels with it.
      const cause = error instanceof Error ? `${error.name}: ${error.message}` : String(error);

      handlers.onError({
        code: 'transcription-failed',
        // Named. This sentence was identical to the ElevenLabs one, so a
        // failure on screen did not say which provider had produced it -
        // and the two need completely different fixes.
        message: `Whisper could not transcribe the recording. ${cause}`,
        cause,
      });
    } finally {
      handlers.onEnd();
    }
  }

  /** Decode recorded audio to 16 kHz mono, which is what Whisper expects. */
  async #decode(blob: Blob): Promise<Float32Array> {
    const bytes = await blob.arrayBuffer();
    const context = new AudioContext({ sampleRate: TARGET_SAMPLE_RATE });
    try {
      const decoded = await context.decodeAudioData(bytes);
      // Mono: take channel 0. The capture already requests one channel, but a
      // browser may ignore that constraint.
      return decoded.getChannelData(0);
    } finally {
      void context.close();
    }
  }

  stop(): void {
    const turn = this.#turn;
    const handlers = this.#handlers;
    this.#turn = null;
    this.#handlers = null;
    // Transcribed once the last of it is in. The microphone is shut already.
    if (turn !== null && handlers !== null) void turn.close().then((chunks) => this.#finish(chunks, handlers));

    this.#level = 0;
    this.#onLevel?.(0);
    this.#listening = false;
  }
}
