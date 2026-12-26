import type { ActivityManager, ActivityToken } from '../core/ActivityManager.js';
import { messageFrom } from '../ai/transport.js';
import { readRedacted } from '../core/readRedacted.js';
import type { EventBus } from '../core/EventBus.js';
import { VictorError } from '../core/VictorError.js';
import type { Logger } from '../core/Logger.js';
import type { SettingsManager } from '../settings/SettingsManager.js';
import type {
  SpeechToTextProvider,
  SpeechVoice,
  TextToSpeechProvider,
  VoiceState,
} from './types.js';
import { describeSelection, selectVoice } from './selectVoice.js';

/**
 * The voice pipeline (spec 9).
 *
 *   microphone -> recognition -> orchestrator -> response -> synthesis -> speaker
 *
 * Rules enforced here rather than left to the UI:
 *
 * - **The microphone indicator cannot lie.** `MICROPHONE_STARTED` is emitted
 *   only after the provider confirms the device is live, and `MICROPHONE_STOPPED`
 *   is emitted from the provider's own end callback. The indicator follows real
 *   device state, never an optimistic UI flag.
 * - **Nothing is recorded.** Victor keeps the transcript text only; no audio is
 *   captured, buffered or stored (spec 9).
 * - **Victor can always be interrupted.** `stopSpeaking()` cancels synthesis
 *   immediately, and starting to listen cancels any speech in progress.
 * - **Refuses rather than fails obscurely.** A provider that cannot run, a
 *   network-dependent provider while offline, or a missing microphone each
 *   produce a readable reason.
 */

export interface VoiceManagerOptions {
  settings: SettingsManager;
  logger: Logger;
  activity: ActivityManager;
  bus?: EventBus;
  stt?: SpeechToTextProvider;
  tts?: TextToSpeechProvider;
  /** Reports connectivity, so a remote provider is refused while offline. */
  isOnline?: () => boolean;
}

export interface VoiceSnapshot {
  state: VoiceState;
  /** Live transcript while listening, including interim text. */
  transcript: string;
  /** Last error, cleared when listening starts again. */
  error: string | null;
  micLive: boolean;
  /** Live microphone level 0..1, when the provider measures it. */
  level: number;
}

export type VoiceListener = (snapshot: VoiceSnapshot) => void;

export class VoiceManager {
  readonly #settings: SettingsManager;
  readonly #logger: Logger;
  readonly #activity: ActivityManager;
  readonly #bus: EventBus | undefined;
  readonly #stt: SpeechToTextProvider | undefined;
  readonly #tts: TextToSpeechProvider | undefined;
  readonly #isOnline: () => boolean;
  readonly #listeners = new Set<VoiceListener>();

  #state: VoiceState = 'idle';
  #transcript = '';
  #error: string | null = null;
  #activityToken: ActivityToken | null = null;
  #level = 0;
  /** True between a tap on the sphere and the end of what it started. */
  #session = false;
  #offLevel: (() => void) | null = null;
  /**
   * The chosen voice, resolved once. `undefined` means not yet looked up;
   * `null` means looked up and this machine has no voices at all - two states
   * a single nullable could not keep apart, and the difference decides whether
   * to probe again.
   */
  #voice: SpeechVoice | null | undefined = undefined;
  /** The `voiceId` setting the cache was built for, so a change re-resolves. */
  #voiceChosenFor = '';
  /** Resolves with the final transcript when listening ends. */
  #pending: ((transcript: string) => void) | null = null;

  constructor(options: VoiceManagerOptions) {
    this.#settings = options.settings;
    this.#logger = options.logger.child('voice');
    this.#activity = options.activity;
    this.#bus = options.bus;
    this.#stt = options.stt;
    this.#tts = options.tts;
    this.#isOnline = options.isOnline ?? (() => true);
  }

  get snapshot(): VoiceSnapshot {
    return {
      state: this.#state,
      transcript: this.#transcript,
      error: this.#error,
      micLive: this.#stt?.listening ?? false,
      level: this.#level,
    };
  }

  get state(): VoiceState {
    return this.#state;
  }

