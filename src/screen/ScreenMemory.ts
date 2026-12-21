import type { KeyValueStore } from '../storage/KeyValueStore.js';

import { normaliseApp } from './policy.js';

/**
 * What the person has decided about screen awareness.
 *
 * Three things, and the default of each is the cautious one: off, nothing
 * kept, nothing extra excluded on top of the list that cannot be removed.
 *
 * `enabled` is read from here and never cached across a restart. A capability
 * this invasive does not get to be on because a variable somewhere was still
 * true from last time.
 */

const NAMESPACE = 'screen';
const ENABLED = 'enabled';
const EXCLUDED = 'excluded';
const KEEP_FRAMES = 'keepFrames';

export class ScreenMemory {
  readonly #store: KeyValueStore;

  constructor(options: { store: KeyValueStore }) {
    this.#store = options.store;
  }

  /** Off unless the person has explicitly turned it on. */
  async enabled(): Promise<boolean> {
    return (await this.#store.get<unknown>(NAMESPACE, ENABLED)) === true;
  }

  async setEnabled(enabled: boolean): Promise<void> {
    await this.#store.set(NAMESPACE, ENABLED, enabled);
  }

  /** Applications the person added, on top of the ones that cannot be removed. */
  async excluded(): Promise<string[]> {
    const raw = await this.#store.get<unknown>(NAMESPACE, EXCLUDED);
    if (!Array.isArray(raw)) return [];
    const apps: string[] = [];
    for (const entry of raw) {
      if (typeof entry !== 'string') continue;
      const app = normaliseApp(entry);
      if (app !== '' && !apps.includes(app)) apps.push(app);
    }
    return apps;
  }

  async setExcluded(apps: readonly string[]): Promise<void> {
    const cleaned: string[] = [];
    for (const entry of apps) {
      const app = normaliseApp(entry);
      if (app !== '' && !cleaned.includes(app)) cleaned.push(app);
    }
    await this.#store.set(NAMESPACE, EXCLUDED, cleaned);
  }

  /**
   * Whether a frame may be written to disk at all.
   *
   * Off, and separate from `enabled`, because they are different decisions.
   * Letting Victor glance at the screen while he is answering you is one
   * thing; a folder of screenshots of your day is another, and agreeing to
   * the first must not quietly be agreeing to the second.
   */
  async keepFrames(): Promise<boolean> {
    return (await this.#store.get<unknown>(NAMESPACE, KEEP_FRAMES)) === true;
  }

  async setKeepFrames(keep: boolean): Promise<void> {
    await this.#store.set(NAMESPACE, KEEP_FRAMES, keep);
  }
}
