import type { ScreenMemory } from './ScreenMemory.js';
import { decide, type Foreground, type PasswordProbe, type Verdict } from './policy.js';

/**
 * Victor glancing at the screen, with everything that has to be true first.
 *
 * FIVE THINGS HOLD, AND EACH IS HERE RATHER THAN IN A README:
 *
 *   OFF UNTIL ASKED. Read from the store on every tick, not cached. Turning
 *   it on is a decision; staying on across a restart because a field was
 *   still true is not.
 *
 *   A FRAME IS NEVER TAKEN WITHOUT A YES. The cheap sample - which window,
 *   is focus in a password box - always runs first and the gate always runs
 *   on it. The expensive capture only happens after. There is no path that
 *   grabs a frame and then decides.
 *
 *   A PARTLY COVERED FRAME IS DROPPED. The shell reports how many password
 *   rectangles it found and how many it managed to paint out. If those
 *   differ, the frame is thrown away without being looked at. A frame with
 *   one of three password boxes covered is worse than no frame, because it
 *   looks like it worked.
 *
 *   NOTHING REACHES THE DISK. The newest frame is held in memory and
 *   replaced by the next one. Writing frames out is a separate decision with
 *   its own switch, off by default, and this class does not write even when
 *   it is on - it reports that it may, and the writing lives where the
 *   person can see it.
 *
 *   THE INDICATOR IS DRIVEN BY WHAT HAPPENED, NOT BY WHAT WAS INTENDED. It
 *   turns on after a frame has been taken and off the moment one is refused,
 *   so a light that is on means Victor looked, not that Victor meant to.
 */

export interface CapturedFrame {
  /** PNG bytes, base64. Already painted over on the shell side. */
  readonly png: string;
  readonly width: number;
  readonly height: number;
  /**
   * Areas the shell worked out it had to cover. Areas rather than boxes:
   * two password fields close enough to touch are covered as one, so that
   * no hairline of original pixels survives between them.
   */
  readonly found: number;
  /** How many it painted out. Equal to `found`, or the frame is dropped. */
  readonly painted: number;
  readonly at: number;
}

export interface ScreenPort {
  /** False in a browser, where none of this is possible. */
  readonly available: boolean;
  /** The cheap question: what is in front, and is focus in a password box? */
  look(): Promise<{ foreground: Foreground; password: PasswordProbe }>;
  /** The expensive one. Redaction has already happened when this returns. */
  grab(): Promise<CapturedFrame | null>;
}

export interface ScreenState {
  readonly available: boolean;
  readonly enabled: boolean;
  readonly paused: boolean;
  /** True only just after a frame was actually taken. Drives the indicator. */
  readonly looking: boolean;
  /** Why the last tick did or did not take a frame, in the person's words. */
  readonly reason: string;
  readonly lastFrameAt: number | null;
}

export interface ScreenWatchOptions {
  port: ScreenPort;
  memory: ScreenMemory;
  clock?: () => number;
  /** The least time between two frames. */
  minGapMs?: number;
}

/** Slow on purpose: a glance, not a recording. */
export const MIN_GAP_MS = 2_000;

export class ScreenWatch {
  readonly #port: ScreenPort;
  readonly #memory: ScreenMemory;
  readonly #clock: () => number;
  readonly #minGap: number;
  readonly #listeners = new Set<(state: ScreenState) => void>();

  #paused = false;
  #looking = false;
  #reason = 'screen awareness is switched off';
  #lastFrameAt: number | null = null;
  #latest: CapturedFrame | null = null;
  #busy = false;

  constructor(options: ScreenWatchOptions) {
    this.#port = options.port;
    this.#memory = options.memory;
    this.#clock = options.clock ?? (() => Date.now());
    this.#minGap = options.minGapMs ?? MIN_GAP_MS;
  }

  /** The stored settings, for the screen that lets the person change them. */
  get memory(): ScreenMemory {
    return this.#memory;
  }

  async state(): Promise<ScreenState> {
    return {
      available: this.#port.available,
      enabled: await this.#memory.enabled(),
      paused: this.#paused,
      looking: this.#looking,
      reason: this.#reason,
      lastFrameAt: this.#lastFrameAt,
    };
  }

  /** The newest frame, or null. Replaced each time; never accumulated. */
  latest(): CapturedFrame | null {
    return this.#latest;
  }

  subscribe(listener: (state: ScreenState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * The one-click and hotkey stop.
   *
   * Stops looking and throws away the frame in hand. It does not turn the
   * feature off: somebody who hits the stop because a bank page is open
   * wants it back afterwards, and a stop that silently became "off for good"
   * would train them not to use it.
   */
  pause(): void {
    this.#paused = true;
    this.#forget('you have paused it');
  }

  resume(): void {
    this.#paused = false;
    this.#announce('waiting for the next look');
  }

  async setEnabled(enabled: boolean): Promise<void> {
    await this.#memory.setEnabled(enabled);
    if (!enabled) {
      this.#forget('screen awareness is switched off');
    } else {
      this.#paused = false;
      this.#announce('waiting for the next look');
    }
  }

  /** Throw away whatever is held, without changing any setting. */
  forget(): void {
    this.#forget('nothing is being held');
  }

  async tick(): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    try {
      const verdict = await this.#ask();
      if (!verdict.capture) {
        // Refusing means letting go of what was held, not merely not adding
        // to it. A frame kept from before a bank page opened is still a frame.
        this.#forget(verdict.why);
        return;
      }

      const now = this.#clock();
      if (this.#lastFrameAt !== null && now - this.#lastFrameAt < this.#minGap) {
        return;
      }

      const frame = await this.#port.grab();
      if (frame === null) {
        this.#forget('the screen could not be read');
        return;
      }
      if (frame.painted !== frame.found) {
        // Say what happened. A dropped frame with no explanation looks like
        // a feature that does not work.
        this.#forget(
          `dropped a frame - ${frame.found} areas to cover, ${frame.painted} covered`,
        );
        return;
      }

      this.#latest = frame;
      this.#lastFrameAt = frame.at;
      this.#looking = true;
      this.#announce('looking at the screen');
    } finally {
      this.#busy = false;
    }
  }

  async #ask(): Promise<Verdict> {
    if (!this.#port.available) {
      return { capture: false, why: 'this build cannot see the screen' };
    }
    const enabled = await this.#memory.enabled();
    if (!enabled) {
      // Asked before looking, so a `false` in the store is enough to stop the
      // probe running at all.
      return decide({
        enabled: false,
        paused: this.#paused,
        foreground: { app: '', title: '' },
        password: 'unavailable',
        excluded: [],
      });
    }
    const seen = await this.#port.look();
    return decide({
      enabled,
      paused: this.#paused,
      foreground: seen.foreground,
      password: seen.password,
      excluded: await this.#memory.excluded(),
    });
  }

  #forget(reason: string): void {
    this.#latest = null;
    this.#looking = false;
    this.#announce(reason);
  }

  #announce(reason: string): void {
    this.#reason = reason;
    void this.state().then((state) => {
      for (const listener of this.#listeners) listener(state);
    });
  }
}
