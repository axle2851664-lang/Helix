import type {
  ProviderAvailability,
  SpeechRecognitionError,
  SpeechRecognitionResult,
  SpeechToTextProvider,
} from './types.js';
import { rmsFromBytes, SilenceDetector } from './silence.js';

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

/** How often the microphone level is sampled. */
const LEVEL_INTERVAL_MS = 50;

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

  #stream: MediaStream | null = null;
  #recorder: MediaRecorder | null = null;
  #context: AudioContext | null = null;
  #levelTimer: ReturnType<typeof setInterval> | null = null;
  #chunks: Blob[] = [];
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

    this.#loading = (async () => {
      const transformers = await import('@huggingface/transformers');

      // Serve weights from Victor's own origin. The content security policy
      // permits no external origins, and local weights are what make this
      // genuinely on-device.
      transformers.env.allowRemoteModels = false;
      transformers.env.allowLocalModels = true;
      // Resolved against the page, not the importing module: a bare relative
      // path here resolves inside node_modules and 404s.
      //
      // `.pathname`, emphatically not `.href`. transformers.js only probes for
      // a local file when the configured path is *not* an absolute http(s)
      // URL - see `_get_file_metadata`, which guards the whole local branch
      // with `if (!isURL)`. Given an absolute URL it skips the check, decides
      // tokenizer_config.json does not exist, and returns an empty file list.
      // The tokenizer and processor then come back undefined, and the failure
      // finally surfaces much later as "Cannot read properties of null
      // (reading 'feature_extractor')" the first time anything is transcribed.
      // A root-relative path satisfies both constraints at once.
      transformers.env.localModelPath = new URL('models/', document.baseURI).pathname;

      // Without this, onnxruntime-web fetches its WASM backend from a CDN,
      // which the content security policy blocks. The failure then reads as
      // "no available backend found", which sounds like a broken model rather
      // than a blocked request - so point it at the local copy explicitly.
      const onnxWasm = transformers.env.backends.onnx.wasm;
      if (onnxWasm) {
        onnxWasm.wasmPaths = new URL('onnx/', document.baseURI).href;
        // Single-threaded: cross-origin isolation is not enabled, so the
        // threaded build cannot allocate its SharedArrayBuffer anyway.
        onnxWasm.numThreads = 1;
      }

      const pipe = await transformers.pipeline(
        'automatic-speech-recognition',
        MODEL_IDS[this.#size],
        {
          // Matches the fp32 weights the fetch script installs.
          dtype: 'fp32',
          // ProgressInfo is a union; only the 'progress' variant carries a
          // percentage, so read it defensively rather than asserting a shape.
          progress_callback: (info: unknown) => {
            const value = (info as { progress?: unknown }).progress;
            if (typeof value === 'number') onProgress?.(value / 100);
          },
        },
      );

      this.#transcribe = pipe as unknown as TranscribeFn;
    })();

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

  async start(handlers: {
    onResult: (result: SpeechRecognitionResult) => void;
    onError: (error: SpeechRecognitionError) => void;
    onEnd: () => void;
  }): Promise<void> {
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

    this.#stream = stream;
    this.#chunks = [];

    // --- level metering, for both the meter and the turn decision ---
    const context = new AudioContext();
    this.#context = context;
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);

    const buffer = new Uint8Array(analyser.fftSize);
    const detector = new SilenceDetector();

    const recorder = new MediaRecorder(stream);
    this.#recorder = recorder;

    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size > 0) this.#chunks.push(event.data);
    });

    recorder.addEventListener('stop', () => {
      void this.#finish(handlers);
    });

    // setInterval, not requestAnimationFrame: RAF stops in a background tab
    // and the microphone would stay open with no turn ever ending.
    this.#levelTimer = setInterval(() => {
      analyser.getByteTimeDomainData(buffer);
      const level = rmsFromBytes(buffer);
      this.#level = level;
      this.#onLevel?.(level);

      const verdict = detector.push(level, performance.now());
      if (!verdict.end) return;

      if (verdict.reason === 'no-speech') {
        handlers.onError({ code: 'no-speech', message: 'I did not hear anything.' });
      }
      this.stop();
    }, LEVEL_INTERVAL_MS);

    recorder.start();
    this.#listening = true;
  }

  /** Transcribe the captured audio and report the result. */
  async #finish(handlers: {
    onResult: (result: SpeechRecognitionResult) => void;
    onError: (error: SpeechRecognitionError) => void;
    onEnd: () => void;
  }): Promise<void> {
    const chunks = this.#chunks;
    this.#chunks = [];

    try {
      if (chunks.length === 0 || !this.#transcribe) {
        handlers.onEnd();
        return;
      }

      const blob = new Blob(chunks, { type: chunks[0]?.type ?? 'audio/webm' });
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
    if (this.#levelTimer !== null) {
      clearInterval(this.#levelTimer);
      this.#levelTimer = null;
    }

    if (this.#recorder && this.#recorder.state !== 'inactive') {
      try {
        // Fires 'stop', which triggers transcription.
        this.#recorder.stop();
      } catch {
        // Already stopped.
      }
    }
    this.#recorder = null;

    for (const track of this.#stream?.getTracks() ?? []) {
      try {
        track.stop();
      } catch {
        // Already stopped.
      }
    }
    this.#stream = null;

    void this.#context?.close().catch(() => undefined);
    this.#context = null;

    this.#level = 0;
    this.#onLevel?.(0);
    this.#listening = false;
  }
}
