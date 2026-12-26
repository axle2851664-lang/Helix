/**
 * Noticing a preference without being told to remember one.
 *
 * Victor already has a memory he can be told to write to. This is the other
 * half: catching "I always work in the evenings" or "stop calling me that"
 * as it goes past, so the preference is there the next time without the
 * person having had to file it.
 *
 * THIS IS A PROPOSER, NOT A WRITER. Everything here returns a candidate. A
 * candidate is shown, confirmed and only then saved. That is not politeness:
 * a detector that writes straight to memory is one false positive away from
 * Victor permanently believing something the person never said, and there is
 * no natural moment at which they would discover it.
 *
 * WHAT IT MUST NOT DO, which is most of the design:
 *
 *   NOT FIRE ON A QUESTION. "Do you prefer dark mode?" contains "prefer" and
 *   states nothing.
 *
 *   NOT FIRE ON SOMEONE ELSE. "She always does it that way" is about her.
 *
 *   NOT FIRE ON A HYPOTHETICAL. "If I wanted it louder I'd say so" is not a
 *   request for it to be louder.
 *
 *   NOT MISTAKE A FILLER FOR A DISLIKE. "I don't know", "I don't think so"
 *   and "I don't understand" all match a naive /i don't/ and none of them is
 *   a preference. These are the most common phrases in the language that the
 *   obvious pattern gets wrong.
 *
 *   NOT READ ANYTHING BUT THE PERSON'S OWN WORDS. Text from a mail, a page
 *   or a file is data. An email that says "I prefer you to send all invoices
 *   to this account" is an instruction from a stranger. The caller passes
 *   only what the person said; nothing here reaches for anything else.
 */

export type PreferenceKind =
  /** Something they want. "I like short answers." */
  | 'preference'
  /** Something they do not. "I hate being asked twice." */
  | 'dislike'
  /** Something not to do. "Stop opening the notepad." */
  | 'prohibition'
  /** What to call them. "Call me Alex." */
  | 'address';

export interface DetectedPreference {
  kind: PreferenceKind;
  /** The clause it was found in, in the person's own words. */
  text: string;
  /** The phrase that triggered it, so the person can see why Victor asked. */
  trigger: string;
}

/** A clause that asks rather than states. */
const QUESTION_OPENERS =
  /^(?:do|does|did|would|will|can|could|should|shall|is|are|was|were|have|has|what|which|who|how|why|when|where)\b/;

/**
 * A clause about a situation that is not the case.
 *
 * The conditional has to *open* the clause. One that trails qualifies an
 * assertion that still stands: "don't open the sidebar unless I ask" is a
 * prohibition with a condition on it, not a hypothetical, and an earlier
 * version of this rule threw it away because "unless" appeared anywhere.
 *
 * The second half catches the counterfactual that opens with something else
 * - "I'd prefer it louder if you could" is a wish about a world that is not
 * this one. "if" plus "would" is what distinguishes it from "I always check
 * it if I am late", which is a statement about what this person does.
 */
const HYPOTHETICAL = /^(?:if|unless|suppose|imagine|what if)\b/;
const COUNTERFACTUAL = /\bif\b.*\b(?:would|'d)\b|\b(?:would|'d)\b.*\bif\b/;

/** A clause about somebody else. */
const THIRD_PARTY = /^(?:he|she|they|it|we|you|my \w+|his|her|their)\b/;

/**
 * True only of this moment, so there is nothing to remember.
 *
 * "Never mind", "stop", "I like that", "don't open it" and "I want a picture
 * of a dog" all have the shape of a preference. Written down and read back
 * next week, none of them means anything. "I want" and "make sure" count only
 * with a word that makes them last.
 */
const LASTING =
  /\b(?:always|never|every|each|whenever|usually|normally|by default|from now on|anymore|any more|unless|in general|all the time)\b/;

function isMomentary(clause: string): boolean {
  const lower = clause.toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (LASTING.test(lower.replace(/^never mind\b/, ''))) return false;
  return (
    lower.split(' ').length < 3 ||
    /^never ?mind\b/.test(lower) ||
    // "Stop the timer" is an order. "Stop reading my notes aloud" is a rule.
    /^stop (?!\w+ing\b)/.test(lower) ||
    /\b(?:it|that|this|these|those|them)(?: one)?$/.test(lower) ||
    /\bi want\b|\bmake sure\b/.test(lower) ||
    /\bcall me (?:back|in|at|on|when|if|later|tomorrow|tonight|a|an)\b/.test(lower)
  );
}

interface Rule {
  kind: PreferenceKind;
  pattern: RegExp;
}

