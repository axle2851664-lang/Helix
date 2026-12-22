import { describe, expect, it } from 'vitest';

import { acceptReturned, checkBatch, RETURN_TAG } from './notes.js';
import type { SharedNote } from './notes.js';

const NOW = 1_766_371_200_000;

function note(over: Partial<SharedNote> = {}): SharedNote {
  return {
    id: 'note-ferry-times',
    title: 'Ferry times',
    content: 'Leaves 06:40 from the north quay.',
    updatedAt: NOW - 1000,
    ...over,
  };
}

describe('the batch a sender is allowed to send', () => {
  it('passes a well-formed note through unchanged', () => {
    const check = checkBatch([note()], NOW);
    expect(check.ok).toBe(true);
    expect(check.notes).toEqual([note()]);
  });

  it('refuses a note with no id and one with no content', () => {
    const check = checkBatch([note({ id: '  ' }), note({ content: '\n' })], NOW);
    expect(check.ok).toBe(false);
    expect(check.rejected.map((entry) => entry.reason)).toEqual(['empty-id', 'empty-content']);
    expect(check.notes).toEqual([]);
  });

  /**
   * The requirement the receiving side cannot check and this side must.
   *
   * An id that is minted fresh each time turns every sync into duplicates, and
   * the failure is invisible from here: each sync reports success. A bare
   * timestamp and a bare UUID are the two shapes that are definitely not
   * stable, so they are refused on first sight.
   */
  it('refuses an id that cannot possibly be stable', () => {
    const timestamp = checkBatch([note({ id: String(NOW) })], NOW);
    expect(timestamp.rejected[0]?.reason).toBe('unstable-id');

    const uuid = checkBatch([note({ id: '6f9619ff-8b86-d011-b42d-00c04fc964ff' })], NOW);
    expect(uuid.rejected[0]?.reason).toBe('unstable-id');
  });

  /**
   * But the same id is fine once it has been sent before: at that point it has
   * survived a sync, which is stability in the only sense that matters. The
   * check is about minting, not about appearance.
   */
  it('accepts a generated-looking id that has already been sent', () => {
    const id = '6f9619ff-8b86-d011-b42d-00c04fc964ff';
    const check = checkBatch([note({ id })], NOW, new Set([id]));
    expect(check.ok).toBe(true);
  });

  /**
   * The receiver trusts `updatedAt` for ordering and for nothing else, so a
   * future timestamp is the one way a sender could make a stale edit win
   * permanently — every later edit would look older.
   */
  it('refuses a timestamp from the future, with tolerance for clock drift', () => {
    expect(checkBatch([note({ updatedAt: NOW + 3_600_000 })], NOW).rejected[0]?.reason).toBe(
      'future-dated',
    );
    // Half a minute ahead is drift between two machines, not a claim.
    expect(checkBatch([note({ updatedAt: NOW + 30_000 })], NOW).ok).toBe(true);
  });

  it('reports every rejection rather than stopping at the first', () => {
    const check = checkBatch([note({ id: '' }), note({ content: '' }), note()], NOW);
    expect(check.rejected).toHaveLength(2);
    expect(check.notes).toHaveLength(1);
  });

  it('treats an empty batch as fine rather than as a failure', () => {
    const check = checkBatch([], NOW);
    expect(check.ok).toBe(true);
    expect(check.notes).toEqual([]);
  });
});

describe('what is allowed back the other way', () => {
  it('keeps only notes carrying the tag a person put there', () => {
    const returned = acceptReturned([
      note({ id: 'a', tags: [RETURN_TAG] }),
      note({ id: 'b', tags: ['travel'] }),
      note({ id: 'c' }),
    ]);
    expect(returned.map((entry) => entry.id)).toEqual(['a']);
  });

  /**
   * The receiving side filters its own outbound, and that is the real
   * enforcement — the side holding the data decides what leaves. This second
   * check is arithmetic rather than distrust: two independent filters fail
   * together much less often than either fails alone, at one comparison a note.
   */
  it('refuses an untagged note even though the other side should not have sent it', () => {
    expect(acceptReturned([note({ tags: [] })])).toEqual([]);
    expect(acceptReturned([note()])).toEqual([]);
  });

  /**
   * Built from the constant rather than written out, so these cannot drift
   * apart from the tag they are near-misses of — and so that changing the tag
   * keeps the test meaningful instead of silently making it pass.
   */
  it('is not fooled by a tag that merely contains the right word', () => {
    expect(acceptReturned([note({ tags: [`${RETURN_TAG}-later`] })])).toEqual([]);
    expect(acceptReturned([note({ tags: [`not-${RETURN_TAG}`] })])).toEqual([]);
    expect(acceptReturned([note({ tags: [RETURN_TAG.toUpperCase()] })])).toEqual([]);
  });
});
