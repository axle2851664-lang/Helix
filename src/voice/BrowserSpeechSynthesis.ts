import type {
  ProviderAvailability,
  SpeechVoice,
  TextToSpeechProvider,
} from './types.js';

/**
 * Text to speech via the browser's SpeechSynthesis API.
 *
 * Unlike recognition, synthesis voices are generally installed with the
 * operating system and run on-device, so no audio leaves the machine. Some
 * browsers additionally offer remote voices; `processing` is reported as
 * 'unknown' rather than claiming on-device for every voice, because the API
 * does not reliably say which is which.
 */
export class BrowserSpeechSynthesis implements TextToSpeechProvider {
  readonly id = 'browser';
  readonly name = 'Browser speech synthesis';
  // Most voices are local, but the API does not distinguish reliably, and
  // guessing 'on-device' would be a privacy claim Victor cannot support.
  readonly processing = 'unknown' as const;

  get speaking(): boolean {
    return typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking;
  }

  static isSupported(): boolean {
    return typeof speechSynthesis !== 'undefined';
  }

  isAvailable(): ProviderAvailability {
    if (!BrowserSpeechSynthesis.isSupported()) {
      return { available: false, reason: 'This browser has no speech synthesis support.' };
    }
    return { available: true };
  }

  /**
   * Voices load asynchronously in some browsers, returning an empty list on the
   * first call. Wait for the voiceschanged event rather than reporting "no
   * voices" for what is really a timing artefact.
   */
  async listVoices(): Promise<SpeechVoice[]> {
    if (!BrowserSpeechSynthesis.isSupported()) return [];

    const toSpeechVoice = (voice: SpeechSynthesisVoice): SpeechVoice => ({
      id: voice.voiceURI,
      name: voice.name,
      lang: voice.lang,
      local: voice.localService,
    });

    const immediate = speechSynthesis.getVoices();
    if (immediate.length > 0) return immediate.map(toSpeechVoice);

    return new Promise<SpeechVoice[]>((resolve) => {
      const timer = setTimeout(() => {
        speechSynthesis.removeEventListener('voiceschanged', onChange);
        resolve(speechSynthesis.getVoices().map(toSpeechVoice));
      }, 1000);

      const onChange = () => {
        clearTimeout(timer);
        speechSynthesis.removeEventListener('voiceschanged', onChange);
        resolve(speechSynthesis.getVoices().map(toSpeechVoice));
      };

      speechSynthesis.addEventListener('voiceschanged', onChange);
    });
  }

  async speak(text: string, options: { voiceId?: string; rate?: number } = {}): Promise<void> {
    const availability = this.isAvailable();
    if (!availability.available) {
      throw new Error(availability.reason ?? 'Speech synthesis is unavailable.');
    }

    const trimmed = text.trim();
    if (trimmed === '') return;

    // Anything already speaking is replaced, so replies cannot pile up.
    this.cancel();

    return new Promise<void>((resolve, reject) => {
      const utterance = new SpeechSynthesisUtterance(trimmed);

      if (options.voiceId) {
        const match = speechSynthesis.getVoices().find((v) => v.voiceURI === options.voiceId);
        if (match) utterance.voice = match;
      }
      if (options.rate !== undefined) {
        // The API accepts 0.1-10; the setting is a percentage.
        utterance.rate = Math.min(10, Math.max(0.1, options.rate / 100));
      }

      // Fires as each word begins, where the platform supports it. Chrome and
      // Edge do; some Linux voices do not, and there the core simply does not
      // swell rather than swelling on an invented rhythm.
      this.#said = { of: trimmed.length, at: 0 };
      utterance.onboundary = (event) => {
        this.#said.at = event.charIndex;
        if (event.name === 'word' || event.name === undefined) this.#announceWord();
      };

      // Kept hold of: one the browser tidies away part-way never says it ended.
      this.#utterance = utterance;
      utterance.onend = () => {
        this.#over(utterance);
        resolve();
      };

      utterance.onerror = (event) => {
        this.#over(utterance);
        // A deliberate interrupt is not a failure - the user asked for it.
        if (event.error === 'canceled' || event.error === 'interrupted') {
          resolve();
          return;
        }
        reject(new Error(`Speech synthesis failed: ${event.error}`));
      };

      speechSynthesis.speak(utterance);
    });
  }

  /**
   * Word-onset listeners.
   *
   * A set rather than a single handler: the core subscribes for the life of
   * the screen, and a second subscriber must not silently replace the first.
   */
  readonly #wordListeners = new Set<() => void>();

  onWord(listener: () => void): () => void {
    this.#wordListeners.add(listener);
    return () => {
      this.#wordListeners.delete(listener);
    };
  }

  #announceWord(): void {
    for (const listener of this.#wordListeners) {
      try {
        listener();
      } catch {
        // A listener that throws must not stop the sentence being spoken.
      }
    }
  }

  #said = { of: 0, at: 0 };
  /** By the word it has got to. */
  get progress(): number | null {
    return this.speaking && this.#said.of > 0 ? this.#said.at / this.#said.of : null;
  }
  /**
   * As loud as he gets, since these voices do not say. It is only used to tell
   * him from somebody talking over him, and this errs towards him finishing.
   */
  get level(): number {
    return this.speaking && !this.#held ? 1 : 0;
  }
  #held = false;
  #utterance: SpeechSynthesisUtterance | null = null;

  #over(utterance: SpeechSynthesisUtterance): void {
    if (this.#utterance !== utterance) return;
    this.#utterance = null;
    this.#held = false;
  }

  pause(): void {
    this.#held = true;
    speechSynthesis.pause();
  }
  resume(): void {
    this.#held = false;
    speechSynthesis.resume();
  }

  cancel(): void {
    if (!BrowserSpeechSynthesis.isSupported()) return;
    // Held and then cancelled, it would stay held for the next thing said.
    if (this.#held) this.resume();
    try {
      speechSynthesis.cancel();
    } catch {
      // Nothing was speaking.
    }
  }
}
