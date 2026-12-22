import { beforeEach, describe, expect, it } from 'vitest';

import { Journal, titleFrom } from './journal.js';
import type { Conversation } from './journal.js';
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

function conversation(id: string, text: string, at = 1000): Conversation {
  return {
    id,
    title: titleFrom(text),
    turns: [
      { role: 'user', text, at },
      { role: 'assistant', text: 'The ferry leaves at 06:40.', at: at + 1 },
    ],
    updatedAt: at,
  };
}

let storage: ReturnType<typeof memoryStorage>;
let key: CryptoKey;
let journal: Journal;

beforeEach(async () => {
  storage = memoryStorage();
  key = await deriveKey('correct horse', newSalt(), MINIMUM_ITERATIONS);
  journal = new Journal(storage, key);
});

describe('conversations survive a restart', () => {
  it('saves and loads one', async () => {
    const original = conversation('a', 'when is the ferry');
    await journal.save(original);

    // A fresh Journal over the same storage: a reload, in effect.
    expect(await new Journal(storage, key).load('a')).toEqual(original);
  });

  it('lists what has been saved, newest first', async () => {
    await journal.save(conversation('a', 'the ferry', 1000));
    await journal.save(conversation('b', 'the weather', 3000));
    await journal.save(conversation('c', 'the drive', 2000));

    expect((await journal.list()).map((entry) => entry.id)).toEqual(['b', 'c', 'a']);
  });

  it('replaces rather than duplicates when a conversation is saved again', async () => {
    await journal.save(conversation('a', 'first', 1000));
    await journal.save({ ...conversation('a', 'first', 2000), title: 'renamed' });

    const list = await journal.list();
    expect(list).toHaveLength(1);
    expect(list[0]?.title).toBe('renamed');
  });

  it('returns an empty list on a first run rather than failing', async () => {
    expect(await journal.list()).toEqual([]);
    expect(await journal.load('nothing')).toBeNull();
  });
});

describe('nothing is readable without the passphrase', () => {
  it('seals the conversation and the index alike', async () => {
    await journal.save(conversation('a', 'the password for the shed is 1234'));

    const everything = [...storage.files.values()].join('\n');
    expect(everything).not.toContain('ferry');
    expect(everything).not.toContain('shed');
    expect(everything).not.toContain('1234');
    // And the title, which is the user's own words, is inside the sealed index.
    expect(everything).not.toContain('the password for');
  });

  it('will not open under a different key', async () => {
    await journal.save(conversation('a', 'when is the ferry'));

    const other = new Journal(storage, await deriveKey('wrong', newSalt(), MINIMUM_ITERATIONS));
    expect(await other.load('a')).toBeNull();
    expect(await other.list()).toEqual([]);
  });

  /**
   * The honest boundary. Contents are sealed; file count, sizes and
   * modification times are not, and cannot be without padding that would cost
   * more than it buys. Someone with the computer can tell AXUM has been used
   * and roughly how much — not what about.
   */
  it('does not hide that conversations exist', async () => {
    await journal.save(conversation('a', 'one'));
    await journal.save(conversation('b', 'two'));
    expect(storage.files.size).toBe(3); // two conversations and an index
  });
});

describe('one file per conversation', () => {
  /**
   * On a drive pulled out mid-write this is not hypothetical: a single file
   * holding everything would turn one bad write into total loss.
   */
  it('loses only the damaged conversation', async () => {
    await journal.save(conversation('a', 'the ferry'));
    await journal.save(conversation('b', 'the weather'));

    storage.files.set('conversations/a.json', '{ corrupted');

    expect(await journal.load('a')).toBeNull();
    expect(await journal.load('b')).not.toBeNull();
  });

  it('survives a tampered ciphertext without returning rubbish', async () => {
    await journal.save(conversation('a', 'the ferry'));
    const envelope = JSON.parse(storage.files.get('conversations/a.json') as string);
    storage.files.set(
      'conversations/a.json',
      JSON.stringify({ ...envelope, ciphertext: envelope.ciphertext.replace(/^.{4}/, 'AAAA') }),
    );
    expect(await journal.load('a')).toBeNull();
  });

  /**
   * The conversations are still on disk when only the index is damaged, so the
   * list comes back empty rather than the history being declared lost.
   */
  it('keeps the conversations when the index is damaged', async () => {
    await journal.save(conversation('a', 'the ferry'));
    storage.files.set('conversations/index.json', 'rubbish');

    expect(await journal.list()).toEqual([]);
    expect(await journal.load('a')).not.toBeNull();
  });
});

