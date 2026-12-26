import { messageFrom } from '../ai/transport.js';
import type { DesktopPort, Target } from './port.js';

/**
 * A live view of the screen, for as long as it is asked for.
 *
 * NOTHING RUNS UNTIL IT IS OPENED, and closing it stops the work, drops the
 * last picture and tells the shell to let go. One picture is held at a time
 * and none is written anywhere: this is a window, not a recording.
 *
 * IT LOOKS AS OFTEN AS THINGS CHANGE. Three times a second while something is
 * moving, easing off to once every few seconds while nothing is, and slower
 * still during a game or with nobody watching.
 */
export interface FeedState {
  readonly open: boolean;
  readonly paused: boolean;
  readonly target: Target;
  /** A picture as an address an `<img>` takes, or null. */
  readonly picture: string | null;
  readonly covered: number;
  /** Why there is no picture, or empty. */
  readonly why: string;
}

export interface FeedOptions {
  readonly port: DesktopPort;
  /** Applications the person never wants looked at. */
  readonly hide: () => Promise<readonly string[]>;
  /** True while a game has the machine, or nobody can see the panel. */
  readonly easy: () => boolean;
  readonly later?: (work: () => void, ms: number) => unknown;
  readonly cancel?: (timer: unknown) => void;
}

export const QUICKEST = 350;
export const SLOWEST = 3_000;
const EASY = 5_000;

const CLOSED: FeedState = {
  open: false, paused: false, target: { kind: 'monitor', monitor: 1 }, picture: null, covered: 0, why: '',
};

export class Feed {
  readonly #options: FeedOptions;
  readonly #later: (work: () => void, ms: number) => unknown;
  readonly #cancel: (timer: unknown) => void;
  readonly #listeners = new Set<(state: FeedState) => void>();
  #state: FeedState = CLOSED;
  #timer: unknown = null;
  #mark = '';
  #gap = QUICKEST;
  #width = 1280;
  /** Bumped by anything that makes an answer on its way unwanted. */
  #run = 0;

  constructor(options: FeedOptions) {
    this.#options = options;
    this.#later = options.later ?? ((work, ms) => setTimeout(work, ms));
    this.#cancel = options.cancel ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
  }

  get state(): FeedState {
    return this.#state;
  }

  subscribe(listener: (state: FeedState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #set(change: Partial<FeedState>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of [...this.#listeners]) listener(this.#state);
  }

  #restart(): void {
    this.#run += 1;
    if (this.#timer !== null) this.#cancel(this.#timer);
    this.#timer = null;
    this.#mark = '';
    this.#gap = QUICKEST;
    if (this.#state.open && !this.#state.paused) void this.#look(this.#run);
  }

  open(target: Target = this.#state.target): void {
    this.#set({ ...CLOSED, open: true, target });
    this.#restart();
  }

  /** Watch something else. The old picture goes at once. */
  watch(target: Target): void {
    if (!this.#state.open) return this.open(target);
    this.#set({ target, picture: null, why: '' });
    this.#restart();
  }

  pause(): void {
    if (!this.#state.open) return;
    this.#set({ paused: true });
    this.#restart();
    void this.#options.port.release().catch(() => undefined);
  }

  resume(): void {
    if (!this.#state.open) return;
    this.#set({ paused: false });
    this.#restart();
  }

  close(): void {
    if (!this.#state.open) return;
    this.#set(CLOSED);
    this.#restart();
    void this.#options.port.release().catch(() => undefined);
  }

  /** How wide it is being shown, so no more is asked for than can be seen. */
  detail(width: number): void {
    const wanted = Math.min(2560, Math.max(480, Math.round(width / 160) * 160));
    if (wanted === this.#width) return;
    this.#width = wanted;
    this.#restart();
  }

  async #look(run: number): Promise<void> {
    try {
      const shown = await this.#options.port.frame(
        this.#state.target, this.#width, this.#mark, await this.#options.hide(),
      );
      // Closed, paused or pointed elsewhere while this was on its way.
      if (run !== this.#run) return;
      if (shown.why !== '') {
        this.#mark = '';
        this.#gap = SLOWEST;
        this.#set({ picture: null, why: shown.why });
      } else if (shown.changed) {
        this.#mark = shown.mark;
        this.#gap = QUICKEST;
        this.#set({ picture: `data:image/jpeg;base64,${shown.image}`, covered: shown.covered, why: '' });
      } else {
        this.#gap = Math.min(SLOWEST, Math.round(this.#gap * 1.4));
      }
    } catch (error) {
      if (run !== this.#run) return;
      this.#gap = SLOWEST;
      this.#set({ picture: null, why: messageFrom(error) });
    }
    this.#timer = this.#later(() => void this.#look(run), this.#options.easy() ? EASY : this.#gap);
  }
}
