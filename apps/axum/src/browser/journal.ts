import { ACCUMULATION_CAP_BYTES } from '@hx/portable';

import { RecordStore } from './records.js';
import type { Storage } from './storage.js';

/**
 * Conversations, encrypted, and separate from the profile on purpose.
 *
 * The split is the one `PROFILE_KEEPS` already draws and this was the first
 * thing to sit on the other side of it. The profile is small, bounded, and the
 * thing that makes AXUM itself — preferences, persona, the two keys. A
 * conversation log is **accumulated data**: it grows without limit, it is what
 * "clear everything out" is actually about, and it is what Exit clears.
 *
 * Keeping them in one file would have made that distinction unenforceable.
 *
 * The storage mechanism — one sealed file per record, a sealed index, and the
 * write ordering that makes an interruption survivable — lives in
 * `RecordStore`, which notes use too. What stays here is everything that knows
 * what a conversation *is*.
 *
 * ## What the encryption does not hide
 *
 * The contents of every conversation and the index are sealed. **The number of
 * files, their sizes and their modification times are not**, and cannot be
 * without padding and rewriting that would cost more than it buys here.
 *
 * So someone with the computer, but not the passphrase, can tell that AXUM has
 * been used, roughly how much, and roughly when. They cannot tell what about.
 * That is the honest boundary and it is stated rather than glossed.
 */

export interface JournalTurn {
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly at: number;
}

export interface Conversation {
  readonly id: string;
  readonly title: string;
  readonly turns: readonly JournalTurn[];
  readonly updatedAt: number;
}

/** What the list screen needs, without opening every conversation. */
export interface ConversationSummary {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
  readonly turnCount: number;
}

/** How much of a first message becomes a title. */
export const TITLE_LENGTH = 60;

/**
 * A title from the first thing the user said.
 *
 * From the *user's* words rather than the model's, because the user knows what
 * they asked and may not remember what they were told. Truncated on a word
 * boundary where there is one nearby, because a title cut mid-word reads as
 * damage.
 */
export function titleFrom(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned === '') return 'Untitled';
  if (cleaned.length <= TITLE_LENGTH) return cleaned;

  const cut = cleaned.slice(0, TITLE_LENGTH);
  const lastSpace = cut.lastIndexOf(' ');
  return `${lastSpace > TITLE_LENGTH - 15 ? cut.slice(0, lastSpace) : cut}…`;
}

export class Journal {
  readonly #records: RecordStore<Conversation, ConversationSummary>;

  constructor(storage: Storage, key: CryptoKey) {
    this.#records = new RecordStore(storage, key, {
      directory: 'conversations',
      summarise: (conversation) => ({
        id: conversation.id,
        title: conversation.title,
        updatedAt: conversation.updatedAt,
        turnCount: conversation.turns.length,
      }),
      isRecord: isConversation,
      isSummary: isSummary,
    });
  }

  list(): Promise<ConversationSummary[]> {
    return this.#records.list();
  }

  load(id: string): Promise<Conversation | null> {
    return this.#records.load(id);
  }

  save(conversation: Conversation): Promise<void> {
    return this.#records.save(conversation);
  }

  forget(id: string): Promise<void> {
    return this.#records.forget(id);
  }

  /**
   * Delete every conversation.
   *
   * This is what the "Forget all" button calls, and deliberately **not** what
   * Exit calls. Exit deletes one item at a time, and only those Victor has
   * acknowledged receiving; wiping wholesale in the middle of a handoff would
   * take the unacknowledged ones with it, which is precisely the data loss the
   * handoff ledger exists to prevent.
   *
   * Nothing in the profile is touched — not preferences, not the persona, not
   * either key. That is the distinction this whole module exists to keep.
   */
  wipe(): Promise<number> {
    return this.#records.wipe();
  }

  sizeBytes(): Promise<number> {
    return this.#records.sizeBytes();
  }

  /** Whether the conversations have outgrown what a drive should carry. */
  async overCap(): Promise<boolean> {
    return (await this.sizeBytes()) > ACCUMULATION_CAP_BYTES;
  }
}

function isSummary(value: unknown): value is ConversationSummary {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry['id'] === 'string' &&
    typeof entry['title'] === 'string' &&
    typeof entry['updatedAt'] === 'number' &&
    typeof entry['turnCount'] === 'number'
  );
}

function isConversation(value: unknown): value is Conversation {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  if (typeof entry['id'] !== 'string' || typeof entry['title'] !== 'string') return false;
  if (typeof entry['updatedAt'] !== 'number') return false;
  const turns = entry['turns'];
  if (!Array.isArray(turns)) return false;
  return turns.every((turn) => {
    if (typeof turn !== 'object' || turn === null) return false;
    const record = turn as Record<string, unknown>;
    return (
      (record['role'] === 'user' || record['role'] === 'assistant') &&
      typeof record['text'] === 'string' &&
      typeof record['at'] === 'number'
    );
  });
}
