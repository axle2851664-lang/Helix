import type { KeyValueStore } from '../storage/KeyValueStore.js';

import { NO_PRESET, validLevel, type Baseline, type BrightnessPreset } from './brightness.js';

/**
 * Where the baseline lives between a change and its undoing.
 *
 * In durable storage rather than in a field, because the case this exists for
 * is the one where the field is gone: Victor dimmed the screen for a film and
 * then crashed, or was killed, or the machine lost power. A baseline held in
 * memory is a baseline that only survives the situations where it was not
 * needed.
 *
 * The preset lives here too, and ships empty. Nothing is guessed on the
 * person's behalf - until they give numbers, detection runs and no brightness
 * is touched.
 */

const NAMESPACE = 'display';
const BASELINE = 'baseline';
const PRESET = 'preset';
const ENABLED = 'enabled';

export interface BrightnessMemoryOptions {
  store: KeyValueStore;
}

export class BrightnessMemory {
  readonly #store: KeyValueStore;

  constructor(options: BrightnessMemoryOptions) {
    this.#store = options.store;
  }

  /* ---------------- the baseline ---------------- */

  /**
   * The stored baseline, or null.
   *
   * A record that does not have the shape this version expects is treated as
   * absent and removed. A half-written or older record must not become a
   * brightness: the cost of ignoring one is a screen that stays as it is,
   * which is the correct failure.
   */
  async baseline(): Promise<Baseline | null> {
    const raw = await this.#store.get<unknown>(NAMESPACE, BASELINE);
    if (raw === undefined) return null;
    const parsed = readBaseline(raw);
    if (parsed === null) {
      await this.#store.delete(NAMESPACE, BASELINE);
      return null;
    }
    return parsed;
  }

  /**
   * Write the baseline. The caller must await this *before* changing any
   * display - that ordering is the whole point of the record.
   */
  async remember(baseline: Baseline): Promise<void> {
    await this.#store.set(NAMESPACE, BASELINE, baseline);
  }

  /** Forget it, once the brightness has been put back. */
  async forget(): Promise<void> {
    await this.#store.delete(NAMESPACE, BASELINE);
  }

  /* ---------------- the numbers ---------------- */

  async preset(): Promise<BrightnessPreset> {
    const raw = await this.#store.get<unknown>(NAMESPACE, PRESET);
    if (raw === undefined || raw === null || typeof raw !== 'object') return NO_PRESET;
    const record = raw as Record<string, unknown>;
    return { media: readLevel(record['media']), game: readLevel(record['game']) };
  }

  async setPreset(preset: BrightnessPreset): Promise<void> {
    await this.#store.set(NAMESPACE, PRESET, {
      media: readLevel(preset.media),
      game: readLevel(preset.game),
    });
  }

  /* ---------------- the switch ---------------- */

  /** Off until asked for. Watching what the person is doing is not a default. */
  async enabled(): Promise<boolean> {
    return (await this.#store.get<unknown>(NAMESPACE, ENABLED)) === true;
  }

  async setEnabled(enabled: boolean): Promise<void> {
    await this.#store.set(NAMESPACE, ENABLED, enabled);
  }
}

function readLevel(value: unknown): number | null {
  if (typeof value !== 'number' || !validLevel(value)) return null;
  return value;
}

function readBaseline(raw: unknown): Baseline | null {
  if (raw === null || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const before = readLevels(record['before']);
  const applied = readLevels(record['applied']);
  const activity = record['activity'];
  const at = record['at'];
  if (before === null || applied === null) return null;
  if (before.length === 0) return null;
  if (activity !== 'media' && activity !== 'game') return null;
  if (typeof at !== 'number' || !Number.isFinite(at)) return null;
  return { before, applied, activity, at };
}

function readLevels(raw: unknown): Array<{ display: string; level: number }> | null {
  if (!Array.isArray(raw)) return null;
  const levels: Array<{ display: string; level: number }> = [];
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object') return null;
    const record = entry as Record<string, unknown>;
    const display = record['display'];
    const level = record['level'];
    if (typeof display !== 'string' || display === '') return null;
    if (typeof level !== 'number' || !validLevel(level)) return null;
    levels.push({ display, level });
  }
  return levels;
}
