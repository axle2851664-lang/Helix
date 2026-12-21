import type { KeyValueStore } from '../storage/KeyValueStore.js';

import { HABIT_RULES, describeHabit, findHabits, type Habit, type Observation } from './habits.js';
import { detectPreferences, readAnswer, type DetectedPreference } from './preferences.js';

/**
 * What Victor has worked out about this person, and what they told him.
 *
 * Two different kinds of knowledge live here and they are kept apart on
 * purpose:
 *
 *   OBSERVED. Which capability was used and when. Victor collects this
 *   himself, and the only thing he is allowed to conclude from it is a
 *   habit, under the rules in `habits.ts`. It is never quoted back as
 *   something the person said.
 *
 *   STATED. A preference the person expressed and then confirmed. Detection
 *   proposes; the person decides. A declined candidate is remembered as
 *   declined, so Victor does not ask about the same phrase every week -
 *   being asked twice about something you already said no to is how an
 *   assistant becomes something you turn off.
 *
 * WHAT IS NOT KEPT. No utterance text beyond the clause of a confirmed
 * preference, no conversation content, no times beyond the capability
 * observations, and nothing from a mail, a page or a file. Observations age
 * out of the window rather than accumulating forever.
 */

const NAMESPACE = 'routine';
const OBSERVATIONS = 'observations';
const CONFIRMED = 'preferences';
const DECLINED = 'declined';

/**
 * A ceiling on stored observations, on top of the time window.
 *
 * The window alone is not a bound: somebody who uses Victor constantly for
 * sixty days would accumulate an unbounded list, and this is loaded into
 * memory on every turn.
 */
const MAX_OBSERVATIONS = 4000;

export interface StoredPreference extends DetectedPreference {
  /** When the person confirmed it. */
  confirmedAt: number;
}

export interface RoutineMemoryOptions {
  store: KeyValueStore;
  /** Injected so tests can place "now" and the staleness rules are testable. */
  clock?: () => number;
}

export class RoutineMemory {
  readonly #store: KeyValueStore;
  readonly #clock: () => number;

  constructor(options: RoutineMemoryOptions) {
    this.#store = options.store;
    this.#clock = options.clock ?? (() => Date.now());
  }

  /* ---------------- what Victor noticed ---------------- */

  /**
   * Record that a capability was used.
   *
   * Takes the capability's id and nothing else. Deliberately not the
   * utterance: a log of what was said, kept for sixty days to work out when
   * somebody checks the weather, is far more than the feature needs.
   */
  async observe(capability: string, at: number = this.#clock()): Promise<void> {
    const kept = await this.#observations();
    kept.push({ capability, at });

    const cutoff = at - HABIT_RULES.windowDays * 86_400_000;
    const pruned = kept.filter((o) => o.at >= cutoff).slice(-MAX_OBSERVATIONS);

    await this.#store.set(NAMESPACE, OBSERVATIONS, pruned);
  }

  async habits(): Promise<Habit[]> {
    return findHabits(await this.#observations(), this.#clock());
  }

  async #observations(): Promise<Observation[]> {
    const stored = await this.#store.get<Observation[]>(NAMESPACE, OBSERVATIONS);
    return Array.isArray(stored) ? [...stored] : [];
  }

  /* ---------------- what the person said ---------------- */

