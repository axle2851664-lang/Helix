import type { EventBus } from '../core/EventBus.js';
import { VictorError } from '../core/VictorError.js';
import type { Logger } from '../core/Logger.js';
import type { SettingsManager } from '../settings/SettingsManager.js';
import type { KeyValueStore } from '../storage/KeyValueStore.js';
import type { ToolCard } from '../tools/cards.js';

/**
 * Conversation storage (spec 10: short-term conversation memory).
 *
 * Privacy is structural here, not advisory. Conversations always exist in
 * memory for the current session, but they are only written to disk when the
 * user has switched on "Keep conversation history" (off by default). The check
 * happens inside every write path, so no caller can bypass it by accident.
 *
 * This is short-term memory, deliberately separate from long-term memory: it is
 * never promoted into anything permanent without an explicit user action.
 */

export type MessageRole = 'user' | 'victor' | 'system';

/** What the assistant's own messages were called before each rename. */
const LEGACY_ROLES: readonly string[] = ['havoc', 'helix'];

export interface ConversationMessage {
  id: string;
  role: MessageRole;
  text: string;
  createdAt: number;
  /**
   * Set when Victor could not do what was asked. Kept so the transcript records
   * the failure rather than showing an answer that never happened.
   */
  failure?: string;
  /**
   * The structured half of a two-part reply, kept with the message so a
   * reloaded transcript still shows the detail. Plain data, so it survives the
   * round trip through storage unchanged.
   */
  card?: ToolCard;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ConversationMessage[];
}

export interface ConversationSummary {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
}

/**
 * One conversation a search matched, and why it matched.
 *
 * A summary plus the evidence, deliberately not the conversation: the point of
 * search is to find the one you mean without loading all of them into context,
 * and returning whole conversations would defeat it.
 */
export interface ConversationSearchHit extends ConversationSummary {
  /** The query appears in the conversation's name. */
  matchedTitle: boolean;
  /** How many messages contain it. */
  messageMatches: number;
  /** The first match in context, so the user can see why this matched. */
  snippet?: string;
}

const NAMESPACE = 'conversations';

/**
 * Longest name a conversation may carry.
 *
 * Long enough for a sentence, short enough that a list of them stays readable
 * - and bounded at all because a title is written straight into storage.
 */
const MAX_TITLE_LENGTH = 120;

