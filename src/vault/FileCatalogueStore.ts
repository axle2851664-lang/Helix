import type { CatalogueFile, PlatformAdapter } from '../platform/PlatformAdapter.js';

/**
 * What Victor knows about the files on this machine.
 *
 * Held in memory and rebuilt by scanning, rather than persisted. A
 * stored catalogue would go stale silently - files move, get renamed
 * and get deleted without telling anybody - and a confident answer
 * built on a stale index is worse than no answer, because Victor would
 * report a path that no longer exists as though he had just looked.
 *
 * Nothing here holds file CONTENT. The catalogue is names, sizes and
 * types; it answers "does this exist and where", not "what does it
 * say".
 */
export interface CatalogueState {
  files: readonly CatalogueFile[];
  /** True when the scan hit its limit and this is not everything. */
  truncated: boolean;
  /** When the scan finished, or null before the first one. */
  scannedAt: number | null;
  scanning: boolean;
}

type Listener = (state: CatalogueState) => void;

export class FileCatalogueStore {
  #files: readonly CatalogueFile[] = [];
  #truncated = false;
  #scannedAt: number | null = null;
  /**
   * The folder list the current catalogue was built from.
   *
   * Without this `ensure` meant "scanned once, ever", so adding a
   * folder in Settings left Victor unable to find anything in it -
   * and the failure looks exactly like the file not existing, which
   * is the kind of wrong answer somebody acts on.
   */
  #scannedRoots: string | null = null;
  #scanning = false;
  #inFlight: Promise<void> | null = null;

  readonly #listeners = new Set<Listener>();
  readonly #platform: PlatformAdapter;
  readonly #roots: () => readonly string[];
  readonly #ignored: readonly string[];
  readonly #now: () => number;

  constructor(options: {
    platform: PlatformAdapter;
    /** Read through a function, so a folder added in Settings counts. */
    roots: () => readonly string[];
    ignoredDirectories: readonly string[];
    now?: () => number;
  }) {
    this.#platform = options.platform;
    this.#roots = options.roots;
    this.#ignored = options.ignoredDirectories;
    this.#now = options.now ?? Date.now;
  }

  get state(): CatalogueState {
    return {
      files: this.#files,
      truncated: this.#truncated,
      scannedAt: this.#scannedAt,
      scanning: this.#scanning,
    };
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * Rebuild the catalogue.
   *
   * Two callers arriving together share one scan rather than starting
   * two walks of the same disk; the second waits on the first.
   */
  refresh(): Promise<void> {
    if (this.#inFlight) return this.#inFlight;

    this.#scanning = true;
    this.#announce();

    const roots = [...this.#roots()];

    const run = this.#platform
      .readFileCatalogue({ roots, ignoredDirectories: this.#ignored })
      .then((catalogue) => {
        this.#files = catalogue.files;
        this.#truncated = catalogue.truncated;
        this.#scannedAt = this.#now();
        this.#scannedRoots = roots.join('\u0000');
      })
      .catch(() => {
        /*
          A failed scan leaves the previous catalogue in place and does
          NOT stamp scannedAt. Emptying it would turn a scan that could
          not run into "you have no files", which is a different and
          false answer.
        */
      })
      .finally(() => {
        this.#scanning = false;
        this.#inFlight = null;
        this.#announce();
      });

    this.#inFlight = run;
    return run;
  }

  /**
   * Scan if it has never been done, or if the folders have changed
   * since the last one.
   *
   * Joined with a NUL to compare, because that cannot appear in a
   * path - comparing with a comma or a newline would call ["a,b"] and
   * ["a","b"] the same list.
   */
  async ensure(): Promise<void> {
    const wanted = [...this.#roots()].join('\u0000');
    if (this.#scannedAt !== null && this.#scannedRoots === wanted) return;
    await this.refresh();
  }

  /** These are gone. Known without looking at the whole disk again. */
  forget(paths: readonly string[]): void {
    const gone = new Set(paths.map((path) => path.replace(/\\/g, '/').toLowerCase()));
    this.#files = this.#files.filter((file) => !gone.has(file.path.replace(/\\/g, '/').toLowerCase()));
    this.#announce();
  }

  /** The folders the current catalogue covers. */
  get coveredRoots(): string[] {
    return this.#scannedRoots === null ? [] : this.#scannedRoots.split('\u0000').filter(Boolean);
  }

  #announce(): void {
    const state = this.state;
    for (const listener of this.#listeners) {
      try {
        listener(state);
      } catch {
        /* one bad listener must not stop the others */
      }
    }
  }
}
