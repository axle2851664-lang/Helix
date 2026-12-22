import { RETURN_TAG } from '@hx/link';
import type { SharedNote } from '@hx/link';
import { ACCUMULATION_CAP_BYTES } from '@hx/portable';

import { RecordStore } from './records.js';
import type { Storage } from './storage.js';

/**
 * Notes, in the format the other side already defines.
 *
 * A note here is a `SharedNote` plus the two things only this side needs —
 * when it was made, and a title that is always present rather than optional.
 * It is deliberately not a separate local shape with a converter: the link
 * package says, correctly, that a format described in two places is a format
 * that disagrees with itself as soon as either side changes, and a converter
 * is exactly such a second description.
 *
 * Notes are accumulated data, so they live beside conversations on the
 * clearable side of `PROFILE_KEEPS`, share the same encrypted-record
 * mechanism, and go to Helix at Exit.
 *
 * ## The id has a prefix, and the prefix is not what makes it stable
 *
 * The receiving side rejects ids that *look* generated — a bare UUID or a bare
 * timestamp — because a sender minting a fresh id each sync turns every sync
 * into a pile of duplicates, silently, for as long as it runs. A bare
 * `crypto.randomUUID()` is refused, and the conversation store uses exactly
 * those, which is worth knowing before anything tries to send one as a note.
 *
 * So note ids carry a prefix. That gets them past the check, and it would be
 * dishonest to stop there: **the prefix does not make an id stable**. Minting
 * it once, storing it, and reusing it on every later edit is what does, and
 * that is a property of this store rather than of the string. There is a test
 * for the property, not just for the shape.
 */

export const NOTE_ID_PREFIX = 'axum-note-';

export interface Note extends SharedNote {
  readonly id: string;
  /** Always present locally; optional on the wire. */
  readonly title: string;
  readonly content: string;
  readonly updatedAt: number;
  readonly createdAt: number;
  readonly tags: readonly string[];
}

export interface NoteSummary {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
  /** First line or so, for a list that is readable without opening anything. */
  readonly preview: string;
  /**
   * Whether the note carries Helix's share-with-AXUM tag.
   *
   * That tag is the *receiving* marker: Helix puts it on notes AXUM is allowed
   * to read. So this is true of notes that came from Helix, and it is not a
   * switch for marking one of AXUM's own notes as outbound — which is why the
   * interface offers no checkbox for it. Calling the field `shared` without
   * saying this would have been the sort of half-true label that gets acted on
   * later as if it meant the other thing.
   */
  readonly fromHelix: boolean;
}

export const PREVIEW_LENGTH = 80;
export const NOTE_TITLE_LENGTH = 60;

/** A new id. Minted once per note and never again — see the note above. */
export function newNoteId(): string {
  return `${NOTE_ID_PREFIX}${crypto.randomUUID()}`;
}

/**
 * A title from the note's own first line, when the writer did not give one.
 *
 * Same reasoning as a conversation's title: the writer's words, cut on a word
 * boundary, because a title cut mid-word reads as damage.
 */
export function titleFor(content: string, given?: string): string {
  const explicit = (given ?? '').trim();
  if (explicit !== '') return explicit;

  const firstLine = (content.split('\n')[0] ?? '').replace(/\s+/g, ' ').trim();
  if (firstLine === '') return 'Untitled';
  if (firstLine.length <= NOTE_TITLE_LENGTH) return firstLine;

  const cut = firstLine.slice(0, NOTE_TITLE_LENGTH);
  const lastSpace = cut.lastIndexOf(' ');
  return `${lastSpace > NOTE_TITLE_LENGTH - 15 ? cut.slice(0, lastSpace) : cut}…`;
}

/**
 * The part of a note the title does not already show.
 *
 * The first version previewed the content from the start, which meant every
 * row read its own title twice — and for a one-line note, twice identically.
 * A preview exists to tell you what is inside beyond the heading, so it begins
 * where the title stops.
 *
 * The title may be a truncated form of the first line, so what is removed is
 * the title's stem without its ellipsis rather than the title as displayed.
 */
