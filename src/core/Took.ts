/**
 * How long the last answer took, and what it was spent on. Measured on this computer and
 * told when asked, since what is quick on one line is slow on another.
 */
export interface Took {
  readonly began: number;
  /** When the first word could be seen. */
  first: number | null;
  ended: number | null;
  /** Milliseconds of looking things up. */
  searched: number | null;
  /** How often a model was asked, which, and how hard it was told to think. */
  asked: number;
  model: string | null;
  effort: string | null;
  /** What it was given to read, and how much of that it still had from before, in tokens. */
  given: number | null;
  kept: number | null;
}
export const begin = (now: number): Took => ({ began: now, first: null, ended: null, searched: null, asked: 0, model: null, effort: null, given: null, kept: null });
const ASKED = /^(?:and |so |victor,? )*(?:how (?:long|many seconds) did (?:that|it|this|you)(?: answer)? (?:take|need)(?: you)?|how (?:fast|quick(?:ly)?|slow(?:ly)?) (?:was|were|did) (?:that|you|it|this)(?: answer)?(?: that)?|why (?:was (?:that|it)|were you|did (?:that|it|you) take) so (?:slow|long)|what took (?:you )?so long)\??$/i;
export const asksHowLong = (text: string): boolean => ASKED.test(text.trim());

const seconds = (ms: number): string => { const s = ms / 1_000; return s < 0.1 ? 'no time at all' : `${s.toFixed(1)} second${s.toFixed(1) === '1.0' ? '' : 's'}`; };
const HARD: Readonly<Record<string, string>> = { none: 'without thinking about it first', low: 'after a moment\u2019s thought', medium: 'after thinking about it for a while', high: 'after thinking about it as hard as it can' };
/** In words. Null when there was nothing before it. */
export function sayTook(it: Took | undefined): string | null {
  if (it === undefined || it.ended === null) return null;
  const all = it.ended - it.began;
  const first = it.first === null ? null : it.first - it.began;
  const parts = [first !== null && all - first > 250 ? `The first words were there after ${seconds(first)}, and all of it after ${seconds(all)}.` : `It took ${seconds(all)}.`];
  if (it.searched !== null) parts.push(`Looking it up took ${seconds(it.searched)} of that.`);
  if (it.asked === 0) parts.push('I did not need a model for it.');
  else parts.push(`${it.model ?? 'The model'} was asked ${it.asked === 1 ? 'once' : it.asked === 2 ? 'twice' : `${it.asked} times`}${it.effort === null || HARD[it.effort] === undefined ? '. It was not told how hard to think, so it thought for as long as it liked' : `, and answered ${HARD[it.effort]}`}.`);
  if (it.given !== null && it.kept !== null && it.given > 0) parts.push(it.kept > 0 ? `${Math.round((it.kept / it.given) * 100)}% of what it had to read it still knew from the last time.` : 'It had to read everything afresh.');
  return parts.join(' ');
}
