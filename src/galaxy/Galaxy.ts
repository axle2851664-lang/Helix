import type { Logger } from '../core/Logger.js';
import type { KeyValueStore } from '../storage/KeyValueStore.js';
import { GOOGLE_HOSTS } from './google.js';
import type { ChromeLibrary } from './universe.js';

const NAMESPACE = 'galaxy';
/** Looked at again after this, since people go on using Chrome. */
const FRESH_MS = 60_000;

export interface GalaxyState {
  readonly chrome: ChromeLibrary | null;
  readonly tabs: readonly string[];
  readonly reading: boolean;
  readonly hidden: ReadonlySet<string>;
}

/**
 * What the galaxy is made of besides files, and what has been put out of sight.
 *
 * Chrome is read when the galaxy is opened and held in memory. It is not stored
 * by Victor. A model is only ever given what matches some words, and only when
 * it asks: see `actions/library.ts`.
 */
export class Galaxy {
  readonly #library: ((iconsFor: readonly string[]) => Promise<ChromeLibrary>) | null;
  readonly #tabs: (() => Promise<readonly string[]>) | null;
  readonly #wanted: () => boolean;
  readonly #store: KeyValueStore;
  readonly #logger: Logger;
  readonly #now: () => number;
  readonly #listeners = new Set<() => void>();
  #state: GalaxyState = { chrome: null, tabs: [], reading: false, hidden: new Set() };
  #readAt = -Infinity;
  #inFlight: Promise<void> | null = null;
  #recalled: Promise<void> | null = null;

  constructor(options: {
    library: ((iconsFor: readonly string[]) => Promise<ChromeLibrary>) | null;
    tabs: (() => Promise<readonly string[]>) | null;
    wanted: () => boolean;
    store: KeyValueStore;
    logger: Logger;
    now?: () => number;
  }) {
    this.#library = options.library;
    this.#tabs = options.tabs;
    this.#wanted = options.wanted;
    this.#store = options.store;
    this.#logger = options.logger.child('galaxy');
    this.#now = options.now ?? (() => Date.now());
  }

  get state(): GalaxyState {
    return this.#state;
  }
  /** Whether there can be a Chrome to read, which is only in the desktop app. */
  get canReadChrome(): boolean {
    return this.#library !== null;
  }
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
  #set(next: Partial<GalaxyState>): void {
    this.#state = { ...this.#state, ...next };
    for (const listener of [...this.#listeners]) listener();
  }

  /** Read Chrome, unless that was just done. `again` does it regardless. */
  async look(again = false): Promise<void> {
    await this.#recall();
    if (!this.#wanted()) {
      this.#readAt = -Infinity;
      if (this.#state.chrome !== null || this.#state.tabs.length > 0) this.#set({ chrome: null, tabs: [] });
      return;
    }
    if (this.#library === null || (!again && this.#now() - this.#readAt < FRESH_MS)) return;
    this.#inFlight ??= (async () => {
      this.#set({ reading: true });
      const [chrome, tabs] = await Promise.all([
        this.#library?.(GOOGLE_HOSTS).catch((error: unknown) => {
          this.#logger.warn('Chrome could not be read.', error);
          return null;
        }) ?? null,
        // Not open is the ordinary reason, and not worth a word.
        this.#tabs?.().catch(() => []) ?? [],
      ]);
      this.#readAt = this.#now();
      // How much, and never what.
      this.#logger.info('Chrome was read.', { bookmarks: chrome?.bookmarks.length ?? 0, sites: chrome?.sites.length ?? 0, tabs: tabs.length });
      this.#set({ chrome, tabs, reading: false });
    })().finally(() => {
      this.#inFlight = null;
    });
    await this.#inFlight;
  }

  #recall(): Promise<void> {
    this.#recalled ??= this.#store.get<string[]>(NAMESPACE, 'hidden').then(
      (ids) => {
        if (Array.isArray(ids) && ids.length > 0) this.#set({ hidden: new Set(ids) });
      },
      () => undefined,
    );
    return this.#recalled;
  }

  /** Out of sight, and nothing else: whatever it is stays where it is. */
  async hide(ids: readonly string[]): Promise<void> {
    await this.#recall();
    this.#set({ hidden: new Set([...this.#state.hidden, ...ids]) });
    await this.#store.set(NAMESPACE, 'hidden', [...this.#state.hidden]);
  }
  async showAll(): Promise<void> {
    await this.#recall();
    this.#set({ hidden: new Set() });
    await this.#store.delete(NAMESPACE, 'hidden');
  }
}