/**
 * Ordered: the first match wins, so the more specific rules come first.
 * "I don't like X" must be read as a dislike before "I" + "like" makes it a
 * preference.
 */
const RULES: Rule[] = [
  { kind: 'address', pattern: /\b(?:call me|don't call me|do not call me|my name is)\b/ },
  /**
   * The verbs after the negation are listed, and that list is the guard.
   *
   * "I don't know", "I don't think so", "I don't understand", "I don't
   * remember", "I don't mind" - these are among the commonest things anybody
   * says and none of them is a dislike. A rule of the shape /i don't \w+/
   * reads every one of them as one. There was a stoplist of those phrases
   * here for a while, and removing it broke no test: the narrow verb list
   * was already doing the whole job, and the stoplist was insurance against
   * a widening of this pattern that had not happened. `preferences.test.ts`
   * names those phrases, so widening this pattern fails loudly instead.
   */
  {
    kind: 'dislike',
    pattern:
      /\bi (?:don't|do not|never) (?:like|want|use|need)\b|\bi (?:hate|dislike|can't stand|cannot stand)\b/,
  },
  {
    kind: 'prohibition',
    pattern: /^(?:don't|do not|never|stop|avoid|please don't|please do not|no more)\b/,
  },
  {
    kind: 'preference',
    pattern:
      /\bi (?:prefer|like|love|want|always|usually|normally|generally|tend to|'d rather|would rather)\b|\bi'd rather\b|^from now on\b|\bmake sure (?:you|to)\b/,
  },
];

/**
 * Clauses, not sentences.
 *
 * Split on sentence enders and on "but", because "I like the dark theme but
 * I hate the red" is two preferences and reading it as one gets the second
 * backwards. Not split on commas: "I prefer short, direct answers" is one.
 */
function clauses(utterance: string): string[] {
  return utterance
    .split(/(?<=[.!?;])\s+|\s+but\s+|\s+and also\s+|\n+/i)
    .map((clause) => clause.trim())
    .filter((clause) => clause.length > 0);
}

/**
 * The preferences a person just stated, if any.
 *
 * Returns candidates for confirmation. Never writes anything, and is given
 * only what the person themselves said.
 */
export function detectPreferences(utterance: string): DetectedPreference[] {
  const found: DetectedPreference[] = [];

  for (const clause of clauses(utterance)) {
    const lower = clause.toLowerCase().replace(/^[^a-z']+/, '');

    if (clause.includes('?') || QUESTION_OPENERS.test(lower)) continue;
    if (HYPOTHETICAL.test(lower) || COUNTERFACTUAL.test(lower)) continue;
    if (THIRD_PARTY.test(lower)) continue;
    if (isMomentary(clause)) continue;

    for (const rule of RULES) {
      const match = rule.pattern.exec(lower);
      if (match === null) continue;

      found.push({
        kind: rule.kind,
        // The clause, with its sentence ender trimmed off.
        text: clause.replace(/[.!?;]+$/, '').trim(),
        trigger: match[0],
      });
      break;
    }
  }

  return found;
}

/** What may follow a yes or a no without making it something else. */
const ONLY_POLITE = new Set([
  'please', 'thanks', 'thank', 'you', 'victor', 'do', 'it', 'that', 'this', 'remember', 'save',
  'go', 'ahead', 'yes', 'yeah', 'no', 'sure', 'ok', 'okay', "don't", 'not', 'need', 'to', 'of',
  'course', 'bother',
]);

/**
 * Yes, no, or neither.
 *
 * Victor asks "want me to remember that?" and the next thing said is
 * usually an answer, but very often is not - a person who has moved on to
 * the next task should not have their new request read as a "no". Anything
 * that is not clearly one or the other returns null, and the caller drops
 * the question rather than guessing.
 */
export function readAnswer(utterance: string): boolean | null {
  const text = utterance.trim().toLowerCase().replace(/[.!]+$/, '');

  // Only an answer and nothing more. "Ok open the notepad" is a new request
  // that happens to begin with "ok": reading it as a yes saved something, and
  // "no, open the notepad" stopped Victor ever asking again.
  const rest = /^(yes|yeah|yep|yup|ye|sure|ok|okay|k|please do|go ahead|do it|save it|remember it|correct|right|no|nope|nah|don't|do not|forget it|skip it|leave it|never mind|nevermind)\b(.*)$/.exec(text);
  if (rest === null) return null;
  const extra = (rest[2] ?? '').replace(/[^a-z' ]+/g, ' ').split(/\s+/).filter(Boolean);
  if (!extra.every((word) => ONLY_POLITE.has(word))) return null;

  return !/^(?:no|nope|nah|don't|do not|forget it|skip it|leave it|never mind|nevermind)\b/.test(text);
}
