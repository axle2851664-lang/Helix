import type { Allowance } from './allowance.js';
import { describeVoiceNow } from './standing.js';
import { selectLocalVoice } from './selectVoice.js';
import type { ProviderAvailability, SpeechVoice, TextToSpeechProvider } from './types.js';

/** How long until he is expected to have begun. Longer things take longer. */
const BEGUN_MS = 8_000;
const PER_LETTER_MS = 6;

type Leveled = TextToSpeechProvider & {
  onLevel?: (handler: (level: number) => void) => () => void;
  preferredVoiceId?: () => Promise<string | null>;
  prepare?: () => Promise<void>;
  readonly voiceNow?: string;
  withoutNatural?: () => Promise<string | null>;
};

/**
 * The voice he is meant to have, and one on this computer for when he cannot.
 *
 * The same reply that ElevenLabs would not say is said by the other, so nothing
 * is lost at the moment it runs out. It goes back by itself: see `Allowance`.
 */
export class BackedVoice implements TextToSpeechProvider {
  readonly id = 'elevenlabs';
  readonly processing = 'remote' as const;
  readonly #main: Leveled;
  readonly #backup: Leveled;
  readonly #allowance: Allowance;
  readonly #runningLow: (() => Promise<boolean>) | undefined;
  #speaking: Leveled;
  #run = 0;
  #cut: (() => void) | null = null;
  /** The backup in use, by name. Known once it has been looked for. */
  #local: SpeechVoice | null | undefined;

  constructor(options: { main: TextToSpeechProvider; backup: TextToSpeechProvider; allowance: Allowance; runningLow?: () => Promise<boolean> }) {
    this.#main = options.main;
    this.#backup = options.backup;
    this.#allowance = options.allowance;
    this.#runningLow = options.runningLow;
    this.#speaking = options.main;
  }

  /** Whichever is speaking, or would. */
  get #now(): Leveled {
    return this.speaking ? this.#speaking : this.#allowance.resting === null ? this.#main : this.#backup;
  }
  get name(): string {
    return this.#now === this.#main ? this.#main.name : (this.#local?.name ?? 'a voice on this computer');
  }
  /** Changes when the voice does, for whoever has got used to one of them. */
  get voiceNow(): string {
    return this.#speaking === this.#main ? 'main' : (this.#backup.voiceNow ?? 'backup');
  }

  isAvailable(): ProviderAvailability {
    const main = this.#main.isAvailable();
    return main.available || !this.#backup.isAvailable().available ? main : { available: true };
  }
  listVoices(): Promise<SpeechVoice[]> {
    return this.#main.listVoices();
  }
  async preferredVoiceId(): Promise<string | null> {
    // An empty id has to reach ElevenLabs, which says what to do about it.
    return (await this.#main.preferredVoiceId?.()) ?? '';
  }

  /** Whose voice it is and why, in words. */
  async describe(): Promise<string> {
    return describeVoiceNow(this.#allowance.resting, await this.localVoice(), Date.now(), await this.withoutNatural());
  }
  /** Why the natural voice here is not the one it would be. */
  async withoutNatural(): Promise<string | null> {
    return (await this.#backup.withoutNatural?.()) ?? null;
  }
  /**
   * A call has begun. The voice here takes a few seconds to start, so where it
   * is the one, or soon may be, it starts now and not in the middle of a reply.
   */
  async prepare(): Promise<void> {
    if (this.#backup.prepare === undefined) return;
    if (this.#allowance.resting !== null || (await this.#runningLow?.().catch(() => false)) === true) await this.#backup.prepare();
  }
  get onMain(): boolean {
    return this.#allowance.resting === null;
  }
  /** Try ElevenLabs with the next thing said, whatever happened before. */
  tryAgain(): void {
    this.#allowance.again();
  }

  /** The best voice there is on this computer. Null when there is none. */
  async localVoice(): Promise<SpeechVoice | null> {
    // Looked for each time: one can be added, or stop working.
    this.#local = selectLocalVoice(await this.#backup.listVoices().catch(() => []));
    return this.#local;
  }

  async speak(text: string, options: { voiceId?: string; rate?: number } = {}): Promise<void> {
    const run = (this.#run += 1);
    let refused: unknown;
    if (this.#allowance.resting === null) {
      this.#speaking = this.#main;
      try {
        await this.#begunInTime(this.#main.speak(text, options), text.length);
        // Cut off is not a sign that it is well. Only finishing is.
        if (run === this.#run) this.#allowance.clear();
        return;
      } catch (error) {
        if (run !== this.#run) return;
        refused = error;
        // Not waited for. What to say about it can come after saying it.
        void this.#allowance.rest(error);
      }
    }
    if (!this.#backup.isAvailable().available) throw refused ?? new Error('ElevenLabs is not available, and there is no voice on this computer.');
    await this.speakLocally(text, options.rate, run);
  }

  /**
   * On a call a minute of silence is a broken call, and that is how long a
   * connection takes to give up. If nothing has been heard by then, it is
   * called off and the other one says it.
   */
  async #begunInTime(speaking: Promise<void>, length: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        if (this.#main.speaking) return;
        reject(new Error('ElevenLabs took too long to answer.'));
        this.#main.cancel();
      }, BEGUN_MS + length * PER_LETTER_MS);
    });
    const cut = new Promise<void>((resolve) => (this.#cut = resolve));
    try {
      await Promise.race([speaking, late, cut]);
    } finally {
      clearTimeout(timer);
      // Called off, whatever it goes on to say of itself is of no interest.
      speaking.catch(() => undefined);
    }
  }

  /** In the voice on this computer, whatever ElevenLabs would say. */
  async speakLocally(text: string, rate?: number, run = (this.#run += 1)): Promise<void> {
    const voice = await this.localVoice();
    if (run !== this.#run) return;
    this.#speaking = this.#backup;
    await this.#backup.speak(text, { ...(voice === null ? {} : { voiceId: voice.id }), ...(rate === undefined ? {} : { rate }) });
  }

  cancel(): void {
    this.#run += 1;
    this.#main.cancel();
    this.#backup.cancel();
    // Even before a sound was made, when there is nothing yet to stop.
    this.#cut?.();
  }
  get speaking(): boolean {
    return this.#main.speaking || this.#backup.speaking;
  }
  pause(): void {
    this.#speaking.pause?.();
  }
  resume(): void {
    this.#speaking.resume?.();
  }
  get progress(): number | null {
    return this.#speaking.progress ?? null;
  }
  get level(): number {
    return this.#speaking.level ?? 0;
  }
  onLevel(handler: (level: number) => void): () => void {
    const stops = [this.#main.onLevel?.(handler), this.#backup.onLevel?.(handler)];
    return () => stops.forEach((stop) => stop?.());
  }
  onWord(listener: () => void): () => void {
    return this.#backup.onWord?.(listener) ?? (() => undefined);
  }
}
