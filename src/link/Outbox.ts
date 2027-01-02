import {
  RETURN_TAG,
  TICKET_LIFETIME_MS,
  TicketBook,
  standingGrantFor,
  type ScopeAllowed,
  type ScopeGrant,
  type SharedNote,
} from '@hx/link';

import type { MemoryManager } from '../memory/MemoryManager.js';
import type { LinkReceiver } from './Receiver.js';

/**
 * Memories a person has chosen to lend to the portable assistant.
 *
 * Victor never sends anything of its own accord and never lets itself be
 * browsed. A person presses a button beside one memory, which issues one
 * ticket for that one memory; the portable side asks for whatever is waiting;
 * each ticket is spent as its memory is handed over.
 *
 * `notes.read` stays out of the standing grant. It exists only while something
 * is waiting here, so at any other moment the request is refused before it
 * reaches this file.
 *
 * Nothing here is written to disk. A release is a decision about the next few
 * minutes, and one that survived a restart would be a permission nobody
 * remembers giving.
 *
 * If the answer is lost on the way, the ticket is already spent and the
 * memory has to be released again. That is the safe direction: the memory
 * never left Victor's own store.
 */

export interface Waiting {
  readonly memoryId: string;
  readonly expires: number;
}

export interface LinkOutboxOptions {
  readonly memory: MemoryManager;
  readonly receiver: LinkReceiver;
  readonly now?: () => number;
  /**
   * Whether a category is still switched on, asked afresh every time.
   *
   * A function rather than a value because the answer changes while this
   * object lives: someone turning a category off in settings expects the next
   * request to be refused, not the next restart. Required, so that a caller
   * which has settings cannot forget to consult them.
   */
  readonly allowed: ScopeAllowed;
}

/** The name a memory travels under, so it is recognised if it comes back. */
const wireId = (memoryId: string): string => `victor-${memoryId}`;

export class LinkOutbox {
  readonly #options: LinkOutboxOptions;
  readonly #tickets = new TicketBook();
  readonly #waiting = new Map<string, { ticket: string; expires: number }>();
  readonly #listeners = new Set<() => void>();

  constructor(options: LinkOutboxOptions) {
    this.#options = options;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Let one memory be collected, once, for the next few minutes. */
  release(memoryId: string): Waiting {
    const expires = this.#now() + TICKET_LIFETIME_MS;
    const ticket = crypto.randomUUID();
    this.#tickets.issue({ id: ticket, scope: 'notes.read', item: memoryId, expires });
    this.#waiting.set(memoryId, { ticket, expires });
    this.#notify();
    return { memoryId, expires };
  }

  withdraw(memoryId: string): void {
    this.#waiting.delete(memoryId);
    this.#notify();
  }

  waiting(): Waiting[] {
    const now = this.#now();
    for (const [memoryId, { expires }] of this.#waiting) {
      if (now >= expires) this.#waiting.delete(memoryId);
    }
    this.#tickets.prune(now);
    return [...this.#waiting].map(([memoryId, { expires }]) => ({ memoryId, expires }));
  }

  /** What the other side may do right now. */
  grant(): ScopeGrant {
    const standing = standingGrantFor('victor', this.#options.allowed);
    return this.waiting().length === 0 ? standing : new Set([...standing, 'notes.read']);
  }

  /** Hand over everything waiting, spending each ticket as it goes. */
  async collect(): Promise<SharedNote[]> {
    const notes: SharedNote[] = [];
    for (const { memoryId } of this.waiting()) {
      const record = await this.#options.memory.get(memoryId);
      // Read again after the await: it may have been withdrawn meanwhile.
      const held = this.#waiting.get(memoryId);
      if (held === undefined) continue;
      this.#waiting.delete(memoryId);
      // Forgotten since it was released, so there is nothing to lend.
      if (record === undefined) continue;
      if (!this.#tickets.redeem(held.ticket, 'notes.read', memoryId, this.#now()).granted) continue;

      const note: SharedNote = {
        id: wireId(memoryId),
        content: record.content,
        updatedAt: record.updatedAt,
        tags: [...new Set([...(record.tags ?? []), RETURN_TAG])],
      };
      await this.#options.receiver.expectBack(note, memoryId, record.content);
      notes.push(note);
    }
    this.#notify();
    return notes;
  }

  #now(): number {
    return this.#options.now?.() ?? Date.now();
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}