function newId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}_${random}`;
}

export interface ConversationStoreOptions {
  store: KeyValueStore;
  settings: SettingsManager;
  logger: Logger;
  bus?: EventBus;
}

export class ConversationStore {
  readonly #store: KeyValueStore;
  readonly #settings: SettingsManager;
  readonly #logger: Logger;
  readonly #bus: EventBus | undefined;

  /** Session-scoped copies. Always populated, persisted only when permitted. */
  readonly #session = new Map<string, Conversation>();
  #listeners = new Set<() => void>();

  constructor(options: ConversationStoreOptions) {
    this.#store = options.store;
    this.#settings = options.settings;
    this.#logger = options.logger.child('conversations');
    this.#bus = options.bus;
  }

  /** True when conversations are being written to durable storage. */
  get persisting(): boolean {
    return this.#settings.get('saveConversationHistory');
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #notify(): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener();
      } catch (error) {
        this.#logger.error('A conversation listener threw.', error);
      }
    }
  }

  async create(title = 'New conversation'): Promise<Conversation> {
    const now = Date.now();
    const conversation: Conversation = {
      id: newId('conv'),
      title,
      createdAt: now,
      updatedAt: now,
      messages: [],
    };

    this.#session.set(conversation.id, conversation);
    await this.#persist(conversation);

    this.#bus?.emit('CONVERSATION_CREATED', { conversationId: conversation.id });
    this.#notify();
    return conversation;
  }

  async get(id: string): Promise<Conversation | undefined> {
    const cached = this.#session.get(id);
    if (cached) return cached;

    try {
      const stored = await this.#store.get<Conversation>(NAMESPACE, id);
      const conversation = stored === undefined ? undefined : migrateRoles(stored);
      if (conversation) this.#session.set(id, conversation);
      return conversation;
    } catch (error) {
      this.#logger.error('Could not read a conversation.', error);
      return undefined;
    }
  }

  async appendMessage(
    conversationId: string,
    message: Omit<ConversationMessage, 'id' | 'createdAt'>,
  ): Promise<ConversationMessage> {
    const conversation = await this.get(conversationId);
    if (!conversation) {
      throw new VictorError('NOT_FOUND', 'That conversation no longer exists.', {
        technical: `appendMessage: unknown conversation ${conversationId}`,
      });
    }

    const full: ConversationMessage = {
      id: newId('msg'),
      createdAt: Date.now(),
      ...message,
    };

    conversation.messages.push(full);
    conversation.updatedAt = full.createdAt;

    // Title the conversation from its first user message, so the list is
    // readable without asking a model to summarise anything.
    if (conversation.title === 'New conversation' && message.role === 'user') {
      conversation.title = message.text.slice(0, 60).trim() || 'New conversation';
    }

    await this.#persist(conversation);
    this.#bus?.emit('MESSAGE_APPENDED', { conversationId, role: message.role });
    this.#notify();
    return full;
  }

  async list(): Promise<ConversationSummary[]> {
    const summaries = new Map<string, ConversationSummary>();

    if (this.persisting) {
      try {
        const stored = await this.#store.entries<Conversation>(NAMESPACE);
        for (const [, conversation] of stored) {
          summaries.set(conversation.id, ConversationStore.#summarise(conversation));
        }
      } catch (error) {
        this.#logger.error('Could not list stored conversations.', error);
      }
    }

    // Session copies win: they are the most recent view of a conversation.
    for (const conversation of this.#session.values()) {
      summaries.set(conversation.id, ConversationStore.#summarise(conversation));
    }

    return [...summaries.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  static #summarise(conversation: Conversation): ConversationSummary {
    return {
      id: conversation.id,
      title: conversation.title,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
      messageCount: conversation.messages.length,
    };
  }

  /**
   * Give a conversation a name.
   *
   * The title is the only handle a user has on a conversation from weeks ago,
   * and it is otherwise whatever the first message happened to be - which for
   * "hello" is no handle at all.
   *
   * Writes through the same path as a message, so a rename survives a restart
   * for the same reason the conversation does. Returns the renamed summary so
   * a caller need not read it back to know it worked.
   */
  async rename(id: string, title: string): Promise<ConversationSummary | undefined> {
    const trimmed = title.trim().slice(0, MAX_TITLE_LENGTH);
    if (trimmed === '') {
      throw new VictorError('VALIDATION_FAILED', 'A conversation needs a name.', {
        technical: 'rename() called with an empty title.',
      });
    }

    const conversation = await this.get(id);
    if (!conversation) return undefined;

    const renamed: Conversation = { ...conversation, title: trimmed, updatedAt: Date.now() };
    this.#session.set(id, renamed);
    await this.#persist(renamed);

    this.#bus?.emit('CONVERSATION_RENAMED', { conversationId: id });
    this.#notify();
    return ConversationStore.#summarise(renamed);
  }

  /**
   * Find conversations by what was said in them.
   *
   * WHY THIS RETURNS SUMMARIES AND A SNIPPET, NOT CONVERSATIONS. The point is
   * to find the one you mean without loading all of them into context - which
   * is the whole reason the brief asks for it. Returning whole conversations
   * would put every match in memory and defeat it.
   *
   * Lexical, not semantic. There is no embedding provider in Victor, and the
   * snippet shows the matched words so the user can see why something matched
   * rather than trusting a score.
   */
  async search(
    query: string,
    options: { limit?: number } = {},
  ): Promise<ConversationSearchHit[]> {
    const needle = query.trim().toLowerCase();
    if (needle === '') return [];

    const conversations = await this.#all();
    const hits: ConversationSearchHit[] = [];

    for (const conversation of conversations) {
      const inTitle = conversation.title.toLowerCase().includes(needle);

      let snippet: string | undefined;
      let matches = 0;
      for (const message of conversation.messages) {
        const index = message.text.toLowerCase().indexOf(needle);
        if (index === -1) continue;
        matches += 1;
        if (snippet === undefined) {
          const from = Math.max(0, index - 40);
          const to = Math.min(message.text.length, index + needle.length + 60);
          snippet =
            (from > 0 ? '…' : '') +
            message.text.slice(from, to).trim() +
            (to < message.text.length ? '…' : '');
        }
      }

      if (!inTitle && matches === 0) continue;

      hits.push({
        ...ConversationStore.#summarise(conversation),
        matchedTitle: inTitle,
        messageMatches: matches,
        ...(snippet !== undefined ? { snippet } : {}),
      });
    }

    // A title match is what the user was most likely reaching for; after that,
    // the conversation that talked about it most.
    hits.sort(
      (left, right) =>
        Number(right.matchedTitle) - Number(left.matchedTitle) ||
        right.messageMatches - left.messageMatches ||
        right.updatedAt - left.updatedAt,
    );

    return options.limit === undefined ? hits : hits.slice(0, options.limit);
  }

  /** Every conversation, from disk and from this session, session winning. */
  async #all(): Promise<Conversation[]> {
    const byId = new Map<string, Conversation>();

    if (this.persisting) {
      try {
        const stored = await this.#store.entries<Conversation>(NAMESPACE);
        for (const [, conversation] of stored) byId.set(conversation.id, migrateRoles(conversation));
      } catch (error) {
        this.#logger.error('Could not read stored conversations.', error);
      }
    }
    for (const conversation of this.#session.values()) byId.set(conversation.id, conversation);

    return [...byId.values()];
  }

  async delete(id: string): Promise<void> {
    this.#session.delete(id);
    try {
      await this.#store.delete(NAMESPACE, id);
    } catch (error) {
      this.#logger.error('Could not delete a stored conversation.', error);
    }
    this.#bus?.emit('CONVERSATION_DELETED', { conversationId: id });
    this.#notify();
  }

  /** Remove every conversation, from this session and from disk. */
  async clearAll(): Promise<void> {
    this.#session.clear();
    try {
      await this.#store.clearNamespace(NAMESPACE);
    } catch (error) {
      this.#logger.error('Could not clear stored conversations.', error);
    }
    this.#notify();
  }

  /**
   * Write through only when the user has allowed history. A failure is logged
   * and reported, never silently ignored - but it does not lose the in-session
   * copy, so the UI stays usable.
   */
  async #persist(conversation: Conversation): Promise<void> {
    if (!this.persisting) return;
    try {
      await this.#store.set(NAMESPACE, conversation.id, conversation);
    } catch (error) {
      this.#logger.error('Could not save a conversation.', error);
    }
  }
}

/**
 * Messages stored before a rename said `role: 'helix'` or `role: 'havoc'`.
 *
 * Normalised here, at the one place conversations are read, because the role
 * is compared by value all over the orchestrator - which decides what the
 * model is shown, and what counts as the last thing Victor said. Renaming the
 * union and nothing else silently dropped every message of an existing
 * conversation out of the context sent to the model: Victor would have been
 * answering with no memory of anything it had ever said, which is far worse
 * than an error, because it looks like forgetfulness rather than a bug.
 *
 * A read-time normalisation rather than a stored migration. It costs a pass
 * over a conversation that was being loaded anyway, it cannot half-finish, and
 * a conversation that is never opened never needs it. The value is written
 * back the next time a message is appended.
 */
function migrateRoles(conversation: Conversation): Conversation {
  /**
   * Both previous names. There have been two renames, so a conversation can
   * carry either - and one from the last rename carries 'havoc', which is the
   * generation a reader written for 'helix' alone would walk straight past.
   */
  const stale = conversation.messages.some((message) =>
    LEGACY_ROLES.includes(message.role as string),
  );
  if (!stale) return conversation;

  return {
    ...conversation,
    messages: conversation.messages.map((message) =>
      LEGACY_ROLES.includes(message.role as string)
        ? { ...message, role: 'victor' as const }
        : message,
    ),
  };
}
