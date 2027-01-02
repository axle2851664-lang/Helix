import { describe, expect, it } from 'vitest';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { bringAlong, localFor, sayMachine, type ShellCall } from './fromStick.js';
import { planPortable } from './plan.js';
import { manifestText } from './manifest.js';

const archive = JSON.stringify({});
const shell = (brought: number | null, text = archive): { call: ShellCall; asked: string[] } => { const asked: string[] = []; return { asked, call: (async (command: string) => { asked.push(command); if (command === 'stick_home') return brought === undefined ? null : { folder: 'E:\\Victor', brought }; return text; }) as ShellCall }; };
describe('running from a disk', () => {
  it('does nothing on a computer of his own, or where nothing was brought', async () => { const store = new MemoryKeyValueStore(); expect(await bringAlong({ call: (async () => null) as ShellCall, store, restore: async () => ({ restored: 1 }) })).toBeNull(); expect(await bringAlong({ call: shell(null).call, store, restore: async () => ({ restored: 1 }) })).toBeNull(); });
  it('never writes over what is there already', async () => { const store = new MemoryKeyValueStore(); await store.set('notepad', 'a', 'mine'); const { call, asked } = shell(5); expect(await bringAlong({ call, store, restore: async () => { throw new Error('no'); } })).toBeNull(); expect(asked).toEqual(['stick_home']); });
  it('says so where what was brought cannot be read', async () => { await expect(bringAlong({ call: shell(5, 'not an archive').call, store: new MemoryKeyValueStore(), restore: async () => ({ restored: 0 }) })).rejects.toThrow(); });
  it('tells what sort of computer it is', () => { const pc = { name: 'Dell Inc. XPS 13', system: 'Windows 11 Home', chip: 'Intel(R) Core(TM) i7-1165G7', build: 'windows-x64', cores: 8, memory: 17_000_000_000 }; expect(sayMachine(pc)).toBe('This is a Dell Inc. XPS 13, with Windows 11 Home, Intel Core i7-1165G7, 8 cores and 16 GB of memory.'); expect(localFor(pc)).toMatch(/middling/); expect(localFor({ ...pc, memory: 4e9 })).toMatch(/Too little/); });
  it('tells whoever finds it what to press', () => { const text = manifestText(planPortable({ selected: ['app', 'notepad'] }), new Date(0)); expect(text).toMatch(/double-click "Start Victor"/); expect(text).toMatch(/start-victor\.sh/); expect(text).toMatch(/keeps what he keeps on this disk/); });
});
