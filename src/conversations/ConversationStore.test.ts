import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConversationStore } from './ConversationStore.js';
import { EventBus } from '../core/EventBus.js';
import { Logger } from '../core/Logger.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';

async function makeStore(options: { persist?: boolean; bus?: EventBus } = {}) {
  const kv = new MemoryKeyValueStore();
  const logger = new Logger('test', { level: 'ERROR', sinks: [] });
  const settings = new SettingsManager({ store: kv, logger });
  await settings.load();
  if (options.persist) await settings.set('saveConversationHistory', true);

  const conversations = new ConversationStore({
    store: kv,
    settings,
    logger,
    ...(options.bus ? { bus: options.bus } : {}),
  });

  return { conversations, kv, settings, logger };
}

describe('ConversationStore', () => {
  let bus: EventBus;

  beforeEach(() => {
    bus = new EventBus();
  });

  it('creates a conversation with an id and timestamps', async () => {
    const { conversations } = await makeStore();
    const conversation = await conversations.create();

    expect(conversation.id).toMatch(/^conv_/);
    expect(conversation.messages).toEqual([]);
    expect(conversation.createdAt).toBeGreaterThan(0);
  });

  it('gives each conversation a distinct id', async () => {
    const { conversations } = await makeStore();
    const a = await conversations.create();
    const b = await conversations.create();
    expect(a.id).not.toBe(b.id);
  });

  it('appends messages and returns them', async () => {
    const { conversations } = await makeStore();
    const conversation = await conversations.create();

    await conversations.appendMessage(conversation.id, { role: 'user', text: 'hello' });
    await conversations.appendMessage(conversation.id, { role: 'victor', text: 'hi' });

    const loaded = await conversations.get(conversation.id);
    expect(loaded?.messages.map((m) => m.role)).toEqual(['user', 'victor']);
    expect(loaded?.messages[0]?.text).toBe('hello');
  });

  it('records a failure on a message rather than dropping it', async () => {
    const { conversations } = await makeStore();
    const conversation = await conversations.create();

    await conversations.appendMessage(conversation.id, {
      role: 'victor',
      text: 'No language provider is configured.',
      failure: 'PROVIDER_NOT_CONFIGURED',
    });

    const loaded = await conversations.get(conversation.id);
    expect(loaded?.messages[0]?.failure).toBe('PROVIDER_NOT_CONFIGURED');
  });

  it('titles a conversation from its first user message', async () => {
    const { conversations } = await makeStore();
    const conversation = await conversations.create();

    await conversations.appendMessage(conversation.id, {
      role: 'user',
      text: 'What should I cook tonight?',
    });

    const loaded = await conversations.get(conversation.id);
    expect(loaded?.title).toBe('What should I cook tonight?');
  });

  it('does not retitle after the first user message', async () => {
    const { conversations } = await makeStore();
    const conversation = await conversations.create();

    await conversations.appendMessage(conversation.id, { role: 'user', text: 'first' });
    await conversations.appendMessage(conversation.id, { role: 'user', text: 'second' });

    expect((await conversations.get(conversation.id))?.title).toBe('first');
  });

  it('throws a readable error for an unknown conversation', async () => {
    const { conversations } = await makeStore();
    await expect(
      conversations.appendMessage('conv_missing', { role: 'user', text: 'x' }),
    ).rejects.toThrow('That conversation no longer exists.');
  });

  it('lists conversations newest-updated first', async () => {
    const { conversations } = await makeStore();
    const first = await conversations.create('First');
    const second = await conversations.create('Second');
    await conversations.appendMessage(first.id, { role: 'user', text: 'bump' });

    const list = await conversations.list();
    expect(list[0]?.id).toBe(first.id);
    expect(list[1]?.id).toBe(second.id);
  });

  it('deletes a conversation', async () => {
    const { conversations } = await makeStore();
    const conversation = await conversations.create();
    await conversations.delete(conversation.id);

    expect(await conversations.get(conversation.id)).toBeUndefined();
    expect(await conversations.list()).toEqual([]);
  });

  describe('privacy', () => {
    // Off by default: nothing reaches disk unless the user allowed it.
    it('does not write to storage when history saving is off', async () => {
      const { conversations, kv } = await makeStore({ persist: false });
      const conversation = await conversations.create();
      await conversations.appendMessage(conversation.id, { role: 'user', text: 'private' });

      expect(conversations.persisting).toBe(false);
      expect(await kv.keys('conversations')).toEqual([]);
    });

    it('still serves conversations from the session when not persisting', async () => {
      const { conversations } = await makeStore({ persist: false });
      const conversation = await conversations.create();
      await conversations.appendMessage(conversation.id, { role: 'user', text: 'in session' });

      const loaded = await conversations.get(conversation.id);
      expect(loaded?.messages).toHaveLength(1);
      expect(await conversations.list()).toHaveLength(1);
    });

    it('writes to storage once history saving is on', async () => {
      const { conversations, kv } = await makeStore({ persist: true });
      const conversation = await conversations.create();
      await conversations.appendMessage(conversation.id, { role: 'user', text: 'kept' });

      expect(conversations.persisting).toBe(true);
      expect(await kv.keys('conversations')).toEqual([conversation.id]);
    });

    it('reloads persisted conversations in a new store instance', async () => {
      const kv = new MemoryKeyValueStore();
      const logger = new Logger('test', { level: 'ERROR', sinks: [] });
      const settings = new SettingsManager({ store: kv, logger });
      await settings.load();
      await settings.set('saveConversationHistory', true);

      const first = new ConversationStore({ store: kv, settings, logger });
      const conversation = await first.create();
      await first.appendMessage(conversation.id, { role: 'user', text: 'persisted' });

      const second = new ConversationStore({ store: kv, settings, logger });
      const list = await second.list();
      expect(list).toHaveLength(1);
      expect(list[0]?.title).toBe('persisted');
    });

    it('clearAll removes session and stored conversations', async () => {
      const { conversations, kv } = await makeStore({ persist: true });
      await conversations.create();
      await conversations.clearAll();

      expect(await conversations.list()).toEqual([]);
      expect(await kv.keys('conversations')).toEqual([]);
    });
  });

  describe('events and failures', () => {
    it('emits CONVERSATION_CREATED and MESSAGE_APPENDED', async () => {
      const created = vi.fn();
      const appended = vi.fn();
      bus.on('CONVERSATION_CREATED', created);
      bus.on('MESSAGE_APPENDED', appended);

      const { conversations } = await makeStore({ bus });
      const conversation = await conversations.create();
      await conversations.appendMessage(conversation.id, { role: 'user', text: 'x' });

      expect(created).toHaveBeenCalledWith({ conversationId: conversation.id });
      expect(appended).toHaveBeenCalledWith({ conversationId: conversation.id, role: 'user' });
    });

    it('notifies subscribers of changes', async () => {
      const { conversations } = await makeStore();
      const listener = vi.fn();
      conversations.subscribe(listener);

      await conversations.create();
      expect(listener).toHaveBeenCalled();
    });

    // A storage failure must not lose the conversation the user is having.
    it('keeps the session copy when a write fails', async () => {
      const { conversations, kv } = await makeStore({ persist: true });
      vi.spyOn(kv, 'set').mockRejectedValue(new Error('quota exceeded'));

      const conversation = await conversations.create();
      await conversations.appendMessage(conversation.id, { role: 'user', text: 'survives' });

      const loaded = await conversations.get(conversation.id);
      expect(loaded?.messages).toHaveLength(1);
    });
  });
});

