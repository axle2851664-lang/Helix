import { ActivitySettle, type SettleRules } from './ActivitySettle.js';
import type { BrightnessMemory } from './BrightnessMemory.js';
import {
  plan,
  type Activity,
  type BrightnessPreset,
  type DisplayLevel,
  type Plan,
} from './brightness.js';

/**
 * The thing that actually changes the brightness, and the thing responsible for
 * changing it back.
 *
 * It owns one invariant and the code is arranged so that breaking it needs a
 * deliberate edit: **the baseline reaches durable storage before any display is
 * written to.** Not in parallel, not afterwards. If the write to storage fails,
 * no brightness is changed at all - a screen that stays as it is costs nothing,
 * and a screen dimmed with no record of what it was is a screen the person has
 * to fix by hand.
 *
 * Putting it back happens in four places, all of them the same code:
 *   - the activity ends,
 *   - `stop()`, when Victor is quitting,
 *   - `start()`, when a record from a previous run is found,
 *   - the feature being switched off.
 */

export interface DisplayPort {
  /** False when there is no shell to ask - a browser, or a build without it. */
  readonly available: boolean;
  /** Every display's current brightness. Empty when none can be read. */
  levels(): Promise<DisplayLevel[]>;
  /** Write these brightnesses. Displays not listed are left alone. */
  write(levels: readonly DisplayLevel[]): Promise<void>;
  /** What the person appears to be doing right now, from one sample. */
  sample(): Promise<Activity>;
}

export interface KeeperState {
  readonly available: boolean;
  readonly enabled: boolean;
  readonly preset: BrightnessPreset;
  readonly activity: Activity;
  /** True when Victor is holding a brightness it owes the person back. */
  readonly holding: boolean;
}

export interface BrightnessKeeperOptions {
  port: DisplayPort;
  memory: BrightnessMemory;
  rules?: SettleRules;
  clock?: () => number;
  /** Told what happened, for the settings screen and for the logs. */
  onChange?: (note: string) => void;
}

export class BrightnessKeeper {
  readonly #port: DisplayPort;
  readonly #memory: BrightnessMemory;
  readonly #settle: ActivitySettle;
  readonly #clock: () => number;
  readonly #onChange: (note: string) => void;
  #busy = false;
  #running = false;

  constructor(options: BrightnessKeeperOptions) {
    this.#port = options.port;
    this.#memory = options.memory;
    this.#settle = new ActivitySettle(options.rules);
    this.#clock = options.clock ?? (() => Date.now());
    this.#onChange = options.onChange ?? (() => {});
  }

  get watching(): boolean {
    return this.#running;
  }

  get activity(): Activity {
    return this.#settle.settled;
  }

  /**
   * Begin watching - and first, put right anything a previous run left behind.
   *
   * The recovery runs whether or not the feature is still switched on. A
   * baseline on disk means a screen that was changed and never changed back,
   * and that is owed regardless of what the person has since turned off.
   */
  async start(): Promise<void> {
    await this.recover();
    if (!this.#port.available) {
      this.#onChange('no display control on this build');
      return;
    }
    if (!(await this.#memory.enabled())) return;
    this.#settle.reset();
    this.#running = true;
  }

  /** Put the brightness back and stop watching. Safe to call twice. */
  async stop(): Promise<void> {
    this.#running = false;
    this.#settle.reset();
    await this.#act(await this.#planFor('none'));
  }

  /**
   * Restore a baseline left by a previous run, if there is one.
   *
   * Separate from `start` only so it can be called on its own at any point -
   * it is the same plan either way.
   */
  async recover(): Promise<void> {
    const baseline = await this.#memory.baseline();
    if (baseline === null) return;
    this.#onChange('found a brightness from a previous run');
    await this.#act(await this.#planFor('none'));
  }

  /** What the person can see and change in Settings. */
  async state(): Promise<KeeperState> {
    return {
      available: this.#port.available,
      enabled: await this.#memory.enabled(),
      preset: await this.#memory.preset(),
      activity: this.#settle.settled,
      holding: (await this.#memory.baseline()) !== null,
    };
  }

  /** Every display whose brightness the shell can actually read. */
  async displays(): Promise<DisplayLevel[]> {
    if (!this.#port.available) return [];
    return this.#port.levels();
  }

  /**
   * Turn the watching on or off.
   *
   * Switching it off puts the brightness back first. Leaving a screen dim
   * because somebody turned the feature off mid-film would be the worst
   * possible reading of "off".
   */
  async setEnabled(enabled: boolean): Promise<void> {
    await this.#memory.setEnabled(enabled);
    if (!enabled) {
      await this.stop();
      return;
    }
    await this.start();
  }

  /**
   * Change the numbers.
   *
   * Takes effect now rather than next time. Without the re-apply, `plan` would
   * see an activity it has already handled and report "already set" - so
   * changing the number during a film would do nothing until the film ended,
   * which looks exactly like a broken slider.
   */
  async setPreset(preset: BrightnessPreset): Promise<void> {
    await this.#memory.setPreset(preset);
    const settled = this.#settle.settled;
    if (!this.#running || settled === 'none') return;
    // Back to the original first, so the baseline that gets written next is
    // the real one and not the brightness this feature just applied.
    await this.#act(await this.#planFor('none'));
    await this.#act(await this.#planFor(settled));
  }

  /**
   * Take whatever the screen is at right now as the number for an activity.
   *
   * This exists because nobody knows what brightness they want as a number.
   * They know it when they see it. So the way to set this is to put the
   * screen where you like it with the keys you already use, and then tell
   * Victor to remember that - rather than guessing at "thirty per cent" and
   * sliding until it looks right.
   *
   * With more than one display it takes the first, which is the built-in
   * panel when there is one. One number cannot describe two screens that
   * disagree, and picking the one the person is almost certainly looking at
   * beats averaging two into a brightness neither of them has.
   *
   * Returns what it stored, or null when no display could be read.
   */
  async captureCurrent(which: 'media' | 'game'): Promise<number | null> {
    const levels = await this.#port.levels();
    const first = levels[0];
    if (first === undefined) return null;
    const preset = await this.#memory.preset();
    await this.setPreset({ ...preset, [which]: first.level });
    return first.level;
  }

  /** One poll. Does nothing unless the samples have settled on something new. */
  async tick(): Promise<void> {
    if (!this.#running || this.#busy) return;
    this.#busy = true;
    try {
      const settled = this.#settle.push(await this.#port.sample());
      if (settled === null) return;
      await this.#act(await this.#planFor(settled));
    } finally {
      this.#busy = false;
    }
  }

  async #planFor(activity: Activity): Promise<Plan> {
    return plan({
      activity,
      baseline: await this.#memory.baseline(),
      preset: await this.#memory.preset(),
      now: await this.#port.levels(),
      at: this.#clock(),
    });
  }

  async #act(decision: Plan): Promise<void> {
    if (decision.kind === 'nothing') return;

    if (decision.kind === 'apply') {
      // The record first. If this throws, nothing below runs and no screen has
      // been touched - which is the outcome to prefer.
      await this.#memory.remember(decision.baseline);
      if (decision.set.length > 0) await this.#port.write(decision.set);
      this.#onChange(`${decision.baseline.activity}: brightness set`);
      return;
    }

    if (decision.set.length > 0) await this.#port.write(decision.set);
    // Forgotten only after the writes, so a failure halfway leaves the record
    // in place for the next attempt rather than losing the original.
    await this.#memory.forget();
    this.#onChange(`brightness put back - ${decision.why}`);
  }
}
