import { mended } from '../spelling.js';
import { conditionsIn, type Conditions } from './conditions.js';
import { concern } from '../safety.js';
import { isCleaner, matterOf, neverTogether } from './matter.js';

/**
 * Asked about it as it is on a table: how long, what would be seen, and what
 * would make it better.
 */
export type RealAsked =
  | { readonly what: 'pair'; readonly put: string; readonly into: string; readonly given: Partial<Conditions>; readonly at: number | null; /** Asked how to better it, too. */ readonly improve: boolean; readonly plainly: boolean; /** As they wrote it, where it was taken for something spelt nearly so. */ readonly spelt?: readonly [string, string] }
  /** About the one that is on the screen. */
  | { readonly what: 'this'; readonly does: 'life' | 'long' | 'improve' | 'change' | 'timed' | 'atoms' | 'at'; readonly given: Partial<Conditions>; readonly at: number | null; readonly plainly: boolean };
const tidy = (text: string) => text.trim().replace(/\u2019/g, "'").replace(/\([^)]*\)/g, ' ').replace(/\u2026|\.{2,}/g, ' ').replace(/\bhapp?en+e([sd])\b|\bhapens\b/gi, (_, end: string | undefined) => `happen${end ?? 's'}`).replace(/[?.!]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |can you |could you |so |and |but |ok |okay |well |now |tell me |show me |i want to know |do you know )+/i, '').replace(/,? please$/i, '').replace(/\s+/g, ' ').trim();
const LIFE = /\b(?:in|for) (?:actual |the )?real[- ]?(?:life|world|time)\b|\bin (?:actual )?reality\b|\breal[- ]life\b|\bin (?:minutes|seconds|hours)(?: (?:or|and) (?:minutes|seconds|hours))?\b|\bat home\b|\bin (?:a|the|my) kitchen\b/i;
const BETTER = '(?:improve|better|speed(?: it)? up|quicken|help|fix|make (?:it|this|that|them) (?:go |work |dissolve |mix |react |happen |last |stay )*(?:better|faster|quicker|smoother|longer|together|stronger|properly|well|right))';
const VERB = '(?:dissolves?|mix(?:es)?|react(?:s)?|combine|melt|thicken(?:s)?|settle(?:s)?|separate(?:s)?|rust(?:s)?|fizz(?:es)?|work|happen|break down|hydrate|blend|brew(?:s)?|steep(?:s)?|infuse|set(?:s)?|harden(?:s)?|rise|curdle(?:s)?|activate|foam)';
const IN = '(?:into|inside|in|to|with|onto|on|and|from|\\+)';
const PAIRS: readonly RegExp[] = [
  new RegExp(`^how long (?:should|do|must|would|can|shall) (?:i|you|we) (?:need to |have to )?(?:${VERB}|leave|soak|keep|let) (.+?) ${IN} (.+?)(?: for)?$`, 'i'),
  new RegExp(`^how (?:long|quickly|fast|soon|many (?:seconds|minutes|hours)) (?:does|do|will|would|is|should|can|might)(?: it take(?: for)?)? (.+?) (?:take )?(?:to )?(?:be )?${VERB}(?: up| out)? ${IN} (.+?)(?: take)?$`, 'i'),
  new RegExp(`^how long (?:does|do|will|would) (.+?) ${IN} (.+?) take(?: to ${VERB})?$`, 'i'),
  new RegExp(`^how (?:will|would|do|does|is|are|might) (.+?) (?:going to )?(?:really |actually )?(?:${VERB}|behave|act|look|go) ${IN} (.+)$`, 'i'),
  new RegExp(`^how (?:will|would|do|does|is|are|might) (.+?) ${IN} (.+?) (?:going to )?(?:really |actually )?(?:${VERB}|behave|act|look|go)(?: together)?$`, 'i'),
  new RegExp(`^(?:how (?:can|could|do|would|should) (?:i|you|we)|what (?:can|could|should) (?:i|you|we) do to|(?:the )?(?:best|fastest|quickest) way to|how to) (?:best |get |make |help |stop |prevent )?(.+?) (?:from )?(?:to )?(?:be )?(?:better |faster |quicker )?(?:${VERB}|dissolving|mixing|separating|rusting|staying mixed|stay mixed)(?: better| faster| quicker)? ${IN} (.+)$`, 'i'),
  new RegExp(`^(?:how to |how (?:can|could|do|would|should) (?:i|you|we) |the best way to )?(?:dissolve|mix|stir|blend) (.+?) ${IN} (.+?)(?: better| faster| quicker| properly| without lumps)?$`, 'i'),
  new RegExp(`^(?:what (?:happens|would happen|will happen|do you see|would i see|happened) (?:when|if) )?(?:(?:i|you|we) )?(?:(?:put|add|mix|drop|pour|dissolve|stir|leave|combine)s? )?(.+?)(?: (?:is|are)(?: (?:put|added|mixed|dropped|poured|stirred|left|combined))?)? ${IN} (.+?)(?: together)?$`, 'i'),
];
/** Seconds, in "it took 25 seconds" or "that took me two minutes". */
const TOOK = /^(?:it|that|this|mine|the \w+)(?: (?:actually|really|only|just))? (?:took|takes|was (?:gone|done|dissolved|finished) (?:in|after)|dissolved in|finished in|lasted)(?: me)?(?: (?:about|only|just|around|like|roughly|nearly|almost))* (\d+(?:\.\d+)?|an?|one|two|three|four|five|half an?)(?: and a half)? ?(seconds?|secs?|s|minutes?|mins?|hours?|hrs?|days?)$/i;
const NUMBER: Readonly<Record<string, number>> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, 'half a': 0.5, 'half an': 0.5 };
const clean = (words: string) => words.replace(/^(?:the |my |some |an? |of |adding |putting |mixing )+/i, '').replace(/(?:,| and| so| if| when)$/i, '').trim();
const known = (name: string) => matterOf(name) !== null || matterOf(mended(name) ?? name) !== null || isCleaner(name);
/** Not one that is kept here, and it could be the name of something in a jar. */
const nameable = (name: string) => /^[a-z0-9][a-z0-9 ,'()+-]{2,48}$/i.test(name) && name.split(' ').length <= 3 && concern(name) === null && !/^(?:it|this|that|they|them|these|those|things?|stuff|everything|something|anything|people|someone|how|what|why|when|who|where|he|she|you|me|we|us)\b|\b(?:my|your|his|her|our|their)\b/i.test(name);
const JAR = /\b(?:dissolv\w*|mix(?:es|ed|ing)?|react\w*|put|added?|stir\w*)\b/i;

export function askedReal(text: string): RealAsked | null {
  const said = tidy(text);
  if (said.length > 200) return null;
  const took = TOOK.exec(said);
  if (took !== null) { const [, n = '1', unit = 's'] = took; return { what: 'this', does: 'timed', given: {}, plainly: false, at: ((NUMBER[n.toLowerCase()] ?? Number(n)) + (/and a half/i.test(said) ? 0.5 : 0)) * (/^s/i.test(unit) ? 1 : /^m/i.test(unit) ? 60 : /^h/i.test(unit) ? 3_600 : 86_400) }; }
  if (/^(?:go back to|back to|switch to|show|see)?(?: it (?:in|as))?(?: the)? (?:atoms|atom view|molecules|molecular (?:view|phase|level))$|^(?:the )?(?:atoms|atom view)$/i.test(said)) return { what: 'this', does: 'atoms', given: {}, at: null, plainly: false };
  const life = LIFE.test(said);
  const improve = new RegExp(`\\b${BETTER}\\b`, 'i').test(said) || /\b(?:without lumps|stop .+ (?:from )?(?:rusting|separating|clumping)|prevent)\b/i.test(said) || /^(?:how (?:can|could|do|should) (?:i|you|we) (?:get|make|dissolve)|the best way|how to)/i.test(said);
  const long = /^how (?:long|quick|fast|soon|many (?:seconds|minutes|hours))/i.test(said);
  const { given, rest, at } = conditionsIn(said.replace(LIFE, ' ').replace(/\s+/g, ' ').replace(/ ,/g, ',').trim());
  const core = rest.replace(/^(?:exactly |about )?/i, '').replace(/[,;]+$/, '').replace(/(?: and what (?:can|could) i do to .*)$/i, '').trim();
  const plainlyAsked = life || long || improve || at !== null || Object.keys(given).length > 0;
  // Two that must never meet are answered however it was asked.
  if (plainlyAsked || /bleach|cleaner|ammonia|peroxide|permanganate|\blye\b/i.test(core)) for (const form of PAIRS) {
    const [, a, b] = form.exec(core) ?? [];
    if (a === undefined || b === undefined) continue;
    const [put, into] = [clean(a), clean(b)];
    if (put.split(' ').length > 4 || into.split(' ').length > 4 || (!known(put) && !known(into))) continue;
    if (!known(put) || !known(into)) {
      // One that he has never heard of, in something that he has. It can be looked up, if that is what is being asked.
      const [strange, other] = known(into) ? [put, into] : [into, put];
      if (matterOf(mended(other) ?? other)?.kind !== 'liquid' || !(JAR.test(core) || life) || !nameable(strange)) continue;
    }
    if (!plainlyAsked && neverTogether(put, into) === null) continue;
    const right = (name: string) => (matterOf(name) !== null || isCleaner(name) ? name : mended(name) ?? name);
    const names = [right(put), right(into)] as const;
    // "Hot water" for tea is from the kettle, and not from the tap.
    const kettle = given.celsius === 65 && /^(?:tea|coffee)$/.test(matterOf(names[0])?.name ?? '');
    const { celsius: _, ...others } = given;
    return { what: 'pair', put: names[0], into: names[1], given: kettle ? others : given, at, improve, plainly: life, ...(names[0].toLowerCase() === put.toLowerCase() && names[1].toLowerCase() === into.toLowerCase() ? {} : { spelt: [put, into] as const }) };
  }
  const of = (does: Extract<RealAsked, { what: 'this' }>['does'], plainly = false): RealAsked => ({ what: 'this', does, given, at, plainly });
  if (new RegExp(`^(?:(?:and )?(?:what|how|is there anything) (?:can|could|should|would|do) (?:i|you|we) (?:do )?(?:to )?(?:get )?${BETTER}(?: (?:it|this|that|them|the reaction|the result|things))?(?: up)?|how (?:can|could|do|would) (?:i|you|we) ${BETTER}(?: (?:it|this|that))?(?: up)?|(?:any )?(?:tips|improvements)|how (?:can|could) (?:it|this|that) be (?:improved|better|faster)|what would (?:make it|be) (?:better|faster|improve it))$`, 'i').test(core)) return of('improve');
  if (/^how (?:long|many (?:seconds|minutes|hours))(?: (?:does|do|will|would|did|should|is|might) (?:it|this|that|they|these)(?: (?:really|actually))? (?:take|last|be|need)(?: to (?:be )?(?:dissolved?|mix(?:ed)?|react|finish(?:ed)?|happen|work|thicken|settle|separate|rust|stop|done|over|gone|complete)(?: \w+)?)?)?$|^how (?:fast|quickly|soon) (?:does|will|would|is) (?:it|this|that)(?: \w+){0,2}$/i.test(core)) return of('long');
  if (life && (/^(?:(?:how|what) (?:does|would|will|is|do|happens?)(?: (?:it|this|that|they|these|happen|this look|it look))?(?: (?:react|look|go|work|happen|behave|like|act|be|look like|do|see))*|show (?:it|this|that)|(?:it|this|that)|switch(?: to)?|go|see it|)$/i.test(core))) return of('life', true);
  if (/^(?:and )?(?:what|how about|what about|and)?(?: (?:happens|would happen))? ?(?:if|when|with)? ?(?:i|you|we|it is|it's|i use|the water is|the water)?(?: (?:it|use|heat|warm|had|put|used|do|make|cool|crush|grind|leave|keep|is))*(?: (?:it|the|instead|to|of|in|water|up|then|is|be|and))*$/i.test(core) && Object.keys(given).length > 0) return of('change');
  if (at !== null && /^(?:what (?:is|does|would|will|happens?|do)(?: (?:it|this|that|they|happening|i|there))?(?: (?:look|be|look like|see|like|happen|happening))*|show(?: me)? (?:it|this|that)|go|skip|jump(?: to)?|)$/i.test(core)) return of('at');
  return null;
}
