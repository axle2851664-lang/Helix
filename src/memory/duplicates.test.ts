import { describe, expect, it } from 'vitest';
import { findDuplicates, normalise, OVERLAP_THRESHOLD } from './duplicates.js';
import type { MemoryCategory, MemoryRecord } from './types.js';

function memory(content: string, category: MemoryCategory = 'fact', id = content): MemoryRecord {
  return {
    id,
    content,
    category,
    source: 'user-explicit',
    confidence: 1,
    createdAt: 1,
    updatedAt: 1,
  } as MemoryRecord;
}

describe('normalise', () => {
  it('removes everything that is not a word', () => {
    expect(normalise("  The Supplier's LATE!! ")).toBe('the suppliers late');
    expect(normalise('a—b  c')).toBe('a b c');
  });
});

describe('findDuplicates', () => {
  it('finds the same sentence whatever its case and punctuation', () => {
    const existing = [memory('The project is called AXUM')];
    const found = findDuplicates('the project is called axum!', existing);
    expect(found).toHaveLength(1);
    expect(found[0]?.kind).toBe('identical');
    expect(found[0]?.similarity).toBe(1);
  });

  it('finds one memory contained in another', () => {
    const existing = [memory('The supplier is late again and has not called back')];
    const found = findDuplicates('the supplier is late', existing);
    expect(found[0]?.kind).toBe('contains');
    expect(found[0]?.similarity).toBeLessThan(1);
    expect(found[0]?.similarity).toBeGreaterThan(0);
  });

  it('finds a reworded memory by its significant words', () => {
    const existing = [memory('Deploy the website on Friday morning')];
    const found = findDuplicates('Friday morning website deploy', existing);
    expect(found[0]?.kind).toBe('overlap');
    expect(found[0]?.similarity).toBeGreaterThanOrEqual(OVERLAP_THRESHOLD);
  });

  /**
   * The failure this module is most likely to have. Two unrelated notes share
   * their scaffolding - "I want to remember to", "the", "is" - and without the
   * noise list they read as the same memory, which turns a helpful prompt into
   * an obstruction.
   */
  it.each([
    ['I want to remember that the bins go out on Tuesday', 'I want to remember to call the dentist'],
    ['My sister is called Ada', 'My brother is called Tom'],
    ['The deadline is Friday', 'The weather is awful'],
  ])('does not confuse unrelated memories (%s)', (existing, candidate) => {
    expect(findDuplicates(candidate, [memory(existing)])).toEqual([]);
  });

  /**
   * A preference and a project note that share words are not one memory.
   * Treating them as one is how a confirmation prompt starts asking nonsense.
   */
  it('only compares within a category when told to', () => {
    const existing = [
      memory('Victor should always use dark mode', 'preference', 'pref'),
      memory('Victor should always use dark mode', 'project', 'proj'),
    ];

    // Narrowed: the identical sentence in another category is not this memory.
    const narrowed = findDuplicates('Victor should always use dark mode', existing, {
      category: 'preference',
    });
    expect(narrowed).toHaveLength(1);
    expect(narrowed[0]?.record.id).toBe('pref');

    // Unnarrowed, both are candidates - which is what a caller that has
    // already filtered the list itself wants.
    expect(findDuplicates('Victor should always use dark mode', existing)).toHaveLength(2);
  });

  it('ignores the record being edited', () => {
    const existing = [memory('The project is called AXUM', 'fact', 'm1')];
    expect(findDuplicates('The project is called AXUM', existing, { excludeId: 'm1' })).toEqual([]);
  });

  it('ranks an exact match above a partial one', () => {
    const existing = [
      memory('the supplier is late and I am annoyed', 'fact', 'long'),
      memory('The supplier is late', 'fact', 'exact'),
    ];
    const found = findDuplicates('the supplier is late', existing);
    expect(found[0]?.record.id).toBe('exact');
    expect(found[0]?.kind).toBe('identical');
  });

  it('says nothing about an empty or trivial candidate', () => {
    expect(findDuplicates('', [memory('anything')])).toEqual([]);
    expect(findDuplicates('   ', [memory('anything')])).toEqual([]);
    // Two significant words is too little for overlap to mean anything.
    expect(findDuplicates('the cat', [memory('the cat sat on the mat and then left')]))
      .not.toEqual([]);
  });

  it('honours a limit', () => {
    const existing = [
      memory('the supplier is late', 'fact', 'a'),
      memory('the supplier is late', 'fact', 'b'),
    ];
    expect(findDuplicates('the supplier is late', existing, { limit: 1 })).toHaveLength(1);
  });
});
