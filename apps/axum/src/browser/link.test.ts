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
 * whether "Axum can hand its work to Victor" is a claim or a fact, so none of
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
let atVictor: Delivery[];
let log: TransferRecord[];

async function victorListening(grant = standingGrantFor('victor', () => true)) {
  const handler = linkHandler({
    self: 'victor',
    key,
    grant,
    memory: new ReplayMemory(),
    receive: async (delivery) => {
      const id = (delivery.body as { id?: string }).id;
      if (!atVictor.some((held) => (held.body as { id?: string }).id === id)) atVictor.push(delivery);
    },
    log: (record) => log.push(record),
  });
  server = createServer(nodeListener(handler));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function axumClient(): LinkClient {
  return new LinkClient({ origin, self: 'axum', peer: 'victor', key });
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
  atVictor = [];
  log = [];
  await victorListening();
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
  it('hands a note to Victor and deletes the local copy', async () => {
    const note = composeNote({ content: 'Ferry leaves 06:40 from the north quay.' });
    await notes.save(note);

    const report = await runExit();

    expect(atVictor).toHaveLength(1);
    expect((atVictor[0]?.body as { content: string }).content).toBe(
      'Ferry leaves 06:40 from the north quay.',
    );
    expect(report.sent).toBe(1);
    expect(report.cleared).toBe(1);
    expect(await notes.list()).toEqual([]);
    expect(report.lines).toContain('1 item handed to Victor and cleared.');
  });

  it('clears several', async () => {
    for (const content of ['one', 'two', 'three']) await notes.save(composeNote({ content }));

    const report = await runExit();
    expect(atVictor).toHaveLength(3);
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

describe('conversations cross too, under their own scope', () => {
  it('hands over notes and conversations, and clears both', async () => {
    await aConversation('when is the ferry');
    await notes.save(composeNote({ content: 'Roof before March.' }));

    const report = await runExit();

    expect(atVictor).toHaveLength(2);
    expect(atVictor.map((held) => held.scope).sort()).toEqual(['memory.write', 'notes.write']);
    expect(report.cleared).toBe(2);
    expect(report.keptUnsent).toBe(0);
    expect(await journal.list()).toEqual([]);
    expect(await notes.list()).toEqual([]);
    expect(log.every((entry) => entry.outcome === 'accepted')).toBe(true);
  });

  /** The whole conversation arrives, not a summary of it. */
  it('sends the turns, not just the title', async () => {
    await aConversation('when is the ferry');
    await runExit();

    const body = atVictor[0]?.body as { turns: Array<{ text: string }> };
    expect(body.turns[0]?.text).toBe('when is the ferry');
  });

  /**
   * The two permissions stay separate so either can be withdrawn alone. If
   * `memory.write` were revoked, conversations are refused and kept, and notes
   * are unaffected.
   */
  it('keeps conversations and still clears notes if the scope is withdrawn', async () => {
    await aConversation('when is the ferry');
    await notes.save(composeNote({ content: 'Roof before March.' }));

    await new Promise<void>((resolve) => server.close(() => resolve()));
    await victorListening(new Set(['notes.write'] as const));

    const report = await runExit();

    expect(report.cleared).toBe(1);
    expect(report.keptUnsent).toBe(1);
    expect(await journal.list()).toHaveLength(1);
    expect(await notes.list()).toEqual([]);
    expect(log.map((entry) => entry.outcome).sort()).toEqual(['accepted', 'scope-not-granted']);
  });

  /** Depositing is not reading: the host's own memory stays out of reach. */
  it('does not let the portable side read anything back', async () => {
    await aConversation('when is the ferry');
    await runExit();

    const asked = await axumClient().send('memory.read', 'task', { want: 'everything' });
    expect(asked).toEqual({ state: 'refused' });
  });
});

describe('nothing is deleted on anything short of a yes', () => {
  it('keeps everything when Victor holds a different key', async () => {
    await notes.save(composeNote({ content: 'Ferry leaves 06:40.' }));

    const stranger = new LinkClient({
      origin,
      self: 'axum',
      peer: 'victor',
      key: await importLinkKey(new Uint8Array(32).fill(9)),
    });
    const report = await new ExitSequence(
      { ...browserExit({ journal, notes }), handOff: linkHandOff({ client: stranger, journal, notes }) },
      { closing: BROWSER_CLOSING },
    ).run(await itemsToHandOff({ journal, notes }));

    expect(atVictor).toEqual([]);
    expect(report.cleared).toBe(0);
    expect(await notes.list()).toHaveLength(1);
  });

  it('keeps everything when Victor is not there', async () => {
    await notes.save(composeNote({ content: 'Ferry leaves 06:40.' }));

    const away = new LinkClient({
      origin: 'http://127.0.0.1:1',
      self: 'axum',
      peer: 'victor',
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
   * must leave what Victor already has exactly once.
   */
  it('is safe to run twice', async () => {
    await notes.save(composeNote({ content: 'Ferry leaves 06:40.' }));

    expect((await runExit()).cleared).toBe(1);
    const second = await runExit();

    expect(second.cleared).toBe(0);
    expect(second.keptUnsent).toBe(0);
    expect(atVictor).toHaveLength(1);
  });
});
