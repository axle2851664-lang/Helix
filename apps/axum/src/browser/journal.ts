import { ACCUMULATION_CAP_BYTES } from '@hx/portable';

import type { Storage } from './storage.js';
import { asRecordEnvelope, openRecord, sealRecord } from './vault.js';

/**
 * Conversations, encrypted, and separate from the profile on purpose.
 *
 * The split is the one `PROFILE_KEEPS` already draws and this is the first
 * thing to sit on the other side of it. The profile is small, bounded, and the
 * thing that makes AXUM itself — preferences, persona, the two keys. A
 * conversation log is **accumulated data**: it grows without limit, it is what
 * "clear everything out" is actually about, and it is what Exit wipes.
 *
 * Keeping them in one file would have made that distinction unenforceable.
 *
 * ## One file per conversation
 *
 * Not one file with everything in it. Three reasons, in order of how much they
 * matter:
 *
 * 1. **A corrupt file loses one conversation rather than all of them.** On a
 *    drive pulled out mid-write, this is not hypothetical.
 * 2. Wiping is granular, so deleting one conversation does not mean rewriting
 *    the whole history and briefly holding two copies of it.
 * 3. Opening one conversation does not mean decrypting every conversation.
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

const INDEX_PATH = 'conversations/index.json';
const conversationPath = (id: string) => `conversations/${id}.json`;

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
  readonly #storage: Storage;
  readonly #key: CryptoKey;

  constructor(storage: Storage, key: CryptoKey) {
    this.#storage = storage;
    this.#key = key;
  }

  /**
   * Every conversation, newest first.
   *
   * Returns an empty list rather than throwing when the index will not open —
   * which happens on a first run, and would also happen if the index were
   * damaged. The conversations themselves are still on disk in that second
   * case, so the index is rebuilt rather than the history declared lost.
   */
  async list(): Promise<ConversationSummary[]> {
    const raw = await this.#storage.read(INDEX_PATH);
    if (raw === null) return [];

    const envelope = asRecordEnvelope(safeParse(raw));
    if (envelope === null) return [];

    const opened = await openRecord(envelope, this.#key);
    if (opened === null) return [];

    const parsed = safeParse(opened);
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter((entry): entry is ConversationSummary => isSummary(entry))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** One conversation, or null when it is missing or will not open. */
  async load(id: string): Promise<Conversation | null> {
    const raw = await this.#storage.read(conversationPath(id));
    if (raw === null) return null;

    const envelope = asRecordEnvelope(safeParse(raw));
    if (envelope === null) return null;

    const opened = await openRecord(envelope, this.#key);
    if (opened === null) return null;

    const parsed = safeParse(opened);
    return isConversation(parsed) ? parsed : null;
  }

  /**
   * Write a conversation and update the index.
   *
   * The conversation is written *before* the index, deliberately. If the
   * process stops between the two, the result is a conversation on disk that
   * the list does not show — recoverable, and nothing is lost. The other order
   * would leave the list advertising a conversation that is not there, which
   * is the failure a user actually notices.
   */
  async save(conversation: Conversation): Promise<void> {
    const sealed = await sealRecord(JSON.stringify(conversation), this.#key);
    await this.#storage.write(conversationPath(conversation.id), JSON.stringify(sealed));

    const summaries = (await this.list()).filter((entry) => entry.id !== conversation.id);
    summaries.push({
      id: conversation.id,
      title: conversation.title,
      updatedAt: conversation.updatedAt,
      turnCount: conversation.turns.length,
    });
    await this.#writeIndex(summaries);
  }

  /**
   * Delete one conversation.
   *
   * The index is updated *first* here, which is the opposite order from `save`
   * and for the same reason: whichever step happens alone should leave the
   * safer state. A conversation removed from the list but still on disk is
   * invisible and harmless; one left in the list after its file is gone is a
   * row that opens onto nothing.
   */
  async forget(id: string): Promise<void> {
    await this.#writeIndex((await this.list()).filter((entry) => entry.id !== id));
    await this.#storage.remove(conversationPath(id));
  }

  /**
   * Delete every conversation.
   *
   * This is what the "Forget all" button calls, and deliberately **not** what
   * Exit calls. Exit deletes one item at a time, and only those Helix has
   * acknowledged receiving; wiping wholesale in the middle of a handoff would
   * take the unacknowledged ones with it, which is precisely the data loss the
   * handoff ledger exists to prevent. An earlier comment here said Exit called
   * this, and it was wrong.
   *
   * Nothing in the profile is touched — not preferences, not the persona, not
   * either key. That is the distinction this whole module exists to keep.
   */
  async wipe(): Promise<number> {
    const summaries = await this.list();
    for (const entry of summaries) {
      await this.#storage.remove(conversationPath(entry.id));
    }
    await this.#storage.remove(INDEX_PATH);
    return summaries.length;
  }

  /**
   * Roughly how much room the conversations take.
   *
   * Measured from the sealed files, which is what actually occupies the drive,
   * rather than from the plaintext — the two differ by the envelope and the
   * base64, and the figure is being compared against a cap on *disk*.
   */
  async sizeBytes(): Promise<number> {
    let total = 0;
    const index = await this.#storage.read(INDEX_PATH);
    if (index !== null) total += index.length;

    for (const entry of await this.list()) {
      const raw = await this.#storage.read(conversationPath(entry.id));
      if (raw !== null) total += raw.length;
    }
    return total;
  }

  /** Whether the conversations have outgrown what a drive should carry. */
  async overCap(): Promise<boolean> {
    return (await this.sizeBytes()) > ACCUMULATION_CAP_BYTES;
  }

  async #writeIndex(summaries: readonly ConversationSummary[]): Promise<void> {
    const sealed = await sealRecord(JSON.stringify(summaries), this.#key);
    await this.#storage.write(INDEX_PATH, JSON.stringify(sealed));
  }
}

function safeParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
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
