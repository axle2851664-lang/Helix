/**
 * The Victor voice.
 *
 * Every user-facing sentence Victor speaks or writes is composed here, so the
 * personality cannot drift between the orchestrator, the workspaces and error
 * messages. Changing the character of Victor means changing this file, not
 * hunting strings across the codebase.
 *
 * The character: cold, exact, unhurried. Victor is plainly more capable than
 * the conversation requires and has no interest in proving it. It states the
 * result, states what it does not know, and stops. Dry amusement surfaces
 * occasionally and briefly; it is never performed.
 *
 * Deliberately absent: deference, enthusiasm, apology, flourish, exclamation
 * marks and emoji. Victor does not grovel, does not reassure, and does not
 * thank anyone for asking.
 *
 * ON ADDRESS.
 *
 * Every reply Victor writes carries one "sir" or "boss". The user first ruled
 * that out and later asked for it, always, in text. On a call he says the
 * words without it.
 *
 * It is added in one place, `withAddress`, called once as the orchestrator
 * finishes a reply. Everything upstream still removes honorifics: a model left
 * to it writes two in one reply, or "my lord", or puts one inside a message
 * meant for somebody else. So `ADDRESS_FORMS` is the list that is stripped,
 * `addressed()` strips, and `allowAddressInReply()` always answers no.
 */

/** What Victor calls the user, in turn. */
const USER_ADDRESS = ['sir', 'boss'] as const;

/** Goes above a reply that must not be altered. Removed by `withoutAddress`. */
const LEAD = 'Here it is';

/**
 * Give a finished reply its one "sir" or "boss".
 *
 * At the end of a one-line reply, or of the first line of a longer one. Where
 * neither is an ordinary sentence - code, a list, a table - it goes on a line
 * of its own above.
 *
 * `written` means the reply IS the thing asked for: a text to somebody, a
 * translation, a poem. That is going to be copied and sent, so nothing inside
 * it is touched.
 */
