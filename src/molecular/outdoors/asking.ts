import { placeIn, PLACES, type PlaceId } from './places.js';
import { materialNamed } from './materials.js';
import { profileKept } from './stuffs.js';
import type { Weather } from './weather.js';

/** Asked how strong something is, or what the weather will do to it. `name` is null for the one on the screen. */
export type OutsideAsked =
  /** With `weighs`, it is weights hung straight from it that they mean, and not the weather. */
  | { readonly do: 'tell'; readonly name: string | null; readonly given: Partial<Weather>; readonly weighs?: 'set' | 'add' }
  | { readonly do: 'improve'; readonly name: string | null }
  | { readonly do: 'pull'; readonly name: string | null }
  | { readonly do: 'versus'; readonly one: string; readonly two: string }
  | { readonly do: 'like'; readonly name: string }
  /** They want the test itself, and have not said of what. */
  | { readonly do: 'open' }
  /** Anything at all, in the words that were used. It may have to be looked up. */
  | { readonly do: 'test'; readonly words: string; /** Where it was wanted, if not on Earth. Only a line and a weight can be taken there. */ readonly place?: PlaceId }
  /** One of their experiments, by what they call it. */
  | { readonly do: 'saved'; readonly name: string }
  /** Nothing kept here goes by that, and it is plainly a strength that is wanted. It can be looked up. */
  | { readonly do: 'find'; readonly name: string; readonly given: Partial<Weather> };

