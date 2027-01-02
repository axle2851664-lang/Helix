/**
 * What was said about the stage, in Spatial.
 *
 * Only what is plainly about something on it, or about putting something on it. The
 * words for the thing are handed on as they were said, and whoever knows what is there
 * decides whether they mean anything. If they do not, it was not for the stage.
 */
export type Where = 'left' | 'right' | 'up' | 'down' | 'middle' | 'top' | 'bottom' | 'far left' | 'far right' | 'top left' | 'top right' | 'bottom left' | 'bottom right';
export type StageAsked =
  /** One of the steps that is 15 per cent of what it was. */
  | { readonly do: 'size'; readonly way: 1 | -1 }
  /** So many times what it was, as was said. */
  | { readonly do: 'times'; readonly by: number }
  | { readonly do: 'reset' }
  | { readonly do: 'layer'; readonly to: 'back' | 'front' }
  | { readonly do: 'shift'; readonly way: 1 | -1 }
  | { readonly do: 'beside'; readonly way: 1 | -1; readonly other: string }
  | { readonly do: 'turn'; readonly round: number; readonly over: number; readonly flat: number }
  | { readonly do: 'spin'; readonly on: boolean }
  | { readonly do: 'move'; readonly to: Where; readonly some: boolean }
  | { readonly do: 'play' } | { readonly do: 'pause' } | { readonly do: 'again' }
  | { readonly do: 'select' } | { readonly do: 'remove' } | { readonly do: 'copy' };
export interface OfOne { readonly it: StageAsked; /** As it was said: "it", "the mug", "everything". Empty where nothing was. */ readonly what: string }
export type Asked =
  | { readonly kind: 'one'; readonly all: readonly OfOne[] }
  /** Put something there. `make` is a whole request, such as "make a 3D mug", to be done first. */
  | { readonly kind: 'put'; readonly what: string; readonly make: boolean; /** It named Spatial, or the stage. */ readonly plainly: boolean }
  | { readonly kind: 'test' } | { readonly kind: 'clear' } | { readonly kind: 'order' }
  /** The same again, whatever it was. */
  | { readonly kind: 'more' };

const tidy = (text: string) => text.trim().replace(/\u2019/g, "'").replace(/[?.!,]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |can you |could you |will you |would you |now |and |then |so |ok |okay |just |i want you to |i want to |i need you to |i'd like (?:you )?to |let's |go and )+/i, '').replace(/,? (?:please|for me|now|right now|thanks|thank you)$/i, '').replace(/\s+/g, ' ').trim();
const DEGREES = Math.PI / 180;
const MUCH = '(?:(?:even |a (?:little|tiny) (?:bit )?|a bit |slightly |much |a lot |way |far |still |some ?what )*)';
const SMALL = '(?:smaller|tinier|littler|less big)';
const LARGE = '(?:bigger|larger|huger|greater in size)';
const STAGE = "(?:(?:the |my |your |victor'?s? )?(?:spatial(?: (?:screen|stage|space|view|mode|workspace))?))";
const HERE = '(?:(?:the |this |my )?stage|here|(?:the |this )?camera(?: view)?)';
const WORDS: Readonly<Record<string, number>> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, ten: 10 };
const number = (said: string) => WORDS[said.toLowerCase()] ?? Number(said);

