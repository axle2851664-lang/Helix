import { describe, expect, it } from 'vitest';

import { Logger } from '../core/Logger.js';
import { NotepadManager } from '../notepad/NotepadManager.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { SHARE_TAG, receiveFromAxum, shareable, type AxumNote } from './notes.js';

async function setup() {
  const store = new MemoryKeyValueStore();
  const logger = new Logger('test', { level: 'ERROR', sinks: [] });
  const notepad = new NotepadManager({ store, logger });

  return {
    store,
    notepad,
    take: (notes: AxumNote[]) => receiveFromAxum({ notepad, store, logger, notes }),
  };
}

const note = (over: Partial<AxumNote> = {}): AxumNote => ({
  id: 'axum-1',
  content: 'Ferry leaves at 06:40 from the north quay.',
  updatedAt: 1000,
  ...over,
});

describe('taking in what AXUM sent', () => {
  it('writes a note that has not arrived before', async () => {
    const { take, notepad } = await setup();

    expect(await take([note()])).toMatchObject({ added: 1, updated: 0, skipped: 0 });
    expect((await notepad.list())[0]?.content).toContain('06:40');
  });

  it('marks where it came from', async () => {
    const { take, notepad } = await setup();
    await take([note()]);

    expect((await notepad.list())[0]?.source).toBe('axum');
  });

  /** AXUM sends on every use, so the same note arrives over and over. */
  it('does not write the same note twice', async () => {
    const { take, notepad } = await setup();
    await take([note()]);

    expect(await take([note()])).toMatchObject({ added: 0, skipped: 1 });
    expect(await notepad.count()).toBe(1);
  });

  it('updates one that was edited on the stick', async () => {
    const { take, notepad } = await setup();
    await take([note()]);

    const result = await take([note({ content: 'Ferry now 07:10.', updatedAt: 2000 })]);

    expect(result).toMatchObject({ updated: 1 });
    expect(await notepad.count()).toBe(1);
    expect((await notepad.list())[0]?.content).toBe('Ferry now 07:10.');
  });

  it('ignores an older copy arriving late', async () => {
    const { take, notepad } = await setup();
    await take([note({ content: 'Newer.', updatedAt: 5000 })]);
    await take([note({ content: 'Older.', updatedAt: 100 })]);

    expect((await notepad.list())[0]?.content).toBe('Newer.');
  });

  /**
   * A deletion that does not survive the next plug-in is not a deletion.
   * Without this the user deletes the same note once per sync forever.
   */
  it('does not resurrect a note the user deleted here', async () => {
    const { take, notepad } = await setup();
    await take([note()]);
    await notepad.remove((await notepad.list())[0]!.id);

    expect(await take([note({ updatedAt: 9000 })])).toMatchObject({ added: 0, skipped: 1 });
    expect(await notepad.count()).toBe(0);
  });

  /**
   * A stick that has been in a borrowed machine is exactly where a stray
   * key ends up, so the sender's word that this is safe counts for nothing.
   */
  it('refuses a credential however it arrived', async () => {
    const { take, notepad } = await setup();

    const result = await take([
      note({ content: 'api key: sk-ant-api03-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }),
    ]);

    expect(result.refused).toHaveLength(1);
    expect(await notepad.count()).toBe(0);
  });

  it('refuses an empty note rather than storing a blank', async () => {
    const { take, notepad } = await setup();

    expect((await take([note({ content: '   ' })])).refused).toHaveLength(1);
    expect(await notepad.count()).toBe(0);
  });

  it('keeps going after one note is refused', async () => {
    const { take, notepad } = await setup();

    const result = await take([
      note({ id: 'bad', content: '  ' }),
      note({ id: 'good', content: 'Tide tables are in the glovebox.' }),
    ]);

    expect(result.added).toBe(1);
    expect(result.refused).toHaveLength(1);
    expect(await notepad.count()).toBe(1);
  });

  it('keeps its bookkeeping out of the notepad\u2019s namespace', async () => {
    const { take, store } = await setup();
    await take([note()]);

    expect(await store.keys('axum-notes')).toContain('axum-1');
  });
});

describe('what goes back the other way', () => {
  /** The whole point of the asymmetry. */
  it('shares nothing by default', async () => {
    const { notepad } = await setup();
    await notepad.save({ content: 'Bank details for the deposit.' });
    await notepad.save({ content: 'Mum\u2019s address.' });

    expect(await shareable(notepad)).toEqual([]);
  });

  it('shares only what the user tagged', async () => {
    const { notepad } = await setup();
    await notepad.save({ content: 'Private.' });
    await notepad.save({ content: 'Packing list.', tags: [SHARE_TAG] });

    const out = await shareable(notepad);
    expect(out).toHaveLength(1);
    expect(out[0]?.content).toBe('Packing list.');
  });

  /** Sending AXUM's own notes back would be a loop, not a share. */
  it('never sends AXUM its own notes back', async () => {
    const { notepad, take } = await setup();
    await take([note({ tags: [SHARE_TAG] })]);

    expect(await shareable(notepad)).toEqual([]);
  });

  it('stops sharing when the tag is taken off', async () => {
    const { notepad } = await setup();
    const saved = await notepad.save({ content: 'Packing list.', tags: [SHARE_TAG] });
    expect(await shareable(notepad)).toHaveLength(1);

    await notepad.update(saved.id, { tags: [] });
    expect(await shareable(notepad)).toEqual([]);
  });
});
