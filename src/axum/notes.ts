import type { Logger } from '../core/Logger.js';
import type { NotepadManager } from '../notepad/NotepadManager.js';
import type { Note } from '../notepad/types.js';
import type { KeyValueStore } from '../storage/KeyValueStore.js';

/**
 * Notes arriving from AXUM, and the very few going the other way.
 *
 * THE ASYMMETRY IS THE DESIGN, not a stage of it. AXUM shares its notes
 * with Victor every time it is used; Victor shares nothing back except the
 * specific things he is told to. That direction is deliberate and it is the
 * safe one: Victor's machine holds mail, a calendar, long-term memory and
 * keys, while AXUM lives on a stick that gets plugged into borrowed
 * computers. A sync that ran both ways by default would quietly make the
 * stick a copy of the most sensitive of those.
 *
 * So the outbound side is not a filter over everything. `shareable` can only
 * ever return notes carrying a tag the user put there by hand, and there is
 * no parameter that widens it and no second function that skips it. Writing
 * it as a capability the module does not have, rather than a rule it
 * remembers to apply, is the same reasoning `portable.rs` uses for never
 * touching the token file.
 *
 * ON ARRIVING REPEATEDLY. AXUM sends on every use, so the same note arrives
 * again and again. Each one is matched by AXUM's own id: new ones are
 * written, edited ones are updated, unchanged ones are skipped, and one the
 * user deleted here stays deleted rather than reappearing on the next
 * sync - a deletion that does not survive the next plug-in is not a
 * deletion.
 */

/** Bookkeeping for what has already arrived. Not the notepad's namespace. */
const NAMESPACE = 'axum-notes';

/**
 * The tag that sends a note the other way.
 *
 * A tag rather than a hidden flag, because the user has to be able to see
 * which of their notes AXUM can read, in the same list as the notes
 * themselves, without opening a settings screen to find out.
 */
export const SHARE_TAG = 'share-with-axum';

/** What AXUM sends. The envelope around it is the link protocol's business. */
export interface AxumNote {
  /** AXUM's own identifier, stable across syncs. */
  id: string;
  title?: string;
  content: string;
  /** Epoch milliseconds, from AXUM. Used only to tell an edit from a repeat. */
  updatedAt: number;
  tags?: string[];
}

interface Seen {
  noteId: string;
  updatedAt: number;
}

export interface IntakeResult {
  added: number;
  updated: number;
  skipped: number;
  /** Notes refused outright, with the reason. Credentials, mostly. */
  refused: Array<{ id: string; reason: string }>;
}

export interface IntakeOptions {
  notepad: NotepadManager;
  store: KeyValueStore;
  logger: Logger;
  notes: readonly AxumNote[];
}

/**
 * Take in what AXUM sent.
 *
 * Nothing here trusts the sender's word about what is safe: every note goes
 * through the notepad's ordinary `save`, which refuses credentials before
 * any write. That matters more for this path than for anything the user
 * types, because a stick that has been in a borrowed machine is exactly
 * where a stray key ends up.
 */
export async function receiveFromAxum(options: IntakeOptions): Promise<IntakeResult> {
  const { notepad, store, logger, notes } = options;
  const result: IntakeResult = { added: 0, updated: 0, skipped: 0, refused: [] };

  for (const incoming of notes) {
    if (incoming.id.trim() === '' || incoming.content.trim() === '') {
      result.refused.push({ id: incoming.id, reason: 'Empty.' });
      continue;
    }

    const seen = await store.get<Seen>(NAMESPACE, incoming.id);

    try {
      if (seen === undefined) {
        const note = await notepad.save({
          content: incoming.content,
          ...(incoming.title !== undefined ? { title: incoming.title } : {}),
          ...(incoming.tags !== undefined ? { tags: incoming.tags } : {}),
          source: 'axum',
        });
        await store.set<Seen>(NAMESPACE, incoming.id, {
          noteId: note.id,
          updatedAt: incoming.updatedAt,
        });
        result.added += 1;
        continue;
      }

      /*
        Gone from the notepad means the user deleted it.

        Writing it again would be the sync overruling them, and they would
        have to delete the same note once per plug-in forever.

        The record of having seen it is enough to know this; an extra
        "dismissed" flag was here first and was removed, because it could be
        taken out without a single test noticing - which is the definition
        of a guard that is not guarding anything.
      */
      if ((await notepad.get(seen.noteId)) === undefined) {
        result.skipped += 1;
        continue;
      }

      if (incoming.updatedAt <= seen.updatedAt) {
        result.skipped += 1;
        continue;
      }

      await notepad.update(seen.noteId, {
        content: incoming.content,
        ...(incoming.title !== undefined ? { title: incoming.title } : {}),
        ...(incoming.tags !== undefined ? { tags: incoming.tags } : {}),
      });
      await store.set<Seen>(NAMESPACE, incoming.id, {
        ...seen,
        updatedAt: incoming.updatedAt,
      });
      result.updated += 1;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      // The content is never logged; a refusal is usually a credential.
      logger.warn('Refused a note from AXUM.', { axumNoteId: incoming.id });
      result.refused.push({ id: incoming.id, reason });
    }
  }

  logger.info('Took in notes from AXUM.', {
    added: result.added,
    updated: result.updated,
    skipped: result.skipped,
    refused: result.refused.length,
  });
  return result;
}

/**
 * The notes Victor is willing to hand back, which is only the tagged ones.
 *
 * There is deliberately no option to return more. The one-way rule is not
 * enforced by a caller remembering to pass the right argument; it is
 * enforced by there being no argument to pass.
 */
export async function shareable(notepad: NotepadManager): Promise<Note[]> {
  const all = await notepad.list();
  return all.filter(
    (note) => note.source !== 'axum' && note.tags.includes(SHARE_TAG),
  );
}
