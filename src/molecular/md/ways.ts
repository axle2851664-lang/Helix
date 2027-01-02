import type { Conditions } from '../real/conditions.js';
import { kept, LIMITS, USUAL, type How } from './world.js';

/** All that can be chosen of how something is run: of its box of atoms, and of its glass. What is left out is as usual. */
export type Ways = Partial<Omit<How, 'seconds' | 'beside'>> & { readonly care?: Care } & Partial<Pick<Conditions, 'mixing' | 'grain'>>;
/** How long is spent on it, and how many times it is done again to see whether it comes out the same. */
export type Care = 'quick' | 'usual' | 'best';
export const CARE: Readonly<Record<Care, Pick<How, 'seconds' | 'beside'>>> = { quick: { seconds: 20, beside: 0 }, usual: { seconds: USUAL.seconds, beside: USUAL.beside }, best: { seconds: 165, beside: 3 } };
export const PRESSURES: ReadonlyArray<readonly [label: string, atm: number]> = [['Ordinary air', 1], ['Pressure cooker', 2], ['100 m under the sea', 11], ['Gas bottle', 200], ['Bottom of the ocean', 1_100], ['Crushing, 10,000 atm', 10_000]];
export const FIELDS: ReadonlyArray<readonly [label: string, field: number]> = [['None', 0], ['Strong, 0.1 V/nm', 0.1], ['Very strong, 0.5 V/nm', 0.5]];

export const howOf = (ways: Ways = {}): How => kept({ ...CARE[ways.care ?? 'usual'], ...Object.fromEntries((['celsius', 'atm', 'much', 'field'] as const).filter((key) => ways[key] !== undefined).map((key) => [key, ways[key]])) });
/** The other way about, for one that was run and is to be run again. */
export const waysOf = (how: How): Ways => ({ celsius: how.celsius, atm: how.atm, much: how.much, field: how.field, care: how.seconds < 40 ? 'quick' : how.seconds > 100 ? 'best' : 'usual' });
/** Only what there is sense in, out of storage or a model. */
export function soundWays(it: unknown): Ways | undefined {
  if (typeof it !== 'object' || it === null) return undefined;
  const given = it as Record<string, unknown>;
  const of = <T extends string>(key: string, all: readonly T[]) => (all.includes(given[key] as T) ? { [key]: given[key] as T } : {});
  const size = (key: 'celsius' | 'atm' | 'field') => (typeof given[key] === 'number' && Number.isFinite(given[key]) ? { [key]: Math.min(LIMITS[key][1], Math.max(LIMITS[key][0], given[key])) } : {});
  const all: Ways = { ...size('celsius'), ...size('atm'), ...size('field'), ...of('much', ['one', 'some', 'lots']), ...of('care', ['quick', 'usual', 'best']), ...of('mixing', ['still', 'stirred', 'shaken']), ...of('grain', ['fine', 'grains', 'lumps']) };
  return Object.keys(all).length === 0 ? undefined : all;
}

