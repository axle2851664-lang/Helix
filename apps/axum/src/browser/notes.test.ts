import { RETURN_TAG, acceptReturned, checkBatch } from '@hx/link';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  NOTE_ID_PREFIX,
  Notes,
  composeNote,
  newNoteId,
  previewOf,
  titleFor,
  toShared,
} from './notes.js';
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
let notes: Notes;
let key: CryptoKey;

beforeEach(async () => {
  storage = memoryStorage();
  key = await deriveKey('correct horse', newSalt(), MINIMUM_ITERATIONS);
  notes = new Notes(storage, key);
});

describe('the other side will accept these', () => {
  /**
   * The real proof of compatibility: notes composed here, run through the
   * receiving side's own validator rather than through my reading of it.
   */
  it('passes the link package\u2019s own batch check', async () => {
    await notes.save(composeNote({ content: 'Ferry leaves 06:40 from the north quay.' }));
    await notes.save(composeNote({ content: 'Ask about the roof before March.' }));

    const check = checkBatch(await notes.forSending(), Date.now());
    expect(check.rejected).toEqual([]);
    expect(check.ok).toBe(true);
    expect(check.notes).toHaveLength(2);
  });

  /**
   * A bare UUID is refused as an id that cannot be shown to be stable, and the
   * conversation store uses exactly those — which is why notes are prefixed.
   */
  it('would be refused with a bare uuid, which is why there is a prefix', () => {
    const bare = checkBatch(
      [{ id: crypto.randomUUID(), content: 'hello', updatedAt: Date.now() }],
      Date.now(),
    );
    expect(bare.rejected[0]?.reason).toBe('unstable-id');

    const prefixed = checkBatch(
      [{ id: newNoteId(), content: 'hello', updatedAt: Date.now() }],
      Date.now(),
    );
    expect(prefixed.rejected).toEqual([]);
    expect(newNoteId().startsWith(NOTE_ID_PREFIX)).toBe(true);
  });

  /**
   * The prefix gets an id past the check; it is not what makes it stable.
   * Minting once and reusing is, and that is a property of the store — so it
   * is tested as a property rather than as a shape.
   */
  it('keeps the same id across edits, which is the actual guarantee', async () => {
    const first = composeNote({ content: 'Ask about the roof.' });
    await notes.save(first);

    const edited = composeNote({ ...first, content: 'Ask about the roof before March.' });
    await notes.save(edited);

    const list = await notes.list();
    expect(list).toHaveLength(1);
    expect(list[0]?.id).toBe(first.id);

    // And the receiver, told it already knows that id, sees an edit not a repeat.
    const check = checkBatch(await notes.forSending(), Date.now(), new Set([first.id]));
    expect(check.rejected).toEqual([]);
  });

  /**
   * A future timestamp cannot distinguish an edit from a repeat, which is the
   * only thing the field is for, so the receiver refuses it. Clamping here
   * matters because the receiver answers in one word and a note refused there
   * is one this side cannot explain.
   */
  it('never dates a note into the future', () => {
    const now = 1_000_000;
    const note = composeNote({ content: 'later' }, now);
    expect(note.updatedAt).toBeLessThanOrEqual(now);
    expect(checkBatch([toShared(note)], now).rejected).toEqual([]);
  });

  /**
   * The tag is Victor's receiving marker — it means "AXUM may read this" — so
   * it identifies notes that came from Victor, not ones AXUM is offering.
   */
  it('recognises a note that came from Victor by its tag', async () => {
    await notes.save(composeNote({ content: 'from Victor', tags: [RETURN_TAG] }));
    await notes.save(composeNote({ content: 'written here' }));

    const list = await notes.list();
    expect(list.filter((entry) => entry.fromVictor)).toHaveLength(1);
    expect(acceptReturned(await notes.forSending())).toHaveLength(1);
  });
});