describe('write ordering, so an interruption leaves the safer state', () => {
  /**
   * Save writes the conversation first: stopping between the two steps leaves
   * a conversation the list does not show, which is recoverable. The other
   * order advertises a conversation that is not there, which is the failure a
   * user actually notices.
   */
  it('writes the conversation before the index', async () => {
    const order: string[] = [];
    const watched: Storage = { ...storage, write: async (path, contents) => {
      order.push(path);
      await storage.write(path, contents);
    } };

    await new Journal(watched, key).save(conversation('a', 'the ferry'));
    expect(order).toEqual(['conversations/a.json', 'conversations/index.json']);
  });

  /** Delete is the opposite order, for the same reason. */
  it('removes from the index before deleting the file', async () => {
    await journal.save(conversation('a', 'the ferry'));

    const order: string[] = [];
    const watched: Storage = {
      ...storage,
      write: async (path, contents) => {
        order.push(`write ${path}`);
        await storage.write(path, contents);
      },
      remove: async (path) => {
        order.push(`remove ${path}`);
        await storage.remove(path);
      },
    };

    await new Journal(watched, key).forget('a');
    expect(order).toEqual(['write conversations/index.json', 'remove conversations/a.json']);
  });
});

describe('wiping, which is what Exit calls', () => {
  it('removes every conversation and the index', async () => {
    await journal.save(conversation('a', 'one'));
    await journal.save(conversation('b', 'two'));

    expect(await journal.wipe()).toBe(2);
    expect(storage.files.size).toBe(0);
    expect(await journal.list()).toEqual([]);
  });

  /**
   * The distinction the whole module exists to keep. Wiping accumulated data
   * must not touch the profile — preferences, persona, and the two keys.
   */
  it('leaves the profile entirely alone', async () => {
    storage.files.set('profile/profile.json', 'the sealed profile');
    storage.files.set('config/drive.json', 'the config');
    await journal.save(conversation('a', 'one'));

    await journal.wipe();

    expect(storage.files.get('profile/profile.json')).toBe('the sealed profile');
    expect(storage.files.get('config/drive.json')).toBe('the config');
  });

  it('forgets one without touching the others', async () => {
    await journal.save(conversation('a', 'one'));
    await journal.save(conversation('b', 'two'));

    await journal.forget('a');

    expect((await journal.list()).map((e) => e.id)).toEqual(['b']);
    expect(await journal.load('a')).toBeNull();
    expect(await journal.load('b')).not.toBeNull();
  });
});

describe('size, measured from what is actually on disk', () => {
  it('counts the sealed files rather than the plaintext', async () => {
    expect(await journal.sizeBytes()).toBe(0);
    await journal.save(conversation('a', 'the ferry'));

    const onDisk = [...storage.files.values()].reduce((sum, file) => sum + file.length, 0);
    expect(await journal.sizeBytes()).toBe(onDisk);
    // Sealing and base64 make it larger than the plaintext, which is the point
    // of measuring the files: the cap is a cap on disk.
    expect(await journal.sizeBytes()).toBeGreaterThan(JSON.stringify(conversation('a', 'the ferry')).length);
  });

  it('is under the cap for an ordinary conversation', async () => {
    await journal.save(conversation('a', 'the ferry'));
    expect(await journal.overCap()).toBe(false);
  });
});

describe('titles come from the user, not the model', () => {
  /** The user knows what they asked and may not recall what they were told. */
  it('uses the first thing the user said', () => {
    expect(titleFrom('when is the ferry')).toBe('when is the ferry');
  });

  it('truncates on a word boundary where there is one nearby', () => {
    const long = 'when is the ferry from the north quay to the island on a Tuesday in winter';
    const title = titleFrom(long);
    expect(title.endsWith('…')).toBe(true);
    expect(title.length).toBeLessThanOrEqual(61);

    // "Not cut mid-word" means the stem ends where the original has a space —
    // not that the stem ends in punctuation, which was the first version of
    // this assertion and was simply wrong about what a word boundary looks
    // like. A correct cut still ends in a letter, then the ellipsis.
    const stem = title.slice(0, -1);
    expect(long.startsWith(stem)).toBe(true);
    expect(long.charAt(stem.length)).toBe(' ');
  });

  it('cuts mid-word only when there is no boundary to use', () => {
    const title = titleFrom('a'.repeat(100));
    expect(title).toHaveLength(61);
  });

  it('collapses whitespace and handles an empty message', () => {
    expect(titleFrom('  when   is \n the ferry  ')).toBe('when is the ferry');
    expect(titleFrom('   ')).toBe('Untitled');
  });
});
