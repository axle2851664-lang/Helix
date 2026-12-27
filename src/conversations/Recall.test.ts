import { beforeEach, describe, expect, it } from 'vitest';
import { Recall, rank, significantWords } from './Recall.js';
import { ConversationStore } from './ConversationStore.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { Logger } from '../core/Logger.js';
import { SettingsManager } from '../settings/SettingsManager.js';

/**
 * Remembering what was said before.
 *
 * The model is shown the last few turns of the conversation in front of it and
 * nothing else, so without this Victor could not recall a thing said last
 * week - the messages were on disk and nothing looked at them.
 */

describe('significantWords', () => {
  it('drops the scaffolding and keeps the subject', () => {
    expect(significantWords('What do you think about the supplier?')).toEqual(['supplier']);
  });

  it('is not fooled by punctuation or case', () => {
    expect(significantWords("The SUPPLIER's late!")).toEqual(['suppliers', 'late']);
  });
});

describe('rank', () => {
  const message = (id: string, text: string, at = 1) => ({
    conversationId: id,
    conversationTitle: id,
    at,
    text,
    words: new Set(significantWords(text)),
  });

  it('finds a passage by the words it shares with the question', () => {
    const found = rank(
      'what was the supplier problem',
      [message('a', 'The supplier problem is that deliveries keep arriving late')],
      3,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.text).toMatch(/deliveries/);
  });

  /**
   * A one-word question covers itself completely and would recall every
   * conversation that ever used that noun.
   */
  it('ignores a question too vague to recall on', () => {
    expect(rank('the supplier', [message('a', 'the supplier is late')], 3)).toEqual([]);
    expect(rank('ok thanks victor', [message('a', 'the supplier is late')], 3)).toEqual([]);
  });

  /**
   * Half the question's substance, not two words outright. An absolute floor
   * rejected "what was the problem with the supplier" against "the supplier
   * keeps delivering late" - a natural question against the line that answers
   * it - because they share only `supplier`.
   */
  it('recalls on half the question, which is what ordinary questions manage', () => {
    expect(
      rank('what was the problem with the supplier', [
        message('a', 'the supplier keeps delivering late and it is costing us'),
      ], 3),
    ).toHaveLength(1);
    expect(
      rank('tell me about the pasta recipe', [message('a', 'the pasta was overcooked')], 3),
    ).toHaveLength(1);
  });

  /** And a passage sharing too little of a longer question is still rejected. */
  it('ignores a passage that covers too little of the question', () => {
    expect(
      rank('what did the supplier say about the delivery schedule changes', [
        message('a', 'the pasta was overcooked'),
      ], 3),
    ).toEqual([]);
  });

  it('prefers a closer match, then a more recent one', () => {
    const found = rank(
      'supplier delivery problem',
      [
        message('old', 'the supplier delivery problem again', 10),
        message('vague', 'something about a supplier', 99),
        message('recent', 'the supplier delivery problem again', 50),
      ],
      3,
    );
    // Equal overlap, so the newer of the two wins; the vague one scores lower.
    expect(found[0]?.conversationId).toBe('recent');
    expect(found[1]?.conversationId).toBe('old');
  });

  /**
   * Three lines from one chat crowd out three different chats, and the one
   * being reached for is usually a different conversation.
   */
  it('returns at most one passage per conversation', () => {
    const found = rank(
      'supplier delivery problem',
      [
        message('a', 'the supplier delivery problem is bad'),
        message('a', 'the supplier delivery problem continues'),
        message('b', 'another supplier delivery problem'),
      ],
      3,
    );
    expect(found.map((hit) => hit.conversationId)).toEqual(['a', 'b']);
  });

  it('says nothing for a question with no substance in it', () => {
    expect(rank('ok thanks', [message('a', 'the supplier is late')], 3)).toEqual([]);
    expect(rank('', [message('a', 'anything at all here')], 3)).toEqual([]);
  });

  it('honours the limit', () => {
    const many = ['a', 'b', 'c', 'd'].map((id) => message(id, 'the supplier delivery problem'));
    expect(rank('supplier delivery problem', many, 2)).toHaveLength(2);
  });

  /** Everything recalled is verbatim. A summary is a text nobody wrote. */
  it('quotes rather than summarising, truncating only what is too long', () => {
    const long = `the supplier delivery problem ${'x'.repeat(1_600)}`;
    const found = rank('supplier delivery problem', [message('a', long)], 1);
    expect(found[0]?.text.startsWith('the supplier delivery problem')).toBe(true);
    expect(found[0]?.text.endsWith('\u2026')).toBe(true);
  });
});

describe('Recall against a real store', () => {
  let store: MemoryKeyValueStore;
  let conversations: ConversationStore;

  beforeEach(async () => {
    store = new MemoryKeyValueStore();
    const logger = new Logger('test', { level: 'ERROR', sinks: [] });
    const settings = new SettingsManager({ store, logger });
    await settings.load();
    await settings.set('saveConversationHistory', true);
    conversations = new ConversationStore({ store, settings, logger });
  });

  it('recalls a passage from an earlier conversation', async () => {
    const earlier = await conversations.create();
    await conversations.appendMessage(earlier.id, {
      role: 'user',
      text: 'The supplier keeps delivering late and it is costing us',
    });

    const recall = new Recall({ conversations });
    const found = await recall.recall('what was the problem with the supplier');

    expect(found).toHaveLength(1);
    expect(found[0]?.conversationId).toBe(earlier.id);
    expect(found[0]?.text).toMatch(/delivering late/);
  });

  /**
   * The model is already shown the current conversation's last several turns.
   * Recalling them as "from an earlier conversation" would be redundant and
   * also untrue.
   */
  it('excludes the conversation being had right now', async () => {
    const current = await conversations.create();
    await conversations.appendMessage(current.id, {
      role: 'user',
      text: 'The supplier keeps delivering late and it is costing us',
    });

    const recall = new Recall({ conversations });
    expect(await recall.recall('the supplier delivery problem', current.id)).toEqual([]);
  });

  /** The cache has to notice a new message, or Victor forgets today. */
  it('picks up a conversation added after the cache was built', async () => {
    const recall = new Recall({ conversations });
    expect(await recall.recall('the supplier delivery problem')).toEqual([]);

    const later = await conversations.create();
    await conversations.appendMessage(later.id, {
      role: 'user',
      text: 'The supplier delivery problem came back today',
    });

    expect(await recall.recall('the supplier delivery problem')).toHaveLength(1);
  });

  it('skips one-word replies, which recall nothing and crowd out what does', async () => {
    const chat = await conversations.create();
    await conversations.appendMessage(chat.id, { role: 'user', text: 'ok' });
    await conversations.appendMessage(chat.id, { role: 'victor', text: 'yes' });

    const recall = new Recall({ conversations });
    expect(await recall.recall('ok yes')).toEqual([]);
  });
});