export function previewOf(content: string, title?: string): string {
  const flat = content.replace(/\s+/g, ' ').trim();

  const stem = (title ?? '').replace(/…$/, '').trim();
  const rest = stem !== '' && flat.startsWith(stem) ? flat.slice(stem.length).trim() : flat;
  if (rest === '') return '';

  return rest.length <= PREVIEW_LENGTH ? rest : `${rest.slice(0, PREVIEW_LENGTH).trimEnd()}…`;
}

/**
 * Compose a note, with `updatedAt` never ahead of the clock.
 *
 * The receiving side refuses a future-dated note, and it is right to: a
 * timestamp from the future cannot be used to tell an edit from a repeat,
 * which is the only thing the field is for. Clamping here rather than letting
 * the receiver refuse matters because the receiver answers in a single word,
 * so a note refused there is a note this side cannot explain.
 */
export function composeNote(
  parts: { id?: string; title?: string; content: string; tags?: readonly string[]; createdAt?: number },
  now = Date.now(),
): Note {
  return {
    id: parts.id ?? newNoteId(),
    title: titleFor(parts.content, parts.title),
    content: parts.content,
    tags: parts.tags ?? [],
    createdAt: parts.createdAt ?? now,
    updatedAt: now,
  };
}

/**
 * The note as it crosses the link.
 *
 * Nearly the identity function, which is the point — `createdAt` is this
 * side's business and is dropped, and everything else is already the wire
 * format.
 */
export function toShared(note: Note): SharedNote {
  return {
    id: note.id,
    title: note.title,
    content: note.content,
    updatedAt: note.updatedAt,
    tags: note.tags,
  };
}

export class Notes {
  readonly #records: RecordStore<Note, NoteSummary>;

  constructor(storage: Storage, key: CryptoKey) {
    this.#records = new RecordStore(storage, key, {
      directory: 'notes',
      summarise: (note) => ({
        id: note.id,
        title: note.title,
        updatedAt: note.updatedAt,
        preview: previewOf(note.content, note.title),
        fromHelix: note.tags.includes(RETURN_TAG),
      }),
      isRecord: isNote,
      isSummary: isNoteSummary,
    });
  }

  list(): Promise<NoteSummary[]> {
    return this.#records.list();
  }

  load(id: string): Promise<Note | null> {
    return this.#records.load(id);
  }

  save(note: Note): Promise<void> {
    return this.#records.save(note);
  }

  forget(id: string): Promise<void> {
    return this.#records.forget(id);
  }

  wipe(): Promise<number> {
    return this.#records.wipe();
  }

  sizeBytes(): Promise<number> {
    return this.#records.sizeBytes();
  }

  async overCap(): Promise<boolean> {
    return (await this.sizeBytes()) > ACCUMULATION_CAP_BYTES;
  }

  /** Every note, in the wire format, ready for `checkBatch`. */
  async forSending(): Promise<readonly SharedNote[]> {
    const out: SharedNote[] = [];
    for (const summary of await this.list()) {
      const note = await this.load(summary.id);
      if (note !== null) out.push(toShared(note));
    }
    return out;
  }
}

function isNoteSummary(value: unknown): value is NoteSummary {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry['id'] === 'string' &&
    typeof entry['title'] === 'string' &&
    typeof entry['updatedAt'] === 'number' &&
    typeof entry['preview'] === 'string' &&
    typeof entry['fromHelix'] === 'boolean'
  );
}

function isNote(value: unknown): value is Note {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  if (typeof entry['id'] !== 'string' || typeof entry['title'] !== 'string') return false;
  if (typeof entry['content'] !== 'string') return false;
  if (typeof entry['updatedAt'] !== 'number' || typeof entry['createdAt'] !== 'number') return false;
  const tags = entry['tags'];
  return Array.isArray(tags) && tags.every((tag) => typeof tag === 'string');
}
