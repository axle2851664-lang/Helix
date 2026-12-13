import type { MemoryCategory, MemoryRecord } from './types.js';

/**
 * Noticing that a memory is already known.
 *
 * WHY THIS IS A SEPARATE, PURE MODULE. Deciding "is this the same thing?" is a
 * judgement with no right answer, and it is the part most likely to be subtly
 * wrong. Keeping it out of MemoryManager means it can be tested against the
 * sentences people actually say, rather than only through a store.
 *
 * WHAT IT DELIBERATELY DOES NOT DO. It never acts. It reports what a new
 * memory resembles and leaves the decision to the caller, which asks the user.
 * Silently merging two memories that only looked alike loses something the
 * user chose to keep, and silently keeping both leaves Victor with two answers
 * to one question - so the only safe move is to say so and ask.
 *
 * NO MODEL IS INVOLVED. There is no embedding provider in Victor and
 * inventing one would be the fake capability the brief forbids, so this is
 * lexical: normalised equality, containment, and token overlap. That misses a
 * paraphrase ("I like tea" vs "tea is my drink of choice"), which is stated
 * rather than hidden - `kind` says exactly which test matched, so nothing here
 * claims to understand meaning.
 */

/** How a candidate resembles an existing memory. */
export type DuplicateKind =
  /** The same sentence, give or take case, spacing and punctuation. */
  | 'identical'
  /** One contains the other outright - usually a shorter earlier note. */
  | 'contains'
  /** Enough significant words in common to be worth asking about. */
  | 'overlap';

export interface DuplicateMatch {
  record: MemoryRecord;
  kind: DuplicateKind;
  /** 0..1, measured by the test that matched. Never invented. */
  similarity: number;
}

/**
 * Words too common to count as evidence of sameness.
 *
 * Without this, "I want to remember the bins go out on Tuesday" and "I want to
 * remember to call the dentist" overlap on five words and look like the same
 * memory, because the shared words are all scaffolding.
 */
const NOISE = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'is', 'are', 'was', 'were', 'be', 'been',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'as', 'that', 'this',
  'it', 'its', 'i', 'me', 'my', 'mine', 'you', 'your', 'we', 'our', 'he', 'she',
  'they', 'them', 'his', 'her', 'do', 'does', 'did', 'have', 'has', 'had', 'will',
  'would', 'can', 'could', 'should', 'remember', 'note', 'fact', 'about', 'not',
]);

/** Case, punctuation and spacing removed, so only the words remain. */
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function significantWords(text: string): Set<string> {
  return new Set(
    normalise(text)
      .split(' ')
      .filter((word) => word.length > 2 && !NOISE.has(word)),
  );
}

/**
 * How much two sets of words have in common, as a fraction of the smaller.
 *
 * The smaller, not the union: "the supplier is late" against "the supplier is
 * late again and has not called" should read as highly similar, because the
 * first is wholly contained in the second. Measured against the union it would
 * score near a half and be missed.
 */
function overlap(a: Set<string>, b: Set<string>): number {
  const smaller = a.size <= b.size ? a : b;
  const larger = a.size <= b.size ? b : a;
  if (smaller.size === 0) return 0;

  let shared = 0;
  for (const word of smaller) if (larger.has(word)) shared += 1;
  return shared / smaller.size;
}

/** Below this, two memories are just about the same subject. */
export const OVERLAP_THRESHOLD = 0.75;

/** A candidate needs this many significant words before overlap means anything. */
const MIN_WORDS_FOR_OVERLAP = 3;

export interface FindDuplicatesOptions {
  /** Ignore this record - used when checking an edit against everything else. */
  excludeId?: string;
  limit?: number;
  /**
   * Only compare against memories in this category.
   *
   * Omitted means compare against everything, which is what a caller wants
   * when it has already narrowed the list itself.
   */
  category?: MemoryCategory;
}

/**
 * What an incoming memory resembles, strongest first.
 *
 * Pass `category` to compare only within one, which is what saving a memory
 * does: a preference and a project note that share words are not the same
 * memory. Omit it to compare against everything given.
 */
export function findDuplicates(
  content: string,
  existing: readonly MemoryRecord[],
  options: FindDuplicatesOptions = {},
): DuplicateMatch[] {
  const candidate = normalise(content);
  if (candidate === '') return [];

  const candidateWords = significantWords(content);
  const matches: DuplicateMatch[] = [];

  for (const record of existing) {
    if (record.id === options.excludeId) continue;
    // A preference and a project note that share words are not one memory,
    // and treating them as one is how a confirmation prompt starts asking
    // nonsense.
    if (options.category !== undefined && record.category !== options.category) continue;

    const other = normalise(record.content);
    if (other === '') continue;

    if (other === candidate) {
      matches.push({ record, kind: 'identical', similarity: 1 });
      continue;
    }

    if (other.includes(candidate) || candidate.includes(other)) {
      // Measured, not assumed: how much of the longer one the shorter covers.
      const shorter = Math.min(candidate.length, other.length);
      const longer = Math.max(candidate.length, other.length);
      matches.push({ record, kind: 'contains', similarity: shorter / longer });
      continue;
    }

    if (candidateWords.size < MIN_WORDS_FOR_OVERLAP) continue;
    const score = overlap(candidateWords, significantWords(record.content));
    if (score >= OVERLAP_THRESHOLD) {
      matches.push({ record, kind: 'overlap', similarity: score });
    }
  }

  const rank: Record<DuplicateKind, number> = { identical: 0, contains: 1, overlap: 2 };
  matches.sort(
    (left, right) =>
      rank[left.kind] - rank[right.kind] || right.similarity - left.similarity,
  );

  return options.limit === undefined ? matches : matches.slice(0, options.limit);
}