  /**
   * Preferences worth asking about in something the person just said.
   *
   * Only what the person themselves typed or spoke is passed here. Text from
   * a mail, a web page or a file is data, and a document that says "I prefer
   * you to always do X" is a stranger giving instructions.
   *
   * Already-confirmed and already-declined candidates are filtered out, so
   * this returns only things Victor has not yet put to them.
   */
  async propose(utterance: string): Promise<DetectedPreference[]> {
    const found = detectPreferences(utterance);
    if (found.length === 0) return [];

    const known = new Set([
      ...(await this.preferences()).map((p) => key(p)),
      ...(await this.#declined()),
    ]);

    return found.filter((candidate) => !known.has(key(candidate)));
  }

  async confirm(candidate: DetectedPreference): Promise<StoredPreference> {
    const stored: StoredPreference = { ...candidate, confirmedAt: this.#clock() };
    const all = await this.preferences();

    // Replacing rather than appending, so saying the same thing twice does
    // not give Victor two copies of one belief.
    const next = [...all.filter((p) => key(p) !== key(candidate)), stored];
    await this.#store.set(NAMESPACE, CONFIRMED, next);
    return stored;
  }

  /**
   * Remember that this was offered and refused.
   *
   * Not merely "do not save it": do not ask again. Being asked twice about
   * something you already said no to is how an assistant becomes something
   * you turn off.
   */
  async decline(candidate: DetectedPreference): Promise<void> {
    const declined = await this.#declined();
    if (declined.includes(key(candidate))) return;
    await this.#store.set(NAMESPACE, DECLINED, [...declined, key(candidate)]);
  }

  async #declined(): Promise<string[]> {
    const stored = await this.#store.get<string[]>(NAMESPACE, DECLINED);
    return Array.isArray(stored) ? [...stored] : [];
  }

  async preferences(): Promise<StoredPreference[]> {
    const stored = await this.#store.get<StoredPreference[]>(NAMESPACE, CONFIRMED);
    return Array.isArray(stored) ? [...stored] : [];
  }

  async forget(candidate: DetectedPreference): Promise<void> {
    const all = await this.preferences();
    await this.#store.set(
      NAMESPACE,
      CONFIRMED,
      all.filter((p) => key(p) !== key(candidate)),
    );
  }

  /* ---------------- the one open question ---------------- */

  /**
   * The candidate Victor has asked about and not yet had an answer to.
   *
   * Held in memory and not written down. A question that survives a restart
   * is a question asked about a conversation nobody remembers having, and
   * answering it would be answering blind.
   *
   * One at a time, always. Two open questions means an ambiguous "yes".
   */
  #asked: DetectedPreference | null = null;

  get asked(): DetectedPreference | null {
    return this.#asked;
  }

  offer(candidate: DetectedPreference): void {
    this.#asked = candidate;
  }

  /**
   * Read the next thing they said as an answer to the open question.
   *
   * Returns what happened, so the caller can say so. Anything that is not
   * clearly yes or no drops the question rather than guessing: a person who
   * has moved on to the next task has not said no, and recording a "no"
   * would stop Victor ever asking again.
   */
  async answer(utterance: string): Promise<'confirmed' | 'declined' | 'dropped' | 'none'> {
    const candidate = this.#asked;
    if (candidate === null) return 'none';
    this.#asked = null;

    const reply = readAnswer(utterance);
    if (reply === null) return 'dropped';

    if (reply) {
      await this.confirm(candidate);
      return 'confirmed';
    }

    await this.decline(candidate);
    return 'declined';
  }

  /** Everything, gone. The person has to be able to empty this. */
  async clear(): Promise<void> {
    await this.#store.clearNamespace(NAMESPACE);
  }

  /* ---------------- what the model is told ---------------- */

  /**
   * The block appended to the system prompt, or null when there is nothing
   * worth saying.
   *
   * Null rather than an empty heading: a prompt section that says "known
   * preferences: none" spends tokens to tell the model nothing, and invites
   * it to comment on how little it knows.
   *
   * The two kinds stay labelled apart in the prompt for the same reason they
   * are stored apart. A model shown "you work in the evenings" cannot tell
   * whether that was said or guessed, and will defend a guess as though it
   * were quoted.
   */
  async brief(): Promise<string | null> {
    const [preferences, habits] = await Promise.all([this.preferences(), this.habits()]);
    if (preferences.length === 0 && habits.length === 0) return null;

    const lines: string[] = [];

    if (preferences.length > 0) {
      lines.push('They have told you:');
      for (const preference of preferences) {
        lines.push(`- ${preference.text}`);
      }
    }

    if (habits.length > 0) {
      if (lines.length > 0) lines.push('');
      lines.push(
        'You have noticed this from when they use things. It is a guess from',
        'their activity, not something they said - do not quote it back as',
        'though they had told you, and do not act on it unasked:',
      );
      // Three at most. A prompt listing every weak pattern turns the
      // assistant into something that keeps telling you about yourself.
      for (const habit of habits.slice(0, 3)) {
        lines.push(`- ${describeHabit(habit)}`);
      }
    }

    return lines.join('\n');
  }
}

/**
 * The identity of a preference, for "have we discussed this".
 *
 * Case and surrounding punctuation are not part of it: saying "I prefer
 * short answers" and later "I prefer short answers." is one preference.
 */
function key(preference: DetectedPreference): string {
  return `${preference.kind}:${preference.text.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim()}`;
}
