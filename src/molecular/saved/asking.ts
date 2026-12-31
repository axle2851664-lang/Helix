/** What was asked of the experiments that are saved. */
export type SavedAsked = { readonly do: 'new' | 'last' | 'list' | 'delete' } | { readonly do: 'open'; readonly name: string } | { readonly do: 'rename'; /** Null for the one that is open. */ readonly which: string | null; readonly to: string };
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
