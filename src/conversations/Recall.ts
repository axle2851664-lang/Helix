import type { Conversation, ConversationStore } from './ConversationStore.js';

/**
 * Remembering what was said in earlier conversations.
 *
 * WHAT WAS MISSING. The model is shown the last handful of messages from the
 * conversation in front of it and nothing else, so Victor genuinely could not
 * remember a thing said last week - not because the messages were gone, they
 * are on disk, but because nothing ever looked at them.
 *
 * WHY A CACHE AND NOT A SEARCH PER TURN. `ConversationStore.search` reads
 * every conversation out of IndexedDB each time it is called. That is fine for
 * a search box a person types in; doing it on every message, before every
 * reply, is a full read of the archive per turn. So the text is indexed once,
 * held in memory, and rebuilt only when a conversation actually changes.
 *
 * WHY LEXICAL, STILL. There is no embedding provider in Victor and inventing
 * one would be the fake capability the brief forbids. This matches significant
 * words, which finds "the supplier is late" from "what was the supplier
 * problem" and misses a paraphrase with no shared words. That limit is real
 * and is the reason recalled passages are shown to the model as quotations
 * with their date rather than as facts: the model can see what it was given
 * and say it found nothing relevant.
 *
 * WHAT IT NEVER DOES. It does not summarise. A summary of a conversation is a
 * new text nobody wrote, it drifts from what was actually said, and a model
 * reading one cannot tell which parts are quotation. Everything recalled here
 * is a verbatim passage with the conversation and the date attached.
 */

/** Words too common to be evidence that two passages are about one thing. */
const NOISE = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'is', 'are', 'was', 'were', 'be', 'been',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'as', 'that', 'this',
  'it', 'its', 'i', 'me', 'my', 'you', 'your', 'we', 'our', 'they', 'them', 'do',
  'does', 'did', 'have', 'has', 'had', 'will', 'would', 'can', 'could', 'should',
  'what', 'when', 'where', 'who', 'why', 'how', 'about', 'not', 'so', 'just',
  'please', 'victor', 'okay', 'yes', 'no', 'think', 'know', 'like', 'want',
  /*
    Verbs that frame a question without being its subject. "Tell me about the
    pasta recipe" is asking about pasta, and counting `tell` as substance
    diluted a two-word question into a three-word one - enough to push a real
    match below the coverage bar.
  */
  'tell', 'told', 'show', 'say', 'said', 'give', 'find', 'get', 'see', 'look',
  'remember', 'recall', 'discuss', 'discussed', 'talk', 'talked', 'mention',
  'mentioned', 'chat', 'chatted', 'again', 'back', 'thing', 'something',
  'anything', 'everything',
]);

export function significantWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !NOISE.has(word));
}

/** One remembered passage, with where and when it was said. */
export interface Recollection {
  conversationId: string;
  conversationTitle: string;
  /** When that conversation was last touched. */
  at: number;
  /** The passage, verbatim. Never a summary. */
  text: string;
  /** How many significant words it shares with the question. */
  overlap: number;
}

interface IndexedMessage {
  conversationId: string;
  conversationTitle: string;
  at: number;
  text: string;
  words: Set<string>;
  /** Which message of its conversation it is, counted from the first. */
  place?: number;
}

/**
 * How much of the question a passage must cover to count.
 *
 * A proportion, not a count. An absolute floor of two shared words was the
 * first attempt and it was wrong in the ordinary case: "what was the problem
 * with the supplier" carries two significant words, `problem` and `supplier`,
 * and the line that answers it - "the supplier keeps delivering late" - shares
 * only one of them. A natural question against a natural answer, rejected.
 *
 * Half the question's substance is the bar instead, which catches that and
 * still rejects a passage that happens to use one of several nouns.
 */
const MIN_COVERAGE = 0.5;

/**
 * A question with one significant word in it is too vague to recall on.
 *
 * "The supplier" covers itself completely and would match every conversation
 * that ever mentioned one. Coverage cannot tell that from a real question, so
 * the size of the question is checked separately.
 */
const MIN_QUESTION_WORDS = 2;

/** Long enough to be worth recalling, short enough not to be the whole turn. */
const MIN_LENGTH = 12;
const MAX_LENGTH = 1_200;

/**
 * Rank passages against a question. Pure, so the ranking can be tested without
 * a store.
 */
