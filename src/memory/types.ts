/**
 * Memory record shapes (spec 6, 10).
 *
 * Victor keeps four separate memory systems. They are distinct types and
 * distinct storage namespaces, not one bucket with a flag, because the rules
 * differ:
 *
 * - **Short-term conversation memory** lives in ConversationStore. It is
 *   session context and is never promoted here automatically.
 * - **Long-term memory** is what this module stores, and only when the user
 *   explicitly asks.
 * - **Project memory** is long-term memory scoped to one project, so deleting
 *   the project takes its memories with it.
 * - **Preferences** are settings, not memories, and live in SettingsManager.
 */

export const MEMORY_CATEGORIES = [
  'fact',
  'preference',
  'person',
  'project',
  'instruction',
  'other',
] as const;

export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

/**
 * How a memory came to exist.
 *
 * `observed` is the one Victor writes himself, from noticing something
 * rather than being told it. It is a separate source rather than a flag on
 * an existing one because the difference matters at every point afterwards:
 * what it is worth, whether it can be trusted without checking, and whether
 * you ever agreed to it. A thing Victor worked out about you and a thing you
 * told him must never become indistinguishable - an assistant that quietly
 * blends the two is one whose claims about you cannot be audited.
 */
export type MemorySource = 'user-explicit' | 'imported' | 'observed';

/**
 * A memory, plus what it turned out to resemble.
 *
 * Returned by `save` rather than stored: which memories look alike is a fact
 * about the moment of saving, and persisting it would leave a stale claim
 * behind the first time either one was edited.
 */
export interface SavedMemory extends MemoryRecord {
  duplicates?: readonly DuplicateMatchLike[];
}

/**
 * The shape `duplicates.ts` returns, named here to avoid types.ts importing
 * from a module that imports types.ts.
 */
export interface DuplicateMatchLike {
  record: MemoryRecord;
  kind: string;
  similarity: number;
}

export interface MemoryRecord {
  id: string;
  content: string;
  category: MemoryCategory;
  source: MemorySource;
  /**
   * 0..1. Exactly 1 for anything the user stated, which is certain by
   * definition; below 1 for an observed memory, which is a guess with a
   * basis and should be weighed as one.
   */
  confidence: number;
  createdAt: number;
  updatedAt: number;
  /** Updated when a search returns this record, for "least recently used". */
  lastAccessedAt: number;
  /**
   * What this was inferred from, in a few plain words. Required for an
   * `observed` memory and meaningless for any other.
   *
   * Stored because an inference you cannot see the basis of is one you
   * cannot correct. "You opened the coding workspace at 9am on eleven
   * weekdays" can be argued with; "you start work at 9" cannot.
   */
  observedFrom?: string;
  /** Set when the memory belongs to a project (spec 10: project memory). */
  projectId?: string;
  /** Free-form user tags, lowercased. */
  tags?: string[];
}

export interface MemoryMatch {
  memory: MemoryRecord;
  /** 0..1, higher is better. */
  score: number;
  reason: 'exact' | 'phrase' | 'token' | 'tag';
}

export interface MemorySaveRequest {
  content: string;
  category?: MemoryCategory;
  projectId?: string;
  tags?: string[];
  source?: MemorySource;
  /** Required with source `observed`: what the inference rests on. */
  observedFrom?: string;
  /**
   * 0..1, for an observed memory. Ignored for anything the user stated,
   * which is certain by definition.
   */
  confidence?: number;
  /**
   * Save even though it resembles something already stored.
   *
   * For the caller that has already asked and been told to keep both. Without
   * it the answer "yes, save it anyway" would have nowhere to go.
   */
  allowDuplicate?: boolean;
}
