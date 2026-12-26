import type { Delivery } from '@hx/wire';
import type { KeyValueStore } from '@hx/storage';

import type {
  Conversation,
  ConversationStore,
  MessageRole,
} from '../conversations/ConversationStore.js';
import type { Logger } from '@hx/core';
import type { MemoryManager } from '../memory/MemoryManager.js';

/**
 * What arrives from the portable assistant, and where it lands.
 *
 * The wire proves an envelope is genuine; this decides what it *means*. Two
 * things cross, and they go to two different places because they are two
 * different kinds of thing:
 *
 * - A **note** is something the user wrote down, so it becomes a long-term
 *   memory with `source: 'imported'` — a value that already existed for
 *   exactly this and distinguishes it from everything the user typed here.
 * - A **conversation** is a transcript, which the memory types are explicit
 *   does not belong in long-term memory. It becomes a conversation, in the
 *   store conversations live in.
 *
 * Sending a transcript to `MemoryManager` would also have run it into the
 * 2000-character limit on a single memory, which is the kind of mismatch that
 * tells you the destination was wrong rather than the limit.
 *
 * ## Refusing is safe; pretending is not
 *
 * Every reason this can fail — long-term memory switched off, a note that
 * contains something that looks like a credential, a body that is not the
 * shape it claims — throws, which the wire turns into a refusal, which leaves
 * the portable side holding its copy. Nothing is ever dropped quietly to make
 * a transfer look successful.
 *
 * ## A repeat is not an edit
 *
 * The same id arriving twice is usually a retry. It can also be an *edit*:
 * the first answer was lost, the person changed the note, and it was sent
 * again. The first version of this looked only at the id, so it said "yes, I
 * have that" about words it had never seen — and the far side deletes on
 * yes. The index therefore keeps a digest of what was taken in, and only an
 * identical payload counts as already here.
 *
 * An edit replaces what this side holds only if this side has not changed it
 * since. If both have, neither is overwritten: the arrival is kept beside
 * the original, and a person can see there are two.
 *
 * ## Idempotence, and the order that makes it safe
 *
 * The far side retries by sending a **new** envelope carrying the same
 * payload, so the same item arrives more than once and must be stored once.
 * Neither store can upsert on someone else's id, so this keeps a small index
 * of what has already been taken in.
 *
 * It stores first and indexes second. A crash between the two leaves an item
 * stored but unrecorded, so a retry stores a duplicate — recoverable, and
 * visible. The other order would mark an item as received before it existed,
 * and the far side deletes on exactly that signal.
 */

const NAMESPACE = 'link-received';

/** The scope an envelope carries decides what it is. */
export type ReceivedKind = 'note' | 'conversation';

export interface ReceivedRecord {
  /** The sender's own id, which is stable across retries. */
  readonly sourceId: string;
  readonly kind: ReceivedKind;
  /** What it became on this side. */
  readonly localId: string;
  readonly at: number;
  /** Of the payload as it arrived, to tell a retry from an edit. */
  readonly digest: string;
  /** Of what was written here, to tell whether this side changed it since. */
  readonly localDigest: string;
}

export interface LinkReceiverOptions {
  readonly memory: MemoryManager;
  readonly conversations: ConversationStore;
  readonly store: KeyValueStore;
  readonly logger: Logger;
  readonly now?: () => number;
}

export interface IncomingNote {
  readonly id: string;
  readonly title?: string;
  readonly content: string;
  readonly tags?: readonly string[];
}

interface IncomingConversation {
  readonly id: string;
  readonly title: string;
  readonly turns: ReadonlyArray<{ role: 'user' | 'assistant'; text: string }>;
}

export class LinkReceiver {
  readonly #options: LinkReceiverOptions;
  readonly #logger: Logger;
  /** One at a time, or two copies of one item both look new. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: LinkReceiverOptions) {
    this.#options = options;
    this.#logger = options.logger.child('link');
  }

  /** Everything taken in so far, for a settings screen and for tests. */
  async received(): Promise<ReceivedRecord[]> {
    const entries = await this.#options.store.entries<ReceivedRecord>(NAMESPACE);
    return entries.map(([, record]) => record).sort((a, b) => b.at - a.at);
  }

  /**
   * Take one delivery in.
   *
   * Throws on anything it will not store, because the wire reads a throw as a
   * refusal and a refusal is what keeps the far side's copy alive.
   */
  receive(delivery: Delivery): Promise<void> {
    const next = this.#queue.then(() => this.#receive(delivery));
    this.#queue = next.catch(() => {});
    return next;
  }

  /**
   * Record something this side is about to lend out, so that if it comes back
   * it is recognised as its own rather than stored a second time.
   */
  async expectBack(note: IncomingNote, localId: string, localContent: string): Promise<void> {
    await this.#record(note.id, 'note', localId, await noteDigest(note), await digest(localContent));
  }

  async #receive(delivery: Delivery): Promise<void> {
    if (delivery.kind !== 'data') {
      throw new Error(`a ${delivery.kind} envelope carries nothing to store`);
    }

    if (delivery.scope === 'notes.write') return this.#takeNote(delivery);
    if (delivery.scope === 'memory.write') return this.#takeConversation(delivery);

