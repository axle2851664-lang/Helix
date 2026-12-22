/**
 * The notes that cross the link, as the receiving side defines them.
 *
 * This is the sending half of a format whose other half already exists and is
 * the authority on it. Everything here was written against that implementation
 * rather than agreed in conversation, because a format described in two places
 * is a format that disagrees with itself as soon as either side changes.
 *
 * The receiving side's one hard requirement is restated here because it is the
 * requirement that this half has to meet and the other half cannot check: **an
 * id must be stable across syncs**. It is the only thing distinguishing a
 * repeat from a new note, and a sender that minted a fresh id each time would
 * turn every sync into a pile of duplicates, silently, for as long as it ran.
 */

/** What crosses the link. The envelope around it is the protocol's business. */
export interface SharedNote {
  /** The sender's own identifier, stable across syncs. */
  readonly id: string;
  readonly title?: string;
  readonly content: string;
  /** Epoch milliseconds. Used only to tell an edit from a repeat. */
  readonly updatedAt: number;
  readonly tags?: readonly string[];
}

export type NoteRejection = 'empty-id' | 'empty-content' | 'unstable-id' | 'future-dated';

export interface NoteCheck {
  readonly ok: boolean;
  readonly rejected: ReadonlyArray<{ id: string; reason: NoteRejection }>;
  readonly notes: readonly SharedNote[];
}

/**
 * Ids that cannot be stable, recognised before anything is sent.
 *
 * A sender cannot prove its ids are stable — that is a property of how they
 * were made, not of how they look. What it *can* do is refuse the shapes that
 * are definitely not: a bare timestamp, or something that reads as freshly
 * random with nothing anchoring it. Catching the obvious cases here is worth
 * more than it looks, because the failure is invisible from the sending side:
 * every sync reports success and the receiver quietly fills with duplicates.
 */
const LOOKS_GENERATED = /^(?:\d{10,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/**
 * Check a batch before it is sent.
 *
 * Refusing locally rather than letting the receiver refuse matters for one
 * specific reason: the receiver answers with a single word, by design, so a
 * note refused there is a note the sender cannot explain. Anything knowable
 * before sending should be known before sending.
 */
export function checkBatch(
  notes: readonly SharedNote[],
  now: number,
  knownIds: ReadonlySet<string> = new Set(),
): NoteCheck {
  const rejected: Array<{ id: string; reason: NoteRejection }> = [];
  const accepted: SharedNote[] = [];

  for (const note of notes) {
    if (note.id.trim() === '') {
      rejected.push({ id: note.id, reason: 'empty-id' });
      continue;
    }
    if (note.content.trim() === '') {
      rejected.push({ id: note.id, reason: 'empty-content' });
      continue;
    }
    // A generated-looking id is allowed once it has been sent before, because
    // then it has demonstrably survived a sync and is stable in the only sense
    // that matters. It is refused the first time it is seen.
    if (LOOKS_GENERATED.test(note.id) && !knownIds.has(note.id)) {
      rejected.push({ id: note.id, reason: 'unstable-id' });
      continue;
    }
    // A timestamp from the future would make an edit look newer than a later
    // edit, and the receiver trusts the ordering even though it trusts nothing
    // else about the figure. One minute of tolerance for clock drift.
    if (note.updatedAt > now + 60_000) {
      rejected.push({ id: note.id, reason: 'future-dated' });
      continue;
    }
    accepted.push(note);
  }

  return { ok: rejected.length === 0, rejected, notes: accepted };
}

/**
 * The tag that marks a note as allowed to come back the other way.
 *
 * The value is the receiving side's, not this side's, and it is a tag rather
 * than a hidden setting so that what the portable side may read is visible in
 * the same list as the notes themselves. Duplicated here because the sender
 * has to recognise it; the receiver remains the one that enforces it.
 */
export const RETURN_TAG = 'share-with-axum';

/**
 * Notes that came back, filtered again on arrival.
 *
 * The receiving side filters its own outbound, and that is the real
 * enforcement — the side holding the data is the side that decides what
 * leaves. This checks it a second time anyway, which is not distrust so much
 * as arithmetic: two independent filters fail together far less often than
 * either fails alone, and the cost is one comparison per note.
 */
export function acceptReturned(notes: readonly SharedNote[]): readonly SharedNote[] {
  return notes.filter((note) => note.tags?.includes(RETURN_TAG) ?? false);
}