/**
 * A conversation stored before the rename.
 *
 * The role was 'helix', then 'havoc', and is now 'victor'. The reader that
 * rewrote the old ones on the way past has been removed, so a conversation
 * that was never reopened still carries its old role in storage - which makes
 * what happens to an unfamiliar role the thing worth pinning down. It is not
 * dropped: the orchestrator keeps everything that is not a system note and
 * treats it as Victor, so an old transcript still reaches the model with both
 * halves intact. What follows asserts the storage half - the message comes
 * back unchanged, rather than being discarded as unreadable.
 */
describe('a conversation stored before the rename', () => {
  it.each([['helix'], ['havoc']])('reads a %s-era message back intact', async (role) => {
    const kv = new MemoryKeyValueStore();
    const logger = new Logger('test', { level: 'ERROR', sinks: [] });
    const settings = new SettingsManager({ store: kv, logger });
    await settings.load();
    await settings.set('saveConversationHistory', true);

    const first = new ConversationStore({ store: kv, settings, logger });
    const created = await first.create();
    await first.appendMessage(created.id, { role: 'user', text: 'hello' });

    // Rewritten the way the old build wrote it, behind the store's back.
    const stored = await kv.get<{ messages: Array<Record<string, unknown>> }>(
      'conversations',
      created.id,
    );
    await kv.set('conversations', created.id, {
      ...stored,
      messages: [
        ...(stored?.messages ?? []),
        { id: 'b', role, text: 'standing by', createdAt: 2 },
      ],
    });

    // A new instance, so the in-session cache cannot hide the stored copy.
    const second = new ConversationStore({ store: kv, settings, logger });
    const loaded = await second.get(created.id);

    expect(loaded?.messages).toHaveLength(2);
    expect(loaded?.messages[1]?.text).toBe('standing by');
    // Not rewritten, and not thrown away either.
    expect(loaded?.messages[1]?.role).toBe(role);
  });
});

