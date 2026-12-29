import { CutShort, type KokoroVoice } from './kokoro/KokoroVoice.js';
import { selectLocalVoice } from './selectVoice.js';
import type { ProviderAvailability, SpeechVoice, TextToSpeechProvider } from './types.js';

/** Long enough not to stumble over every reply, and no longer. */
const REST_MS = 60_000;

/**
 * Every voice there is on this computer: the natural British one where it has
 * been fetched, and those Windows came with.
 *
 * One of those steps in where the other cannot, part-way through a reply if
 * need be. Silence is the only thing worse than a robot.
 */
export class LocalVoice implements TextToSpeechProvider {
  readonly id = 'local';
  readonly name = 'a voice on this computer';
  readonly processing = 'on-device' as const;
  readonly #natural: KokoroVoice;
  readonly #windows: TextToSpeechProvider;
  readonly #now: () => number;
  readonly #trouble: ((why: string) => void) | undefined;
  /** Whether the natural one is to be used at all. It is slow, and that is for the person to choose. */
  readonly #wanted: () => boolean;
  #speaking: TextToSpeechProvider;
  #run = 0;
  #restUntil = 0;
  /** What went wrong with the natural one last. Null once it has spoken. */
  #why: string | null = null;

  constructor(options: { natural: KokoroVoice; windows: TextToSpeechProvider; now?: () => number; trouble?: (why: string) => void; wanted?: () => boolean }) {
    this.#natural = options.natural;
    this.#windows = options.windows;
    this.#now = options.now ?? (() => Date.now());
    this.#trouble = options.trouble;
    this.#wanted = options.wanted ?? (() => true);
    this.#speaking = options.windows;
  }

  isAvailable(): ProviderAvailability {
    const windows = this.#windows.isAvailable();
    return windows.available ? windows : this.#natural.isAvailable();
  }

  /** What could be used at this moment. One that has just failed could not. */
  async listVoices(): Promise<SpeechVoice[]> {
    const natural = !this.#wanted() || this.#now() < this.#restUntil ? [] : await this.#natural.listVoices();
    return [...natural, ...(await this.#windows.listVoices().catch(() => []))];
  }

  /** Why the natural one is not the one, where there is something to say. */
  async withoutNatural(): Promise<string | null> {
    if (!this.#wanted()) return null;
    const { available, reason } = this.#natural.isAvailable();
    if (!available) return reason ?? null;
    if (!(await this.#natural.installed())) return 'George, the British voice, is not on this computer yet. Close Victor and start him again to fetch it.';
    return this.#why === null ? null : `George, the British voice, stopped working: ${this.#why}`;
  }

  async prepare(): Promise<void> {
    if (this.#wanted() && this.#now() >= this.#restUntil) await this.#natural.prepare().catch(() => undefined);
  }

  async speak(text: string, options: { voiceId?: string; rate?: number } = {}): Promise<void> {
    const run = (this.#run += 1);
    const rate = options.rate === undefined ? {} : { rate: options.rate };
    let left = text;
    let voiceId = options.voiceId;
    if (voiceId?.startsWith('kokoro:') === true) {
      this.#speaking = this.#natural;
      try {
        await this.#natural.speak(text, rate);
        if (run === this.#run) this.#why = null;
        return;
      } catch (error) {
        if (run !== this.#run) return;
        this.#restUntil = this.#now() + REST_MS;
        this.#why = error instanceof Error ? error.message : String(error);
        this.#trouble?.(this.#why);
        if (!this.#windows.isAvailable().available) throw error;
        if (error instanceof CutShort) left = error.rest;
        voiceId = selectLocalVoice(await this.#windows.listVoices().catch(() => []))?.id;
        if (run !== this.#run) return;
      }
    }
    this.#speaking = this.#windows;
    await this.#windows.speak(left, { ...rate, ...(voiceId === undefined ? {} : { voiceId }) });
  }

  cancel(): void {
    this.#run += 1;
    this.#natural.cancel();
    this.#windows.cancel();
  }
  /** Changes with the voice, for whoever has got used to one of them. */
  get voiceNow(): string {
    return this.#speaking.id;
  }
  get speaking(): boolean {
    return this.#natural.speaking || this.#windows.speaking;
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
    return this.#natural.onLevel(handler);
  }
  onWord(listener: () => void): () => void {
    return this.#windows.onWord?.(listener) ?? (() => undefined);
  }
}
