import type { Activity, DisplayLevel } from '../display/brightness.js';
import type { DisplayPort } from '../display/BrightnessKeeper.js';

import { tauriInvoke, type TauriInvoke } from './TauriPlatform.js';

/**
 * The brightness, from the web side.
 *
 * Four narrow commands and no general one. A page cannot read or change a
 * monitor's brightness, and cannot see what application is in front, so every
 * one of these is a no-op in a browser - reported through `available` rather
 * than faked.
 *
 * READ FAILURES ARE NOT ZERO. If the shell cannot read a display, this returns
 * an empty list, never a list of zeroes. The difference matters more here than
 * almost anywhere: the caller writes down what it reads as the brightness to
 * put back, and a zero written down as the original is a black screen later.
 *
 * WRITE FAILURES ARE NOT SWALLOWED. Unlike the dock bridge, a failed write
 * throws. The caller keeps its record of the original specifically so it can
 * try again, and a write that quietly reports success would throw that record
 * away with the brightness still wrong.
 */

export class ShellDisplays implements DisplayPort {
  readonly #invoke: TauriInvoke | null;

  constructor(invoke: TauriInvoke | null = tauriInvoke()) {
    this.#invoke = invoke;
  }

  get available(): boolean {
    return this.#invoke !== null;
  }

  async levels(): Promise<DisplayLevel[]> {
    if (this.#invoke === null) return [];
    try {
      const raw = await this.#invoke<unknown>('display_levels');
      return readLevels(raw);
    } catch {
      // Nothing readable. Empty, not zeroes - see above.
      return [];
    }
  }

  async write(levels: readonly DisplayLevel[]): Promise<void> {
    if (this.#invoke === null) {
      throw new Error('no display control on this build');
    }
    if (levels.length === 0) return;
    await this.#invoke<null>('display_write', { levels: levels.map((entry) => ({ ...entry })) });
  }

  async sample(): Promise<Activity> {
    if (this.#invoke === null) return 'none';
    try {
      const raw = await this.#invoke<unknown>('display_activity');
      if (raw === 'media' || raw === 'game') return raw;
      return 'none';
    } catch {
      // A failed probe is not an activity. Saying "none" means the brightness
      // gets put back, which is the safe direction to fail in.
      return 'none';
    }
  }
}

/**
 * Only entries that are really a display and a whole percentage get through.
 *
 * The shell is trusted more than a web page, but this value becomes "what the
 * brightness was", and a malformed one becomes a wrong brightness that the
 * person has to fix by hand.
 */
function readLevels(raw: unknown): DisplayLevel[] {
  if (!Array.isArray(raw)) return [];
  const levels: DisplayLevel[] = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const display = record['display'];
    const level = record['level'];
    if (typeof display !== 'string' || display === '') continue;
    if (typeof level !== 'number' || !Number.isInteger(level)) continue;
    if (level < 0 || level > 100) continue;
    levels.push({ display, level });
  }
  return levels;
}
