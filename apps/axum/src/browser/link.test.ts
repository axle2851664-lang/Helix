import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { ReplayMemory, importLinkKey, standingGrantFor } from '@hx/link';
import type { LinkKey, TransferRecord } from '@hx/link';
import { LinkClient, linkHandler } from '@hx/wire';
import { nodeListener } from '@hx/wire/node';
import type { Delivery } from '@hx/wire';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ExitSequence } from '../exit.js';
import { BROWSER_CLOSING, browserExit, itemsToHandOff, linkHandOff } from './exit.js';
import { Journal, titleFrom } from './journal.js';
import { Notes, composeNote } from './notes.js';
import type { Storage } from './storage.js';
import { MINIMUM_ITERATIONS, deriveKey, newSalt } from './vault.js';

/**
 * The whole stack, end to end, over a real socket.
 *
 * Real encrypted stores on one side, a real HTTP server on the other, real
 * HMAC in between, and real deletion at the end. This is the test that decides
 * whether "AXUM can hand its work to Helix" is a claim or a fact, so none of
 * it is stubbed.
 */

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

let key: LinkKey;
let journal: Journal;
let notes: Notes;
let storage: ReturnType<typeof memoryStorage>;
let server: Server;
let origin: string;
let atHelix: Delivery[];
let log: TransferRecord[];

async function helixListening(grant = standingGrantFor('helix')) {
  const handler = linkHandler({
    self: 'helix',
    key,
    grant,
    memory: new ReplayMemory(),
    receive: async (delivery) => {
      const id = (delivery.body as { id?: string }).id;
      if (!atHelix.some((held) => (held.body as { id?: string }).id === id)) atHelix.push(delivery);
    },
    log: (record) => log.push(record),
  });
  server = createServer(nodeListener(handler));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function axumClient(): LinkClient {
  return new LinkClient({ origin, self: 'axum', peer: 'helix', key });
}

async function runExit() {
  const sequence = new ExitSequence(
    {
      ...browserExit({ journal, notes }),
      handOff: linkHandOff({ client: axumClient(), journal, notes }),
    },
    { closing: BROWSER_CLOSING },
  );
  return sequence.run(await itemsToHandOff({ journal, notes }));
}

beforeEach(async () => {
  key = await importLinkKey(new Uint8Array(32).fill(7));
  storage = memoryStorage();
  const profileKey = await deriveKey('correct horse', newSalt(), MINIMUM_ITERATIONS);
  journal = new Journal(storage, profileKey);
  notes = new Notes(storage, profileKey);
  atHelix = [];
  log = [];
  await helixListening();
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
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

describe('notes really do cross, and really are cleared', () => {
  it('hands a note to Helix and deletes the local copy', async () => {
    const note = composeNote({ content: 'Ferry leaves 06:40 from the north quay.' });
    await notes.save(note);

    const report = await runExit();

    expect(atHelix).toHaveLength(1);
    expect((atHelix[0]?.body as { content: string }).content).toBe(
      'Ferry leaves 06:40 from the north quay.',
    );
    expect(report.sent).toBe(1);
    expect(report.cleared).toBe(1);
    expect(await notes.list()).toEqual([]);
    expect(report.lines).toContain('1 item handed to Helix and cleared.');
  });

  it('clears several', async () => {
    for (const content of ['one', 'two', 'three']) await notes.save(composeNote({ content }));

    const report = await runExit();
    expect(atHelix).toHaveLength(3);
    expect(report.cleared).toBe(3);
    expect(await notes.list()).toEqual([]);
  });

  /** The sealed files go too, not just the index entries. */
  it('leaves nothing of a cleared note on disk', async () => {
    const note = composeNote({ content: 'Ferry leaves 06:40.' });
    await notes.save(note);
    await runExit();

    expect([...storage.files.keys()].some((path) => path.includes(note.id))).toBe(false);
  });
});

describe('conversations are offered, refused, and kept', () => {
  /**
   * The host side grants `notes.write` and nothing else. Conversations ask for
   * `memory.write`, which is named so it can be refused and is in no standing
   * grant, so the honest outcome is that they stay here.
   */
  it('keeps conversations because the scope is not granted', async () => {
    await aConversation('when is the ferry');
    await notes.save(composeNote({ content: 'Roof before March.' }));

    const report = await runExit();

    expect(atHelix).toHaveLength(1);
    expect(atHelix[0]?.scope).toBe('notes.write');
    expect(report.cleared).toBe(1);
    expect(report.keptUnsent).toBe(1);
    expect(await journal.list()).toHaveLength(1);
    expect(await notes.list()).toEqual([]);

    expect(log.map((entry) => entry.outcome).sort()).toEqual(['accepted', 'scope-not-granted']);
  });

  /** And they do cross the moment that scope is granted. */
  it('hands conversations over once memory.write is granted', async () => {
    key = await importLinkKey(new Uint8Array(32).fill(7));
    await aConversation('when is the ferry');

    const report = await runExit();
    expect(report.cleared).toBe(0);

    await new Promise<void>((resolve) => server.close(() => resolve()));
    await helixListening(new Set(['notes.write', 'memory.write'] as const));

    const second = await runExit();
    expect(second.cleared).toBe(1);
    expect(await journal.list()).toEqual([]);
  });
});

describe('nothing is deleted on anything short of a yes', () => {
  it('keeps everything when Helix holds a different key', async () => {
    await notes.save(composeNote({ content: 'Ferry leaves 06:40.' }));

    const stranger = new LinkClient({
      origin,
      self: 'axum',
      peer: 'helix',
      key: await importLinkKey(new Uint8Array(32).fill(9)),
    });
    const report = await new ExitSequence(
      { ...browserExit({ journal, notes }), handOff: linkHandOff({ client: stranger, journal, notes }) },
      { closing: BROWSER_CLOSING },
    ).run(await itemsToHandOff({ journal, notes }));

    expect(atHelix).toEqual([]);
    expect(report.cleared).toBe(0);
    expect(await notes.list()).toHaveLength(1);
  });

  it('keeps everything when Helix is not there', async () => {
    await notes.save(composeNote({ content: 'Ferry leaves 06:40.' }));

    const away = new LinkClient({
      origin: 'http://127.0.0.1:1',
      self: 'axum',
      peer: 'helix',
      key,
      timeoutMs: 2000,
    });
    const report = await new ExitSequence(
      { ...browserExit({ journal, notes }), handOff: linkHandOff({ client: away, journal, notes }) },
      { closing: BROWSER_CLOSING },
    ).run(await itemsToHandOff({ journal, notes }));

    expect(report.sent).toBe(0);
    expect(report.cleared).toBe(0);
    expect(await notes.list()).toHaveLength(1);
  });

  /**
   * A second Exit after a successful one must not resend what is gone, and
   * must leave what Helix already has exactly once.
   */
  it('is safe to run twice', async () => {
    await notes.save(composeNote({ content: 'Ferry leaves 06:40.' }));

    expect((await runExit()).cleared).toBe(1);
    const second = await runExit();

    expect(second.cleared).toBe(0);
    expect(second.keptUnsent).toBe(0);
    expect(atHelix).toHaveLength(1);
  });
});
