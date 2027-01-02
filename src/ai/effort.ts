/**
 * How hard a question needs thinking about, before anything is said.
 *
 * A model left to itself thinks about "hello" as it would about a proof, and everything it
 * thinks is waited for and paid for. Most of what is said to an assistant wants no thought
 * at all, some of it wants a moment, and a little of it deserves a minute. Whoever asks for
 * thought in so many words gets it.
 */
export type Effort = 'none' | 'low' | 'medium' | 'high';

const ASKED_TO = /\b(?:think (?:hard|harder|carefully|deeply|long|it (?:through|over))|take your time|step by step|be thorough|thoroughly|in (?:great |full |more )?depth|prove|proof|derive|work it out properly)\b/i;
const WORK = /\b(?:code|function|class|bug|refactor|compile|stack ?trace|typescript|javascript|rust|python|sql|regex|algorithm|script|program|debug)\b/i;
const SUMS = /\b(?:solve|calculate|equation|integral|derivative|probability|how many (?:ways|combinations)|percent(?:age)? of|optimi[sz]e|schedule|puzzle|riddle)\b|\d\s*[-+*/^=\u00d7\u00f7]\s*\d/i;
const WEIGH = /\b(?:analy[sz]e|compare|comparison|versus|vs\.?|pros and cons|trade-?offs?|strategy|plan (?:for|out|my|a|the)|design|evaluate|critique|argue|should i|which (?:is|one|would be) (?:better|best))\b/i;
/** What people say that is no question. */
const TALK = /^(?:hi|hey|hello|yo|good (?:morning|afternoon|evening|night)|morning|evening|thanks?(?: you)?|thank you|cheers|ta|nice|great|cool|ok(?:ay)?|sure|yes|yeah|yep|no|nope|bye|goodbye|see you|lol|haha|wow|well done|good job|how are you|how's it going|what's up|sup)\b/i;

export function howHard(text: string): Effort {
  const said = text.trim();
  if (ASKED_TO.test(said)) return 'high';
  if (WORK.test(said) || SUMS.test(said) || said.length > 1_500) return 'medium';
  if (WEIGH.test(said)) return 'medium';
  if (said.split(/\s+/).length <= 8 && TALK.test(said)) return 'none';
  return 'low';
}
/** For an answer that is read off pages that have just been found: the thinking was done by whoever wrote them, unless they are to be weighed. */
export function howHardToRead(text: string): Effort { const own = howHard(text); return own === 'high' || own === 'medium' ? 'low' : 'none'; }
/** What to ask for when a model will not be told that. In the end it is not told at all. */
export const nextEffort = (effort: Effort): Effort | undefined => (effort === 'none' ? 'low' : undefined);
