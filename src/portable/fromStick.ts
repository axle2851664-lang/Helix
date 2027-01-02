import { parseArchive, type Archive } from '../backup/archive.js';
import type { KeyValueStore } from '../storage/KeyValueStore.js';

export type ShellCall = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
export interface Stick { readonly folder: string; readonly brought: number | null }
export interface Machine { readonly name: string | null; readonly system: string; readonly chip: string; readonly build: string; readonly cores: number; readonly memory: number }
/** Theirs, and written by them. Settings are there from the first start, so they say nothing. */
const THEIRS = ['notepad', 'conversations', 'memory', 'experiments', 'project-assets'] as const;
/**
 * What was put on the disk, taken in the first time that Victor runs from it. Only where
 * there is nothing of theirs here yet, so that nothing newer is ever written over, and only
 * once for each copy. Says how many things, or null where there was nothing to do.
 */
export async function bringAlong({ call, store, restore }: { readonly call: ShellCall; readonly store: KeyValueStore; readonly restore: (archive: Archive) => Promise<{ readonly restored: number }> }): Promise<number | null> {
  const stick = await call<Stick | null>('stick_home').catch(() => null);
  if (stick?.brought == null) return null;
  const had = await store.get<number>('stick', 'brought').catch(() => undefined);
  if (had !== undefined && had >= stick.brought) return null;
  for (const one of THEIRS) if ((await store.keys(one)).length > 0) return null;
  const { restored } = await restore(parseArchive(await call<string>('stick_data')));
  await store.set('stick', 'brought', stick.brought);
  return restored;
}
const gb = (bytes: number) => Math.round(bytes / 1_073_741_824);
export const sayMachine = (it: Machine): string => `${it.name === null ? 'This computer' : `This is a ${it.name}`}${it.name === null ? ' has' : ', with'} ${it.system}, ${it.chip.replace(/\s+/g, ' ').replace(/\((?:R|TM)\)/gi, '').trim()}, ${it.cores} cores and ${gb(it.memory)} GB of memory.`;
/** What could run on it by itself, without the internet or a key. By its memory, since that is what stops one. */
export const localFor = (it: Machine): string => { const n = gb(it.memory); return n < 7 ? 'Too little memory for a model of its own. Use one online here.' : n < 15 ? 'Enough for a small model of its own (about 3 billion numbers), which is quick and makes mistakes.' : n < 31 ? 'Enough for a middling model of its own (about 8 billion numbers).' : 'Enough for a large model of its own (14 billion numbers or more).'; };