  subscribe(listener: VoiceListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit(): void {
    const snapshot = this.snapshot;
    for (const listener of [...this.#listeners]) {
      try {
        listener(snapshot);
      } catch (error) {
        this.#logger.error('A voice listener threw.', error);
      }
    }
  }

  #setState(state: VoiceState): void {
    if (this.#state === state) return;
    this.#state = state;
    this.#emit();
  }

  /**
   * Why voice input cannot be used right now, or null when it can.
   * Checked before any attempt, so the UI explains rather than failing.
   */
  inputBlocker(): string | null {
    if (this.#settings.get('speechToTextProvider') === 'none') {
      return 'No speech provider is configured. Choose one in Settings under Voice.';
    }
    if (!this.#stt) {
      return 'The selected speech provider is not available in this build.';
    }

    const availability = this.#stt.isAvailable();
    if (!availability.available) {
      return availability.reason ?? 'Speech recognition is unavailable.';
    }

    // A provider that streams audio to a service cannot work offline, and
    // must not be started only to fail mid-utterance.
    if (this.#stt.requiresNetwork) {
      if (this.#settings.get('offlineMode') === 'offline') {
        return `${this.#stt.name} sends audio to an online service, and Victor is in offline mode.`;
      }
      if (!this.#isOnline()) {
        return `${this.#stt.name} needs a network connection, and you appear to be offline.`;
      }
    }

    return null;
  }

  /** Why speech output cannot be used, or null when it can. */
  outputBlocker(): string | null {
    if (this.#settings.get('textToSpeechProvider') === 'none') {
      return 'No text-to-speech provider is configured.';
    }
    if (!this.#tts) return 'The selected voice provider is not available in this build.';
    const availability = this.#tts.isAvailable();
    return availability.available ? null : (availability.reason ?? 'Speech output is unavailable.');
  }

  /**
   * Where recognised audio is processed, for the privacy notice.
   * Null when there is no usable provider.
   */
  get inputProcessing(): { location: string; providerName: string } | null {
    if (!this.#stt) return null;
    return { location: this.#stt.processing, providerName: this.#stt.name };
  }

  /**
   * The sphere was tapped: listening is allowed until `endSession`.
   *
   * The one door to the microphone. `listen` refuses without it, so no
   * keyboard shortcut, timer, model or future feature can open a microphone
   * by calling it, and there is no wake word because nothing is ever heard
   * before the tap.
   */
  beginSession(): void {
    this.#session = true;
  }

  /** Stop listening now, and allow nothing further until the next tap. */
  endSession(): void {
    this.#session = false;
    this.stopListening();
  }

  get sessionOpen(): boolean {
    return this.#session;
  }

  /**
   * Start listening. Resolves with the final transcript, or an empty string if
   * nothing was heard. Rejects with a readable VictorError when it cannot start.
   */
  async listen(): Promise<string> {
    if (!this.#session) {
      throw new VictorError('CAPABILITY_UNAVAILABLE', 'I only listen after you tap the sphere.', {
        technical: 'listen() called outside a session.',
      });
    }
    const blocker = this.inputBlocker();
    if (blocker !== null) {
      throw new VictorError('CAPABILITY_UNAVAILABLE', blocker, {
        technical: 'listen() called while input is blocked.',
      });
    }
    if (this.#state === 'listening') return '';

    // Interrupting Victor by starting to speak is the natural gesture (spec 9).
    this.stopSpeaking();

    // Providers that measure microphone level drive the on-screen meter, so
    // the user can see the microphone is genuinely hearing something.
    const metered = this.#stt as { onLevel?: (h: (l: number) => void) => () => void };
    if (typeof metered.onLevel === 'function') {
      this.#offLevel = metered.onLevel((level) => {
        this.#level = level;
        this.#emit();
      });
    }

    const stt = this.#stt as SpeechToTextProvider;
    this.#transcript = '';
    this.#error = null;

    let finalTranscript = '';

    try {
      await stt.start({
        onResult: (result) => {
          if (result.isFinal) finalTranscript += result.transcript;
          // Interim text is shown live but never accumulated.
          this.#transcript = (finalTranscript + (result.isFinal ? '' : result.transcript)).trim();
          this.#emit();
        },
        onError: (error) => {
          // "no-speech" is an ordinary outcome, not a failure to report loudly.
          if (error.code !== 'no-speech' && error.code !== 'aborted') {
            this.#error = error.message;
            this.#logger.warn('Speech recognition error.', { code: error.code, cause: error.cause });
          }
          this.#setState('error');
        },
        onEnd: () => {
          this.#offLevel?.();
          this.#offLevel = null;
          this.#level = 0;
          this.#endActivity();
          this.#bus?.emit('MICROPHONE_STOPPED', { reason: 'recognition-ended' });
          if (this.#state !== 'error') this.#setState('idle');
          this.#emit();
          const resolve = this.#pending;
          this.#pending = null;
          resolve?.(finalTranscript.trim());
        },
      });
    } catch (error) {
      this.#endActivity();
      // Providers contract to throw user-readable messages (see types.ts), and
      // theirs are more actionable than a generic fallback - "Microphone access
      // was denied. Allow it in your browser settings" beats "could not start".
      const specific =
        error instanceof Error && error.message.trim() !== '' ? error.message : null;
      const victor =
        error instanceof VictorError
          ? error
          : new VictorError(
              'CAPABILITY_UNAVAILABLE',
              specific ?? 'Victor could not start listening.',
              { technical: `listen() failed: ${String(error)}` },
            );

      this.#error = victor.userMessage;
      this.#setState('error');
      throw victor;
    }

    // Ended while the microphone was still being opened - a permission prompt
    // can take a while. Without this the stop would find nothing to stop, and
    // the microphone would then open after being told not to.
    if (!this.#session) {
      stt.stop();
      return '';
    }

    // Only now is the device genuinely live.
    this.#bus?.emit('MICROPHONE_STARTED', { deviceId: null });
    this.#activityToken = this.#activity.begin('listening');
    this.#setState('listening');

    return new Promise<string>((resolve) => {
      this.#pending = resolve;
    });
  }

  /** Stop listening. The pending listen() resolves with what was heard. */
  stopListening(): void {
    this.#stt?.stop();
  }

  /**
   * Which voice will actually speak.
   *
   * This existed as `selectVoice` and was never called: `speak` passed only a
   * rate, so every reply came out in whatever the browser's default happened
   * to be - on Windows, an American one. The ranking was written, tested, and
   * wired to nothing.
   *
   * Resolved once and cached. `listVoices` waits on a `voiceschanged` event
   * that may take a second, and paying that on every sentence would put a
   * pause in the middle of a conversation.
   */
  async #resolveVoice(tts: TextToSpeechProvider): Promise<SpeechVoice | null> {
    /**
     * An id chosen for this provider is used exactly as given.
     *
     * It used to be looked up in the provider's own list first and dropped
     * when it was not there. For ElevenLabs that list is a separate request
     * with a separate permission, so a key allowed to speak but not to read
     * voices made Victor throw away a perfectly good id and stay silent
     * without ever asking for speech. The list is for showing names; whether
     * an id works is for the provider to say when it is used.
     */
    const own = tts as { preferredVoiceId?: () => Promise<string | null> };
    const chosenHere =
      typeof own.preferredVoiceId === 'function'
        ? await own.preferredVoiceId().catch(() => null)
        : null;
    if (chosenHere !== null) return { id: chosenHere, name: `${tts.name} ${chosenHere}`, lang: '' };

    const preferred = this.#settings.get('voiceId');

    if (this.#voice !== undefined && this.#voiceChosenFor === preferred) return this.#voice;

    const voices = await tts.listVoices();
    // An explicit choice wins, but only if it is still installed - a voice can
    // be removed between sessions, and falling back beats failing silently.
    const chosen =
      (preferred !== '' ? voices.find((voice) => voice.id === preferred) : undefined) ??
      selectVoice(voices);

    this.#voice = chosen;
    this.#voiceChosenFor = preferred;
    return chosen;
  }

  /**
   * What the interface should say about the voice, in words.
   *
   * Never implies a British voice is in use when the machine has none - which
   * is not hypothetical: the machine this was written on has exactly three
   * voices installed, all American, so the honest answer there is that Victor
   * will sound American until a British voice is added.
   */
  async describeVoice(): Promise<string> {
    if (!this.#tts) return 'No speech provider is available in this build.';
    const voice = await this.#resolveVoice(this.#tts);
    // An id with no language attached. Describing it would mean guessing an
    // accent, and "no English voice is installed" would be untrue.
    if (voice !== null && voice.lang === '') return `Using ${voice.name}.`;
    return describeSelection(voice);
  }

  /** What would speak right now, by name. Null when nothing can. */
  get speakerName(): string | null {
    return this.#tts?.name ?? null;
  }

  /** Speak a response. Resolves when finished or interrupted. */
  async speak(text: string): Promise<void> {
    const blocker = this.outputBlocker();
    if (blocker !== null) {
      // Not an error: the user simply has no voice output configured, and the
      // reply is already visible as text.
      this.#logger.debug('Speech output skipped.', { reason: blocker });
      return;
    }

    const tts = this.#tts as TextToSpeechProvider;
    // So an error read afterwards is about this reply and not an older one.
    this.#error = null;
    this.#setState('speaking');
    const token = this.#activity.begin('speaking');

    /**
     * Measure the voice while it plays, where the synthesiser can report it.
     *
     * The same field the microphone fills while listening, because the core
     * asks one question - how loud is it right now - and two numbers for that
     * would need a rule about which wins. Duck-typed like everything else on
     * this boundary: a synthesiser that cannot measure returns nothing and
     * the core stays still, which is the honest failure.
     */
    const metered = tts as { onLevel?: (handler: (level: number) => void) => () => void };
    const offLevel =
      typeof metered.onLevel === 'function'
        ? metered.onLevel((level) => {
            this.#level = level;
            this.#emit();
          })
        : null;

    try {
      const voice = await this.#resolveVoice(tts);
      await tts.speak(text, {
        rate: this.#settings.get('speechRate'),
        ...(voice ? { voiceId: voice.id } : {}),
      });
    } catch (error) {
      this.#logger.warn('Speech synthesis failed.', error);

      /*
        The REASON, not just the fact, and through `messageFrom`: the shell
        rejects with a plain `{ message }` rather than an Error, so reading
        only Errors threw away everything ElevenLabs ever said.

        Redacted first. A failure can carry a response body, and a response
        body can carry the key that was sent with it.
      */
      const why = readRedacted(messageFrom(error)).text.slice(0, 300);
      this.#error = `Victor could not say that out loud. ${why}`;
    } finally {
      offLevel?.();
      this.#level = 0;
      token.end('completed');
      if (this.#state === 'speaking') this.#setState('idle');
      this.#emit();
    }
  }

  /**
   * Subscribe to word onsets while Victor is speaking.
   *
   * Duck-typed, exactly as `onLevel` is on the recognition side: a synthesiser
   * that does not report boundaries returns a no-op unsubscribe, and the
   * caller gets no events rather than invented ones. The core on screen uses
   * this to swell on the words actually being said; with no events it simply
   * does not swell, which is the honest failure.
   */
  onSpokenWord(listener: () => void): () => void {
    const tts = this.#tts as { onWord?: (h: () => void) => () => void } | null;
    if (!tts || typeof tts.onWord !== 'function') return () => {};
    return tts.onWord(listener);
  }

  /** Interrupt Victor mid-sentence (spec 9). */
  stopSpeaking(): void {
    this.#tts?.cancel();
    if (this.#state === 'speaking') this.#setState('idle');
  }

  /** Mark the thinking phase between recognition and a response. */
  beginProcessing(): void {
    this.#setState('processing');
  }

  endProcessing(): void {
    if (this.#state === 'processing') this.#setState('idle');
  }

  #endActivity(): void {
    this.#activityToken?.end('completed');
    this.#activityToken = null;
  }

  /** Release the microphone and stop any speech. Used on shutdown (spec 28). */
  shutdown(): void {
    this.stopListening();
    this.stopSpeaking();
    this.#endActivity();
    this.#setState('idle');
  }
}
