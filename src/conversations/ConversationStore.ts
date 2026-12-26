import type { EventBus } from '../core/EventBus.js';
import { VictorError } from '@hx/core';
import type { Logger } from '@hx/core';
import type { SettingsManager } from '../settings/SettingsManager.js';
import type { KeyValueStore } from '@hx/storage';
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

/**
 * Who said it.
 *
 * `axum` exists because transcripts arrive over the link from the portable
 * assistant, and recording its replies as `victor` would put Victor's name on
 * words Victor never said. That is a small lie that gets read back later as
 * fact — the user asks "when did you tell me that?" and the transcript agrees
 * with a thing that never happened.
 *
 * A fourth role costs one label in the chat view and one line in the
 * orchestrator's context mapping. Attributing one assistant's words to the
 * other costs the truth of the record.
 */
export type MessageRole = 'user' | 'victor' | 'system' | 'axum';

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

const NAMESPACE = 'conversations';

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
      if (stored) this.#session.set(id, stored);
      return stored;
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
  /**
   * Take in a whole transcript, on disk or not at all.
   *
   * Different from `create` plus `appendMessage` in the one way that matters
   * to the caller: those quietly keep a conversation in memory when history
   * is switched off, and log a failed write rather than reporting it. Both
   * are right for a chat in progress. Neither is right here, because the
   * sender deletes its copy on the strength of this returning.
   *
   * Written in one go, so a failure cannot leave half a transcript behind.
   */
  async importTranscript(transcript: {
    existingId?: string;
    title: string;
    messages: ReadonlyArray<{ role: MessageRole; text: string }>;
  }): Promise<Conversation> {
    if (!this.persisting) {
      throw new VictorError(
        'PERMISSION_DENIED',
        'Conversation history is not being kept, so I cannot take a transcript in.',
        { technical: 'importTranscript() called while conversations are not persisted.' },
      );
    }
    const existing =
      transcript.existingId === undefined ? undefined : await this.get(transcript.existingId);
    const now = Date.now();
    const conversation: Conversation = {
      id: existing?.id ?? newId('conv'),
      title: transcript.title,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      messages: transcript.messages.map((message) => ({
        id: newId('msg'),
        createdAt: now,
        ...message,
      })),
    };
    // Not `#persist`, which swallows the error this caller has to see.
    await this.#store.set(NAMESPACE, conversation.id, conversation);
    this.#session.set(conversation.id, conversation);
    this.#notify();
    return conversation;
  }

  async #persist(conversation: Conversation): Promise<void> {
    if (!this.persisting) return;
    try {
      await this.#store.set(NAMESPACE, conversation.id, conversation);
    } catch (error) {
      this.#logger.error('Could not save a conversation.', error);
    }
  }
}
