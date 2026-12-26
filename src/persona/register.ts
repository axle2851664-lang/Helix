/**
 * Victor's register: the vocabulary, bound to the shared mechanism.
 *
 * The machinery moved to `@hx/persona` so that a second assistant could use it
 * without inheriting this character. What stayed is everything that *is* the
 * character — which openers read as a console, which address reads as costume
 * drama, which trailing pleasantries carry nothing.
 *
 * Every phrase below was measured rather than imagined: each one is something a
 * small local model actually produced when given the Victor persona prompt. The
 * comments record which, because a list of banned phrases with no evidence
 * behind it grows by superstition.
 *
 * The exported signatures are unchanged, so no caller moved, and
 * `register.test.ts` is unchanged too — passing it is the evidence that Victor's
 * voice did not shift when the mechanism went under it.
 */

import { createRegister } from '@hx/persona';
import type {
  RegisterFault,
  RegisterFinding,
  RepairedReply,
  RepairOptions,
} from '@hx/persona';

import { ADDRESS_FORMS } from './voice.js';

export type { RegisterFault, RegisterFinding, RepairedReply, RepairOptions };

/**
 * Openers that make Victor sound like a console rather than a person.
 *
 * Only stripped at the very start of a reply. "Executing" in the middle of a
 * sentence about a program is an ordinary English word, and a matcher that
 * cannot tell the difference would edit the user's meaning.
 */
const TERMINAL_OPENERS = [
  'affirmative',
  'acknowledged',
  'request received',
  'command received',
  'command completed',
  'command acknowledged',
  'query received',
  'input received',
  'processing request',
  'processing your request',
  'processing',
  'executing',
  'initiating',
  'standing by',
  'roger that',
  'roger',
] as const;

/** Costume-drama address. Substituted rather than deleted: it means something. */
const ARCHAIC_ADDRESS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bmy lord\b/gi, 'sir'],
  [/\bmilord\b/gi, 'sir'],
  [/\byour lordship\b/gi, 'sir'],
];

/** Flourishes with no content at all, so removing them removes nothing. */
const ARCHAIC_FLOURISHES = [
  /\bas you (?:command|wish)\b[,.!]?\s*/gi,
  /\byour wish is my command\b[,.!]?\s*/gi,
  /\bat once,?\s*(?:milord|my lord|master|sir)\b[,.!]?\s*/gi,
  /\bindubitably\b[,.!]?\s*/gi,
  /\bmost splendid\b[,.!]?\s*/gi,
];

/**
 * The model talking about being a model.
 *
 * Whole sentences, because half of one reads worse than all of it. The pattern
 * is anchored to a sentence start so it cannot swallow a sentence in which the
 * user was genuinely asking about language models.
 */
const DISCLAIMER =
  /(?:^|(?<=[.!?]\s))as an? (?:ai|artificial intelligence|language model|assistant)\b[^.!?]*[.!?]\s*/gi;

/**
 * The offer of further service, tacked onto the end of a reply.
 *
 * Not archaic and not terminal, which is why it survived the first pass. It is
 * the third way this goes wrong and the one a small model reaches for by
 * default: three of six measured replies ended with one of these, including
 * "You're welcome, sir. How may I assist you further?" for a plain thank-you.
 *
 * They carry nothing. A good assistant does not ask permission to keep being
 * useful, and the prompt asks for brevity; a trailing service tag is the
 * opposite of both. Removed only as a final sentence, so a genuine mid-reply
 * offer to do something specific is untouched.
 */
const SERVICE_TAGS = [
  /\s*(?:is there )?anything else (?:i can (?:assist|help) (?:you )?with|you (?:need|require))ADDRESS\s*[?.!]?\s*$/i,
  /**
   * "How may I assist you further / today / this evening?", and the same
   * without the "you".
   *
   * The trailing qualifier was a fixed list of three - further, today, with
   * that - and the model produced "what can I assist with today", then "how
   * may I assist you this evening". Chasing one suffix at a time was always
   * going to lose.
   *
   * What it is not allowed to become is `\w+`, matching anything. "How can I
   * help you fix the printer?" is a real offer to do a specific thing, and a
   * pattern loose enough to catch every pleasantry would delete it. So the
   * trailing words come from a closed list of fillers: extend the list when a
   * new one turns up, and content is never at risk.
   */
  /\s*(?:how|what) (?:may|can) i (?:assist|help)(?:\s+(?:you|with|further|else|today|tonight|now|then|this|next|morning|afternoon|evening|day))*ADDRESS\s*[?.!]?\s*$/i,
  /\s*(?:please )?let me know (?:if|how) (?:i can (?:be of )?(?:assist|help|service)|you(?:'d| would) like to proceed)[^.!?]*ADDRESS\s*[?.!]?\s*$/i,
  /\s*i(?:'m| am) (?:here|at your (?:service|disposal))(?: (?:if|should) you need (?:me|anything))?ADDRESS\s*[?.!]?\s*$/i,
];

const register = createRegister({
  addressForms: ADDRESS_FORMS,
  terminalOpeners: TERMINAL_OPENERS,
  archaicAddress: ARCHAIC_ADDRESS,
  archaicFlourishes: ARCHAIC_FLOURISHES,
  serviceTags: SERVICE_TAGS,
  disclaimer: DISCLAIMER,
});

/** Everything wrong with this reply, without changing it. */
export function inspect(text: string): RegisterFinding[] {
  return register.inspect(text);
}

/**
 * Bring a model's reply into Victor's register.
 *
 * Deletion and fixed substitution only. Nothing here can invent a sentence,
 * and the findings are returned so the caller can see what the model needed
 * help with rather than being told everything was fine.
 */
export function repair(text: string, options: RepairOptions = {}): RepairedReply {
  return register.repair(text, options);
}
