import type { ProviderAvailability, SpeechVoice, TextToSpeechProvider } from '../types.js';
import { Player } from './Player.js';
import { AT_FIRST, learn, waitFor, type Speed } from './pacing.js';
import { MODEL, RATE, VOICE, type FromMaker, type ToMaker } from './protocol.js';

/** Kept ready this long after it was last wanted. It is half a gigabyte. */
const KEPT_MS = 5 * 60_000;
/**
 * Slower than this and he is giving less than he costs.
 *
 * It was 2, and 2 is what a four-core machine with nothing else running does:
 * he switched himself off and a Windows voice took over, which is exactly what
 * nobody wanted. Only hopeless is hopeless now, and `always` overrides even that.
 */
const TOO_SLOW = 3.4;
/** A word or two takes about as long to make as a sentence, and says nothing. */
const WORTH_TIMING_S = 2;
/** Longer than this is worse than a pause between two sentences. */
const MOST_WAIT_MS = 3_500;
/** Looked at again soon: a game that was running may have stopped. */
const BUSY_MS = 2 * 60_000;

export const BRITISH: SpeechVoice = { id: `kokoro:${VOICE}`, name: 'George (Natural)', lang: 'en-GB', local: true };

/** Some of it was said and the rest was not. */
export class CutShort extends Error {
  constructor(message: string, readonly rest: string) {
    super(message);
  }
}

export interface Maker {
  postMessage(message: ToMaker): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<FromMaker>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export interface KokoroOptions {
  readonly make?: () => Maker;
  readonly player?: Player;
  readonly fetch?: typeof globalThis.fetch;
  /** Whether it may use more than one processor core. On one it takes twice as long. */
  readonly manyCores?: () => boolean;
  /** Keep him whatever his pace: the person would rather wait than have a robot. */
  readonly always?: () => boolean;
}

/**
 * A natural British voice that is made on this computer.
 *
 * Kokoro, an open voice model (Apache-2.0). It is fetched once with the other
 * models, by `npm run fetch:models`, and after that uses no internet and no
 * credits. See `docs/VOICE.md`.
 */
export class KokoroVoice implements TextToSpeechProvider {
  readonly id = 'kokoro';
  readonly name = BRITISH.name;
  readonly processing = 'on-device' as const;

  readonly #options: KokoroOptions;
  readonly #player: Player;
  #installed: Promise<boolean> | null = null;
  #maker: { it: Maker; ready: Promise<void> } | null = null;
  #idle: ReturnType<typeof setTimeout> | undefined;
  #id = 0;
  #hear: ((message: FromMaker) => void) | null = null;
  #cutOff: (() => void) | null = null;
  #speaking = false;
  /** How much of the text each piece takes it to. */
  #through: number[] = [];
  /** Seconds of work to a second of speech, lately. */
  #pace: number[] = [];
  #slowUntil = 0;
  /** Learnt as he goes, and kept for the next thing he says. */
  #speed: Speed = AT_FIRST;

  /** What the sound card is doing, and how much has been handed to it. */
  get sound(): { state: string; spoken: number } {
    return { state: this.#player.state, spoken: this.#player.spoken };
  }

  constructor(options: KokoroOptions = {}) {
    this.#options = options;
    this.#player = options.player ?? new Player();
  }

  #manyCores(): boolean {
    return this.#options.manyCores?.() ?? (typeof crossOriginIsolated === 'boolean' && crossOriginIsolated && (navigator.hardwareConcurrency ?? 1) >= 4);
  }

  #threads(): number {
    if (!this.#manyCores()) return 1;
    const cores = navigator.hardwareConcurrency ?? 4;
    return Math.max(2, Math.min(6, Math.floor(cores / 2) + (cores <= 4 ? 1 : 0)));
  }

