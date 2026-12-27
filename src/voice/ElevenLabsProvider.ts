import { LiveTurn } from './turn.js';
import type { TalkOver } from './overlap.js';
import type { Allowance } from './allowance.js';
import { every } from './steady.js';
import type {
  ProviderAvailability,
  RecognitionHandlers,
  SpeechToTextProvider,
  SpeechVoice,
  TextToSpeechProvider,
} from './types.js';
import { rmsFromBytes } from './silence.js';
import { messageFrom } from '../ai/transport.js';

/**
 * Speech through ElevenLabs.
 *
 * Two providers, one file, because they share a credential and a boundary.
 * The key lives in the Rust shell and is read from `ELEVENLABS_API_KEY` at the
 * moment a request goes out; the web view holds a command name and nothing
 * else. See `src-tauri/src/voice.rs`.
 *
 * **This moves the user's voice off the machine, and says so.** `processing`
 * is 'remote' on the recognition side and the setting that selects it is
 * labelled accordingly. Whisper remains the default for exactly this reason -
 * nothing here is presented as private, and nothing falls back to it silently.
 *
 * Synthesis is a different risk and is not treated as the same one: the text
 * it sends is already on screen, and no microphone is involved.
 *
 * The capture loop deliberately mirrors LocalWhisperProvider rather than
 * sharing a recorder with it. Both are batch models fed by `MediaRecorder` on
 * a `SilenceDetector`, so the shape is the same - but the working local
 * provider has no test coverage, and extracting a recorder out from under it
 * would risk the voice path that already works in order to save forty lines in
 * the one that does not exist yet. The shared part that matters, the decision
 * about when a turn has ended, is already shared: it is `silence.ts`.
 */

/** How often the microphone level is sampled. Matches the local provider. */
const LEVEL_INTERVAL_MS = 50;
const REWIND_S = 0.4;

/** Too short to contain a word. Sending it would spend a request on noise. */
const MIN_AUDIO_BYTES = 2048;

/** The shape of the shell bridge this file needs, and nothing wider. */
export interface ShellInvoke {
  <T>(command: string, args?: Record<string, unknown>): Promise<T>;
}

/** Something that can tell the words in a recording. */
export interface Ears {
  hear(recording: Blob): Promise<string>;
  /** Have it in hand, since it is about to be needed. */
  load?(): Promise<void>;
}

export interface ElevenLabsOptions {
  /** Whether it can be used, shared by voice and ears. */
  allowance?: Allowance;
  /** What hears instead when it cannot. */
  backup?: Ears;
  /** The shell bridge. Without one, neither provider is available. */
  invoke?: ShellInvoke | null;
  /** Injectable for tests. */
  mediaDevices?: MediaDevices;
  /**
   * The ElevenLabs voice id from Settings, or empty when none is set.
   *
   * Read through a function so a voice changed in Settings applies to the
   * next reply rather than the next launch.
   */
  voice?: () => string;
}

/** base64 for the IPC hop. A byte array costs four JSON bytes per byte. */
async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  // In chunks: spreading a megabyte of audio into String.fromCharCode as
  // arguments overflows the call stack, which presents as a crash part-way
  // through a long turn and never on a short one.
  const CHUNK = 0x8000;
  for (let index = 0; index < bytes.length; index += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(index, index + CHUNK));
  }
  return btoa(binary);
}

function fromBase64(encoded: string): ArrayBuffer {
  const binary = atob(encoded);
  // The buffer rather than the view: `BlobPart` requires a view backed by an
  // ArrayBuffer specifically, and Uint8Array's buffer type is wider than that.
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return buffer;
}

function shellMissing(): ProviderAvailability {
  return {
    available: false,
    reason: 'ElevenLabs needs the Victor desktop app, which is where the key is held.',
  };
}

// ------------------------------------------------------------- recognition

export class ElevenLabsSpeechToText implements SpeechToTextProvider {
  readonly id = 'elevenlabs';
  readonly name = 'ElevenLabs (sends audio to ElevenLabs)';
  // Not 'unknown', and emphatically not 'on-device'. The audio leaves.
  readonly processing = 'remote' as const;
  readonly requiresNetwork = true;

  readonly #invoke: ShellInvoke | null;
  readonly #mediaDevices: MediaDevices | undefined;
  readonly #allowance: Allowance | undefined;
  readonly #backup: Ears | undefined;

  #turn: LiveTurn | null = null;
  #handlers: RecognitionHandlers | null = null;
  #listening = false;
  #level = 0;
  #onLevel: ((level: number) => void) | null = null;

