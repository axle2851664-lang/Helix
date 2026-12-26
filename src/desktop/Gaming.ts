/**
 * Whether a game has the machine, so Victor can keep out of its way.
 *
 * Asked every twenty seconds, which costs nothing, and believed after two
 * answers the same: a video going full screen for a moment is not a game.
 */
export class Gaming {
  readonly #sample: () => Promise<'none' | 'media' | 'game'>;
  readonly #mode: () => 'auto' | 'on' | 'off';
  readonly #listeners = new Set<(easy: boolean) => void>();
  #last = false;
  #playing = false;

  constructor(options: { sample: () => Promise<'none' | 'media' | 'game'>; mode: () => 'auto' | 'on' | 'off' }) {
    this.#sample = options.sample;
    this.#mode = options.mode;
  }

  /** True while Victor should do as little as he can. */
  get easy(): boolean {
    const mode = this.#mode();
    return mode === 'on' || (mode === 'auto' && this.#playing);
  }

  subscribe(listener: (easy: boolean) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  async tick(): Promise<void> {
    const before = this.easy;
    if (this.#mode() === 'auto') {
      const now = (await this.#sample().catch(() => 'none' as const)) === 'game';
      if (now === this.#last) this.#playing = now;
      this.#last = now;
    }
    if (this.easy !== before) for (const listener of [...this.#listeners]) listener(this.easy);
  }
}