  isAvailable(): ProviderAvailability {
    if (typeof AudioContext === 'undefined' || (this.#options.make === undefined && typeof Worker === 'undefined')) return { available: false, reason: 'This browser cannot run a voice of its own.' };
    if (this.tooSlow) return { available: false, reason: 'This computer is too busy to make the British voice fast enough.' };
    return { available: true };
  }
  get tooSlow(): boolean {
    return this.#options.always?.() !== true && Date.now() < this.#slowUntil;
  }
  /** Seconds of work to a second of speech, lately. Null until he has spoken enough to say. */
  get pace(): number | null {
    return this.#pace.length === 0 ? null : this.#pace.reduce((sum, one) => sum + one, 0) / this.#pace.length;
  }
  #time(took: number, seconds: number): void {
    if (seconds < WORTH_TIMING_S) return;
    this.#pace = [...this.#pace, took / 1000 / seconds].slice(-4);
    if (this.#pace.length < 4 || this.#pace.reduce((sum, one) => sum + one, 0) / 4 <= TOO_SLOW) return;
    // A game may be using it all. Looked at again in a while.
    this.#slowUntil = Date.now() + BUSY_MS;
    this.#pace = [];
  }

  /**
   * Whether it has been fetched. Asked again while it has not, since it can be
   * at any time.
   *
   * By asking for the first few bytes, and not with a HEAD: a HEAD is answered
   * differently by different servers, and in a built app by one that was never
   * meant to take one. The type is looked at because a page that is missing is
   * answered with the application itself, and says that all is well. The size
   * is looked at because a download that stopped half way leaves a file that
   * is there and useless.
   */
  async installed(): Promise<boolean> {
    this.#installed ??= (async () => {
      const there = async (path: string, least: number) => {
        const response = await (this.#options.fetch ?? fetch)(new URL(`models/${MODEL}/${path}`, document.baseURI), { headers: { Range: 'bytes=0-63' } });
        if (!response.ok || (response.headers.get('content-type') ?? '').includes('html')) return false;
        const whole = Number(/\/(\d+)$/.exec(response.headers.get('content-range') ?? '')?.[1] ?? response.headers.get('content-length') ?? 0);
        return whole === 0 || whole >= least;
      };
      return (await Promise.all([there('onnx/model_fp16.onnx', 100_000_000), there(`voices/${VOICE}.bin`, 400_000), there('tokenizer.json', 2_000)])).every(Boolean);
    })().catch(() => false);
    const is = await this.#installed;
    if (!is) this.#installed = null;
    return is;
  }

  async listVoices(): Promise<SpeechVoice[]> {
    return this.isAvailable().available && (await this.installed()) ? [BRITISH] : [];
  }

  /** Have it in hand, since it is about to be needed and takes a moment. */
  async prepare(): Promise<void> {
    if (this.#maker !== null || !this.isAvailable().available || !(await this.installed())) return;
    await this.#ready();
    // The first thing it makes takes twice as long, so that is nothing.
    this.#send({ do: 'say', id: 0, text: 'Hello there.', speed: 1 });
  }

  #ready(): Promise<void> {
    clearTimeout(this.#idle);
    if (this.#maker === null) {
      const it = this.#options.make?.() ?? (new Worker(new URL('./maker.worker.ts', import.meta.url), { type: 'module' }) as unknown as Maker);
      const ready = new Promise<void>((resolve, reject) => {
        const broken = (why: string) => {
          if (this.#maker?.it === it) this.#maker = null;
          it.terminate();
          this.#hear?.({ is: 'failed', id: this.#id, why });
          reject(new Error(`The British voice could not be started. ${why}`));
        };
        it.onerror = (event) => broken(event.message || 'Its worker stopped.');
        it.onmessage = ({ data }) => {
          if (data.is === 'ready') resolve();
          else if (data.is === 'broken') broken(data.why);
          else this.#hear?.(data);
        };
      });
      // Whoever is waiting is told. Nobody waiting is not an error of its own.
      ready.catch(() => undefined);
      this.#maker = { it, ready };
      // Half of them, and never more than it can use, so the rest goes on.
      it.postMessage({ do: 'load', base: document.baseURI, threads: this.#threads() });
    }
    const { ready } = this.#maker;
    this.#leaveLater();
    return ready;
  }

  #send(message: ToMaker): void {
    this.#maker?.it.postMessage(message);
  }

  /** Half a gigabyte is not kept for the chance of being needed again. */
  #leaveLater(): void {
    clearTimeout(this.#idle);
    this.#idle = setTimeout(() => {
      if (this.#speaking) return this.#leaveLater();
      this.#maker?.it.terminate();
      this.#maker = null;
    }, KEPT_MS);
    (this.#idle as unknown as { unref?: () => void }).unref?.();
  }

  async speak(text: string, options: { voiceId?: string; rate?: number } = {}): Promise<void> {
    this.cancel();
    if (text.trim() === '') return;
    const id = (this.#id += 1);
    const cut = new Promise<'cut'>((resolve) => (this.#cutOff = () => resolve('cut')));
    this.#speaking = true;
    this.#through = [];
    try {
      if ((await Promise.race([this.#ready(), cut])) === 'cut' || id !== this.#id) return;
      const maker = this.#maker?.it;
      if (maker === undefined) throw new Error('The British voice stopped.');
      let all = false;
      let plan: readonly number[] = [];
      let made = 0;
      /** Made, and not being said yet. Null once he has begun. */
      let held: Float32Array<ArrayBuffer>[] | null = [];
      let since = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const begin = () => {
        clearTimeout(timer);
        const ready = held ?? [];
        held = null;
        if (id === this.#id) ready.forEach((samples) => this.#player.add(samples));
      };
      await Promise.race([cut, new Promise<void>((resolve, reject) => {
        this.#player.onEmpty = () => {
          if (all) resolve();
        };
        this.#hear = (message) => {
          if (!('id' in message) || message.id !== id) return;
          if (message.is === 'plan') plan = message.letters;
          else if (message.is === 'piece') {
            this.#time(message.took, message.samples.length / RATE);
            this.#through.push(message.through);
            this.#speed = learn(this.#speed, plan[made] ?? 0, message.samples.length / RATE, message.took / 1000);
            made += 1;
            if (held === null) return this.#player.add(message.samples);
            held.push(message.samples);
            since ||= performance.now();
            const wait = Math.min(waitFor(held.reduce((sum, one) => sum + one.length / RATE, 0), plan.slice(made), this.#speed) * 1000, MOST_WAIT_MS - (performance.now() - since));
            clearTimeout(timer);
            if (wait <= 30) begin();
            else timer = setTimeout(begin, wait);
          } else if (message.is === 'done') {
            all = true;
            if (held !== null) begin();
            if (this.#player.empty) resolve();
          } else if (message.is === 'failed') {
            const said = this.#through.at(-1) ?? 0;
            if (held !== null) begin();
            // What was made is said, and the rest is for something else to say.
            const stop = () => reject(new CutShort(message.why, said === 0 ? text : fromThere(text, said)));
            if (this.#player.empty) stop();
            else this.#player.onEmpty = stop;
          }
        };
        maker.postMessage({ do: 'say', id, text, speed: Math.min(2, Math.max(0.5, (options.rate ?? 100) / 100)) });
      })]);
    } finally {
      if (id === this.#id) {
        this.#speaking = false;
        this.#hear = null;
        this.#player.onEmpty = null;
        this.#player.stop();
        if (this.#maker !== null) this.#leaveLater();
      }
    }
  }

  cancel(): void {
    if (this.#speaking) this.#maker?.it.postMessage({ do: 'stop', id: this.#id });
    this.#id += 1;
    this.#hear = null;
    this.#player.onEmpty = null;
    this.#player.stop();
    this.#speaking = false;
    this.#cutOff?.();
    this.#cutOff = null;
  }
  get speaking(): boolean {
    return this.#speaking;
  }
  pause(): void {
    this.#player.pause();
  }
  resume(): void {
    this.#player.resume();
  }
  get level(): number {
    return this.#player.level;
  }
  onLevel(handler: (level: number) => void): () => void {
    this.#player.onLevel = handler;
    return () => {
      this.#player.onLevel = null;
    };
  }
  get progress(): number | null {
    if (!this.#speaking) return null;
    const before = this.#through[this.#player.said - 1] ?? 0;
    return before + ((this.#through[this.#player.said] ?? before) - before) * this.#player.within;
  }
}

/** The text from about there on, starting with a whole word. */
export function fromThere(text: string, share: number): string {
  const at = Math.floor(text.length * share);
  const space = text.lastIndexOf(' ', at);
  return text.slice(space === -1 ? 0 : space).trim();
}
