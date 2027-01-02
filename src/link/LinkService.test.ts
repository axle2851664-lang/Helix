import { Logger } from '@hx/core';
import { TICKET_LIFETIME_MS, importLinkKey, newLinkKey, standingGrantFor } from '@hx/link';
import type { ScopeAllowed } from '@hx/link';
import { MemoryKeyValueStore } from '@hx/storage';
import { LinkClient } from '@hx/wire';
import { beforeEach, describe, expect, it } from 'vitest';

import { ConversationStore } from '../conversations/ConversationStore.js';
import { MemoryManager } from '../memory/MemoryManager.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { LinkService } from './LinkService.js';

let kv: MemoryKeyValueStore;
let settings: SettingsManager;
let memory: MemoryManager;
let conversations: ConversationStore;
let link: LinkService;
let clock: number;
const logger = new Logger('test', { level: 'ERROR', sinks: [] });

/**
 * `allowed` defaults to everything on, because most tests here are about the
 * protocol rather than the switches. The tests that are about the switches
 * pass their own.
 */
function service(durable = true, allowed: ScopeAllowed = () => true): LinkService {
  return new LinkService({ memory, conversations, store: kv, logger, durable, now: () => clock, allowed });
}

/** The portable side, talking through the same text-in, text-out door as the shell. */
async function axum(key?: Uint8Array): Promise<LinkClient> {
  const held = key ?? ((await link.keys.get()) as Uint8Array);
  return new LinkClient({
    origin: 'http://victor.test',
    self: 'axum',
    peer: 'victor',
    key: await importLinkKey(held),
    now: () => clock,
    fetcher: async (_url, init) => new Response(await link.answer(String(init?.body))),
  });
}

const note = (content: string) => ({ id: 'axum-note-1', title: content, content, updatedAt: 1 });
const talk = (...texts: string[]) => ({
  id: 'talk-1',
  title: 'ferry',
  updatedAt: 1,
  turns: texts.map((text, at) => ({ role: at % 2 === 0 ? 'user' : 'assistant', text, at })),
});

beforeEach(async () => {
  clock = Date.now();
  kv = new MemoryKeyValueStore();
  settings = new SettingsManager({ store: kv, logger });
  await settings.load();
  await settings.set('allowLongTermMemory', true);
  await settings.set('saveConversationHistory', true);
  memory = new MemoryManager({ store: kv, settings, logger });
  conversations = new ConversationStore({ store: kv, settings, logger });
  link = service();
  await link.keys.set(newLinkKey());
});

describe('yes means it will still be there tomorrow', () => {
  /** History is off by default, so this was the ordinary case. */
  it('declines a conversation while history is not being kept', async () => {
    await settings.set('saveConversationHistory', false);
    expect(await (await axum()).send('memory.write', 'data', talk('hello'))).toEqual({
      state: 'refused',
    });
    expect(await conversations.list()).toEqual([]);
  });

  it('writes an accepted conversation to disk, not only to this session', async () => {
    await (await axum()).send('memory.write', 'data', talk('hello', 'good evening'));
    const afterRestart = new ConversationStore({ store: kv, settings, logger });
    const [entry] = await afterRestart.list();
    const kept = await afterRestart.get(entry!.id);
    expect(kept?.messages.map((message) => message.text)).toEqual(['hello', 'good evening']);
  });

  it('declines a conversation when the write fails', async () => {
    const write = kv.set.bind(kv);
    kv.set = async (namespace, key, value) => {
      if (namespace === 'conversations') throw new Error('disk full');
      return write(namespace, key, value);
    };
    expect((await (await axum()).send('memory.write', 'data', talk('hello'))).state).toBe('refused');
  });

  it('declines everything while Victor itself is running without a disk', async () => {
    link = service(false);
    expect((await (await axum()).send('notes.write', 'data', note('a'))).state).toBe('refused');
  });
});

describe('a repeat is not an edit', () => {
  /** The answer was lost, the note was changed, and it was sent again. */
  it('takes in an edited note rather than saying it already has it', async () => {
    const client = await axum();
    await client.send('notes.write', 'data', note('Ferry at 06:40'));
    await client.send('notes.write', 'data', note('Ferry at 07:15'));
    expect((await memory.list()).map((record) => record.content)).toEqual(['Ferry at 07:15']);
  });

  it('takes in the rest of a conversation that carried on', async () => {
    const client = await axum();
    await client.send('memory.write', 'data', talk('one', 'two'));
    await client.send('memory.write', 'data', talk('one', 'two', 'three'));
    const list = await conversations.list();
    expect(list).toHaveLength(1);
    expect(list[0]?.messageCount).toBe(3);
  });

  it('keeps both when the note was changed on both sides', async () => {
    const client = await axum();
    await client.send('notes.write', 'data', note('Ferry at 06:40'));
    const [held] = await memory.list();
    await memory.update(held!.id, { content: 'Ferry at 06:40, pier 2' });
    await client.send('notes.write', 'data', note('Ferry at 07:15'));
    expect((await memory.list()).map((record) => record.content).sort()).toEqual([
      'Ferry at 06:40, pier 2',
      'Ferry at 07:15',
    ]);
  });

  it('stores one copy when the same note arrives twice at once', async () => {
    const client = await axum();
    await Promise.all([1, 2, 3].map(() => client.send('notes.write', 'data', note('Ferry'))));
    expect(await memory.list()).toHaveLength(1);
  });

  it('does not read a title twice when it is only the first line', async () => {
    await (await axum()).send('notes.write', 'data', note('Ferry at 06:40'));
    expect((await memory.list())[0]?.content).toBe('Ferry at 06:40');
  });
});

