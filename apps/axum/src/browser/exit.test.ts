import { beforeEach, describe, expect, it } from 'vitest';

import { ExitSequence } from '../exit.js';
import { BROWSER_CLOSING, browserExit, itemsToHandOff } from './exit.js';
import { Journal, titleFrom } from './journal.js';
import { NOTE_ID_PREFIX, Notes, composeNote } from './notes.js';
import type { Storage } from './storage.js';
import { MINIMUM_ITERATIONS, deriveKey, newSalt } from './vault.js';

function memoryStorage(): Storage & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    read: async (path) => files.get(path) ?? null,
    write: async (path, contents) => {
      files.set(path, contents);
    },
    remove: async (path) => {
      files.delete(path);
    },
    persisted: async () => false,
  };
}

let storage: ReturnType<typeof memoryStorage>;
let journal: Journal;
let notes: Notes;

beforeEach(async () => {
  storage = memoryStorage();
  const key = await deriveKey('correct horse', newSalt(), MINIMUM_ITERATIONS);
  journal = new Journal(storage, key);
  notes = new Notes(storage, key);
});

async function aConversation(text: string): Promise<string> {
  const id = crypto.randomUUID();
  await journal.save({
    id,
    title: titleFrom(text),
    turns: [{ role: 'user', text, at: 1000 }],
    updatedAt: 1000,
  });
  return id;
}

describe('Exit collects everything that accumulates', () => {
  it('offers conversations and notes alike', async () => {
    await aConversation('when is the ferry');
    await notes.save(composeNote({ content: 'Roof before March.' }));

    const items = await itemsToHandOff({ journal, notes });
    expect(items.map((item) => item.kind).sort()).toEqual(['conversation', 'note']);
    expect(items.every((item) => item.bytes > 0)).toBe(true);
  });

  it('offers nothing when nothing has accumulated', async () => {
    expect(await itemsToHandOff({ journal, notes })).toEqual([]);
  });
});

describe('clearing routes each id back to the store it came from', () => {
  /**
   * The routing reads the note prefix, which only works because conversation
   * ids cannot carry it. That is an assumption until something checks it.
   */
  it('never mints a conversation id that looks like a note id', async () => {
    for (let i = 0; i < 200; i += 1) {
      expect(crypto.randomUUID().startsWith(NOTE_ID_PREFIX)).toBe(false);
    }
  });

  it('deletes a conversation from the journal and a note from the notes', async () => {
    const conversation = await aConversation('when is the ferry');
    const note = composeNote({ content: 'Roof before March.' });
    await notes.save(note);

    const effects = browserExit({ journal, notes });
    await effects.clear(conversation);
    await effects.clear(note.id);

    expect(await journal.list()).toEqual([]);
    expect(await notes.list()).toEqual([]);
  });

  /** And one store's delete must not reach into the other. */
  it('clearing a note leaves the conversations alone', async () => {
    await aConversation('when is the ferry');
    const note = composeNote({ content: 'Roof before March.' });
    await notes.save(note);

    await browserExit({ journal, notes }).clear(note.id);

    expect(await journal.list()).toHaveLength(1);
    expect(await notes.list()).toEqual([]);
  });
});

describe('with no transport, Exit keeps both kinds', () => {
  it('clears nothing and says so', async () => {
    await aConversation('when is the ferry');
    await notes.save(composeNote({ content: 'Roof before March.' }));

    const report = await new ExitSequence(browserExit({ journal, notes }), {
      closing: BROWSER_CLOSING,
    }).run(await itemsToHandOff({ journal, notes }));

    expect(report.cleared).toBe(0);
    expect(report.keptUnsent).toBe(2);
    expect(await journal.list()).toHaveLength(1);
    expect(await notes.list()).toHaveLength(1);
    expect(report.lines.join(' ')).not.toContain('drive');
  });

  /** The profile is never part of this, whatever happens to the rest. */
  it('leaves the profile untouched', async () => {
    storage.files.set('profile/profile.json', 'the sealed profile');
    await notes.save(composeNote({ content: 'Roof before March.' }));

    await new ExitSequence(browserExit({ journal, notes }), { closing: BROWSER_CLOSING }).run(
      await itemsToHandOff({ journal, notes }),
    );

    expect(storage.files.get('profile/profile.json')).toBe('the sealed profile');
  });
});
