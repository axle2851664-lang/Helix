/** How it is done, which in real life matters as much as what is done. */
export type Mixing = 'still' | 'stirred' | 'shaken';
export type Grain = 'fine' | 'grains' | 'lumps';
export interface Conditions {
  /** Of what is put in. */
  readonly grams: number;
  /** Of what it is put into. */
  readonly ml: number;
  readonly celsius: number;
  readonly mixing: Mixing;
  readonly grain: Grain;
}
export const USUAL: Conditions = { grams: 5, ml: 200, celsius: 22, mixing: 'stirred', grain: 'grains' };
export const LIMITS = { grams: [0.1, 500], ml: [10, 5_000], celsius: [1, 95] } as const;
const held = (value: number, [least, most]: readonly [number, number]) => Math.min(most, Math.max(least, value));
export const within = (it: Conditions): Conditions => ({ ...it, grams: held(it.grams, LIMITS.grams), ml: held(it.ml, LIMITS.ml), celsius: held(it.celsius, LIMITS.celsius) });

/** What a level spoon of it weighs, for the few whose spoons have been weighed. */
const SPOONS: ReadonlyArray<readonly [RegExp, number]> = [[/salt|chloride/i, 6], [/sugar|sucrose/i, 4.2], [/baking soda|bicarb|hydrogencarbonate/i, 4.6], [/xanthan|guar|gum/i, 2.7], [/starch|flour/i, 2.7], [/gelatin/i, 3.1]];
const NUMBERS: Readonly<Record<string, number>> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, half: 0.5, 'half a': 0.5 };
const N = '(\\d+(?:\\.\\d+)?|half an?|an?|one|two|three|four|five)';
const number = (text: string) => NUMBERS[text.toLowerCase()] ?? (/^half/i.test(text) ? 0.5 : Number(text));
const LIQUID = /\b(?:of )?(?:\w+ )?(?:water|vinegar|oil|alcohol|ethanol|milk|juice|acid|liquid)\b/i;

