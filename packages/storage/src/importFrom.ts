import { VictorError } from '@hx/core';

import { DB_VERSION, OBJECT_STORE } from './IndexedDbStore.js';

/**
 * Bringing records across from another IndexedDB database on this origin.
 *
 * Written for one situation: an application that was renamed, leaving its
 * data under the name it used to open. IndexedDB has no rename, so the only
 * way across is to copy.
 *
 * It names no database. Which one to read is the caller's to supply, and in
 * practice the person's, because only they know what the old one was called.
 *
 * Two rules it keeps:
 *
 * 1. **Nothing already here is overwritten.** Anything made since the rename
 *    stays exactly as it is, and the count of what was skipped is reported
 *    rather than hidden. A copy that silently replaced newer work would be a
 *    worse outcome than not copying at all.
 * 2. **The source is never written to.** It is opened read-only and left as
 *    it was, so a failed or partial import can simply be run again.
 */

export interface DatabaseContents {
  /** False when there is no such database, or it holds nothing readable. */
  readonly found: boolean;
  readonly records: number;
  /** How many records sit under each namespace, largest first. */
  readonly namespaces: ReadonlyArray<{ namespace: string; records: number }>;
}

export interface ImportOutcome {
  readonly copied: number;
  /** Already present here, so left alone. */
  readonly skipped: number;
}

export interface ImportOptions {
  readonly from: string;
  readonly to: string;
  /**
   * Applied to each record on the way across. Use it to bring values written
   * under an older shape up to date.
   */
  readonly transform?: (value: unknown, namespace: string) => unknown;
}

const settled = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const finished = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });

/**
 * Open a database only if it already exists, and create nothing.
 *
 * The plain `open` makes an empty database as a side effect, which would turn
 * a mistyped name into a new and permanent piece of clutter.
 */
function openExisting(name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    let absent = false;
    request.onupgradeneeded = () => {
      absent = true;
      request.transaction?.abort();
    };
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(OBJECT_STORE)) {
        db.close();
        resolve(null);
        return;
      }
      resolve(db);
    };
    request.onerror = () => (absent ? resolve(null) : reject(request.error));
  });
}

const EMPTY: DatabaseContents = { found: false, records: 0, namespaces: [] };

/**
 * What is in a database, without changing anything.
 *
 * Meant to be shown to a person before they decide, so a wrong name is
 * answered with "nothing there" rather than with a copy they did not expect.
 */
export async function inspectDatabase(name: string): Promise<DatabaseContents> {
  if (typeof indexedDB === 'undefined' || name.trim() === '') return EMPTY;

  const source = await openExisting(name.trim());
  if (source === null) return EMPTY;
  try {
    const keys = await settled(source.transaction(OBJECT_STORE).objectStore(OBJECT_STORE).getAllKeys());
    const counts = new Map<string, number>();
    for (const key of keys) {
      // Keys are the pair [namespace, key]; anything else is not ours.
      const namespace = Array.isArray(key) ? String(key[0]) : null;
      if (namespace !== null) counts.set(namespace, (counts.get(namespace) ?? 0) + 1);
    }
    return {
      found: true,
      records: [...counts.values()].reduce((sum, count) => sum + count, 0),
      namespaces: [...counts]
        .map(([namespace, records]) => ({ namespace, records }))
        .sort((a, b) => b.records - a.records),
    };
  } finally {
    source.close();
  }
}

/** Copy across, keeping anything already here. */
export async function importFrom(options: ImportOptions): Promise<ImportOutcome> {
  const from = options.from.trim();
  if (from === '' || from === options.to) {
    throw new VictorError('VALIDATION_FAILED', 'Give the name of a different database to read.', {
      technical: `importFrom called with from="${from}".`,
    });
  }

  const source = await openExisting(from);
  if (source === null) {
    throw new VictorError('NOT_FOUND', `There is no database called "${from}" on this computer.`, {
      technical: `importFrom: ${from} does not exist or has no ${OBJECT_STORE} store.`,
    });
  }

  /**
   * Opened with an upgrade, because on a fresh installation there is nothing
   * to open: the database is made the moment the first record is written, and
   * an import may well be the first thing that happens. Without this it
   * failed on exactly the commonest case.
   */
  const opening = indexedDB.open(options.to, DB_VERSION);
  opening.onupgradeneeded = () => {
    if (!opening.result.objectStoreNames.contains(OBJECT_STORE)) {
      opening.result.createObjectStore(OBJECT_STORE);
    }
  };
  const target = await settled(opening);
  try {
    const read = () => source.transaction(OBJECT_STORE).objectStore(OBJECT_STORE);
    const keys = await settled(read().getAllKeys());
    let copied = 0;
    let skipped = 0;

    // One at a time. An imported file can be large, and all of them together
    // need not fit in memory.
    for (const key of keys) {
      const namespace = Array.isArray(key) ? String(key[0]) : '';
      const existing = target.transaction(OBJECT_STORE).objectStore(OBJECT_STORE);
      if ((await settled(existing.count(key))) > 0) {
        skipped += 1;
        continue;
      }
      const value: unknown = await settled(read().get(key));
      const writing = target.transaction(OBJECT_STORE, 'readwrite');
      writing.objectStore(OBJECT_STORE).put(options.transform?.(value, namespace) ?? value, key);
      await finished(writing);
      copied += 1;
    }
    return { copied, skipped };
  } finally {
    source.close();
    target.close();
  }
}
