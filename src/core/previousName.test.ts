import 'fake-indexeddb/auto';
import { IndexedDbStore, adoptDatabase } from '@hx/storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { parseArchive } from '../backup/archive.js';
import { VictorKernel } from './VictorKernel.js';
import { PREVIOUS_NAME, upgradeStored } from './previousName.js';

const drop = (name: string) =>
  new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });

/** A computer that was used before the rename. */
async function before(): Promise<void> {
  const old = new IndexedDbStore({ dbName: PREVIOUS_NAME, appName: 'Old' });
  await old.set('memory', 'mem_1', {
    id: 'mem_1',
    content: `I called you ${PREVIOUS_NAME} once`,
    category: 'fact',
    source: 'user-explicit',
    confidence: 1,
    createdAt: 1,
    updatedAt: 1,
    lastAccessedAt: 1,
  });
  await old.set('conversations', 'conv_1', {
    id: 'conv_1',
    title: 'ferry',
    createdAt: 1,
    updatedAt: 1,
    messages: [
      { id: 'a', role: 'user', text: 'when', createdAt: 1 },
      { id: 'b', role: PREVIOUS_NAME, text: 'At 06:40, sir.', createdAt: 1 },
    ],
  });
  await old.close();
}

let kernels: VictorKernel[] = [];
async function start() {
  const kernel = new VictorKernel();
  kernels.push(kernel);
  return kernel.start();
}

beforeEach(async () => {
  await drop(PREVIOUS_NAME);
  await drop('victor');
});
afterEach(async () => {
  vi.restoreAllMocks();
  for (const kernel of kernels) await kernel.shutdown();
  kernels = [];
});

describe('opening Victor on a computer used before the rename', () => {
  it('has every memory and conversation, with the speaker renamed', async () => {
    await before();
    const { memory, conversations } = await start();
    // What a person wrote is theirs, so the name inside it stays.
    expect((await memory.list()).map((entry) => entry.content)).toEqual([
      `I called you ${PREVIOUS_NAME} once`,
    ]);
    const kept = await conversations.get('conv_1');
    expect(kept?.messages.map((message) => message.role)).toEqual(['user', 'victor']);
  });

  it('copies once, so nothing deleted later comes back', async () => {
    await before();
    await (await start()).memory.delete('mem_1');
    await kernels.pop()?.shutdown();
    expect(await (await start()).memory.list()).toEqual([]);
  });

  it('leaves the old database as it was', async () => {
    await before();
    await start();
    const old = new IndexedDbStore({ dbName: PREVIOUS_NAME, appName: 'Old' });
    expect(await old.keys('memory')).toEqual(['mem_1']);
    await old.close();
  });

  it('keeps using the old one when the copy fails, and finishes it next time', async () => {
    await before();
    const put = IDBObjectStore.prototype.put;
    const failing = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<typeof put>
    ) {
      if (JSON.stringify(args[1]).includes('conv_1')) throw new Error('quota');
      return put.apply(this, args);
    });
    const { memory } = await start();
    expect(await memory.list()).toHaveLength(1);
    failing.mockRestore();
    const added = await memory.save({ content: 'Said in between' });
    await kernels.pop()?.shutdown();

    const next = await start();
    expect((await next.memory.list()).map((entry) => entry.id).sort()).toEqual(
      ['mem_1', added.id].sort(),
    );
    expect(await next.conversations.get('conv_1')).toBeDefined();
  });

  it('starts clean, and creates nothing under the old name, on a new computer', async () => {
    expect(await (await start()).memory.list()).toEqual([]);
    const names = (await indexedDB.databases()).map((entry) => entry.name);
    expect(names).toEqual(['victor']);
  });
});

it('carries files across untouched', async () => {
  const old = new IndexedDbStore({ dbName: PREVIOUS_NAME, appName: 'Old' });
  await old.set('files', 'a', new Uint8Array([1, 2, 3]).buffer);
  await old.close();
  await adoptDatabase({ from: PREVIOUS_NAME, to: 'victor', upgrade: upgradeStored });
  const now = new IndexedDbStore({ dbName: 'victor', appName: 'New' });
  expect(new Uint8Array((await now.get<ArrayBuffer>('files', 'a'))!)).toEqual(new Uint8Array([1, 2, 3]));
  await now.close();
});

it('still restores a backup made before the rename', () => {
  const file = JSON.stringify({
    format: `${PREVIOUS_NAME}.backup`,
    version: 1,
    createdAt: 1,
    scope: 'full',
    omitted: [],
    sections: [
      { namespace: 'settings', entries: [['a', { wakeWord: PREVIOUS_NAME }]] },
      { namespace: 'project-assets', entries: [['b', { [`__${PREVIOUS_NAME}Binary`]: true }]] },
    ],
  });
  const archive = parseArchive(file);
  expect(archive.format).toBe('victor.backup');
  expect(archive.sections[0]?.entries[0]?.[1]).toEqual({ wakeWord: 'Victor' });
  expect(archive.sections[1]?.entries[0]?.[1]).toEqual({ __victorBinary: true });
});