/** One thing to do to one thing. */
function one(said: string): OfOne | null {
  const is = (form: string) => new RegExp(`^${form}$`, 'i').exec(said);
  const of = (it: StageAsked, what: string | undefined): OfOne => ({ it, what: (what ?? '').trim() });
  let got;

  /* ---- how large ---- */
  if ((got = is(`(?:make|get|turn|scale) (.+?) (?:by )?(\\d+(?:\\.\\d+)?) ?(?:%|per ?cent) (${SMALL}|${LARGE})`)) !== null || (got = is(`(shrink|reduce|scale down|enlarge|grow|increase|scale up) (.+?) by (\\d+(?:\\.\\d+)?) ?(?:%|per ?cent)`)) !== null) {
    const verb = /^(?:shrink|reduce|scale down|enlarge|grow|increase|scale up)$/i.test(got[1]!);
    const [what, much, less] = verb ? [got[2], Number(got[3]), /shrink|reduce|down/i.test(got[1]!)] : [got[1], Number(got[2]), new RegExp(SMALL, 'i').test(got[3]!)];
    // A hundred per cent smaller is nothing at all.
    return less && much >= 100 ? null : of({ do: 'times', by: less ? 1 - much / 100 : 1 + much / 100 }, what);
  }
  if ((got = is('(?:make )?(.+?) (?:to be )?(twice|double|half|(?:\\d+(?:\\.\\d+)?|two|three|four|five|six|eight|ten) ?(?:times|x))(?: as (?:big|large)| bigger| larger| (?:its|the|that) size)?')) !== null && /^(?:make|scale)/i.test(said)) return of({ do: 'times', by: /twice|double/i.test(got[2]!) ? 2 : /half/i.test(got[2]!) ? 0.5 : number(got[2]!.replace(/ ?(?:times|x)$/i, '')) }, got[1]);
  if ((got = is('(double|halve) (?:the size of )?(.+?)(?: in size)?')) !== null) return of({ do: 'times', by: /double/i.test(got[1]!) ? 2 : 0.5 }, got[2]);
  if ((got = is(`(?:make|get) (.+?) ${MUCH}(${SMALL}|${LARGE})(?: again)?`)) !== null) return of({ do: 'size', way: new RegExp(`^${LARGE}$`, 'i').test(got[2]!) ? 1 : -1 }, got[1]);
  if ((got = is(`${MUCH}(${SMALL}|${LARGE})(?: again)?`)) !== null) return of({ do: 'size', way: new RegExp(`^${LARGE}$`, 'i').test(got[1]!) ? 1 : -1 }, '');
  if ((got = is('(shrink|scale down|zoom out(?: (?:of|on))?|enlarge|scale up|blow up|grow|zoom in(?: on)?|expand) (.+?)(?: (?:a (?:bit|little)|down|up|more))?')) !== null) return of({ do: 'size', way: /^(?:shrink|scale down|zoom out)/i.test(got[1]!) ? -1 : 1 }, got[2]);
  if ((got = is('scale (.+?) (up|down)')) !== null) return of({ do: 'size', way: /up/i.test(got[2]!) ? 1 : -1 }, got[1]);
  if ((got = is("(?:make|put|set|get|return|bring|change) (.+?) (?:back )?(?:to |at )?(?:its |the |their )?(?:normal|original|natural|real|first|starting)(?: size)?(?: again)?")) !== null || (got = is("reset (?:the size of )?(.+?)(?:'s)?(?: size)?")) !== null) return of({ do: 'reset' }, got[1]);

  /* ---- layers ---- */
  const PUT = '(?:put|send|move|bring|push|place|get|pull|take|set|have)';
  if ((got = is(`${PUT} (.+?) (?:back|backwards?|down|forwards?|up|out) (?:by )?(?:a|one|1) (?:layer|level|step)`)) !== null || (got = is(`${PUT} (.+?) (?:a|one|1) (?:layer|level|step) (?:back|backwards?|down|forwards?|up|further back|closer)`)) !== null || (got = is(`${PUT} (.+?) (?:a (?:bit|little)|slightly) (?:further |more )?(?:back|backwards?|forwards?)`)) !== null || (got = is(`${PUT} (.+?) (?:back|backwards?|forwards?) (?:a (?:bit|little)|slightly)`)) !== null) return of({ do: 'shift', way: /\b(?:forwards?|up|out|closer)\b/i.test(said.slice(said.toLowerCase().indexOf(got[1]!.toLowerCase()) + got[1]!.length)) ? 1 : -1 }, got[1]);
  if ((got = is(`${PUT} (.+?) (?:just )?(behind|under|underneath|below|beneath|in front of|on top of|over|before|above) (.+)`)) !== null) {
    const way = /front|top|over|before|above/i.test(got[2]!) ? 1 : -1;
    return /^(?:everything|all|all of (?:it|them)|the (?:others?|rest)|all the others?|everything else)$/i.test(got[3]!) ? of({ do: 'layer', to: way > 0 ? 'front' : 'back' }, got[1]) : of({ do: 'beside', way, other: got[3]! }, got[1]);
  }
  if ((got = is(`${PUT} (.+?) (?:all the way |right |way |fully |completely |straight )*(?:(?:to|in|at|into|on|towards?) (?:the )?)?(?:very )?(back|background|rear|last layer|back layer|bottom layer|front|foreground|first layer|front layer|top layer|forwards?|backwards?)(?: of (?:it all|everything|them all|the (?:stage|others?|rest|stack|pile)))?`)) !== null && !(/^put$/i.test(said.split(' ')[0]!) && /\bback$/i.test(said) && !/\b(?:the|to|in|at)\b(?: very)? back$/i.test(said))) return of({ do: 'layer', to: /back|rear|last|bottom/i.test(got[2]!) ? 'back' : 'front' }, got[1]);

  /* ---- round ---- */
  if (is('stop (?:spinning|turning|rotating)') !== null) return of({ do: 'spin', on: false }, '');
  if ((got = is('(?:stop|stop (?:spinning|turning|rotating)) (?:spinning |turning |rotating )?(.+?)(?: (?:from )?(?:spinning|turning|rotating))?')) !== null && /spin|turn|rotat/i.test(said)) return of({ do: 'spin', on: false }, got[1]);
  if ((got = is('(?:keep|hold) (.+?) still')) !== null) return of({ do: 'spin', on: false }, got[1]);
  if ((got = is('(?:keep (.+?) (?:spinning|turning|rotating)|spin (.+?)|make (.+?) (?:spin|turn|rotate)|let (.+?) (?:spin|turn|rotate))')) !== null) return of({ do: 'spin', on: true }, got[1] ?? got[2] ?? got[3] ?? got[4]);
  if ((got = is('(?:turn|rotate|twist|flip|tilt|tip) (.+?) (?:by )?(\\d+(?:\\.\\d+)?) ?(?:degrees?|\u00b0)(?: (?:to (?:the |its )?)?(left|right|clockwise|anti-?clockwise|counter-?clockwise|up|down|forwards?|backwards?|back))?')) !== null) {
    const by = Number(got[2]) * DEGREES * (/left|anti|counter/i.test(got[3] ?? '') ? -1 : 1);
    return of(/^(?:up|back)/i.test(got[3] ?? '') ? { do: 'turn', round: 0, over: -by, flat: 0 } : /^(?:down|forward)/i.test(got[3] ?? '') ? { do: 'turn', round: 0, over: by, flat: 0 } : /clock/i.test(got[3] ?? '') ? { do: 'turn', round: 0, over: 0, flat: by } : { do: 'turn', round: by, over: 0, flat: by }, got[1]);
  }
  if ((got = is('(?:turn|flip|put|stand) (.+?) (?:upside[- ]down|on its head)')) !== null) return of({ do: 'turn', round: 0, over: 0, flat: Math.PI }, got[1]);
  if ((got = is('(?:turn|rotate|twist|spin|flip) (.+?) (?:around|round|over|about|backwards?|to (?:show |see )?(?:me )?(?:the |its )?back)')) !== null) return of({ do: 'turn', round: Math.PI, over: 0, flat: 0 }, got[1]);
  if ((got = is('(?:turn|rotate|twist) (.+?) (?:a (?:bit|little) )?(?:to (?:the |its )?)?(left|right|clockwise|anti-?clockwise|counter-?clockwise)(?: a (?:bit|little))?')) !== null) { const by = (/left|anti|counter/i.test(got[2]!) ? -45 : 45) * DEGREES; return of(/clock/i.test(got[2]!) ? { do: 'turn', round: 0, over: 0, flat: by } : { do: 'turn', round: by, over: 0, flat: by }, got[1]); }
  if ((got = is('(?:tilt|tip|lean) (.+?) (?:a (?:bit|little) )?(?:to (?:the )?)?(up|down|forwards?|backwards?|back|left|right)(?: a (?:bit|little))?')) !== null) return of(/left|right/i.test(got[2]!) ? { do: 'turn', round: 0, over: 0, flat: (/left/i.test(got[2]!) ? -20 : 20) * DEGREES } : { do: 'turn', round: 0, over: (/up|back/i.test(got[2]!) ? -25 : 25) * DEGREES, flat: 0 }, got[1]);

  /* ---- where ---- */
  if ((got = is(`(?:move|put|slide|place|drag|shift|bring|nudge|push|pull|get|send) (.+?) (a (?:bit|little) |slightly )?(?:more )?(?:over |across )?(?:(?:to|in|into|at|towards?|on) )?(?:the )?(far |very )?(top left|top right|bottom left|bottom right|upper left|upper right|lower left|lower right|left|right|up|down|top|bottom|middle|cent(?:re|er))(?:(?: hand)? (?:side|corner|edge))?(?: (?:a (?:bit|little)|slightly|more))?(?: of (?:the |my )?(?:screen|stage))?`)) !== null) {
    const far = got[3] !== undefined || /\bside|corner|edge/i.test(said);
    const way = got[4]!.toLowerCase().replace('upper', 'top').replace('lower', 'bottom').replace(/^cent(?:re|er)$/, 'middle');
    return of({ do: 'move', to: (far && (way === 'left' || way === 'right') ? `far ${way}` : way) as Where, some: got[2] !== undefined || /a (?:bit|little)$|slightly$/i.test(said) }, got[1]);
  }

  /* ---- going, and holding still ---- */
  if ((got = is('(?:pause|freeze)(?: (.+?))?')) !== null) return of({ do: 'pause' }, got[1]);
  if ((got = is('(?:stop|hold) (.+? (?:simulation|reaction|test|animation|experiment)|the simulation|it|that|this)')) !== null) return of({ do: 'pause' }, got[1]);
  if ((got = is('(?:replay|restart|start over|rewind|rerun) (.+?)')) !== null || (got = is('(?:play|run|start|show|do) (.+?) (?:again|over again|from the (?:start|beginning|top))')) !== null) return of({ do: 'again' }, got[1]);
  if ((got = is('(?:play|resume|unpause|unfreeze|continue|carry on with|go on with|start|run) (.+?)')) !== null) return of({ do: 'play' }, got[1]);

  /* ---- the rest ---- */
  if ((got = is(`(?:remove|delete|get rid of|throw away|take (?:away|off)|clear away) (.+?)(?: (?:from|off|out of) (?:${STAGE}|${HERE}|the screen))?`)) !== null || (got = is(`take (.+?) (?:away|off(?: (?:${STAGE}|${HERE}|the screen))?|out of ${STAGE})`)) !== null) return of({ do: 'remove' }, got[1]);
  if ((got = is('(?:duplicate|clone|copy|make (?:a|another) copy of|give me another(?: one)?(?: of)?) (.+?)')) !== null) return of({ do: 'copy' }, got[1]);
  if ((got = is('(?:select|choose|pick|grab|focus on|highlight) (.+?)')) !== null) return of({ do: 'select' }, got[1]);
  return null;
}