const COUNT: Readonly<Record<string, number>> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, 'half a': 0.5, 'a few': 3, 'a couple of': 2 };
const N = '(?<![\\w.])(-?\\d+(?:[.,]\\d+)?|half an?|a few|a couple of|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)';
const number = (text: string) => COUNT[text.toLowerCase().replace(/^half an$/, 'half a')] ?? Number(text.replace(',', '.'));
/** What weather and what size is said, and the words without it. */
export function weatherIn(text: string): { readonly given: Partial<Weather>; readonly rest: string } {
  const at = placeIn(text);
  let rest = ` ${at === null ? text : at.rest} `;
  const given: { -readonly [K in keyof Weather]?: Weather[K] } = {};
  const take = (form: string, use: (found: RegExpExecArray) => void) => { const found = new RegExp(form, 'i').exec(rest); if (found === null) return; use(found); rest = `${rest.slice(0, found.index)} ${rest.slice(found.index + found[0].length)}`; };
  // Of a word by itself: there is an "and" in sand.
  const IN = '(?:(?<![a-z])(?:and |with |in |at |under |against |during |to |of |through )*(?:an? |the )?)';
  const SPEED: Readonly<Record<string, number>> = { k: 1, mp: 1.609, m: 3.6, kn: 1.852 };
  if (at !== null) { const to = PLACES[at.place]; Object.assign(given, { place: at.place, celsius: undefined, wet: to.wet ?? false }); }
  take(`${IN}(?:winds? of )?${N} ?(km/?h|kmph|kph|kilomet(?:re|er)s? (?:an|per) hour|mph|miles (?:an|per) hour|m/s|met(?:re|er)s (?:a|per) second|knots?)(?: winds?| gusts?| of wind)?\\b`, ([, n = '', unit = '']) => { const u = unit.toLowerCase(); given.wind = number(n) * (/^mp|^mil/.test(u) ? SPEED.mp! : /^m/.test(u) ? SPEED.m! : /^kn/.test(u) ? SPEED.kn! : 1); });
  const WINDS: ReadonlyArray<readonly [string, number]> = [['no wind|still air|calm(?: weather| day)?', 0], ['(?:light |gentle |sea )?breeze', 20], ['hurricanes?|typhoons?|cyclones?', 160], ['tornado(?:e?s)?', 320], ['(?:bad |big |heavy |strong |a )?(?:storms?|gales?)', 100], ['(?:strong|high|heavy|fierce) winds?', 75]];
  if (given.wind === undefined) for (const [words, speed] of WINDS) { const was = rest; take(`\\b${IN}(?:${words})\\b(?: winds?)?`, () => { given.wind = speed; }); if (was !== rest) break; }
  take(`${IN}${N} ?(?:\u00b0 ?|degrees? ?|deg ?)?(c|f|celsius|centigrade|fahrenheit)\\b|${IN}${N} ?(?:\u00b0|degrees?)`, ([, n, unit, other]) => { const t = number(n ?? other ?? '20'); given.celsius = /^f/i.test(unit ?? '') ? ((t - 32) * 5) / 9 : t; });
  if (given.celsius === undefined) for (const [words, t] of [['(?:freezing(?: cold)?|frost|snow|ice)(?: weather)?', -10], ['(?:the )?(?:arctic|antarctic)', -40], ['(?:the |a )?(?:desert|heat ?wave|hot (?:day|sun|weather))', 45], ['boiling (?:hot )?water', 100]] as const) { const was = rest; take(`\\b${IN}(?:${words})\\b`, () => { given.celsius = t; if (t === 100) given.wet = true; }); if (was !== rest) break; }
  take(`${IN}${N}[ -]?(mm|millimet(?:re|er)s?|microns?|micromet(?:re|er)s?|\u00b5m|cm|centimet(?:re|er)s?|inch(?:es)?)(?: (?:thick|wide|across|through|diameter|in diameter))?\\b`, ([, n = '', unit = '']) => { given.thick = number(n) * (/^mic|^\u00b5/i.test(unit) ? 0.001 : /^c/i.test(unit) ? 10 : /^i/i.test(unit) ? 25.4 : 1); });
  take(`${IN}${N}[ -]?(kg|kilos?|kilograms?|grams?|g|lbs?|pounds?|tonnes?|tons?)\\b(?: (?:weight|load|on it|from it))*`, ([, n = '', unit = '']) => { given.load = number(n) * (/^g/i.test(unit) ? 0.001 : /^(?:lb|p)/i.test(unit) ? 0.4536 : /^t/i.test(unit) ? 1_000 : 1); });
  if (given.load === undefined) for (const [words, kg] of [['a (?:person|human|man|woman|grown-?up|adult)|my (?:own )?weight|somebody|someone|me', 80], ['a (?:child|kid)', 30], ['a car', 1_500]] as const) { const was = rest; take(`\\b(?<=(?:hold|lift|carry|support|bear|take|with) )(?:the weight of )?(?:${words})\\b`, () => { given.load = kg; }); if (was !== rest) break; }
  take(`${IN}${N}[ -]?(m|met(?:re|er)s?|km|kilomet(?:re|er)s?|ft|feet|foot|yards?)(?: (?:long|apart|across|span|line|in length))?\\b`, ([, n = '', unit = '']) => { given.long = number(n) * (/^k/i.test(unit) ? 1_000 : /^f/i.test(unit) ? 0.3048 : /^y/i.test(unit) ? 0.914 : 1); });
  take(`(?:after|for|over|left|in|of)? ?${N} (days?|weeks?|months?|years?|decades?)(?: (?:outside|outdoors|of sun(?:light|shine)?|in the (?:hot |strong )?sun(?:light)?))?\\b`, ([, n = '', unit = '']) => { given.months = number(n) * (/^da/i.test(unit) ? 1 / 30.4 : /^w/i.test(unit) ? 7 / 30.4 : /^m/i.test(unit) ? 1 : /^y/i.test(unit) ? 12 : 120); });
  take(`\\b${IN}(?:wet|soaked|soaking|rain(?:s|y|ing)?|damp|underwater|sea ?water|water)\\b`, () => { given.wet = true; });
  take('\\b(?:dry|indoors|inside)\\b', () => { given.wet = false; });
  // What was not said is as it usually is there.
  if (at !== null) { const to = PLACES[at.place]; given.celsius ??= to.celsius; given.wind ??= to.wind; }
  return { given, rest: rest.replace(/\s+/g, ' ').trim() };
}