describe('lending a memory to the portable side', () => {
  const ask = async () => (await axum()).ask('notes.read', { want: 'released' });

  it('answers nothing until a person releases something', async () => {
    await memory.save({ content: 'The shed code is on the hook' });
    expect(await ask()).toEqual({ state: 'refused' });
  });

  it('hands over exactly what was released, and only once', async () => {
    const lent = await memory.save({ content: 'Roof before March' });
    await memory.save({ content: 'Something private' });
    link.outbox.release(lent.id);

    const first = await ask();
    expect(first.state).toBe('answered');
    expect(JSON.stringify(first)).toContain('Roof before March');
    expect(JSON.stringify(first)).not.toContain('private');
    expect(await ask()).toEqual({ state: 'refused' });
  });

  it('lapses, and can be taken back', async () => {
    const lent = await memory.save({ content: 'Roof before March' });
    link.outbox.release(lent.id);
    link.outbox.withdraw(lent.id);
    expect((await ask()).state).toBe('refused');

    link.outbox.release(lent.id);
    clock += TICKET_LIFETIME_MS;
    expect((await ask()).state).toBe('refused');
  });

  it('never makes reading a standing permission', () => {
    expect(standingGrantFor('victor', () => true).has('notes.read')).toBe(false);
    expect(link.outbox.grant().has('notes.read')).toBe(false);
  });

  it('recognises its own memory when it comes back, changed or not', async () => {
    const lent = await memory.save({ content: 'Roof before March' });
    link.outbox.release(lent.id);
    const answer = await ask();
    if (answer.state !== 'answered') throw new Error(answer.state);
    const [returned] = (answer.body as { notes: Array<{ id: string; content: string }> }).notes;

    const client = await axum();
    await client.send('notes.write', 'data', returned);
    expect(await memory.list()).toHaveLength(1);

    await client.send('notes.write', 'data', { ...returned, content: 'Roof before April' });
    expect((await memory.list()).map((record) => record.content)).toEqual(['Roof before April']);
    expect((await memory.list())[0]?.id).toBe(lent.id);
  });
});

describe('the door the shell uses', () => {
  it('says the keys match, and says when they do not', async () => {
    expect((await (await axum()).send('notes.write', 'ping', {})).state).toBe('acknowledged');
    expect((await (await axum(newLinkKey())).send('notes.write', 'ping', {})).state).toBe('refused');
  });

  it('refuses everything before it has been paired, and never throws', async () => {
    const client = await axum();
    await link.keys.forget();
    expect((await client.send('notes.write', 'data', note('a'))).state).toBe('refused');
    expect(JSON.parse(await link.answer('not json'))).toEqual({ ok: false, answer: 'refused' });
    expect(JSON.parse(await link.answer('x'.repeat(100_000)))).toEqual({ ok: false, answer: 'refused' });
  });
});

describe('the switches that say what may be deposited here', () => {
  /**
   * These exist to be refused over the wire, not to grey out a button. A
   * setting that stops the screen offering something while the transport
   * still accepts it is not a permission, it is a suggestion - and the
   * portable side is a separate program that need not ask the screen
   * anything.
   */
  it('refuses a note when notes are switched off, and stores nothing', async () => {
    link = service(true, (scope) => scope !== 'notes.write');
    const outcome = await (await axum()).send('notes.write', 'data', note('Roof before March'));
    expect(outcome.state).toBe('refused');
    expect(await memory.list()).toEqual([]);
  });

  it('refuses a conversation when conversations are switched off', async () => {
    link = service(true, (scope) => scope !== 'memory.write');
    const outcome = await (await axum()).send('memory.write', 'data', talk('one', 'two'));
    expect(outcome.state).toBe('refused');
    expect(await conversations.list()).toEqual([]);
  });

  /** Two switches, two decisions. Turning one off must not take the other. */
  it('still accepts conversations while notes are switched off', async () => {
    link = service(true, (scope) => scope !== 'notes.write');
    const client = await axum();
    expect((await client.send('notes.write', 'data', note('a'))).state).toBe('refused');
    expect((await client.send('memory.write', 'data', talk('one'))).state).toBe('acknowledged');
    expect(await conversations.list()).toHaveLength(1);
  });

  /**
   * The ceiling holds whatever the switches say. There is no answer to this
   * question that grants reading, because reading was never in the standing
   * grant for this side - so a corrupted settings file cannot produce it.
   */
  it('cannot be talked into granting a permission the link never had', async () => {
    link = service(true, () => true);
    const outcome = await (await axum()).send('notes.read', 'task', {});
    expect(outcome.state).toBe('refused');
  });

  /**
   * Asked per request. Someone turning a category off expects the next thing
   * sent to be refused, not the next restart to behave differently.
   */
  it('takes effect on the next request, without a restart', async () => {
    let acceptNotes = true;
    link = service(true, (scope) => (scope === 'notes.write' ? acceptNotes : true));
    const client = await axum();

    expect((await client.send('notes.write', 'data', note('before'))).state).toBe('acknowledged');
    acceptNotes = false;
    expect((await client.send('notes.write', 'data', note('after'))).state).toBe('refused');

    expect((await memory.list()).map((record) => record.content)).toEqual(['before']);
  });
});