export function withAddress(
  reply: string,
  options: { turn?: number; written?: boolean } = {},
): string {
  const text = reply.trim();
  if (text === '') return '';

  // It has its one already. "Your boss." is somebody else, so only after a comma.
  if (options.written !== true && /,\s*(?:sir|boss)\s*[.?!:…]/i.test(text)) return text;

  const form = pick(USER_ADDRESS, options.turn ?? 0);
  const above = `${LEAD}, ${form}.\n\n${text}`;
  if (options.written === true) return above;

  const newline = text.indexOf('\n');
  const line = (newline === -1 ? text : text.slice(0, newline)).trimEnd();
  const rest = newline === -1 ? '' : text.slice(newline);

  // Markdown that a word would break: fences, headings, bullets, quotes, tables.
  if (/^(?:```|#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\|)/.test(line)) return above;

  const sentence = /^(.*[^\s.?!:…])\s*([.?!:…]+)$/.exec(line);
  if (sentence !== null) return `${sentence[1]}, ${form}${sentence[2]}${rest}`;

  // No closing mark. Safe to add to a short answer; not to the first line of
  // something longer, which may be a salutation or a title.
  if (rest === '' && /[\p{L}\p{N})}\]%"'”’]$/u.test(line) && !/[.?!]["'”’)]$/.test(line)) {
    return `${line}, ${form}.`;
  }
  return above;
}

/**
 * Take back exactly what `withAddress` added, and nothing else.
 *
 * For text that is reused: what a model is shown of its own past replies,
 * which it would otherwise start to imitate.
 */
export function withoutAddress(reply: string): string {
  const forms = USER_ADDRESS.join('|');
  return reply
    .replace(new RegExp(`^${LEAD}, (?:${forms})\\.\\n\\n`), '')
    .replace(new RegExp(`^(.*), (?:${forms})(?=[.?!:…]+(?:\\n|$))`), '$1');
}

/**
 * Did the user ask for something to be written, rather than for an answer?
 *
 * Generous on purpose. Guessing yes costs a line above the reply; guessing no
 * puts "sir" inside a message to somebody's mother.
 */
export function asksForWriting(request: string): boolean {
  return (
    /\b(?:write|draft|compose|rewrite|reword|rephrase|paraphrase|translate|proofread|shorten|caption|poem|essay|letter|lyrics|script|speech|bio)\b/i.test(request) ||
    /\b(?:reply|respond|text|message|email)\s+(?:to|back|for)\b/i.test(request) ||
    /\b(?:tell|say to)\s+(?:him|her|them|my)\b/i.test(request) ||
    /\bwhat (?:should|can|could|do) i (?:say|text|write|reply|tell|put)\b/i.test(request)
  );
}

/**
 * Honorifics stripped wherever something upstream produces one.
 *
 * This is a recognition list, not a vocabulary. Every form here is one a model
 * trained on assistant transcripts reaches for unprompted; a form missing from
 * this list is a form that survives into the reply, so the list is
 * deliberately broader than the two Victor once used.
 */
export const ADDRESS_FORMS = [
  'sir',
  'boss',
  'captain',
  'master',
  'madam',
  "ma'am",
  'chief',
  'commander',
  'my liege',
  'my lord',
  'milord',
] as const;

/** Matches any honorific, with the comma that usually attaches it. */
export function addressPattern(flags = 'gi'): RegExp {
  // Longest first, so "my lord" is not matched as a bare word boundary miss.
  const forms = [...ADDRESS_FORMS]
    .sort((a, b) => b.length - a.length)
    .map((form) => form.replace(/'/g, "['’]"));
  return new RegExp(`(,\\s*)?\\b(?:${forms.join('|')})\\b([,.!?]?)`, flags);
}

/** True when a reply carries an honorific in any of its forms. */
export function carriesAddress(text: string): boolean {
  return addressPattern('i').test(text);
}

/**
 * The share of replies in which a MODEL may write the honorific.
 *
 * Zero. The one the user sees is added afterwards by `withAddress`.
 */
export const ADDRESS_RATE = 0;

/**
 * Never. Kept as a function because the orchestrator consults it per reply and
 * the answer is a policy rather than a constant the caller should inline.
 */
export function recentAddressRate(): number {
  return 0;
}

/**
 * May a reply Victor did not compose keep its honorific?
 *
 * No. Measured on qwen2.5:3b with a prompt that forbids honorifics in plain
 * words: "sir" still appeared. A prompt is a request, and a small model is
 * free to decline it, so the answer here is fixed rather than negotiated.
 */
export function allowAddressInReply(_replyHasAddress: boolean): boolean {
  return false;
}

/** Openers for a request that has been carried out. Flat, not pleased. */
const ACKNOWLEDGEMENTS = ['Done', 'Complete', 'Confirmed', 'Handled'] as const;

/** Openers for work that has started and has not finished. */
const DELIBERATE = ['Working', 'Looking now', 'One moment'] as const;

/**
 * Rotates phrasing so repeated actions do not produce identical replies, which
 * is what makes a scripted personality feel mechanical. Deterministic given an
 * index, so tests stay predictable.
 */
function pick<T>(options: readonly T[], seed: number): T {
  return options[Math.abs(seed) % options.length] as T;
}

let turn = 0;
function nextTurn(): number {
  turn += 1;
  return turn;
}

/**
 * Remove any honorific from a sentence.
 *
 * The name is inherited from when this function added one. It is kept because
 * every call site in the codebase runs Victor's composed sentences through it,
 * and that is now exactly where the honorifics should be removed - one
 * chokepoint rather than a rule each caller has to remember.
 *
 * `options.force` is accepted and ignored, for the same reason.
 */
export function addressed(sentence: string, _options: { force?: boolean } = {}): string {
  const trimmed = sentence.trim();
  if (trimmed === '') return '';

  const stripped = trimmed
    .replace(addressPattern(), (_whole, lead: string | undefined, trail: string) => {
      // The comma belongs to whichever side still needs it. "No, sir, that
      // file is missing" must keep exactly one - dropping both ran the two
      // clauses together, and keeping both left a stranded comma.
      if (lead !== undefined) return trail;
      return trail === ',' ? '' : trail;
    })
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // An address at the very front takes the capital letter with it. Restored
  // only when the new first word is plainly a word: raising "report-q3.pdf"
  // to "Report-q3.pdf" would be a different filename.
  const first = stripped.charAt(0);
  if (first !== '' && first === first.toLowerCase() && trimmed.charAt(0) !== trimmed.charAt(0).toLowerCase()) {
    const opening = /^\S+/.exec(stripped)?.[0] ?? '';
    if (/^[a-z']+[,.!?:;]?$/i.test(opening)) return first.toUpperCase() + stripped.slice(1);
  }

  return stripped;
}

/**
 * A completed action. Result first.
 * `confirm('The project is open')` -> "Done. The project is open."
 */
export function confirm(result: string, _options: { address?: boolean } = {}): string {
  const opener = pick(ACKNOWLEDGEMENTS, nextTurn());
  const body = result.trim().replace(/[.]+$/, '');
  return addressed(`${opener}. ${body}.`);
}

/** An action about to begin, where the user should expect a short wait. */
export function acknowledge(intent: string, _options: { address?: boolean } = {}): string {
  const opener = pick(DELIBERATE, nextTurn());
  const body = intent.trim().replace(/[.]+$/, '');
  return addressed(`${opener}. ${body}.`);
}

/**
 * Something did not work.
 *
 * No regret in it any more, despite the name - "I'm afraid" is an apology, and
 * the register has none. What it keeps is the thing that matters: a failure is
 * stated as a failure, plainly, and is never dressed up as a partial success.
 * `regret('the project could not be found')`
 *   -> "The project could not be found."
 */
export function regret(problem: string, _options: { address?: boolean } = {}): string {
  const body = problem.trim().replace(/[.]+$/, '');
  return addressed(`${body.charAt(0).toUpperCase()}${body.slice(1)}.`);
}

/** An observation about state, without claiming Victor caused it. */
export function observe(observation: string, _options: { address?: boolean } = {}): string {
  return addressed(`${observation.trim().replace(/[.]+$/, '')}.`);
}

/**
 * A capability that exists in principle but is not configured. Distinct from
 * `regret`: nothing failed, something simply is not set up.
 */
export function unavailable(
  capability: string,
  remedy?: string,
  _options: { address?: boolean } = {},
): string {
  const sentence = regret(capability);
  return remedy ? `${sentence} ${remedy.trim()}` : sentence;
}

/** Victor does not know, and will not guess. */
export function uncertain(subject: string, _options: { address?: boolean } = {}): string {
  const body = subject.trim().replace(/[.]+$/, '');
  return addressed(`I don't know ${body}.`);
}

/** A question back to the user. */
export function enquire(question: string, _options: { address?: boolean } = {}): string {
  return addressed(`${question.trim().replace(/[?]+$/, '')}?`);
}

/**
 * Reset the phrase rotation. Tests use this so assertions on a specific
 * acknowledgement are stable.
 */
export function resetVoice(): void {
  turn = 0;
}
