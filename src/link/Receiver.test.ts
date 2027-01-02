import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { Logger } from '@hx/core';
import { ReplayMemory, importLinkKey, standingGrantFor } from '@hx/link';
import { MemoryKeyValueStore } from '@hx/storage';
import { LinkClient, linkHandler } from '@hx/wire';
import { nodeListener } from '@hx/wire/node';
import { afterEach, describe, expect, it } from 'vitest';

import { ConversationStore } from '../conversations/ConversationStore.js';
import { MemoryManager } from '../memory/MemoryManager.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { LinkReceiver } from './Receiver.js';

/**
 * The far half of the link, against Victor's real stores.
 *
 * Nothing is mocked: a real `MemoryManager`, a real `ConversationStore`, a
 * real HTTP server, real HMAC. What arrives over the socket is read back out
 * of the stores Victor actually uses, because a receiver that satisfies a
 * stub proves only that the stub agreed with it.
 */

let kv: MemoryKeyValueStore;
let settings: SettingsManager;
let memory: MemoryManager;
let conversations: ConversationStore;
let receiver: LinkReceiver;
let server: Server;
let origin: string;

async function build(options: { longTermMemory?: boolean } = {}) {
  kv = new MemoryKeyValueStore();
  const logger = new Logger('test', { level: 'ERROR', sinks: [] });
  settings = new SettingsManager({ store: kv, logger });
  await settings.load();
  await settings.set('allowLongTermMemory', options.longTermMemory ?? true);
  await settings.set('saveConversationHistory', true);

  memory = new MemoryManager({ store: kv, settings, logger });
  conversations = new ConversationStore({ store: kv, settings, logger });
  receiver = new LinkReceiver({ memory, conversations, store: kv, logger });

  const key = await importLinkKey(new Uint8Array(32).fill(7));
  server = createServer(
    nodeListener(
      linkHandler({
        self: 'victor',
        key,
        grant: standingGrantFor('victor', () => true),
        memory: new ReplayMemory(),
        receive: (delivery) => receiver.receive(delivery),
      }),
    ),
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return new LinkClient({ origin, self: 'axum', peer: 'victor', key });
}

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const aNote = (id = 'axum-note-1') => ({
  id,
  title: 'Ferry',
  content: 'Ferry leaves 06:40 from the north quay.',
  updatedAt: Date.now(),
  tags: [],
});

const aConversation = (id = crypto.randomUUID()) => ({
  id,
  title: 'when is the ferry',
  updatedAt: Date.now(),
  turns: [
    { role: 'user' as const, text: 'when is the ferry', at: 1 },
    { role: 'assistant' as const, text: 'The ferry leaves at 06:40, sir.', at: 2 },
  ],
});

describe('a note arrives and becomes a memory', () => {
  it('lands in long-term memory, marked as imported', async () => {
    const client = await build();

    expect(await client.send('notes.write', 'data', aNote())).toEqual({ state: 'acknowledged' });

    const held = await memory.list();
    expect(held).toHaveLength(1);
    expect(held[0]?.content).toContain('Ferry leaves 06:40 from the north quay.');
    // The value that already existed for exactly this, so an imported memory
    // is never indistinguishable from something the user typed here.
    expect(held[0]?.source).toBe('imported');
  });

  it('is findable afterwards by searching for it', async () => {
    const client = await build();
    await client.send('notes.write', 'data', aNote());

    const found = await memory.search('ferry');
    expect(found[0]?.memory.content).toContain('north quay');
  });
});

describe('a conversation arrives and becomes a conversation', () => {
  it('lands in the conversation store with its turns', async () => {
    const client = await build();

    expect(await client.send('memory.write', 'data', aConversation())).toEqual({
      state: 'acknowledged',
    });

    const list = await conversations.list();
    expect(list).toHaveLength(1);
    const stored = await conversations.get(list[0]!.id);
    expect(stored?.messages.map((message) => message.text)).toEqual([
      'when is the ferry',
      'The ferry leaves at 06:40, sir.',
    ]);
  });

  /**
   * The point of the fourth role. Recording the portable assistant's replies
   * as Victor's would put Victor's name on words it never said, and the
   * transcript would then tell that back to the user as fact.
   */
  it('records the other assistant as itself, not as Victor', async () => {
    const client = await build();
    await client.send('memory.write', 'data', aConversation());

    const list = await conversations.list();
    const stored = await conversations.get(list[0]!.id);
    expect(stored?.messages.map((message) => message.role)).toEqual(['user', 'axum']);
    expect(stored?.messages.some((message) => message.role === 'victor')).toBe(false);
  });

  /** A transcript is not a long-term memory, and must not become one. */
  it('does not put the transcript into long-term memory', async () => {
    const client = await build();
    await client.send('memory.write', 'data', aConversation());

    expect(await memory.list()).toEqual([]);
  });
});

describe('what it refuses, so the far side keeps its copy', () => {
  it('refuses a note when long-term memory is switched off', async () => {
    const client = await build({ longTermMemory: false });

    expect(await client.send('notes.write', 'data', aNote())).toEqual({ state: 'refused' });
    expect(await memory.list()).toEqual([]);
  });

  /**
   * The memory manager refuses content that looks like a credential. That
   * refusal has to reach the far side as a refusal, so the note stays there
   * rather than vanishing between two machines.
   *
   * The fixture is a *labelled* credential rather than a key-shaped string.
   * An earlier version used something matching a real provider's key format
   * and was rejected by the host's push protection — correctly: a repository
   * is no place for anything key-shaped, test fixture or not. This trips the
   * same refusal through `looksLikeLabelledCredential` and resembles nothing.
   */
  it('refuses a note that looks like it holds a credential', async () => {
    const client = await build();
    const secret = { ...aNote(), content: 'the password is hunter2' };

    expect(await client.send('notes.write', 'data', secret)).toEqual({ state: 'refused' });
    expect(await memory.list()).toEqual([]);
  });

  it('refuses a body that is not the shape it claims', async () => {
    const client = await build();

    expect(await client.send('notes.write', 'data', { id: 'a' })).toEqual({ state: 'refused' });
    expect(await client.send('memory.write', 'data', { id: 'a', title: 'x', turns: [] })).toEqual({
      state: 'refused',
    });
    expect(await memory.list()).toEqual([]);
    expect(await conversations.list()).toEqual([]);
  });

  it('refuses an envelope that carries no data', async () => {
    const client = await build();
    expect(await client.send('notes.write', 'ping', aNote())).toEqual({ state: 'refused' });
  });
});

describe('the same item twice', () => {
  /**
   * A sender whose answer was lost retries with a new envelope carrying the
   * same payload, so the same note arrives twice and must be stored once.
   */
  it('stores a repeated note only once', async () => {
    const client = await build();

    expect(await client.send('notes.write', 'data', aNote())).toEqual({ state: 'acknowledged' });
    expect(await client.send('notes.write', 'data', aNote())).toEqual({ state: 'acknowledged' });

    expect(await memory.list()).toHaveLength(1);
    expect(await receiver.received()).toHaveLength(1);
  });

  it('stores a repeated conversation only once', async () => {
    const client = await build();
    const conversation = aConversation();

    await client.send('memory.write', 'data', conversation);
    await client.send('memory.write', 'data', conversation);

    expect(await conversations.list()).toHaveLength(1);
  });

  it('keeps a record of what it has taken in', async () => {
    const client = await build();
    await client.send('notes.write', 'data', aNote());
    await client.send('memory.write', 'data', aConversation());

    const taken = await receiver.received();
    expect(taken.map((record) => record.kind).sort()).toEqual(['conversation', 'note']);
    expect(taken.every((record) => record.localId !== '')).toBe(true);
  });
});