export function rank(
  query: string,
  messages: readonly IndexedMessage[],
  limit: number,
  perConversation = 1,
): Recollection[] {
  const asked = new Set(significantWords(query));
  if (asked.size < MIN_QUESTION_WORDS) return [];

  const scored: Recollection[] = [];
  for (const message of messages) {
    let overlap = 0;
    for (const word of asked) if (message.words.has(word)) overlap += 1;
    if (overlap / asked.size < MIN_COVERAGE) continue;

    scored.push({
      conversationId: message.conversationId,
      conversationTitle: message.conversationTitle,
      at: message.at,
      text: message.text.length > MAX_LENGTH
        ? `${message.text.slice(0, MAX_LENGTH)}\u2026`
        : message.text,
      overlap,
    });
  }

  // Most shared words first, then most recent - a closer match from last year
  // beats a vaguer one from yesterday, but between equals, recent wins.
  scored.sort((left, right) => right.overlap - left.overlap || right.at - left.at);

  /**
   * At most one passage per conversation, unless it is the one being had.
   *
   * Three lines from the same chat crowd out three different conversations,
   * and the one the user is trying to remember is usually a different chat
   * rather than more of the same one.
   */
  const seen = new Map<string, number>();
  const picked: Recollection[] = [];
  for (const hit of scored) {
    const already = seen.get(hit.conversationId) ?? 0;
    if (already >= perConversation) continue;
    seen.set(hit.conversationId, already + 1);
    picked.push(hit);
    if (picked.length >= limit) break;
  }
  return picked;
}

export interface RecallOptions {
  conversations: ConversationStore;
  /** How many passages a single recall may return. */
  limit?: number;
}

export class Recall {
  readonly #conversations: ConversationStore;
  readonly #limit: number;

  /** The cache. Null until built, and dropped whenever anything changes. */
  #index: IndexedMessage[] | null = null;
  #building: Promise<IndexedMessage[]> | null = null;

  constructor(options: RecallOptions) {
    this.#conversations = options.conversations;
    this.#limit = options.limit ?? 3;

    // Any change invalidates. Rebuilding lazily rather than here, because a
    // conversation changes on every single message and rebuilding per message
    // would cost more than the search this replaces.
    this.#conversations.subscribe(() => {
      this.#index = null;
    });
  }

  /**
   * Passages from earlier conversations that bear on this question.
   *
   * The current conversation is excluded: the model is already shown its last
   * several turns, and recalling them as "from an earlier conversation" would
   * be both redundant and false.
   */
  async recall(query: string, excludeConversationId?: string, limit = this.#limit): Promise<Recollection[]> {
    if (query.trim() === '') return [];

    const index = await this.#ensure();
    const eligible =
      excludeConversationId === undefined
        ? index
        : index.filter((message) => message.conversationId !== excludeConversationId);

    return rank(query, eligible, limit);
  }

  /**
   * The same, from further back in this conversation than the model is shown.
   * `from` is the first message it is shown, so nothing is given it twice.
   */
  async earlierHere(query: string, conversationId: string, from: number, limit = 4): Promise<Recollection[]> {
    if (from <= 0 || query.trim() === '') return [];
    const index = await this.#ensure();
    return rank(query, index.filter((message) => message.conversationId === conversationId && (message.place ?? 0) < from), limit, limit);
  }

  /** Drop the cache. For a caller that knows something changed underneath. */
  forget(): void {
    this.#index = null;
  }

  async #ensure(): Promise<IndexedMessage[]> {
    if (this.#index !== null) return this.#index;
    // One build at a time: two turns arriving together would otherwise each
    // read the whole archive.
    this.#building ??= this.#build();
    try {
      this.#index = await this.#building;
      return this.#index;
    } finally {
      this.#building = null;
    }
  }

  async #build(): Promise<IndexedMessage[]> {
    const summaries = await this.#conversations.list();
    const built: IndexedMessage[] = [];

    for (const summary of summaries) {
      const conversation: Conversation | undefined = await this.#conversations.get(summary.id);
      if (!conversation) continue;

      for (const [place, message] of conversation.messages.entries()) {
        const text = message.text.trim();
        // A one-word reply recalls nothing useful and crowds out what does.
        if (text.length < MIN_LENGTH) continue;

        built.push({
          conversationId: conversation.id,
          conversationTitle: conversation.title,
          at: conversation.updatedAt,
          text,
          words: new Set(significantWords(text)),
          place,
        });
      }
    }

    return built;
  }
}
