import type { RegisterVocabulary } from '@hx/persona';

/**
 * AXUM's register, which is not Victor's with a different name on it.
 *
 * The two assistants fail in opposite directions, and that is the whole reason
 * this is a separate vocabulary rather than a shared default.
 *
 * Victor's risk is sounding like a machine or a costume drama — "Affirmative,
 * sir", "as you wish, my lord". Its persona is a composed British professional,
 * and a small model handed that description reaches for the butler.
 *
 * AXUM's risk is the opposite and is, if anything, more likely: **the cheerful
 * service desk.** The brief asks for intelligent, professional, efficient,
 * composed, naturally conversational — and a model handed *that* description
 * produces "I'd be happy to help with that!", "Great question!", "Absolutely!",
 * because those are what a helpful-assistant register sounds like in the
 * training data. None of it is archaic and none of it is terminal, so Victor's
 * list would not catch a single instance.
 *
 * So the lists below overlap only where the failure is genuinely common to
 * both. Everything else is AXUM's own.
 */

/**
 * Openers that make AXUM sound like a machine.
 *
 * The short list is shared with any assistant — "processing", "executing" — and
 * the longer tail is the enthusiasm. "Absolutely!" and "Of course!" are not
 * machine-like at all; they are the opening of a reply that is about to be
 * eager rather than useful, and they are the single most common way a
 * professional register slips.
 *
 * Stripped only at the very start of a reply. "Executing" in the middle of a
 * sentence about a program is an ordinary English word, and a matcher that
 * could not tell the difference would edit the user's meaning.
 */
const TERMINAL_OPENERS = [
  // Common to any assistant: the console.
  'acknowledged',
  'affirmative',
  'processing',
  'processing your request',
  'executing',
  'initiating',
  'request received',
  'understood',
  // AXUM's own: the eager service desk.
  'absolutely',
  'certainly',
  'of course',
  'sure thing',
  'sure',
  'no problem',
  'happy to help',
  "i'd be happy to help",
  'i would be happy to help',
  'great question',
  'good question',
  'excellent question',
  'that is a great question',
  "that's a great question",
] as const;

/**
 * Overfamiliarity, substituted rather than deleted because it is addressing
 * someone and the reply still needs to address them.
 *
 * Not archaic — AXUM is not at risk of "milord". The risk is the opposite end:
 * the buddy register. "Hey", "pal", "champ", "friend" land as a stranger being
 * presumptuous, which is the precise failure of a professional voice.
 */
const ARCHAIC_ADDRESS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bmy friend\b/gi, 'sir'],
  [/\bbuddy\b/gi, 'boss'],
  [/\bpal\b/gi, 'boss'],
  [/\bchamp\b/gi, 'boss'],
];

/**
 * Flourishes carrying no content, so removing them removes nothing.
 *
 * The enthusiasm tells. Each of these can be deleted from a reply without the
 * reply losing a single fact, which is the test for belonging on this list.
 */
const ARCHAIC_FLOURISHES = [
  /\bi'?d be (?:more than )?happy to\b\s*/gi,
  /\bi'?m (?:so |really |very )?(?:happy|glad|excited|thrilled) to\b\s*/gi,
  /\bgreat (?:question|point)\b[,.!]?\s*/gi,
  /\bthanks for (?:asking|reaching out|the question)\b[,.!]?\s*/gi,
  /\bno worries at all\b[,.!]?\s*/gi,
  /\bdon'?t hesitate to\b\s*/gi,
  /\bfeel free to\b\s*/gi,
  /\bas always\b[,.!]?\s*/gi,
];

/**
 * The model talking about being a model.
 *
 * Identical in shape to Victor's, because this failure belongs to the model
 * rather than to either character. Anchored to a sentence start so it cannot
 * swallow a sentence in which the user was genuinely asking about language
 * models.
 */
const DISCLAIMER =
  /(?:^|(?<=[.!?]\s))as an? (?:ai|artificial intelligence|language model|assistant)\b[^.!?]*[.!?]\s*/gi;

/**
 * Trailing offers of further service.
 *
 * `ADDRESS` marks where an address may appear; the mechanism substitutes the
 * real forms. Removed only as a final sentence, so a genuine mid-reply offer
 * to do something specific survives — "I can also check the ferry times" is
 * useful, "Let me know if there's anything else!" is not.
 *
 * The last pattern is AXUM's own and is the one that would otherwise get
 * through everything: an exclamation of readiness with no content at all.
 */
const SERVICE_TAGS = [
  /\s*(?:is there )?anything else (?:i can (?:assist|help) (?:you )?with|you (?:need|require))ADDRESS\s*[?.!]?\s*$/i,
  /\s*(?:how|what) (?:may|can) i (?:assist|help)(?:\s+(?:you|with|further|else|today|tonight|now|then|this|next|morning|afternoon|evening|day))*ADDRESS\s*[?.!]?\s*$/i,
  /\s*(?:please )?(?:just )?let me know (?:if|how|what|when)[^.!?]*ADDRESS\s*[?.!]?\s*$/i,
  /\s*i(?:'m| am) (?:here|at your (?:service|disposal))(?: (?:if|should|whenever) you need (?:me|anything))?ADDRESS\s*[?.!]?\s*$/i,
  /\s*(?:hope (?:this|that) helps|glad i could help|happy to help)ADDRESS\s*[?.!]?\s*$/i,
  /\s*(?:just )?(?:say the word|ready when you are|standing by)ADDRESS\s*[?.!]?\s*$/i,
] as const;

/**
 * How AXUM addresses the user.
 *
 * The same two forms as Victor, which the brief asked for directly. The forms
 * being shared is not the characters being shared: what differs is the rate
 * and, below, nearly everything else.
 */
export const ADDRESS_FORMS = ['sir', 'boss'] as const;

/**
 * Target share of replies carrying the address — a fifth, against Victor's third.
 *
 * The brief's word is "sparingly", and sparingly has to mean less than the
 * assistant that already uses it at a third. There is a second reason, and it
 * is the stronger one: if both assistants address the user at the same cadence
 * with the same two words, the user has one assistant with two names. The rate
 * is one of the few levers that distinguishes them in ordinary conversation,
 * and spending it is cheap.
 *
 * A fifth also sits further from the point where the address starts reading as
 * performed deference — which matters more for AXUM, whose register is
 * professional rather than deferential. AXUM saying "sir" is warmth; Victor
 * saying it is register.
 */
export const AXUM_ADDRESS_RATE = 0.2;

export const AXUM_VOCABULARY: RegisterVocabulary = {
  addressForms: ADDRESS_FORMS,
  terminalOpeners: TERMINAL_OPENERS,
  archaicAddress: ARCHAIC_ADDRESS,
  archaicFlourishes: ARCHAIC_FLOURISHES,
  serviceTags: SERVICE_TAGS,
  disclaimer: DISCLAIMER,
};