const tidy = (text: string) => text.trim().replace(/\u2019/g, "'").replace(/[?.!]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |can you tell me |could you tell me |do you know |tell me |show me |and |so |but |ok |okay |now |i want to know |work out |predict |calculate )+/i, '').replace(/,? (?:please|in real life|really|actually)$/i, '').replace(/\s+/g, ' ').trim();
const THIS = '(?:it|this|that|they|them|these|the (?:thread|line|fibre|fiber|rope|cord|material|stuff|wire|string|strand|chain|thing|simulation)|this (?:thread|line|fibre|fiber|rope|cord|material|stuff|wire|string|one)|one of these)';
const AGENT = '(?:the |a |strong |direct |heavy )*(?:winds?|air(?: resistance| drag| friction)?|drag|sun(?:light|shine|s)?|uv(?: light| rays| radiation)?|ultraviolet(?: light)?|rain(?:water)?|water|moisture|humidity|heat|cold|frost|weather(?:ing)?|storms?|hurricanes?|gravity|temperature|elements|time|outdoors|outside|salt ?water|snow|real[- ]world)';
const AGENTS = `${AGENT}(?:(?:,| and| or|, and|, or|/) ?${AGENT})*(?:,? (?:etc|and so on|and more))?`;
/** Without where it is put: "petrol left out in the sun" is petrol. */
export function bared(words: string): string {
  const where = new RegExp(`(?:,? (?:when |if )?(?:it is |it's )?(?:left |put |kept |standing |lying )?(?:out(?:side|doors)?|(?:in|under|against|by|to|with) ${AGENTS}|in|on|at|of|with|and|the|left|put))+$`, 'i');
  return words.replace(where, '').trim();
}
/** The longest name in it that is known, where all of the rest is only its size and the weather. A rubber duck is not rubber. */
export function namedIn(words: string, known: (name: string) => boolean): { readonly name: string; readonly rest: string } | null {
  const all = words.replace(/^(?:an? |the |some |my |your )+/i, '').replace(/\b(?:glass|cup|bottle|bucket|drop|pinch|spoon(?:ful)?|bag|jar|tank|pool|puddle|spill|pile|heap|balloon|piece|bit|lump|sheet|kg|g) of (?=\w)/gi, '').split(' ');
  for (let long = Math.min(5, all.length); long > 0; long -= 1) for (let from = 0; from + long <= all.length; from += 1) {
    const name = all.slice(from, from + long).join(' ');
    // "The sun", in "water in the sun", is where it is and not what it is.
    if (/^(?:an?|the|some|my|your|in|on|at|of|to|with|under|and)$/i.test(all[from] ?? '') || !known(name)) continue;
    const rest = [...all.slice(0, from), ...all.slice(from + long)].join(' ');
    if (bared(` ${weatherIn(rest).rest}`).replace(/\b(?:of|an?|the|some|my|in|on|at|and|with|for|is|it|that|when|if|left|put|out|outside|thick|long|really|very|big|small|old|new)\b/gi, '').replace(/[\s,]+/g, '') === '') return { name, rest };
  }
  return null;
}
const QUALITY = '(?:strong|tough|stretchy|elastic|durable|stiff|rigid|flexible|weather ?proof|brittle|breakable|sturdy|resistant)';
const DOES = '(?:survive|withstand|stand(?: up)?(?: to)?|handle|resist|hold(?: up)?(?: on)?|last|break(?: apart)?|snap|tear|melt|rot|rust|support|carry|lift|bear|take|blow (?:away|down)|degrade|weaken|cope(?: with)?|do|behave|perform|fare|work|function|be ok|be fine|be strong enough|react)';
const NAMED: ReadonlyArray<readonly [form: string, strength: boolean]> = [
  [`(?:what(?:'s| is| are|s) )?(?:the )?(?:(?:tensile|breaking|ultimate|pulling) )?(?:strength|toughness|stretchiness|durability|break(?:ing)? (?:point|load)|load limit) of (.+)`, true],
  [`(?:does|do|will|would) (.+?) have (?:any |good |a |much |high )*(?:tensile )?strength`, true],
  [`how much (?:tensile )?strength (?:does|do|will|would) (.+?) have`, true],
  [`(.+?)(?:'s)? (?:tensile|breaking) strength`, true],
  [`how ${QUALITY} (?:is|are|was|would|will) (.+?)(?: (?:be|really|outside|outdoors))*`, false],
  [`(?:is|are|will|would) (.+?) (?:be )?(?:really )?(?:${QUALITY}|strong enough)(?: (?:outside|outdoors|enough))*(?: (?:against|in|to|for) .*)?`, false],
  [`(?:will|would|can|could|does|do|how (?:will|would|does|do|can)) (.+?) (?:be able to |really |ever |still )*${DOES}(?: (?:together|apart|outside|outdoors|for|in|on|up|when|if|under|against|with|the|being|hit|by|a|my|${AGENTS}))*`, false],
  [`(?:how|what) (?:will|would|does|do|is|are|can|could|might) ${AGENTS} (?:going to )?(?:affect|do to|damage|change|hurt|weaken|mean for|impact|influence|break|destroy) (.+)`, false],
  [`how (?:is|are|will|would|does|do|can) (.+?) (?:be |get )?(?:affected|damaged|changed|weakened|impacted|broken|hurt|destroyed) (?:by |in |from )?${AGENTS}`, false],
  [`(?:what(?:'s| is| are) )?(?:the )?(?:effects?|impact) of ${AGENTS} on (.+)`, false],
  [`what (?:happens|would happen|will happen) to (.+?) (?:in|under|when|if|outside|outdoors|from|with)(?: (?:it is|it's|left|put|in|the|under|outside|outdoors|a|${AGENTS}))*`, false],
  [`how (?:much|many)(?: weight| load| force| kg| kilos| kilograms| pounds)? (?:can|could|will|would|does|do) (.+?) (?:hold|lift|carry|take|support|bear|handle|withstand)(?: up)?(?: (?:before|until) (?:it )?(?:breaks?|snaps?|breaking|snapping))?`, false],
  [`how long (?:will|would|does|do|can|could) (.+?) (?:last|survive|hold up|stay strong)(?: (?:outside|outdoors|for|in|the|${AGENTS}))+`, false],
  [`(?:run )?(?:a |the )?(?:strength|tensile|weather|wind|outdoor|stress|durability|sun|real[- ]world|real[- ]life)(?: and (?:strength|weather|wind|sun))? ?(?:tests?|testing|simulations?) (?:of|on|for|with) (.+)`, false],
  // In water is what the box of atoms is for.
  [`(?!simulate .* (?:in|under) (?:\\w+ )?water$)(?:test|simulate|try|put|hang) (.+?) (?:outside|outdoors|(?:in|against|under) ${AGENTS}|up)(?: (?:outside|outdoors))?`, false],
];
const WHOLE = (form: string) => new RegExp(`^${form}$`, 'i');
const named = NAMED.map(([form, strength]) => [WHOLE(form), strength] as const);
const PULL = WHOLE('(?:pull|stretch|snap|tear|break)(?: on)? (.+?)(?: (?:apart|until (?:it )?(?:breaks|snaps)|to (?:its )?(?:breaking point|destruction|pieces)|by its ends|again|in half))+');
const ONLY = new RegExp(`^${THIS}$`, 'i');
const clean = (name: string) => name.replace(/^(?:the |my |some |an? |of |piece of |strand of |line of |thread of |bit of |length of )+/i, '').replace(/(?:,| and| so| be| to| in| on| of)+$/i, '').trim();