const ATM: ReadonlyArray<readonly [RegExp, number]> = [[/^atm/i, 1], [/^k ?bar/i, 987], [/^bar/i, 0.987], [/^psi/i, 0.068], [/^kpa/i, 0.00987], [/^mpa/i, 9.87], [/^gpa/i, 9_870]];
/** What was said of how to run it, taken out of the words so that what is left says only what. */
export function waysIn(text: string): { readonly ways: Ways; readonly rest: string } {
  let rest = ` ${text.replace(/\u2019/g, "'")} `;
  const ways: { -readonly [K in keyof Ways]: Ways[K] } = {};
  const take = (form: RegExp, use: (match: RegExpExecArray) => void): boolean => { const match = form.exec(rest); if (match === null) return false; use(match); rest = `${rest.slice(0, match.index)} ${rest.slice(match.index + match[0].length)}`; return true; };
  const N = '(-?\\d[\\d,]*(?:\\.\\d+)?)';
  const number = (said: string) => Number(said.replace(/,/g, ''));
  take(new RegExp(`,? ?\\b(?:and |at |under |with )+(?:a pressure of |about )?${N} ?(atm\\b|atmospheres?\\b|k ?bars?\\b|bars?\\b|psi\\b|[kmg]pa\\b)(?: (?:of )?pressure)?`, 'i'), ([, n = '1', unit = 'atm']) => { ways.atm = number(n) * (ATM.find(([form]) => form.test(unit))?.[1] ?? 1); });
  if (ways.atm === undefined) take(new RegExp(`,? ?\\b(?:at )?${N} ?(m|met(?:re|er)s?|km|kilomet(?:re|er)s?) (?:under ?water|under the sea|deep)\\b`, 'i'), ([, n = '1', unit = 'm']) => { ways.atm = 1 + (number(n) * (/^k/i.test(unit) ? 1_000 : 1)) / 10; });
  if (ways.atm === undefined) take(/,? ?\b(?:at|on) the bottom of the (?:sea|ocean)\b|,? ?\bin the deep(?:est)? (?:sea|ocean)\b/i, () => { ways.atm = 1_100; });
  if (ways.atm === undefined) take(/,? ?\b(?:under|at) (?:very |really )?(?:high|extreme|huge|great) pressure\b/i, () => { ways.atm = 1_000; });
  take(new RegExp(`,? ?(?:\\band )?\\b(?:at|heated to|cooled to|warmed to) (?:about )?(?:a temperature of )?${N} ?(?:(?:\u00b0|degrees?|deg) ?)?(c|celsius|centigrade|f|fahrenheit|k|kelvins?)\\b|,? ?\\b(?:at|heated to|cooled to|warmed to) (?:about )?${N} ?(?:\u00b0|degrees?|deg)`, 'i'), ([, a, unit = 'c', b]) => { const t = number(a ?? b ?? '25'); ways.celsius = /^f/i.test(unit) ? ((t - 32) * 5) / 9 : /^k/i.test(unit) ? t - 273.15 : t; });
  if (ways.celsius === undefined) take(/\b(boiling|hot|warm|cold|ice[- ]cold|icy|freezing) (?=(?:water|oil|milk|ethanol|alcohol|acetone|vinegar)\b)/i, ([, word = '']) => { ways.celsius = /^boil/i.test(word) ? 99 : /^hot/i.test(word) ? 70 : /^warm/i.test(word) ? 40 : 4; });
  take(/,? ?\b(?:in|under|with) an? (?:(?:very )?strong )?electric(?:al)? field(?: of (\d+(?:\.\d+)?) ?v(?:olts?)?(?: ?\/ ?| (?:per|an?) )(?:nm|nanomet(?:re|er))\b)?/i, ([, n]) => { ways.field = n === undefined ? 0.2 : Number(n); });
  take(/,? ?\b(?:and )?(?:as accurate(?:ly)? as (?:possible|you can|it gets)|(?:more|most|very|really|super|extra) (?:accurate|precise|careful)(?:ly)?|accurately|precisely|carefully|for (?:much )?longer|for (?:as long as (?:possible|you can)|three minutes|3 minutes)|take your time)\b/i, () => { ways.care = 'best'; });
  if (ways.care === undefined) take(/,? ?\b(?:as )?(?:quick|fast)(?:ly)?(?: as (?:possible|you can))?\b/i, () => { ways.care = 'quick'; });
  take(/\b(?:lots of|a lot of|plenty of|loads of|many molecules of|concentrated)\b ?/i, () => { ways.much = 'lots'; });
  if (ways.much === undefined) take(/\b(?:one|a single|just one|only one) (?:molecule|chain|piece) of\b ?/i, () => { ways.much = 'one'; });
  return { ways: soundWays(ways) ?? {}, rest: Object.keys(ways).length === 0 ? text : rest.replace(/\s+/g, ' ').replace(/,? and (?=and |$)|,? and\s*$/gi, ' ').replace(/ ([,.?!])/g, '$1').replace(/\ba (?=simulation)/i, 'a ').trim() };
}

const big = (n: number) => Math.round(n).toLocaleString('en-GB');
/** "60 °C, 1,100 atmospheres". Only what is not as usual, unless all of it is wanted. */
export function sayHow(how: How, all = false): string {
  return [
    all || Math.round(how.celsius) !== USUAL.celsius ? `${Math.round(how.celsius)} \u00b0C` : '', all || how.atm > 1.01 ? (how.atm < 1.01 ? 'ordinary air pressure' : `${big(how.atm)} atmospheres`) : '',
    how.field > 0 ? `an electric field of ${how.field} V/nm` : '', how.much === 'one' ? 'one of it by itself' : how.much === 'lots' ? 'a lot of it' : '',
  ].filter((one) => one !== '').join(', ');
}
/** Where something boils when it is pressed on so hard (Clausius and Clapeyron, with Trouton's rule for the heat it takes). */
export const boilsAt = (boils: number, atm: number): number => { const share = 1 - (8.314 * Math.log(Math.max(1, atm))) / 88; return share <= 0.35 ? Infinity : (boils + 273.15) / share - 273.15; };
