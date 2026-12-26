import { DB_VERSION, OBJECT_STORE } from './IndexedDbStore.js';

/**
 * Carry an application's data over when its database is renamed.
 *
 * IndexedDB cannot rename a database, so this copies. The new one counts as
 * ready only once a marker is written, last, after everything else; until then
 * the caller must go on using the old one. An interrupted copy therefore costs
 * nothing but starting it again.
 *
 * The old database is left exactly as it was.
 */
export interface AdoptOptions {
  readonly from: string;
  readonly to: string;
  /** Applied to every record on the way across. */
  readonly upgrade: (value: unknown) => unknown;
}

/** Outside every real namespace, so no listing of one ever includes it. */
const MARKER: IDBValidKey = ['~ready', 'adopted'];

const settled = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const finished = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });

/** Open a database only if it is already there, creating nothing. */
function openExisting(name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    let absent = false;
    request.onupgradeneeded = () => {
      absent = true;
      request.transaction?.abort();
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => (absent ? resolve(null) : reject(request.error));
  });
}

async function copy({ from, to, upgrade }: AdoptOptions): Promise<number> {
  const opening = indexedDB.open(to, DB_VERSION);
  opening.onupgradeneeded = () => {
    if (!opening.result.objectStoreNames.contains(OBJECT_STORE)) {
      opening.result.createObjectStore(OBJECT_STORE);
    }
  };
  const target = await settled(opening);
  let source: IDBDatabase | null = null;
  try {
    const read = () => target.transaction(OBJECT_STORE).objectStore(OBJECT_STORE);
    if ((await settled(read().get(MARKER))) !== undefined) return 0;

    source = await openExisting(from);
    const old =
      source?.objectStoreNames.contains(OBJECT_STORE) === true
        ? () => (source as IDBDatabase).transaction(OBJECT_STORE).objectStore(OBJECT_STORE)
        : null;
    const keys = old === null ? [] : await settled(old().getAllKeys());

    // Whatever an earlier, interrupted attempt left behind.
    if (old !== null) {
      const clearing = target.transaction(OBJECT_STORE, 'readwrite');
      clearing.objectStore(OBJECT_STORE).clear();
      await finished(clearing);
    }
    // One at a time: an imported file can be large, and all of them at once
    // need not fit in memory.
    for (const key of keys) {
      const value: unknown = await settled(old!().get(key));
      const writing = target.transaction(OBJECT_STORE, 'readwrite');
      writing.objectStore(OBJECT_STORE).put(upgrade(value), key);
      await finished(writing);
    }

    if ((await settled(read().count())) < keys.length) {
      throw new Error('not every record arrived');
    }
    const marking = target.transaction(OBJECT_STORE, 'readwrite');
    marking.objectStore(OBJECT_STORE).put(Date.now(), MARKER);
    await finished(marking);
    return keys.length;
  } finally {
    source?.close();
    target.close();
  }
}

/**
 * Make `to` ready, copying from `from` if there is anything there. Resolves to
 * the number of records carried over. Rejects without `to` being ready.
 */
export function adoptDatabase(options: AdoptOptions): Promise<number> {
  // Two windows starting together must not both copy: the second would undo
  // whatever the first had saved since.
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks === undefined
    ? copy(options)
    : locks.request(`adopt:${options.to}`, () => copy(options)).then((carried) => carried);
}
