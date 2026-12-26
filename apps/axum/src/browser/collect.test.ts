import { RETURN_TAG } from '@hx/link';
import type { AskOutcome, LinkClient } from '@hx/wire';
import { beforeEach, describe, expect, it } from 'vitest';

import { collectFromVictor } from './collect.js';
import { browserExit, itemsToHandOff } from './exit.js';
import { Journal } from './journal.js';
import { Notes } from './notes.js';
import { MINIMUM_ITERATIONS, deriveKey, newSalt } from './vault.js';

let files: Map<string, string>;
let notes: Notes;
let journal: Journal;

const victorSays = (outcome: AskOutcome) => ({ ask: async () => outcome }) as unknown as LinkClient;
const lent = (id: string, content: string, tags = [RETURN_TAG]) => ({
  id,
  content,
  updatedAt: 1000,
  tags,
});
const answered = (...list: unknown[]) => victorSays({ state: 'answered', body: { notes: list } });

beforeEach(async () => {
  files = new Map();
  const storage = {
    read: async (path: string) => files.get(path) ?? null,
    write: async (path: string, contents: string) => void files.set(path, contents),
    remove: async (path: string) => void files.delete(path),
    persisted: async () => false,
  };
  const key = await deriveKey('correct horse', newSalt(), MINIMUM_ITERATIONS);
  notes = new Notes(storage, key);
  journal = new Journal(storage, key);
});

describe('collecting what Victor released', () => {
  it('keeps the note under the name Victor gave it', async () => {
    const report = await collectFromVictor({ client: answered(lent('victor-mem_1', 'Roof')), notes });
    expect(report).toEqual({ collected: 1, message: '1 note collected from Victor.' });
    expect((await notes.load('victor-mem_1'))?.content).toBe('Roof');
    expect((await notes.list())[0]?.fromVictor).toBe(true);
  });

  /** It has no AXUM prefix, and clearing used to go by the prefix. */
  it('can be handed back and cleared like any other note', async () => {
    await collectFromVictor({ client: answered(lent('victor-mem_1', 'Roof')), notes });
    const [item] = await itemsToHandOff({ journal, notes });
    expect(item).toMatchObject({ id: 'victor-mem_1', kind: 'note' });
    await browserExit({ journal, notes }).clear('victor-mem_1');
    expect(await notes.list()).toEqual([]);
  });

  it('never overwrites different words already held under that name', async () => {
    await collectFromVictor({ client: answered(lent('victor-mem_1', 'Roof before March')), notes });
    await collectFromVictor({ client: answered(lent('victor-mem_1', 'Roof before April')), notes });
    const held = await Promise.all((await notes.list()).map((entry) => notes.load(entry.id)));
    expect(held.map((note) => note?.content).sort()).toEqual([
      'Roof before April',
      'Roof before March',
    ]);
  });

  it('will not let a name reach outside the notes', async () => {
    const report = await collectFromVictor({
      client: answered(lent('../profile/profile', 'x'), lent('index', 'x'), lent('ok-1', 'kept')),
      notes,
    });
    expect(report.message).toBe('1 note collected from Victor. 2 could not be kept.');
    expect([...files.keys()].sort()).toEqual(['notes/index.json', 'notes/ok-1.json']);
  });

  it('drops a note that was not marked for AXUM', async () => {
    const report = await collectFromVictor({ client: answered(lent('victor-1', 'x', [])), notes });
    expect(report.collected).toBe(0);
  });

  it('says something different when nobody is there, and when it cannot be believed', async () => {
    const said = await Promise.all(
      (
        [
          { state: 'refused' },
          { state: 'unreachable', detail: '' },
          { state: 'untrusted', detail: '' },
        ] as const
      ).map(async (o) => (await collectFromVictor({ client: victorSays(o), notes })).message),
    );
    expect(new Set(said).size).toBe(3);
    expect(await notes.list()).toEqual([]);
  });
});
