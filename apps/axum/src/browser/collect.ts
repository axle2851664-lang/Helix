import { acceptReturned, checkBatch } from '@hx/link';
import type { SharedNote } from '@hx/link';
import type { LinkClient } from '@hx/wire';

import { composeNote, titleFor } from './notes.js';
import type { Note, Notes } from './notes.js';

/**
 * Asking Victor for what a person there has released to AXUM.
 *
 * AXUM asks and Victor answers, because a page cannot be connected to. Victor
 * hands over only what somebody pressed a button to lend, and each of those
 * only once.
 *
 * Nothing already here is overwritten. A note that arrives under an id AXUM
 * holds with different words is kept as a second note, because from here
 * there is no telling which of the two somebody wanted.
 */

export interface CollectReport {
  readonly collected: number;
  /** What AXUM says about it. */
  readonly message: string;
}

/**
 * Ids become file names, so anything that is not plainly a name is refused.
 * The far side is authenticated, which says who sent an id and not that it is
 * a sensible one.
 */
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export async function collectFromVictor(options: {
  client: LinkClient;
  notes: Notes;
  now?: number;
}): Promise<CollectReport> {
  const outcome = await options.client.ask('notes.read', { want: 'released' });

  switch (outcome.state) {
    case 'unreachable':
      return none('Nothing answered at that address, so there is nothing to collect.');
    case 'cancelled':
      return none('Stopped.');
    case 'untrusted':
      return none('Something answered, but it could not prove it was Victor. Nothing was kept.');
    case 'refused':
    case 'nothing':
      // One word covers both, by design of the protocol.
      return none(
        'Victor has nothing waiting for AXUM. If something was released there, it may have lapsed after five minutes, or the two may not hold the same key.',
      );
    case 'answered':
      break;
  }

  const arrived = readNotes(outcome.body);
  const now = options.now ?? Date.now();
  const usable = checkBatch(acceptReturned(arrived), now).notes.filter(
    (note) => SAFE_ID.test(note.id) && note.id !== 'index',
  );

  for (const shared of usable) {
    const held = await options.notes.load(shared.id);
    if (held !== null && held.content === shared.content) continue;
    await options.notes.save(
      held === null
        ? asNote(shared, now)
        : composeNote({ content: shared.content, tags: shared.tags ?? [] }, now),
    );
  }

  const dropped = arrived.length - usable.length;
  const got = `${usable.length} note${usable.length === 1 ? '' : 's'} collected from Victor.`;
  return {
    collected: usable.length,
    message: dropped === 0 ? got : `${got} ${dropped} could not be kept.`,
  };
}

const none = (message: string): CollectReport => ({ collected: 0, message });

const asNote = (shared: SharedNote, now: number): Note => ({
  id: shared.id,
  title: titleFor(shared.content, shared.title),
  content: shared.content,
  tags: shared.tags ?? [],
  createdAt: now,
  updatedAt: shared.updatedAt,
});

function readNotes(body: unknown): SharedNote[] {
  const notes = (body as { notes?: unknown } | null)?.notes;
  if (!Array.isArray(notes)) return [];
  return notes.filter((note): note is SharedNote => {
    if (typeof note !== 'object' || note === null) return false;
    const entry = note as Record<string, unknown>;
    return (
      typeof entry['id'] === 'string' &&
      typeof entry['content'] === 'string' &&
      typeof entry['updatedAt'] === 'number' &&
      (entry['title'] === undefined || typeof entry['title'] === 'string') &&
      Array.isArray(entry['tags']) &&
      entry['tags'].every((tag) => typeof tag === 'string')
    );
  });
}