/**
 * Naming a conversation, and finding one again.
 *
 * The title is the only handle on a conversation from weeks ago, and without
 * a rename it is whatever the first message happened to be - which for "hello"
 * is no handle at all.
 */
describe('naming and finding conversations', () => {
  async function store() {
    const kv = new MemoryKeyValueStore();
    const logger = new Logger('test', { level: 'ERROR', sinks: [] });
    const settings = new SettingsManager({ store: kv, logger });
    await settings.load();
    await settings.set('saveConversationHistory', true);
    return { kv, logger, settings, conversations: new ConversationStore({ store: kv, settings, logger }) };
  }

  it('renames a conversation and keeps the name across a restart', async () => {
    const { kv, logger, settings, conversations } = await store();
    const made = await conversations.create();
    await conversations.appendMessage(made.id, { role: 'user', text: 'hello' });

    const renamed = await conversations.rename(made.id, '  Supplier problem  ');
    expect(renamed?.title).toBe('Supplier problem');

    const reopened = new ConversationStore({ store: kv, settings, logger });
    expect((await reopened.get(made.id))?.title).toBe('Supplier problem');
  });

  it('refuses an empty name rather than storing a blank one', async () => {
    const { conversations } = await store();
    const made = await conversations.create();
    await expect(conversations.rename(made.id, '   ')).rejects.toThrow(/needs a name/i);
  });

  it('answers undefined for a conversation that is not there', async () => {
    const { conversations } = await store();
    expect(await conversations.rename('nope', 'Whatever')).toBeUndefined();
  });

  it('bounds the length, because a title is written straight to storage', async () => {
    const { conversations } = await store();
    const made = await conversations.create();
    const renamed = await conversations.rename(made.id, 'x'.repeat(400));
    expect(renamed?.title.length).toBe(120);
  });

  it('finds a conversation by something said in it, with the evidence', async () => {
    const { conversations } = await store();
    const one = await conversations.create();
    await conversations.appendMessage(one.id, {
      role: 'user',
      text: 'the supplier is late again and has not called back',
    });
    const two = await conversations.create();
    await conversations.appendMessage(two.id, { role: 'user', text: 'what should I cook' });

    const hits = await conversations.search('supplier');
    expect(hits).toHaveLength(1);
    expect(hits[0]?.id).toBe(one.id);
    expect(hits[0]?.messageMatches).toBe(1);
    expect(hits[0]?.snippet).toContain('supplier');
  });

  it('finds one by its name too, and ranks that first', async () => {
    const { conversations } = await store();
    const named = await conversations.create();
    await conversations.rename(named.id, 'Budget');
    const mentioned = await conversations.create();
    await conversations.appendMessage(mentioned.id, { role: 'user', text: 'the budget is tight' });
    await conversations.appendMessage(mentioned.id, { role: 'user', text: 'budget again' });
    // Renamed away from the topic on purpose: `appendMessage` titles a new
    // conversation from its first message, so without this both would match
    // on title and the test would be asserting nothing.
    await conversations.rename(mentioned.id, 'Tuesday call');

    const hits = await conversations.search('budget');
    expect(hits.map((hit) => hit.id)).toEqual([named.id, mentioned.id]);
    expect(hits[0]?.matchedTitle).toBe(true);
    expect(hits[1]?.matchedTitle).toBe(false);
    expect(hits[1]?.messageMatches).toBe(2);
  });

  it('returns summaries, not whole conversations', async () => {
    const { conversations } = await store();
    const made = await conversations.create();
    await conversations.appendMessage(made.id, { role: 'user', text: 'the supplier is late' });

    const hits = await conversations.search('supplier');
    // The point of search is to find one without loading all of them.
    expect(hits[0]).not.toHaveProperty('messages');
    expect(hits[0]?.messageCount).toBe(1);
  });

  it('matches nothing for an empty query rather than everything', async () => {
    const { conversations } = await store();
    const made = await conversations.create();
    await conversations.appendMessage(made.id, { role: 'user', text: 'anything' });
    expect(await conversations.search('   ')).toEqual([]);
  });

  it('honours a limit', async () => {
    const { conversations } = await store();
    for (const _ of [1, 2, 3]) {
      const made = await conversations.create();
      await conversations.appendMessage(made.id, { role: 'user', text: 'supplier' });
    }
    expect(await conversations.search('supplier', { limit: 2 })).toHaveLength(2);
  });
});