    // Authorised by scope but not understood here. Refused rather than
    // guessed at: storing something under the wrong interpretation is worse
    // than the far side keeping it.
    throw new Error(`nothing here takes in a ${delivery.scope} envelope`);
  }

  async #takeNote(delivery: Delivery): Promise<void> {
    const note = asNote(delivery.body);
    if (note === null) throw new Error('that was not a note');

    const arrived = await noteDigest(note);
    const before = await this.#before(note.id);
    if (before?.digest === arrived) return;

    const content = contentOf(note);
    const held = before === undefined ? undefined : await this.#options.memory.get(before.localId);
    const untouchedHere =
      held !== undefined && (await digest(held.content)) === before?.localDigest;

    // Both of these throw when the content looks like a credential, and
    // `save` also when long-term memory is off or the note is too long. All
    // of them become a refusal.
    const stored =
      held !== undefined && untouchedHere
        ? await this.#options.memory.update(held.id, { content })
        : await this.#options.memory.save({
            content,
            source: 'imported',
            ...(note.tags === undefined ? {} : { tags: [...note.tags] }),
          });

    await this.#record(note.id, 'note', stored.id, arrived, await digest(stored.content));
    this.#logger.info(
      held !== undefined && !untouchedHere
        ? 'A note came back changed on both sides, so both versions were kept.'
        : 'Took in a note from the portable assistant.',
    );
  }

  async #takeConversation(delivery: Delivery): Promise<void> {
    const incoming = asConversation(delivery.body);
    if (incoming === null) throw new Error('that was not a conversation');

    const messages = incoming.turns.map((turn) => ({
      // The portable assistant's replies are recorded as its own, not as
      // Victor's. See `MessageRole`: putting Victor's name on words it never
      // said is a lie the transcript then tells back to the user as fact.
      role: (turn.role === 'user' ? 'user' : 'axum') as MessageRole,
      text: turn.text,
    }));
    const arrived = await digest(JSON.stringify([incoming.title, messages]));
    const before = await this.#before(incoming.id);
    if (before?.digest === arrived) return;

    const held =
      before === undefined ? undefined : await this.#options.conversations.get(before.localId);
    const untouchedHere =
      held !== undefined && (await transcriptDigest(held)) === before?.localDigest;

    const stored = await this.#options.conversations.importTranscript({
      title: incoming.title,
      messages,
      ...(held !== undefined && untouchedHere ? { existingId: held.id } : {}),
    });

    await this.#record(
      incoming.id,
      'conversation',
      stored.id,
      arrived,
      await transcriptDigest(stored),
    );
    this.#logger.info('Took in a conversation from the portable assistant.');
  }

  #before(sourceId: string): Promise<ReceivedRecord | undefined> {
    return this.#options.store.get<ReceivedRecord>(NAMESPACE, sourceId);
  }

  async #record(
    sourceId: string,
    kind: ReceivedKind,
    localId: string,
    arrived: string,
    localDigest: string,
  ): Promise<void> {
    const at = this.#options.now?.() ?? Date.now();
    await this.#options.store.set<ReceivedRecord>(NAMESPACE, sourceId, {
      sourceId,
      kind,
      localId,
      at,
      digest: arrived,
      localDigest,
    });
  }
}

async function digest(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const noteDigest = (note: IncomingNote): Promise<string> => digest(contentOf(note));

const transcriptDigest = (held: Conversation): Promise<string> =>
  digest(JSON.stringify([held.title, held.messages.map(({ role, text }) => [role, text])]));

/**
 * A note as one piece of text.
 *
 * The title is left off when it is only the note's own opening words, which
 * is where it comes from unless the writer chose one. Otherwise every such
 * note reads its first line twice.
 */
function contentOf(note: IncomingNote): string {
  const title = (note.title ?? '').replace(/…$/, '').trim();
  const content = note.content.trim();
  const flat = content.replace(/\s+/g, ' ');
  return title === '' || flat.startsWith(title) ? content : `${note.title}\n\n${content}`;
}

function asNote(value: unknown): IncomingNote | null {
  if (typeof value !== 'object' || value === null) return null;
  const body = value as Record<string, unknown>;
  if (typeof body['id'] !== 'string' || body['id'] === '') return null;
  if (typeof body['content'] !== 'string' || body['content'].trim() === '') return null;
  if (body['title'] !== undefined && typeof body['title'] !== 'string') return null;

  const tags = body['tags'];
  if (tags !== undefined && (!Array.isArray(tags) || tags.some((tag) => typeof tag !== 'string'))) {
    return null;
  }
  return body as unknown as IncomingNote;
}

function asConversation(value: unknown): IncomingConversation | null {
  if (typeof value !== 'object' || value === null) return null;
  const body = value as Record<string, unknown>;
  if (typeof body['id'] !== 'string' || body['id'] === '') return null;
  if (typeof body['title'] !== 'string') return null;

  const turns = body['turns'];
  if (!Array.isArray(turns) || turns.length === 0) return null;

  const wellFormed = turns.every((turn) => {
    if (typeof turn !== 'object' || turn === null) return false;
    const record = turn as Record<string, unknown>;
    return (
      (record['role'] === 'user' || record['role'] === 'assistant') &&
      typeof record['text'] === 'string'
    );
  });
  return wellFormed ? (body as unknown as IncomingConversation) : null;
}
