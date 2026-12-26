import 'fake-indexeddb/auto';
import { IndexedDbStore, importFrom, inspectDatabase } from '@hx/storage';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bringUpToDate } from './ImportPanel.js';

const OLD = 'whatever-it-was-called';
const NOW = 'victor';

const drop = (name: string) =>
  new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });

async function write(db: string, entries: Array<[string, string, unknown]>): Promise<void> {
  const store = new IndexedDbStore({ dbName: db, appName: 'Test' });
  for (const [namespace, key, value] of entries) await store.set(namespace, key, value);
  await store.close();
}

const read = async <T>(db: string, namespace: string): Promise<Array<[string, T]>> => {
  const store = new IndexedDbStore({ dbName: db, appName: 'Test' });
  const entries = await store.entries<T>(namespace);
  await store.close();
  return entries;
};

const talk = (role: string) => ({
  id: 'conv_1',
  title: 'ferry',
  messages: [
    { id: 'a', role: 'user', text: 'when' },
    { id: 'b', role, text: 'At 06:40, sir.' },
  ],
});

beforeEach(async () => {
  await drop(OLD);
  await drop(NOW);
});
afterEach(async () => {
  await drop(OLD);
  await drop(NOW);
});

describe('looking before bringing anything across', () => {
  it('says what is in the old one, and counts each kind', async () => {
    await write(OLD, [
      ['memory', 'mem_1', { content: 'Roof' }],
      ['memory', 'mem_2', { content: 'Ferry' }],
      ['conversations', 'conv_1', talk('victor')],
    ]);
    expect(await inspectDatabase(OLD)).toEqual({
      found: true,
      records: 3,
      namespaces: [
        { namespace: 'memory', records: 2 },
        { namespace: 'conversations', records: 1 },
      ],
    });
  });

  /** The commonest mistake here is a wrong name, so it has to be obvious. */
  it('reports nothing for a name that is not there', async () => {
    expect(await inspectDatabase('never-existed')).toMatchObject({ found: false, records: 0 });
  });

  /** And looking must not leave an empty database behind as a side effect. */
  it('creates nothing when the name is wrong', async () => {
    await inspectDatabase('never-existed');
    expect((await indexedDB.databases()).map((entry) => entry.name)).not.toContain('never-existed');
  });

  it('says nothing for an empty name rather than failing', async () => {
    expect(await inspectDatabase('   ')).toMatchObject({ found: false });
  });
});

describe('bringing it across', () => {
  it('copies every record', async () => {
    await write(OLD, [
      ['memory', 'mem_1', { content: 'Roof before March' }],
      ['settings', 'values', { theme: 'dark' }],
    ]);
    expect(await importFrom({ from: OLD, to: NOW })).toEqual({ copied: 2, skipped: 0 });
    expect(await read(NOW, 'memory')).toEqual([['mem_1', { content: 'Roof before March' }]]);
  });

  /**
   * The rule that matters most. Anything saved since the rename is newer than
   * what is being brought across, and replacing it would be the one outcome
   * worse than not importing at all.
   */
  it('never replaces something already here', async () => {
    await write(OLD, [['memory', 'mem_1', { content: 'the old words' }]]);
    await write(NOW, [['memory', 'mem_1', { content: 'what I wrote since' }]]);

    expect(await importFrom({ from: OLD, to: NOW })).toEqual({ copied: 0, skipped: 1 });
    expect(await read(NOW, 'memory')).toEqual([['mem_1', { content: 'what I wrote since' }]]);
  });

  it('leaves the old one exactly as it was', async () => {
    await write(OLD, [['memory', 'mem_1', { content: 'Roof' }]]);
    await importFrom({ from: OLD, to: NOW });
    expect(await read(OLD, 'memory')).toEqual([['mem_1', { content: 'Roof' }]]);
  });

  /** So a run that was interrupted can simply be repeated. */
  it('can be run twice without duplicating anything', async () => {
    await write(OLD, [['memory', 'mem_1', { content: 'Roof' }]]);
    await importFrom({ from: OLD, to: NOW });
    expect(await importFrom({ from: OLD, to: NOW })).toEqual({ copied: 0, skipped: 1 });
    expect(await read(NOW, 'memory')).toHaveLength(1);
  });

  it('refuses a name that is not there, rather than making one', async () => {
    await expect(importFrom({ from: 'never-existed', to: NOW })).rejects.toThrow(/no database/i);
    expect((await indexedDB.databases()).map((entry) => entry.name)).not.toContain('never-existed');
  });

  it('refuses to read the database it is writing to', async () => {
    await expect(importFrom({ from: NOW, to: NOW })).rejects.toThrow(/different database/i);
  });
});

describe('arriving at an installation that has saved nothing yet', () => {
  /**
   * The commonest case, and the one the first version of this failed on: a
   * database is only made when something is first written, so there was
   * nowhere to put anything.
   */
  it('brings everything across when nothing is here yet', async () => {
    await write(OLD, [['memory', 'mem_1', { content: 'Roof' }]]);
    expect((await indexedDB.databases()).map((entry) => entry.name)).not.toContain(NOW);

    expect(await importFrom({ from: OLD, to: NOW })).toEqual({ copied: 1, skipped: 0 });
    expect(await read(NOW, 'memory')).toEqual([['mem_1', { content: 'Roof' }]]);
  });

  /** And what it makes is a database Victor itself can open and go on using. */
  it('leaves a database the application can keep using', async () => {
    await write(OLD, [['memory', 'mem_1', { content: 'Roof' }]]);
    await importFrom({ from: OLD, to: NOW });

    const store = new IndexedDbStore({ dbName: NOW, appName: 'Victor' });
    await store.set('memory', 'mem_2', { content: 'Added after' });
    expect((await store.keys('memory')).sort()).toEqual(['mem_1', 'mem_2']);
    await store.close();
  });
});

describe('what the rename changed inside a record', () => {
  /**
   * A message carries the name of whoever said it. Replies saved by the
   * previous installation carry the name it had then, which this version does
   * not know, so they would be left out of what the model is shown.
   */
  it('reads a reply from the previous name as the assistant', async () => {
    await write(OLD, [['conversations', 'conv_1', talk('some-old-name')]]);
    await importFrom({ from: OLD, to: NOW, transform: bringUpToDate });

    const kept = await read<{ messages: Array<{ role: string }> }>(NOW, 'conversations');
    expect(kept[0]?.[1].messages.map((message) => message.role)).toEqual(['user', 'victor']);
  });

  it('leaves speakers it already knows alone', async () => {
    for (const role of ['user', 'victor', 'system', 'axum']) {
      expect(bringUpToDate(talk(role), 'conversations')).toEqual(talk(role));
    }
  });

  /** Everything else is carried across untouched, including what a person wrote. */
  it('does not touch a memory, whatever it says', async () => {
    const wrote = { content: 'I used to call you something else' };
    expect(bringUpToDate(wrote, 'memory')).toBe(wrote);
  });

  it('copes with a conversation that is not the shape it expects', async () => {
    for (const odd of [null, 'text', { messages: 'not a list' }, { messages: [null, 7] }]) {
      expect(() => bringUpToDate(odd, 'conversations')).not.toThrow();
    }
  });
});