/** `here` is whether the strength of something is on the screen or could be, and `open` whether it is that which is looked at. */
export function askedOutside(text: string, here: boolean, open: boolean): OutsideAsked | null {
  const at = placeIn(text);
  // What "outside" can be said of, the Moon can. With nothing else said, what is open goes there.
  if (at === null) return outsideOf(text, here, open);
  const moved = /^(?:(?:(?:now|and|ok|okay|please|can you|could you|so)\b ?)*(?:put|take|move|try|test|do|run|hang|show|send|bring)?(?: me)?(?: (?:it|this|that|them|the (?:line|thread|test|weights?)))?(?: (?:again|there|back|up|instead))*|(?:what|how) (?:about|if)(?: (?:it|this|that) (?:is|was|were|hangs?))?|what (?:happens|would happen)(?: to (?:it|this|that))?|(?:how (?:much|many) )?(?:would|will|does|can) (?:it|this|that) hold)[?.! ]*$/i.test(at.rest);
  const given = weatherIn(text).given;
  if (moved) return here ? { do: 'tell', name: null, given } : null;
  const it = outsideOf(text, here, open) ?? outsideOf(`${at.rest.replace(/[?.!\s]+$/, '')} outside`, here, open) ?? outsideOf(at.rest, here, open);
  // "Is there water on Mars" is about Mars, whatever is open.
  if (it === null || ('name' in it && it.name === null && !/\b(?:it|this|that|them|lines?|threads?|ropes?|w(?:ei|ie)ghts?|hold|hang)\b/i.test(at.rest))) return null;
  return 'given' in it ? { ...it, given } : it.do === 'test' ? { ...it, words: it.words.replace(/ outside$/i, '') + (at.place === 'sea' ? ' in water' : ' outside'), ...(at.place === 'earth' ? {} : { place: at.place }) } : it;
}
function outsideOf(text: string, here: boolean, open: boolean): OutsideAsked | null {
  const said = tidy(text);
  if (said.length > 180) return null;
  const who = (words: string): string | null | undefined => { const name = clean(words); if (ONLY.test(words.trim()) || ONLY.test(name)) return here ? null : undefined; return materialNamed(name) === null ? undefined : name; };

  const two = /^(?:is|are) (.+?) (?:stronger|tougher|stretchier|weaker|stiffer|better|lighter|as strong|as tough)(?: outside| in the sun| in the wind)? (?:than|as) (.+)$/i.exec(said) ?? /^(?:what(?:'s| is)|which(?: one)? is) (?:stronger|tougher|stretchier|better outside|stiffer)[,:]? (.+?) or (.+)$/i.exec(said) ?? /^how (?:strong|tough) (?:is|are) (.+?) (?:compared (?:to|with)|against|next to|beside|versus|vs\.?) (.+)$/i.exec(said) ?? /^(?:compare )?(?:the )?strength of (.+?) (?:compared (?:to|with)|against|and|with|versus|vs\.?) (.+)$/i.exec(said);
  if (two?.[1] !== undefined && two[2] !== undefined) {
    const [one, other] = [clean(two[1]), clean(two[2])].map((name) => (materialNamed(name) === null ? null : name));
    if (one != null && other != null) return { do: 'versus', one, two: other };
  }
  const like = /^(?:what(?:'s| is| are)|which(?: \w+)? is|find(?: me)?|give me|is there|name)?\s*(?:a |an |the |any |something )*(?:(?:closest|nearest|best|cheapest|cheap|cheaper|most similar|good|strongest|reliable|affordable)(?:,| and| but)? ?)*(?:things?|materials?|chemicals?|fibres?|fibers?|alternatives?|substitutes?|replacements?|match(?:es)?|equivalents?)?(?: that is| that's)? ?(?:closest|nearest|similar|most like|like|to|for|of)+(?: to)? (?:actual |real |natural )?(.+)$/i.exec(said);
  if (like?.[1] !== undefined && /closest|nearest|similar|alternativ|substitut|replac|match|equivalent|(?:material|thing|chemical|fib\w+) .*like/i.test(said)) { const name = clean(like[1]); if (materialNamed(name) !== null) return { do: 'like', name }; }

  if (/^(?:(?:open|start|run|do|go to|launch|where(?:'s| is)|find|i (?:can't|cannot) find)(?: up)? )?(?:an? |the |my )?(?:real[- ]world|strength(?: and weather)?) ?(?:tests?|testing|simulation)(?: (?:button|screen|page|tab|mode|thing))?$/i.test(said)) return here ? { do: 'tell', name: null, given: {} } : { do: 'open' };
  const real = '(?:in the (?:real|actual) world|in (?:a )?real[- ]world (?:test|conditions)|real[- ]world)';
  const mine = new RegExp(`^(?:run |do )?(?:a |the )?(?:real[- ]world )?(?:test|testing)(?: (?:of|on|for))? (?:my |the |this |that )?(?:saved )?(.*?) ?(?:experiments?|simulations?)(?: (?:outside|outdoors|${real}|(?:in|against|under) ${AGENTS}))*$`, 'i').exec(said);
  if (mine !== null && (/real|outside|outdoors/i.test(said) || new RegExp(`\\b(?:in|against|under) ${AGENTS}$`, 'i').test(said))) { const name = (mine[1] ?? '').trim(); return /^(?:|this|that|it|current|last|open)$/i.test(name) && here ? { do: 'tell', name: null, given: {} } : { do: 'saved', name }; }
  // Said in so many words, it may be of anything there is.
  const any = new RegExp(`^(?:run |do )?(?:a |the )?real[- ](?:world|life) (?:tests?|testing|simulation) (?:of|on|for|with) (.+)$`, 'i').exec(said)?.[1] ?? new RegExp(`^(?:test|try out|simulate) (.+?) ${real}$`, 'i').exec(said)?.[1] ?? new RegExp(`^test ((?:an? |my |the |some |\\d).+? (?:outside|outdoors|(?:in|against|under) (?:an? |the )?(?:${AGENTS}|hurricane|storm|gale|breeze|desert|freezing cold|\\d.*wind).*))$`, 'i').exec(said)?.[1] ?? new RegExp(`^what (?:happens|would happen|will happen) to (.+? (?:(?:left |put |if it is |if i leave it )?(?:outside|outdoors)|in ${AGENTS}))$`, 'i').exec(said)?.[1];
  if (any !== undefined && !ONLY.test(any.trim())) {
    const bare = clean(bared(weatherIn(any).rest));
    const asks = /^what/i.test(said);
    // A question may be about anything, so it has to be of something that is known here. A test was asked for in so many words.
    const mine_ = asks ? typeof profileKept(bare) === 'object' && profileKept(bare) !== null : !/^(?:code|app|website|site|api|mic|microphone|camera|connection|button|link|sound|wi-?fi|internet|voice|speakers?)\b/i.test(bare);
    if (bare !== '' && !ONLY.test(bare) && materialNamed(bare) === null && mine_) return { do: 'test', words: any };
  }
  const pull = PULL.exec(said)?.[1];
  if (pull !== undefined) { const name = who(pull); if (name !== undefined) return { do: 'pull', name }; }
  const better = /^(?:how (?:can|could|do|would|should) (?:i|you|we)|what (?:can|could|should) (?:i|you|we) do to|how to) (?:make|get|keep|help|stop) (.+?) (?:from )?(?:to )?(?:be )?(?:stronger|tougher|last(?: longer)?(?: outside| outdoors)?|survive(?: longer)?(?: outside| outdoors)?|weather ?proof|from snapping|snapping|breaking|degrading)$/i.exec(said)?.[1];
  if (better !== undefined) { const name = who(better); if (name !== undefined) return { do: 'improve', name }; }

  const weights = /^(?:(?:how|where) (?:do|can|would|could|should) (?:i|you|we) |where is the (?:button|place) to |let me |let's |i (?:want|need|would like|'d like) to |(?:can|could) (?:i|you|we) )?(?:add|hang|put|attach|test|try|place)(?: (?:some|more|any|different|a|the|it with))* w(?:ei|ie)ghts?(?: (?:on|onto|to|from|with) (?!(?:see|find|test|check|know|measure)\b)(.+?))?(?:,? (?:to|and|so(?: that)?(?: i can)?) (?:see|find out|test|check|know|measure)\b.*)?$/i.exec(said);
  if (weights !== null) { const name = weights[1] === undefined ? (here ? null : undefined) : who(weatherIn(weights[1]).rest); if (name !== undefined) return { do: 'tell', name, given: weights[1] === undefined ? {} : weatherIn(weights[1]).given, weighs: 'set' }; }

  const { given, rest } = weatherIn(said);
  const only = Object.keys(given).every((one) => one === 'load' || one === 'thick');
  const onto = given.load === undefined || !only ? null : /^(?:now )?(hang|put|add|attach|try|place|load)( another)?(?: (?:a|an|more))?(?: (?:on|onto|from|to) (.+))?$/i.exec(rest);
  // "On it" goes with the weight, and is gone from the rest by now.
  const ours = onto !== null && onto[3] === undefined && (open || (here && /\b(?:on|onto|from|to) (?:it|this|that)\b/i.test(said)));
  if (onto !== null && (ours || onto[3] !== undefined)) { const name = onto[3] === undefined ? null : who(onto[3]); if (name !== undefined) return { do: 'tell', name, given, weighs: /^add$/i.test(onto[1] ?? '') || onto[2] !== undefined || /\bmore\b/i.test(said) ? 'add' : 'set' }; }
  const heavy = only && /^(?:and )?how (?:much|many|heavy)\b.*\b(?:hold|lift|carry|support|bear|take|withstand)\b/i.test(said);
  const has = Object.keys(given).length > 0;
  for (const words of has ? [said, rest] : [said]) for (const [form, strength] of named) {
    const found = form.exec(words)?.[1];
    if (found === undefined) continue;
    // "How strong is 2 mm nylon": the size is in the name, and is taken out of it.
    const bare = weatherIn(found).rest;
    for (const one of [found, bare]) { const name = who(one); if (name !== undefined) return { do: 'tell', name, given, ...(heavy ? { weighs: 'set' as const } : {}) }; }
    const name = clean(bare);
    if (strength && /tensile|breaking/i.test(said) && /^[a-z0-9][a-z0-9 ,'()+-]{2,40}$/i.test(name) && name.split(' ').length <= 4 && !ONLY.test(name)) return { do: 'find', name, given };
  }
  // "Test petrol outside", and anything else that there are figures for.
  const plain = /^(?:test|try|put) (.+?) (?:outside|outdoors)$/i.exec(said)?.[1];
  if (plain !== undefined && !ONLY.test(plain)) { const it = profileKept(clean(bared(weatherIn(plain).rest))); if (it !== null && typeof it === 'object') return { do: 'test', words: `${plain} outside` }; }
  // "What about in a storm?", "make it 5 mm thick", with one of them in front of them.
  if (open && has && /^(?:(?:and|what|how|if|about|make|set|try|put|leave|hang|add|use|when|with|i|you|we|it|it's|is|was|were|be|there|the|that|this|a|of|to|in|on|at|from|left|only|now|then|instead|line|wind|weight|weather|sun|thick|long|outside|outdoors|had|were|gets?|got|turn|up|down|blows?|for|while|and|same)\b[ ,]*)*$/i.test(rest)) return { do: 'tell', name: null, given };
  return null;
}
