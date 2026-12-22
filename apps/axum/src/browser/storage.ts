/**
 * Where a browser build keeps the profile, and what that is honestly worth.
 *
 * ## This is not a drive
 *
 * The origin private file system is storage belonging to this browser on this
 * computer. It is not portable, it does not travel, and it is not a stick. A
 * profile here is reachable from this browser profile and nowhere else — not
 * from another browser on the same machine, not from the same browser on
 * another machine.
 *
 * That has to be said in the interface and not only here, in the same way the
 * brief insists that cloud-held data must never be described as living only on
 * the drive. The honest sentence is the one the interface actually shows:
 * **"On this computer, in this browser."**
 *
 * It can also be *evicted*. A browser may clear origin storage under disk
 * pressure, and `navigator.storage.persist()` is a request rather than a
 * guarantee — Safari in particular applies its own rules. So the profile here
 * is a working copy, and anything that matters belongs somewhere that was
 * chosen rather than defaulted into.
 *
 * ## Why not the File System Access API
 *
 * `showDirectoryPicker()` would let AXUM write to a real folder the user picks,
 * which is closer to the drive story and allows an actual stick later. It is
 * Chromium-only: Safari and Firefox do not implement it, and the brief names
 * iPhone, Mac and Chromebook in the same sentence. A build that works on one
 * browser is not the cross-device web client that was asked for.
 *
 * So OPFS is the default and the picker is the upgrade, not the reverse.
 */

/** The directory names, matching the drive layout so one build can serve both. */
export const DIRECTORIES = ['config', 'profile', 'conversations', 'notes', 'logs'] as const;

/**
 * A stable stand-in for a filesystem path.
 *
 * The startup sequence passes its root through unexamined — deliberately,
 * because the same drive is `E:\` on one machine and `/Volumes/AXUM` on the
 * next — and that decision is what lets a browser hand it something that is not
 * a path at all.
 */
export const BROWSER_ROOT = 'opfs:/axum';

export interface Storage {
  read(path: string): Promise<string | null>;
  write(path: string, contents: string): Promise<void>;
  remove(path: string): Promise<void>;
  /** Whether the browser agreed to keep this storage, not whether it was asked. */
  persisted(): Promise<boolean>;
}

/** True when this browser can host a profile at all. */
export function supported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.storage?.getDirectory === 'function'
  );
}

async function directoryFor(root: FileSystemDirectoryHandle, path: string, create: boolean) {
  const parts = path.split('/').filter((part) => part !== '');
  const name = parts.pop();
  if (name === undefined) throw new Error('A storage path must name a file.');

  let handle = root;
  for (const part of parts) {
    handle = await handle.getDirectoryHandle(part, { create });
  }
  return { handle, name };
}

export function browserStorage(): Storage {
  const root = async () => navigator.storage.getDirectory();

  return {
    async read(path) {
      try {
        const { handle, name } = await directoryFor(await root(), path, false);
        const file = await handle.getFileHandle(name, { create: false });
        return await (await file.getFile()).text();
      } catch {
        // Missing and unreadable are the same answer to the caller, which only
        // ever asks "is it there".
        return null;
      }
    },

    async write(path, contents) {
      const { handle, name } = await directoryFor(await root(), path, true);
      const file = await handle.getFileHandle(name, { create: true });
      const writable = await file.createWritable();
      try {
        await writable.write(contents);
      } finally {
        // Closed in a finally so a failed write does not leave the handle open,
        // which on some engines blocks the next writer to the same file.
        await writable.close();
      }
    },

    async remove(path) {
      try {
        const { handle, name } = await directoryFor(await root(), path, false);
        await handle.removeEntry(name);
      } catch {
        // Already gone is the outcome asked for.
      }
    },

    async persisted() {
      if (typeof navigator.storage?.persisted !== 'function') return false;
      return navigator.storage.persisted();
    },
  };
}

/**
 * Ask the browser to keep this storage.
 *
 * A request, not a setting. Chromium grants it on engagement, Safari applies its
 * own rules, and no browser promises it forever. The return value is what the
 * browser actually said, so the interface can report the real state rather than
 * the fact that it asked.
 */
export async function requestPersistence(): Promise<boolean> {
  if (typeof navigator.storage?.persist !== 'function') return false;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