  constructor(options: ElevenLabsOptions = {}) {
    this.#invoke = options.invoke ?? null;
    this.#allowance = options.allowance;
    this.#backup = options.backup;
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
    if (!this.#invoke) return shellMissing();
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
    return { available: true };
  }

  readonly canTalkOver = true;

  async start(handlers: RecognitionHandlers, over?: TalkOver): Promise<void> {
    const availability = this.isAvailable();
    if (!availability.available) {
      throw new Error(availability.reason ?? 'Speech recognition is unavailable.');
    }
    if (this.#listening) return;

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

  async #finish(chunks: readonly Blob[], handlers: RecognitionHandlers): Promise<void> {
    try {
      const invoke = this.#invoke;
      if (chunks.length === 0 || !invoke) {
        handlers.onEnd();
        return;
      }

      const type = chunks[0]?.type ?? 'audio/webm';
      const blob = new Blob([...chunks], { type });

      // Nothing is sent for a turn that cannot contain a word. A remote
      // request costs money as well as time, so this check matters more here
      // than it does for the local model.
      if (blob.size < MIN_AUDIO_BYTES) {
        handlers.onEnd();
        return;
      }

      const text = await this.#words(invoke, blob, type.split(';')[0] ?? 'audio/webm');
      if (text !== '') {
        handlers.onResult({
          transcript: text,
          isFinal: true,
          // ElevenLabs reports per-word probabilities, not one figure for the
          // utterance. Averaging them would invent a number, so: none.
          confidence: null,
        });
      }
    } catch (error) {
      /**
       * `messageFrom`, not `String(error)`.
       *
       * Tauri rejects with a plain `{ message }` object rather than an Error,
       * so `String(error)` is the literal text "[object Object]" - and the
       * cause is the only thing that says whether this was a rejected key, a
       * malformed request or an exhausted quota. The identical mistake was
       * already found and fixed on the inference side; this is the same
       * helper, not a second copy of it.
       */
      const cause = messageFrom(error);
      handlers.onError({
        code: 'transcription-failed',
        // Named, because two providers emitted the same sentence and there
        // was no way to tell from the screen which one had failed.
        message: `ElevenLabs could not transcribe the recording. ${cause}`,
        cause,
      });
    } finally {
      handlers.onEnd();
    }
  }

  /**
   * What was said. By what is on this computer when ElevenLabs will not, and
   * from the same recording, so nobody has to say it again.
   *
   * While ElevenLabs rests, that goes first, and ElevenLabs only if it cannot:
   * what is on this computer may never have been installed, and being thought
   * to be out of credits is no reason to go deaf.
   */
  async #words(invoke: ShellInvoke, recording: Blob, mime: string): Promise<string> {
    const there = async () => {
      try {
        // The recorder's own type, not an assumption: what MediaRecorder
        // produces differs by browser, and labelling Ogg as WebM is a 400.
        const response = await invoke<{ text?: unknown }>('elevenlabs_transcribe', { audio: await toBase64(recording), mime });
        this.#allowance?.clear();
        return typeof response.text === 'string' ? response.text.trim() : '';
      } catch (error) {
        if (this.#allowance !== undefined) void this.#allowance.rest(error);
        throw error;
      }
    };
    const backup = this.#backup;
    if (backup === undefined) return there();
    const here = () => backup.hear(recording);
    const [first, second] = this.#allowance?.resting == null ? [there, here] : [here, there];
    try {
      return await first();
    } catch (one) {
      try {
        return await second();
      } catch (two) {
        const [eleven, local] = first === there ? [one, two] : [two, one];
        const said = messageFrom(eleven).trim();
        throw new Error(`${said}${/[.!?]$/.test(said) ? '' : '.'} I tried to hear you without it, and could not. ${messageFrom(local)}`);
      }
    }
  }

  /** A call has begun. What hears instead takes a moment to start. */
  async prepare(): Promise<void> {
    if (this.#allowance?.resting != null) await this.#backup?.load?.();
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

// -------------------------------------------------------------- synthesis

export class ElevenLabsTextToSpeech implements TextToSpeechProvider {
  readonly id = 'elevenlabs';
  readonly name = 'ElevenLabs';
  readonly processing = 'remote' as const;

  readonly #invoke: ShellInvoke | null;
  readonly #voice: (() => string) | undefined;

  #audio: HTMLAudioElement | null = null;
  #url: string | null = null;
  #speaking = false;

  /**
   * Measuring the voice as it plays, so the core can move with it.
   *
   * ElevenLabs reports no word boundaries - the browser synthesiser does, and
   * that is what the core used to swell on, so with ElevenLabs selected the
   * core stayed still through every reply. The brief asks for animation
   * synchronized with voice playback, and the only honest way to get it from
   * an audio file is to measure the audio.
   *
   * Which is better than word onsets anyway: it follows the waveform rather
   * than beating once per word. An oscillator would have looked similar and
   * meant nothing.
   *
   * One AudioContext for the life of the provider. Browsers cap how many a
   * page may have - six, commonly - so one per utterance would fail on the
   * seventh reply and keep failing.
   */
  #context: AudioContext | null = null;
  #analyser: AnalyserNode | null = null;
  #levelTimer: (() => void) | null = null;
  #onLevel: ((level: number) => void) | null = null;
  #level = 0;
  /** Lets go of whoever is waiting for the end of a sentence. */
  #cutOff: (() => void) | null = null;
  /** Incremented by every cancel, so a reply in flight knows it is stale. */
  #generation = 0;

  constructor(options: ElevenLabsOptions = {}) {
    this.#invoke = options.invoke ?? null;
    this.#voice = options.voice;
  }

  /**
   * The voice id the user chose, or null when the field is empty.
   *
   * Its own setting rather than the general one, which names a voice
   * installed on this computer. Duck-typed at the call site like `onWord` and
   * `onLevel`: a provider with no such notion does not answer.
   */
  async preferredVoiceId(): Promise<string | null> {
    const chosen = this.#voice?.().trim() ?? '';
    return chosen === '' ? null : chosen;
  }

  get speaking(): boolean {
    return this.#speaking;
  }

  /** Latest measured loudness of the voice, 0..1. */
  get level(): number {
    return this.#level;
  }

  /**
   * Subscribe to the voice's loudness while it plays.
   *
   * Duck-typed at the call site exactly as the recognition side's `onLevel`
   * is, because not every synthesiser can report this and a required method
   * would force the ones that cannot to invent a number.
   */
  onLevel(handler: (level: number) => void): () => void {
    this.#onLevel = handler;
    return () => {
      this.#onLevel = null;
    };
  }

  isAvailable(): ProviderAvailability {
    if (!this.#invoke) return shellMissing();
    if (typeof Audio === 'undefined') {
      return { available: false, reason: 'This browser cannot play audio.' };
    }
    return { available: true };
  }

  async listVoices(): Promise<SpeechVoice[]> {
    // A list that cannot be fetched is an empty list, not a failure. Reading
    // the account's voices is a separate permission from speaking, and
    // ElevenLabs keys are restricted by default - so a key that speaks
    // perfectly well may still be refused here.
    return this.#fetchVoices().catch(() => []);
  }

  /** The account's voices, or the reason they could not be read. */
  async #fetchVoices(): Promise<SpeechVoice[]> {
    const invoke = this.#invoke;
    if (!invoke) return [];

    const response = await invoke<{ voices?: unknown }>('elevenlabs_voices');
    const voices = Array.isArray(response.voices) ? response.voices : [];

    return voices.flatMap((entry): SpeechVoice[] => {
      const voice = entry as { voice_id?: unknown; name?: unknown; labels?: unknown };
      if (typeof voice.voice_id !== 'string') return [];
      const labels = (voice.labels ?? {}) as { language?: unknown };
      return [
        {
          id: voice.voice_id,
          name: typeof voice.name === 'string' ? voice.name : voice.voice_id,
          // Reported where the account reports it. Not guessed at 'en-US',
          // which is what `selectVoice` would then rank on.
          lang: typeof labels.language === 'string' ? labels.language : '',
        },
      ];
    });
  }

  async speak(text: string, options?: { voiceId?: string; rate?: number }): Promise<void> {
    const invoke = this.#invoke;
    if (!invoke) throw new Error(shellMissing().reason);

    const voiceId = options?.voiceId?.trim();
    if (!voiceId) {
      // Only reached with the voice field empty. Never defaulted to one of
      // ElevenLabs' stock voices: a voice silently chosen for the user is a
      // voice they did not pick. If the account could not be read either,
      // that is said too, in ElevenLabs' own words rather than as a guess.
      const unread = await this.#fetchVoices().then(
        () => null,
        (error: unknown) => messageFrom(error),
      );
      throw new Error(
        'No ElevenLabs voice is chosen. Add a voice id in Settings.' +
          (unread === null ? '' : ` The account's voices could not be read either: ${unread}`),
      );
    }

    const spoken = text.trim();
    if (spoken === '') return;

    this.cancel();
    const generation = this.#generation;

    const encoded = await invoke<string>('elevenlabs_speak', { text: spoken, voiceId });
    // Cancelled while the audio was being synthesised. Playing it now would
    // mean Victor talking over the thing that interrupted it.
    if (generation !== this.#generation) return;

    // A blob URL, not a data: URL. The content policy allows `media-src
    // 'self' blob:` and nothing else, so a data URL here is silently blocked
    // and presents as synthesis that succeeds and never makes a sound.
    const blob = new Blob([fromBase64(encoded)], { type: 'audio/mpeg' });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    // The setting is a percentage and `playbackRate` is a multiplier. Passed
    // straight through, the default of 100 asked for a hundred times normal
    // speed, which the browser refuses by throwing - so every reply was
    // synthesised, paid for, and thrown away before a sound was made.
    if (options?.rate !== undefined) {
      audio.playbackRate = Math.min(4, Math.max(0.25, options.rate / 100));
    }

    this.#url = url;
    this.#audio = audio;
    this.#speaking = true;
    this.#listen(audio);

    try {
      await new Promise<void>((resolve, reject) => {
        // Cut off is finished too. This never settled, so whatever had asked
        // him to speak waited for ever, and a call went no further.
        this.#cutOff = resolve;
        audio.addEventListener('ended', () => resolve());
        audio.addEventListener('error', () =>
          reject(new Error('The synthesised audio could not be played.')),
        );
        void audio.play().catch(reject);
      });
    } finally {
      // Only tear down what is still ours: a cancel part-way through has
      // already replaced these and revoked the URL.
      if (generation === this.#generation) this.#release();
    }
  }

  cancel(): void {
    this.#generation += 1;
    try {
      this.#audio?.pause();
    } catch {
      // Not playing.
    }
    this.#release();
    this.#cutOff?.();
    this.#cutOff = null;
  }

  pause(): void {
    this.#audio?.pause();
  }

  /** From a moment before, so that no word is lost to having been stopped. */
  resume(): void {
    const audio = this.#audio;
    if (audio === null) return;
    audio.currentTime = Math.max(0, audio.currentTime - REWIND_S);
    void audio.play().catch(() => this.cancel());
  }

  get progress(): number | null {
    const audio = this.#audio;
    return audio !== null && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.currentTime / audio.duration : null;
  }

  /**
   * Route the element through an analyser so its loudness can be read.
   *
   * `createMediaElementSource` takes the element's output out of the page and
   * into the graph, so the connection to `destination` is not optional - omit
   * it and the reply plays silently, which looks exactly like synthesis that
   * failed. Each utterance has its own element, which is what makes a fresh
   * source node legal: a second one on the same element throws.
   *
   * Failing here must not stop Victor speaking. The measurement is for an
   * animation; the audio is the point.
   */
  #listen(audio: HTMLAudioElement): void {
    try {
      this.#context ??= new AudioContext();
      const context = this.#context;
      // Autoplay policy can leave a context suspended until a gesture. By the
      // time Victor is speaking there has been one, but resuming is harmless
      // if it is already running.
      void context.resume().catch(() => undefined);

      const source = context.createMediaElementSource(audio);
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      // Not optional - see above.
      analyser.connect(context.destination);
      this.#analyser = analyser;

      const buffer = new Uint8Array(analyser.fftSize);
      this.#levelTimer = every(LEVEL_INTERVAL_MS, () => {
        analyser.getByteTimeDomainData(buffer);
        // Scaled: speech RMS sits well below 1, and an unscaled level barely
        // moves the core. Capped so a loud passage cannot exceed the range.
        this.#level = Math.min(1, rmsFromBytes(buffer) * 4);
        this.#onLevel?.(this.#level);
      });
    } catch {
      // No measurement this time. The core will not swell, which is the same
      // honest failure as a synthesiser that reports no word boundaries.
      this.#level = 0;
    }
  }

  #release(): void {
    if (this.#levelTimer !== null) {
      this.#levelTimer();
      this.#levelTimer = null;
    }
    this.#analyser?.disconnect();
    this.#analyser = null;
    this.#level = 0;
    this.#onLevel?.(0);

    if (this.#url !== null) {
      URL.revokeObjectURL(this.#url);
      this.#url = null;
    }
    this.#audio = null;
    this.#speaking = false;
  }
}
