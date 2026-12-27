import { messageFrom } from '../ai/transport.js';

/**
 * Whether ElevenLabs can be used at this moment, and if not, until when.
 *
 * While it rests, what is on this computer does the work instead.
 *
 * It is tried again by itself. A request that is refused for want of credits
 * costs none, so once an hour is no more than a short pause in one reply.
 */
export type Trouble =
  /** No credits left until the month begins again. */
  | 'spent'
  /** It would not do this: the key, the plan, or the voice that was asked for. */
  | 'refused'
  /** Not answering, or too busy to. */
  | 'away';

export interface Resting {
  readonly why: Trouble;
  /** What ElevenLabs said about it. */
  readonly said: string;
  /** When it will next be tried. */
  readonly until: number;
  /** When the credits begin again, if ElevenLabs would say. */
  readonly resetsAt: number | null;
}

const MINUTE = 60_000;
const REST: Readonly<Record<Trouble, number>> = { spent: 60 * MINUTE, refused: 10 * MINUTE, away: 2 * MINUTE };

export function troubleWith(error: unknown): Trouble {
  const kind = typeof error === 'object' && error !== null && 'kind' in error ? error.kind : undefined;
  if (kind === 'spent' || kind === 'refused' || kind === 'away') return kind;
  const said = messageFrom(error);
  if (/quota|credits? (?:remaining|left|required)|character limit/i.test(said)) return 'spent';
  if (/\b40[0-4]\b|\b422\b|api key|not configured|permission|voice is chosen|valid voice/i.test(said)) return 'refused';
  return 'away';
}

export class Allowance {
  #resting: Resting | null = null;
  readonly #now: () => number;
  readonly #resetsAt: (() => Promise<number | null>) | undefined;
  readonly #listeners = new Set<(resting: Resting | null) => void>();

  constructor(options: { now?: () => number; resetsAt?: () => Promise<number | null> } = {}) {
    this.#now = options.now ?? (() => Date.now());
    this.#resetsAt = options.resetsAt;
  }

  /** Set while something else should be used, and null when it may be tried. */
  get resting(): Resting | null {
    return this.#resting !== null && this.#now() < this.#resting.until ? this.#resting : null;
  }
  /** What was last wrong, though it may be time to try again. */
  get last(): Resting | null {
    return this.#resting;
  }

  subscribe(listener: (resting: Resting | null) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** It would not do it. Resolves when it is known for how long. */
  async rest(error: unknown): Promise<Resting> {
    const why = troubleWith(error);
    const again = this.#resting?.why === why;
    const known = again ? this.#resting?.resetsAt ?? null : null;
    const said = messageFrom(error);
    this.#resting = { why, said, until: this.#now() + REST[why], resetsAt: known };
    if (why === 'spent' && known === null) {
      const resetsAt = (await this.#resetsAt?.().catch(() => null)) ?? null;
      if (resetsAt !== null && resetsAt > this.#now()) this.#resting = { why, said, resetsAt, until: Math.min(this.#resting.until, resetsAt + MINUTE) };
    }
    if (!again) this.#tell(this.#resting);
    return this.#resting;
  }

  /** Something changed, such as a key, so it is worth trying at once. */
  again(): void {
    if (this.#resting !== null) this.#resting = { ...this.#resting, until: this.#now() };
  }

  /** It works. */
  clear(): void {
    if (this.#resting === null) return;
    this.#resting = null;
    this.#tell(null);
  }

  #tell(resting: Resting | null): void {
    for (const listener of [...this.#listeners]) listener(resting);
  }
}

/**
 * His voice and his ears are paid for out of the same credits, and need not
 * each find out. Only that is shared: a key made for speaking and not for
 * listening is no reason to stop speaking.
 *
 * Nor is being heard a sign that he can speak. A sentence costs next to
 * nothing to hear and a hundred times that to say, so the last few credits do
 * the one and not the other. Speaking is a sign that there are plenty.
 */
export function shareCredits(voice: Allowance, ears: Allowance): void {
  const tell = (to: Allowance, resting: Resting) => {
    if (resting.why === 'spent' && to.resting?.why !== 'spent') void to.rest({ kind: 'spent', message: resting.said });
  };
  voice.subscribe((resting) => {
    if (resting !== null) tell(ears, resting);
    else if (ears.last?.why === 'spent') ears.clear();
  });
  ears.subscribe((resting) => {
    if (resting !== null) tell(voice, resting);
  });
}
