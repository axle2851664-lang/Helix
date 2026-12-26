const YES = /^(?:yes|yeah|yep|yup|sure|ok|okay|please do|do it|go ahead|go for it|confirm|confirmed|absolutely|definitely|of course)\b/;
const NO = /\b(?:no|nope|nah|not|don'?t|do not|cancel|stop|wait|never ?mind|leave it|hold on)\b/;
const FOR_GOOD = /\b(?:and )?(?:stop asking(?: me)?|don'?t ask(?: me)?(?: again)?|always(?: allow(?: it)?)?)\b/;
const FILLER = /\b(?:yes|yeah|yep|yup|sure|ok|okay|please|do|it|that|go|ahead|for|confirm|confirmed|absolutely|definitely|of|course|thanks|thank|you|victor|sir|send|now|and)\b/g;

/**
 * Yes, no, or could not tell.
 *
 * Any word of refusal makes it a no, wherever it comes. A yes has to be the
 * whole of what was said, because "yes, and tell her I am running late" is
 * more than an answer and only part of it was asked about.
 */
export function readApproval(heard: string, mayBeForGood = false): { allowed: boolean; always: boolean } | null {
  let said = heard.toLowerCase().replace(/[\u2019]/g, "'").replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const always = mayBeForGood && FOR_GOOD.test(said);
  if (always) said = said.replace(FOR_GOOD, ' ').trim() || 'yes';
  if (said === '') return null;
  if (NO.test(said)) return { allowed: false, always: false };
  if (!YES.test(said) || said.replace(FILLER, '').trim() !== '') return null;
  return { allowed: true, always };
}