/** Whatever was said of how, taken out of the words so that what is left says only what. */
export function conditionsIn(text: string): { readonly given: Partial<Conditions>; readonly rest: string; /** "After two minutes", in seconds. */ readonly at: number | null } {
  let rest = ` ${text.replace(/\u2019/g, "'")} `;
  const given: { -readonly [K in keyof Conditions]?: Conditions[K] } = {};
  let at: number | null = null;
  const take = (form: RegExp, use: (match: RegExpExecArray) => void) => { const match = form.exec(rest); if (match !== null) { use(match); rest = `${rest.slice(0, match.index)} ${rest.slice(match.index + match[0].length)}`; } };
  take(new RegExp(`\\b(?:after|at|in|to) (?:about )?${N} (seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)\\b`, 'i'), ([, n = '1', unit = 's']) => { at = number(n) * (/^s/i.test(unit) ? 1 : /^m/i.test(unit) ? 60 : /^h/i.test(unit) ? 3_600 : 86_400); });
  take(/\b(?:at |to |heated to |warmed to |cooled to )?(-?\d+(?:\.\d+)?) ?(?:\u00b0|degrees?|deg)? ?(c|celsius|centigrade|f|fahrenheit)\b/i, ([, n = '20', unit = 'c']) => { given.celsius = /^f/i.test(unit) ? ((Number(n) - 32) * 5) / 9 : Number(n); });
  take(/\b(?:at |to |heated to |warmed to )(-?\d+(?:\.\d+)?) ?(?:\u00b0|degrees?|deg)(?! ?[cf])/i, ([, n = '20']) => { given.celsius = Number(n); });
  // A volume is of the liquid, and a weight is of the other, unless it is the liquid that was weighed.
  take(new RegExp(`\\b${N} ?(ml|millilit(?:er|re)s?|cl|l|lit(?:er|re)s?|cups?|glass(?:es)?|mugs?|bowls?|pints?)\\b(?: of)?`, 'i'), ([, n = '1', unit = 'ml']) => { given.ml = number(n) * (/^ml|^milli/i.test(unit) ? 1 : /^cl/i.test(unit) ? 10 : /^l/i.test(unit) ? 1_000 : /^cup/i.test(unit) ? 240 : /^glass|^mug/i.test(unit) ? 250 : /^pint/i.test(unit) ? 500 : 1_000); });
  take(new RegExp(`\\b${N} ?(kg|kilograms?|mg|milligrams?|g|grams?)\\b(?: of)?`, 'i'), ([, n = '1', unit = 'g']) => { const grams = number(n) * (/^k/i.test(unit) ? 1_000 : /^m/i.test(unit) ? 0.001 : 1); if (given.ml === undefined && LIQUID.test(rest.slice(0, 1).concat(rest.slice(rest.search(/\S/)).split(/ (?:in|into|with|to) /)[0] ?? ''))) given.ml = grams; else given.grams = grams; });
  take(new RegExp(`\\b${N} ?(?:heaped |level |big |small )?(teaspoons?|tsps?|tablespoons?|tbsps?|spoonfuls?|spoons?|pinch(?:es)?)\\b(?: of)?`, 'i'), ([, n = '1', unit = 'tsp']) => { const spoon = SPOONS.find(([what]) => what.test(text))?.[1] ?? 4; given.grams = number(n) * (/^tab|^tb/i.test(unit) ? spoon * 3 : /^pinch/i.test(unit) ? 0.4 : spoon); });
  take(/\b(boiling|very hot|hot|warm|lukewarm|room temperature|cold|ice[- ]?cold|iced?|chilled)\b(?= (?:water|vinegar|oil|milk|liquid|tea|coffee|glass|cup|\w+$)|\s*$)/i, ([, word = '']) => { given.celsius ??= /boil/i.test(word) ? 95 : /very hot/i.test(word) ? 80 : /^hot/i.test(word) ? 65 : /warm/i.test(word) ? 40 : /room/i.test(word) ? 22 : /ice|chill/i.test(word) ? 3 : 10; });
  take(/,?\s*\b(?:without (?:any )?(?:stirring|mixing|shaking)|(?:left |sitting |kept )?(?:leave (?:it|them) (?:alone|still|be|to stand)|un(?:stirred|mixed)|(?:to |standing |perfectly )?still|to (?:stand|sit)|alone))\b|\b(?:if|when) (?:i|you) (?:don't|do not|never) stir(?: it)?\b/i, () => { given.mixing = 'still'; });
  if (given.mixing === undefined) take(/,?\s*\b(?:and |while |with |if (?:i|you) |when (?:i|you) )?(?:(?:well |vigorously |constantly |hard )?(shak(?:e|en|ing)|shook|blend(?:ed|ing|er)?|whisk(?:ed|ing)?)|(?:well |vigorously |constantly |gently )?(?:stirr(?:ed|ing)|stir)|(?:keep |by )?stirring)(?: (?:it|them|well|hard|constantly))*\b/i, ([, hard]) => { given.mixing = hard === undefined ? 'stirred' : 'shaken'; });
  take(/\b(?:finely )?(?:powder(?:ed)?|ground(?: up)?|crush(?:ed)?(?: (?:it|them))?|grind(?: (?:it|them))?(?: up)?|fine|icing)\b/i, () => { given.grain = 'fine'; });
  if (given.grain === undefined) take(/\b(?:lumps? of|cubes? of|chunks? of|big (?:lumps?|crystals?|pieces?)(?: of)?|rock(?= salt)|whole)\b/i, () => { given.grain = 'lumps'; });
  return { given, at, rest: rest.replace(/\s+/g, ' ').replace(/ ([,.?!])/g, '$1').replace(/\b(in|into|with|to|of) (?:of )?(?=(?:in|into|with|to)\b)/gi, '').trim() };
}

/** No finer than it is known: 5 and not 4.9, 2.5 and not 2.3. */
const round = (n: number) => (n >= 5 ? Math.round(n) : n >= 2 ? Math.round(n * 2) / 2 : Math.round(n * 10) / 10).toString();
const some = (n: number, unit: string) => { const said = round(n); return `${said} ${unit}${said === '1' ? '' : 's'}`; };
/** As a person would say it: seconds, minutes, hours, days or years, and never picoseconds. */
export function lasting(seconds: number): string {
  if (!Number.isFinite(seconds)) return 'for ever, as far as anybody would notice';
  if (seconds < 1) return 'under a second';
  if (seconds < 90) return some(seconds, 'second');
  if (seconds < 90 * 60) return some(seconds / 60, 'minute');
  if (seconds < 36 * 3_600) return some(seconds / 3_600, 'hour');
  if (seconds < 60 * 86_400) return some(seconds / 86_400, 'day');
  if (seconds < 700 * 86_400) return some(seconds / (30.4 * 86_400), 'month');
  return some(seconds / (365.25 * 86_400), 'year');
}
/** "10 to 40 seconds". */
export function between(low: number, high: number): string {
  if (!Number.isFinite(high)) return Number.isFinite(low) ? `${lasting(low)} or more` : lasting(high);
  const [a, b] = [lasting(low), lasting(high)];
  if (a === b) return `about ${b}`;
  const [n, unit] = [a.split(' '), b.split(' ')];
  return n.length === 2 && unit.length === 2 && (n[1] ?? '').replace(/s$/, '') === (unit[1] ?? '').replace(/s$/, '') ? `${n[0]} to ${b}` : `${a} to ${b}`;
}
/** On a clock: 0:07, 12:30, 3:00:00. */
export function clock(seconds: number, most = seconds): string {
  if (most >= 3 * 86_400) return lasting(seconds);
  const s = Math.floor(seconds);
  const two = (n: number) => String(n).padStart(2, '0');
  return most >= 3_600 ? `${Math.floor(s / 3_600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : most < 10 ? `${seconds.toFixed(1)} s` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
const exact = (n: number) => (n >= 9.95 ? Math.round(n) : Math.round(n * 10) / 10).toString();
export const inWords = (it: Conditions, solid: boolean, liquid = 'water'): string => `${exact(it.grams)} g${solid ? ` as ${{ fine: 'a powder', grains: 'ordinary grains', lumps: 'lumps' }[it.grain]}` : ''}, ${it.ml >= 1_000 ? `${exact(it.ml / 1_000)} litre${it.ml === 1_000 ? '' : 's'}` : `${Math.round(it.ml)} ml`} of ${liquid} at ${Math.round(it.celsius)} \u00b0C, ${{ still: 'left still', stirred: 'stirred', shaken: 'shaken or whisked hard' }[it.mixing]}`;