const MAKES = /^(?:give(?: me| us)?|get me|i (?:want|need|'d like)|let me (?:see|have)|have|make|create|design|build|generate|model|sculpt|draw|paint|sketch|simulate|react|mix|run|show(?: me)? (?:a |the )?(?:simulation|reaction)|what happens (?:when|if))\b/i;
/** `open` is whether the stage is on the screen. Nothing but putting something there is for it when it is not. */
export function askedStage(text: string, open: boolean): Asked | null {
  const said = tidy(text);
  if (said === '' || said.length > 400) return null;
  const is = (form: string) => new RegExp(`^${form}$`, 'i').exec(said);
  const there = open ? `(?:${STAGE}|${HERE})` : STAGE;
  let got;
  // "Make a 3D mug and put it in Spatial." Before anything else, since it is two things in one.
  if ((got = is(`(.+?),? (?:and(?: then)?|then) (?:put|place|show|add|bring|send|move|open) (?:it|that|this|them|the result)(?: (?:up|over))? (?:in|into|on|onto|to) ${there}`)) !== null && MAKES.test(got[1]!)) return { kind: 'put', what: got[1]!, make: true, plainly: true };
  if ((got = is(`(?:put|place|add|show|bring|send|move|open|load|get|have|throw|drop)(?: me)? (.+?)(?: (?:up|over|in 3-?d))?(?: (?:in|into|on|onto|to|inside)(?: to)? ${there}${open ? '| here' : ''})`)) !== null && !/^(?:me|us)$/i.test(got[1]!)) {
    if (/^(?:a |an |another |one more |some )?(?:test|practi[cs]e) (?:object|square|thing)s?$/i.test(got[1]!)) return { kind: 'test' };
    return { kind: 'put', what: got[1]!, make: false, plainly: new RegExp(`${STAGE}$`, 'i').test(said) };
  }
  if ((got = is(`(.+?),? (?:in|into|inside|on) ${STAGE}`)) !== null && MAKES.test(got[1]!)) return { kind: 'put', what: got[1]!, make: true, plainly: true };
  if (!open) return null;
  if (is('(?:add|put in|make|give me|create|place) (?:a |an |another |one more )?(?:test|practi[cs]e) (?:object|square|thing)') !== null) return { kind: 'test' };
  if (is(`(?:clear|empty|wipe)(?: (?:off|out))? (?:${STAGE}|${HERE}|everything|it all|all of it|the screen)|(?:remove|delete|take (?:away|off)|get rid of|clear) (?:everything|all of (?:it|them)|it all)(?: (?:from|off|on) (?:${STAGE}|${HERE}|the screen))?`) !== null) return { kind: 'clear' };
  if (is("(?:what(?:'s| is| are)? (?:the )?(?:order|layers?)(?: (?:of (?:them|everything|the layers)|are they in|is (?:everything|it all) in))?|(?:show|list|tell)(?: me)? (?:the |my )?(?:layers|order)|what(?:'s| is) in (?:the )?(?:front|back)|which (?:one )?is in (?:the )?(?:front|back))") !== null) return { kind: 'order' };
  if (is('(?:again|more|even more|once more|one more time|keep going|do (?:it|that) again|same again|a (?:bit|little) more|further|some more|another step)') !== null) return { kind: 'more' };
  const whole = one(said);
  // Two things at once: "make the mug smaller and put it in the back".
  const parts = said.split(/\s*(?:,\s*(?:and\s+)?(?:then\s+)?|\s+and\s+(?:then\s+)?|\s+then\s+)/i).filter((part) => part !== '');
  if (parts.length > 1) {
    const all = parts.map((part) => one(tidy(part)));
    if (all.every((part): part is OfOne => part !== null)) return { kind: 'one', all: all.map((part, i) => (part.what === '' && i > 0 ? { ...part, what: 'it' } : part)) };
  }
  return whole === null ? null : { kind: 'one', all: [whole] };
}

const plain = (text: string) => text.toLowerCase().replace(/\.[a-z0-9]{2,4}$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ARTICLE = /^(?:the|a|an|my|your|this|that|these|those|both|all)(?: of)?(?: the| my)? /i;
export interface Named { readonly id: string; readonly label: string; /** "molecule", "simulation" and the like: what it can be called besides its name. */ readonly sorts: readonly string[] }
export const IT = /^(?:it|this|that|this one|that one|the (?:selected|same|last)(?: (?:one|thing|object))?|this thing|that thing|the (?:thing|object|one)|them|one)?$/i;
export const ALL = /^(?:everything|all|all of (?:it|them)|them all|both(?: of them)?|(?:all )?(?:the |my )?(?:things|objects)|every(?: single)? (?:one|thing|object))$/i;
/** Which of those on the stage was meant by name. None means that it was something else altogether. */
export function named(what: string, all: readonly Named[]): readonly Named[] {
  const nth = /^(?:the )?(first|second|third|fourth|fifth|last|front|back|\d+)(?:st|nd|rd|th)? (?:one|thing|object|layer)$/i.exec(what.trim())?.[1]?.toLowerCase();
  // From the front, as the layers are listed.
  if (nth !== undefined) { const front = [...all].reverse(); const at = nth === 'last' || nth === 'back' ? front.length - 1 : nth === 'front' ? 0 : /^\d/.test(nth) ? Number(nth) - 1 : ['first', 'second', 'third', 'fourth', 'fifth'].indexOf(nth); return front[at] === undefined ? [] : [front[at]]; }
  const said = plain(what.replace(ARTICLE, ''));
  if (said === '') return [];
  const same = all.filter((one) => plain(one.label) === said);
  if (same.length > 0) return same;
  const words = said.split(' ');
  const sort = (one: Named, word: string) => one.sorts.some((each) => each === word || `${each}s` === word);
  return all.filter((one) => { const label = plain(one.label).split(' '); return words.every((word) => label.includes(word) || label.includes(word.replace(/s$/, '')) || sort(one, word)) && (words.some((word) => label.includes(word) || label.includes(word.replace(/s$/, ''))) || words.every((word) => sort(one, word))); });
}