describe('notes survive a restart, and nothing is readable without the passphrase', () => {
  it('saves and loads', async () => {
    const note = composeNote({ content: 'Ferry leaves 06:40.' });
    await notes.save(note);
    expect(await new Notes(storage, key).load(note.id)).toEqual(note);
  });

  it('seals the content, the title and the preview alike', async () => {
    await notes.save(composeNote({ content: 'The shed code is 1234.' }));

    const everything = [...storage.files.values()].join('\n');
    expect(everything).not.toContain('shed');
    expect(everything).not.toContain('1234');
  });

  it('will not open under a different key', async () => {
    const note = composeNote({ content: 'Ferry leaves 06:40.' });
    await notes.save(note);

    const other = new Notes(storage, await deriveKey('wrong', newSalt(), MINIMUM_ITERATIONS));
    expect(await other.load(note.id)).toBeNull();
    expect(await other.list()).toEqual([]);
  });

  it('lists newest first', async () => {
    await notes.save(composeNote({ content: 'first note' }, 1000));
    await notes.save(composeNote({ content: 'second note, written later' }, 3000));

    const list = await notes.list();
    expect(list.map((entry) => entry.title)).toEqual([
      'second note, written later',
      'first note',
    ]);
  });

  it('loses only the damaged note', async () => {
    const a = composeNote({ content: 'one' });
    const b = composeNote({ content: 'two' });
    await notes.save(a);
    await notes.save(b);

    storage.files.set(`notes/${a.id}.json`, '{ corrupted');
    expect(await notes.load(a.id)).toBeNull();
    expect(await notes.load(b.id)).not.toBeNull();
  });

  it('forgets one and wipes all', async () => {
    const a = composeNote({ content: 'one' });
    await notes.save(a);
    await notes.save(composeNote({ content: 'two' }));

    await notes.forget(a.id);
    expect(await notes.list()).toHaveLength(1);

    expect(await notes.wipe()).toBe(1);
    expect(storage.files.size).toBe(0);
  });

  /** Notes and conversations are separate stores and must not collide. */
  it('keeps out of the conversations directory', async () => {
    await notes.save(composeNote({ content: 'a note' }));
    expect([...storage.files.keys()].every((path) => path.startsWith('notes/'))).toBe(true);
  });
});

describe('titles and previews come from the writer', () => {
  it('uses an explicit title when given one', () => {
    expect(titleFor('some body text', 'Roof')).toBe('Roof');
  });

  it('falls back to the first line', () => {
    expect(titleFor('Ask about the roof\nand the gutters')).toBe('Ask about the roof');
  });

  it('truncates a long first line on a word boundary', () => {
    const long = 'Ask about the roof and the gutters and the chimney before the winter sets in';
    const title = titleFor(long);
    expect(title.endsWith('…')).toBe(true);
    const stem = title.slice(0, -1);
    expect(long.startsWith(stem)).toBe(true);
    expect(long.charAt(stem.length)).toBe(' ');
  });

  it('handles an empty note', () => {
    expect(titleFor('')).toBe('Untitled');
    expect(previewOf('   ')).toBe('');
  });

  it('flattens a preview onto one line', () => {
    expect(previewOf('one\ntwo\n\nthree')).toBe('one two three');
  });

  /**
   * A preview exists to say what is inside beyond the heading. Repeating the
   * title made every row read itself twice, and a one-line note read it twice
   * identically.
   */
  it('shows what the title does not', async () => {
    await notes.save(composeNote({ content: 'Ferry at 06:40\nAsk about the winter fares' }));
    const [entry] = await notes.list();
    expect(entry?.title).toBe('Ferry at 06:40');
    expect(entry?.preview).toBe('Ask about the winter fares');
  });

  it('leaves the preview empty when the title is the whole note', async () => {
    await notes.save(composeNote({ content: 'Roof before March.' }));
    const [entry] = await notes.list();
    expect(entry?.title).toBe('Roof before March.');
    expect(entry?.preview).toBe('');
  });

  /** The title may be a truncated form of the first line. */
  it('strips the title\u2019s stem, not its ellipsis', () => {
    const first = 'Ask about the roof and the gutters and the chimney before the winter sets in';
    const title = titleFor(first);
    expect(previewOf(`${first}\nand the fence`, title)).toBe(
      `${first.slice(title.length - 1).trim()} and the fence`,
    );
  });
});

/** The list on disk gained and renamed a field; a note must not vanish for it. */
it('still lists notes whose saved summary predates a field', async () => {
  const { sealRecord } = await import('./vault.js');
  const old = { id: 'axum-note-old', title: 'Roof', updatedAt: 1, preview: '' };
  await storage.write('notes/index.json', JSON.stringify(await sealRecord(JSON.stringify([old]), key)));
  expect((await notes.list()).map((entry) => entry.title)).toEqual(['Roof']);
});
