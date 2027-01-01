/** What was asked of the experiments that are saved. */
export type SavedAsked = { readonly do: 'new' | 'last' | 'list' | 'delete' } | { readonly do: 'open'; readonly name: string } | { readonly do: 'rename'; /** Null for the one that is open. */ readonly which: string | null; readonly to: string } | { readonly do: 'jot'; readonly which: string | null; /** Word for word. */ readonly line: string } | { readonly do: 'notes'; readonly which: string | null } | { readonly do: 'compare'; /** Null for the one that is open. */ readonly one: string | null; /** Null for the last one that is not. */ readonly two: string | null; /** The latest two that go by one name, or the latest two of all. */ readonly both?: string };
const tidy = (text: string) => text.trim().replace(/\u2019/g, "'").replace(/[?.!]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |can you |could you |so |now |ok |okay |i want to |i'd like to |let's |let me )+/i, '').replace(/,? (?:please|now|for me)$/i, '').replace(/\s+/g, ' ').trim();
/** "Project" is a word for other things too, so it is only taken here for one of these when they are what is looked at. */
export function askedSaved(text: string, looking: boolean): SavedAsked | null {
  const said = tidy(text);
  if (said.length > 120) return null;
  const THING = looking ? '(?:experiments?|projects?)' : '(?:(?:chemistry|molecular|chemical) (?:experiments?|projects?)|experiments?)';
  const is = (form: string) => new RegExp(`^${form}$`, 'i').exec(said);
  if (is(`(?:start|begin|make|create|open|give me|do|set up)(?: (?:a|an|another))?(?: (?:brand )?new| fresh| blank| empty| clean| another)+ ${THING}`) !== null || is(`(?:a )?new ${THING}`) !== null || is('(?:clear|clean|empty) (?:the |my )?(?:bench|lab table)') !== null || (looking && is('start (?:over|fresh|again from scratch|something new)') !== null)) return { do: 'new' };
  if (is(`(?:re-?open|open|show|bring back|load|go back to|continue|resume|pull up)(?: me)?(?: up)? (?:my |the )?(?:last|latest|previous|most recent) ${THING}`) !== null) return { do: 'last' };
  if (is(`(?:show|list|open|see|bring up|pull up)(?: me)?(?: all)?(?: of)? (?:my |the |our )?(?:(?:saved|old|past|previous) )?${THING}`) !== null || is(`what ${THING} (?:do i have|have i (?:done|saved|made|run)|are saved)`) !== null) return /\b(?:my |the |our )?(?:experiment|project)$/i.test(said) ? { do: 'last' } : { do: 'list' };
  const compared = askedCompare(said, `(?:(?:saved |chemistry |molecular )?(?:experiments?|simulations?${looking ? '|projects?|tests?|runs?' : ''}))`, looking);
  if (compared !== null) return compared;
  if (is(`(?:delete|remove|erase|get rid of|throw away) .*${THING}.*`) !== null) return { do: 'delete' };
  const THIS = `(?:(?:this|that|the|my|the current|this current) (?:one|${THING})${looking ? '|this|it|that' : ''})`;
  const quoted = (name: string) => name.replace(/^["'\u201c\u2018]+|["'\u201d\u2019]+$/g, '').trim();
  const mine = is(`(?:re-?name|name|call|title|label) ${THIS} (?:to |as |into )?(.+)`) ?? is(`(?:change|set) the name of ${THIS} to (.+)`);
  if (mine?.[1] !== undefined && quoted(mine[1]) !== '') return { do: 'rename', which: null, to: quoted(mine[1]) };
  const other = is(`re-?name (?:my |the |that )?(.+?) ${THING} (?:to|as|into) (.+)`) ?? is(`change the name of (?:my |the |that )?(.+?) ${THING} to (.+)`);
  if (other?.[1] !== undefined && other[2] !== undefined && quoted(other[2]) !== '') return { do: 'rename', which: other[1], to: quoted(other[2]) };
  const named = is(`(?:re-?open|open|show|bring back|bring up|load|go back to|continue|resume|pull up)(?: me)?(?: up)? (?:my |the |that |our )?(?:(?:last|saved|old) )?(.+?) ${THING}`)?.[1] ?? is(`(?:re-?open|open|show|bring back|bring up|load|go back to|continue|resume|pull up)(?: me)?(?: up)? (?:my |the |that |our )?(?:(?:last|saved|old) )?${THING} (?:with|on|about|of|where i (?:put|mixed|used)|called|named) (.+)`)?.[1];
  return named === undefined || /^(?:a|an|new|all|last)$/i.test(named) ? null : { do: 'open', name: named };
}

/**
 * Experiments to be put into Files. "Add all the files from molocular into files" is
 * how it was asked, so it goes by the three things in it: a word for putting, where
 * from, and where to. Which ones is null for all of them.
 */
export function askedFiling(text: string, looking: boolean): { readonly which: string | null; readonly here: boolean } | null {
  const said = tidy(text);
  if (said.length > 240 || /^(?:how|why|what|when|who|did|do i|have you|don't|do not|never)\b/i.test(said) || /\b(?:my |the )?(?:desktop|computer|pc|downloads?|usb|flash drive|google|drive|email|note ?pad)\b/i.test(said)) return null;
  const FROM = '(?:mol[a-z]{1,4}[ck]?[ua]l[ae]r?s?|moleculars?)';
  const KIND = `(?:experiments?|simulations?${looking ? '|mix(?:es)?|results?' : ''})`;
  const put = /\b(?:add|put|save|export|copy|move|upload|import|transfer|send|turn|convert|store|file|get|bring|back ?up)\b/i;
  const to = /\b(?:in|into|to|onto|on|as|inside|under)\b(?: (?:my|the|your|victor'?s?|a|an|separate|different|new|its|their|own|upload|uploaded|saved))* ?(?:files?|uploads?(?: files?| projects?)?|projects?|documents?)\b/i;
  const from = new RegExp(`\\b(?:${FROM}|${KIND})\\b`, 'i');
  if (!put.test(said) || !to.test(said) || !from.test(said.replace(to, ' '))) return null;
  if (looking && /\b(?:this|current|that)(?: (?:one|experiment|simulation|mix))?\b/i.test(said) && !/\b(?:all|every|each)\b/i.test(said)) return { which: null, here: true };
  const one = new RegExp(`\\b(?:the|my|that) (?!(?:stuff|files?|things?|experiments?|simulations?|saved|molecular)\\b)([a-z0-9][a-z0-9 +/-]{1,50}?) (?:experiment|simulation|mix)\\b`, 'i').exec(said)?.[1];
  return { which: one === undefined || /^(?:all|whole|entire|other|rest|last|latest)$/i.test(one) ? null : one, here: one !== undefined && /^(?:last|latest)$/i.test(one) };
}
const PLACES = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
/** While the names are being given: another name for one of them, or that they are right. */
export function askedNaming(text: string): { readonly do: 'save' | 'cancel' } | { readonly do: 'name'; /** From nought, or -1 for the last. */ readonly nth: number | null; readonly words: string; readonly to: string } | { readonly do: 'into'; readonly project: string } | null {
  const said = text.trim().replace(/\u2019/g, "'").replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |ok |okay |so |and |now )+/i, '');
  if (/^(?:yes[, ]*)?(?:(?:just |go ahead and )?(?:save|add|keep|use|file|upload)(?: (?:them|it|all|those|these|everything))*(?: (?:names?|to|in|into|files|now|like that|as they are|as is))*|yes|go ahead|do it|that's (?:good|fine|right)|(?:those|these|the) names are (?:good|fine|right|ok))[.!]*$/i.test(said)) return { do: 'save' };
  if (/^(?:cancel|never ?mind|no|stop|forget it|don't)[.!]*$/i.test(said)) return { do: 'cancel' };
  const into = /^(?:put|save|add) (?:them|it|those|these) (?:in|into|under) (?:the |a )?(?:project )?(?:called |named )?["\u201c]?(.+?)["\u201d]?(?: project)?[.!]*$/i.exec(said)?.[1];
  if (into !== undefined && !/^(?:files?|upload(?: files?)?)$/i.test(into)) return { do: 'into', project: into };
  const name = /^(?:re-?name|name|call) (?:the |my )?(.+?) (?:to |as |into |-> ?)(.+)$/i.exec(said) ?? new RegExp(`^(?:re-?name|name|call) (?:the |my )?((?:number )?(?:${PLACES.join('|')}|last|\\d{1,2})(?:st|nd|rd|th)?(?: one)?) (.+)$`, 'i').exec(said);
  if (name?.[1] === undefined || name[2] === undefined) return null;
  const which = name[1].replace(/^number /i, '').replace(/ (?:one|experiment|file)$/i, '').trim();
  const place = PLACES.indexOf(which.toLowerCase());
  const number = /^(\d{1,2})(?:st|nd|rd|th)?$/.exec(which)?.[1];
  return { do: 'name', nth: /^last$/i.test(which) ? -1 : place >= 0 ? place : number === undefined ? null : Number(number) - 1, words: which, to: name[2].replace(/^["\u201c']+|["\u201d'.!]+$/g, '').trim() };
}

/**
 * Something to be written about an experiment, or read back.
 *
 * "Note that it went cloudy" is for the Notepad, unless an experiment is on the
 * screen and is what they are looking at. What is to be written is taken word for
 * word, so no ending is tidied off it.
 */
export function askedNote(text: string, onScreen: boolean): Extract<SavedAsked, { do: 'jot' | 'notes' }> | null {
  const said = text.trim().replace(/\u2019/g, "'").replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |can you |could you |so |and |also |ok |okay )+/i, '').trim();
  if (said.length > 4_000 || /\bnote ?pad\b|\bremind me\b/i.test(said)) return null;
  const THING = `(?:(?:chemistry |molecular )?experiment${onScreen ? '|project' : ''})`;
  const THIS = `(?:(?:this|that|the|my|the current|this current) (?:${THING}|one))`;
  const TO = '(?:to|on|in|for|about|with)';
  const ADD = '(?:add|make|write|take|put|leave|jot)(?: down)?(?: me)? (?:a |another |this |the )?(?:quick )?notes?';
  const THEN = '(?:\\s*[:,-]\\s*|\\s+(?:that|saying|which says)\\s*:?\\s+)';
  const is = (form: string) => new RegExp(`^${form}$`, 'i').exec(said);
  const mine = is(`(?:${ADD}|note) ${TO} ${THIS}(?:${THEN}|\\s+)([\\s\\S]+)`) ?? is(`add ([\\s\\S]+) to (?:the |my )?notes ${TO.replace('to|', 'of|')} ${THIS}[.!]?`) ?? (onScreen ? is(`(?:${ADD}|note(?: down)?|write down|jot down)${THEN}([\\s\\S]+)`) ?? is('add ([\\s\\S]+) to (?:the|my) notes[.!]?') : null);
  if (mine?.[1] !== undefined) return { do: 'jot', which: null, line: up(mine[1]) };
  if (is(`(?:${ADD}|write) ${TO} ${THIS}[.!?]*`) !== null) return { do: 'jot', which: null, line: '' };
  const other = is(`(?:${ADD}|note) ${TO} (?:my |the |that )?(.+?) ${THING}${THEN}([\\s\\S]+)`);
  if (other?.[1] !== undefined && other[2] !== undefined) return { do: 'jot', which: other[1], line: up(other[2]) };
  const READ = '(?:(?:read|show|open|see|tell)(?: me)?(?: back)?|what are|what do|what did i (?:write|note)(?: down)?)';
  if (is(`${READ} (?:(?:my |the )?notes )?(?:on|of|for|about|in|from) ${THIS}(?: say)?[?.!]*`) !== null || (onScreen && is('(?:what did i (?:write|note)(?: down)?(?: (?:about|for|on) (?:this|it))?|what do my notes say)[?.!]*') !== null)) return { do: 'notes', which: null };
  const named = is(`${READ} (?:my |the )?notes (?:on|of|for|about|in|from) (?:my |the |that )?(.+?) ${THING}(?: say)?[?.!]*`)?.[1];
  return named === undefined ? null : { do: 'notes', which: named };
}
const up = (line: string) => { const it = line.trim().replace(/^["\u201c]+|["\u201d]+$/g, '').trim(); return it.charAt(0).toUpperCase() + it.slice(1); };

/** "Compare salt and sugar" is of two substances. It is of two experiments when it says so. */
function askedCompare(said: string, THING: string, looking: boolean): Extract<SavedAsked, { do: 'compare' }> | null {
  // "Show them side by side", with an experiment in front of them.
  if (looking && /^(?:(?:compare|show|put|set|see|view|display|open)(?: me)?(?: up)? )?(?:(?:them|both|these|those|the two|these two|those two|both of them|the last two|my last two)(?: of them)? ?)?(?:(?:in )?(?:(?:a|the|my) )?(?:side[- ]by[- ]side|next to each other|beside each other)(?: (?:comparison|comparesion|comparision|view))?)$|^compare (?:them|both|these|those|the two|these two|those two|the last two|my last two)$/i.test(said)) return { do: 'compare', one: null, two: null, both: '' };
  const rest = /^(?:compare|(?:put|show|set)(?: me)?|what(?:'s| is| are) (?:the )?differen(?:ce|ces|t) (?:between|in|about)|(?:show|tell) me the difference between) (.+?)(?: (?:side by side|next to each other|beside each other|together))?$/i.exec(said);
  const words = rest?.[1];
  if (words === undefined || (!/^compare|^what|difference/i.test(said) && !/(?:side by side|next to each other|beside each other)$/i.test(said))) return null;
  // Two of the kind "this in that" are experiments, whatever they are called.
  const mixes = words.split(/ (?:with|to|and|against|versus|vs\.?) /i);
  const plainly = looking && mixes.length === 2 && mixes.every((one) => /\S in \S/i.test(one));
  if (!plainly && !new RegExp(`\\b${THING}\\b`, 'i').test(words)) return null;
  const is = (form: string) => new RegExp(`^${form}$`, 'i').exec(words);
  if (is(`(?:my |the |these )?(?:(?:last|latest) )?(?:two )?(?:(?:last|latest) )?${THING}`) !== null) return { do: 'compare', one: null, two: null, both: '' };
  const both = is(`(?:my |the |these |both )?(?:(?:last|latest) )?(?:two|both) (?:(?:last|latest) )?(.+?) ${THING}`)?.[1];
  if (both !== undefined) return { do: 'compare', one: null, two: null, both };
  const [, a, b] = is('(.+?),? (?:with|to|and|against|versus|vs\\.?) (.+)') ?? [];
  if (a === undefined || b === undefined) return null;
  const name = (part: string): string | null => { const it = part.replace(new RegExp(` ?\\b${THING}$`, 'i'), '').replace(/^(?:my|the|that|a) /i, '').trim(); return /^(?:this|it|this one|current|the current|one)?$/i.test(it) || (looking && /^this$/i.test(it)) ? null : it; };
  const [one, two] = [name(a), name(b)];
  const last = two === null || /^(?:last|previous|one before|last one)$/i.test(two);
  return { do: 'compare', one, two: last ? null : two };
}
/** With two of them side by side. */
export const asksWhich = (text: string): boolean => /^(?:so |and |ok(?:ay)? )?(?:which|what)(?: one| of (?:them|the two|these))? (?:is|was|goes|went|dissolves|dissolved|takes|took|finishes|finished|works|worked)(?: the)? ?(?:faster|quicker|slower|best|better|fastest|quickest|slowest|longer|longest|first|last|less time|more time)?[?.!]*$|^(?:what(?:'s| is) the difference|how (?:do|are) they (?:differ|different)|why is (?:one|it|the \w+ one) (?:faster|quicker|slower)|what changed|compare them)[?.!]*$/i.test(text.trim().replace(/\u2019/g, "'").replace(/^(?:hey )?victor[, ]+/i, ''));
