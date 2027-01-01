import type { Fact } from '../pubchem.js';
import { concern } from '../safety.js';
import type { Matter } from './matter.js';

/**
 * Something that is not kept here, made out from its record.
 *
 * PubChem has how much of nearly everything goes into water, put in as many ways
 * as there were people to write it down. What is read is only what is plainly of
 * water, with a figure. A figure "greater than" is not one, and a figure for
 * alcohol is not for water. Where the record goes against itself, nothing is
 * taken from it.
 */
const N = String.raw`\[?(\d[\d,]*(?:\.\d+)?)\]?(?:\s*[xX\u00d7]\s*10\s*[\^+]*\s*(-?\d+))?`;
const T = String.raw`(-?\d+(?:\.\d+)?)\s*(?:\u00b0|\u00ba|deg|degrees)?\s*([CF])\b`;
const AT = String.raw`(?:[^.;]{0,24}?(?:at|@|\()\s*(?:at |about )*\s*${T})?`;
const OTHER = /alcohol|\balc\b|ethanol|methanol|ether\b|acetone|acetate|chloroform|benzene|dmso|sulfoxide|hexane|octanol|glycerol|glycol|glycerin|pyridine|\boils?\b|solvents?|buffer|\bacid\b|hcl|naoh|ph \d|hydrochloride|(?:calcium|ammonium|sodium) salt/i;
const degrees = (n: string | undefined, unit: string | undefined) => (n === undefined ? null : unit?.toUpperCase() === 'F' ? ((Number(n) - 32) * 5) / 9 : Number(n));
const worth = (n: string, power: string | undefined) => Number(n.replace(/,/g, '')) * 10 ** Number(power ?? 0);

export interface Taken { /** Celsius, or null where it is not said. */ readonly at: number | null; /** Grams to 100 g of water. */ readonly grams: number }
/** So much in a litre of the solution. The solid takes up room, so there is less than a litre of water in it. */
const ofSolution = (each: number) => (each < 100 || each >= 1_000 ? each / 10 : (100 * each) / (1_000 - 0.62 * each));
const percent = (share: number) => (100 * share) / (100 - share);
export interface Read { readonly taken: readonly Taken[]; readonly mixes: boolean; readonly none: boolean; /** It does not dissolve in water but is changed by it. */ readonly reacts: boolean }
export function readSolubility(texts: readonly string[]): Read {
  const taken: Taken[] = [];
  let [mixes, none, reacts] = [false, false, false];
  const take = (grams: number, t?: string, unit?: string) => { const at = degrees(t, unit); if (Number.isFinite(grams) && grams > 0 && grams < 2_000 && (at === null || (at > -5 && at < 105))) taken.push({ at, grams }); };
  for (const whole of texts) {
    const text = whole.replace(/\s+/g, ' ').replace(/\((?:NTP|NIOSH|EPA|USCG)[^)]*\)/g, '').replace(/(\d)e([+-]\d+)/gi, '$1X10$2').trim();
    if (/^reaction$|: reaction\b|\breacts\b|decompos\w+ (?:violently |rapidly |slowly )?(?:by|in|with) (?:cold |hot )?water|hydroly[sz]es|violent/i.test(text)) reacts = true;
    // "Solubility in water (g/L): 22.7 (0 C); 24.26 (25 C)".
    const table = /water[^:]{0,20}\((m?g)\/(100 ?(?:ml|g)|l)\)\s*:\s*(.+)/i.exec(text);
    if (table !== null) { for (const one of table[3]!.matchAll(new RegExp(String.raw`(\d+(?:\.\d+)?) ?\(${T}\)`, 'g'))) { const n = Number(one[1]) * (/^m/i.test(table[1]!) ? 1e-3 : 1); take(/^100/.test(table[2]!) ? n : ofSolution(n), one[2], one[3]); } continue; }
    let ofWater = false;
    for (const part of text.split(/;|\n|\.(?= [A-Z])/)) {
      const wet = /water/i.test(part);
      const other = OTHER.test(part);
      ofWater = !other && (wet || ofWater);
      if (/\bmiscible\b/i.test(part) && !/immiscible|not miscible/i.test(part) && (wet || !other)) mixes = true;
      if (/^(?:practically |almost |nearly |essentially )?insol(?:uble|\.)?(?: in (?:cold |hot )?water)?[ .]*$|insol(?:uble)? in (?:cold )?water/i.test(part.trim())) none = true;
      if (/greater than|less than|[<>\u2265\u2264]|\d+ to \d+(?:\.\d+)? ?m?g|mean of the results/i.test(part)) continue;
      // "1 g dissolves in 38.5 mL at 18 C, in 56.7 mL at 0 C", "1 g/2.8 mL water", "soluble in 2.6 parts water at 0 C".
      const each = /(?:\bone|(?<![\d.,])1(?:\.0)?) ?(?:g|gm|gram)\b/i.test(part);
      const parts = /in (?:about )?(\d+(?:\.\d+)?) parts?(?: of)?(?: cold)? water/i.test(part);
      if (each || parts) {
        const by = each ? new RegExp(String.raw`(?:in|\/) ?(?:about )?(\d+(?:\.\d+)?) ?m?l\b( [a-z]+(?: water)?)?(?: (?:at|@)(?: about)? ${T})?`, 'gi') : new RegExp(String.raw`in (?:about )?(\d+(?:\.\d+)?) parts?(?: of)?( cold)? water(?: (?:at|@) ${T})?`, 'gi');
        // The first may be of alcohol, and what follows it too.
        for (const one of part.matchAll(by)) { if (/boiling/i.test(one[2] ?? '')) take(100 / Number(one[1]), '100', 'C'); else if (!OTHER.test(one[2] ?? '') && (wet || !other)) take(100 / Number(one[1]), one[3], one[4]); }
        continue;
      }
      if (other && !wet) continue;
      let hit = new RegExp(String.raw`g ?\/ ?(100 ?ml|100 ?g|l)(?: at ${T})?: ?${N}`, 'i').exec(part);
      if (hit !== null) { const n = worth(hit[4]!, hit[5]); take(/^l/i.test(hit[1]!) ? ofSolution(n) : n, hit[2], hit[3]); continue; }
      hit = new RegExp(String.raw`(?:at ${T}: ?)(\d+(?:\.\d+)?) ?%`, 'i').exec(part);
      if (hit !== null && ofWater) { take(percent(Number(hit[3])), hit[1], hit[2]); continue; }
      hit = new RegExp(String.raw`(\d+(?:\.\d+)?) ?%(?: ?\(?w(?:t)?\/w(?:t)?\)?)?(?: in water)? (?:at|@) ${T}`, 'i').exec(part);
      if (hit !== null && ofWater && Number(hit[1]) < 95) { take(percent(Number(hit[1])), hit[2], hit[3]); continue; }
      hit = new RegExp(String.raw`${N}\s*(ug|\u00b5g|mg|g|gm)\s*(?:\/|per|in)\s*(100 ?(?:ml|g|cc)|dl|l(?:iter)?|ml|kg|g)\b${AT}`, 'i').exec(part);
      if (hit === null) continue;
      const [, n = '0', power, unit = 'mg', per = 'l', t, scale] = hit;
      const mass = worth(n, power) * (/^mg/i.test(unit) ? 1e-3 : /^[u\u00b5]g/i.test(unit) ? 1e-6 : 1);
      take(/^100|^dl/i.test(per) ? mass : /^g/i.test(per) ? mass * 100 : /^kg/i.test(per) ? mass / 10 : ofSolution(mass * (/^ml/i.test(per) ? 1_000 : 1)), t, scale);
    }
  }
  return { taken, mixes, none, reacts };
}
const middle = (all: readonly number[]) => [...all].sort((a, b) => a - b)[Math.floor((all.length - 1) / 2)]!;
export interface Curve { readonly holds: ReadonlyArray<readonly [number, number]>; /** Known at one temperature only. */ readonly guessed: boolean; /** How many times larger the largest figure near room temperature is than the smallest. */ readonly apart: number; readonly figures: number }
/** One figure for each temperature: the middle one, since a slip of a decimal is never in the middle. */
export function curve(taken: readonly Taken[]): Curve | null {
  if (taken.length === 0) return null;
  const said = taken.filter((one): one is Taken & { at: number } => one.at !== null);
  const room = said.filter((one) => one.at >= 15 && one.at <= 31);
  const near = [...room, ...taken.filter((one) => one.at === null)].map((one) => one.grams);
  const apart = near.length < 2 ? 1 : Math.max(...near) / Math.min(...near);
  const base = room.length > 0 ? room.map((one) => one.grams) : near.length > 0 ? near : said.map((one) => one.grams);
  const mid = middle(base);
  const more = { apart, figures: taken.length };
  const points = new Map<number, number[]>(base === near || room.length > 0 || near.length > 0 ? [[22, base]] : []);
  for (const one of said) { if (room.includes(one) || one.grams > mid * 40 || one.grams < mid / 40) continue; const at = Math.round(one.at / 5) * 5; points.set(at, [...(points.get(at) ?? []), one.grams]); }
  const holds = [...points].map(([at, all]) => [at, middle(all)] as const).sort((a, b) => a[0] - b[0]);
  if (holds.length > 1 && holds.at(-1)![0] - holds[0]![0] >= 20) return { holds, guessed: false, ...more };
  const [at, grams] = holds[0]!;
  // Most things double in 30 to 40 degrees. It is said that this was taken for granted.
  return { holds: [[Math.max(0, at - 20), grams * 0.67], [at, grams], [at + 35, grams * 2]], guessed: true, ...more };
}
/** How fast it spreads in water, from its weight. Within a tenth for urea, glucose and sugar, which are measured. */
export const spreadOf = (mass: number): number => 1.38e-9 * (60 / mass) ** 0.57;

export interface Record_ {
  readonly title: string; readonly formula: string; readonly mass: number;
  /** Melting Point, Boiling Point, Density, Solubility. */
  readonly facts: readonly Fact[];
  /** Null when they could not be had, which is not the same as there being none. */
  readonly hazards: readonly Fact[] | null;
  /** The FDA lists it among what is put in food. */
  readonly food: boolean;
}
/** What its own label warns of, the worst of it. */
export const labelOf = (it: Pick<Record_, 'hazards'>): string[] => (it.hazards ?? []).filter((one) => one.what === 'Hazard' && SERIOUS.test(one.value) && Number(/\((\d+)[\d.]*% of reports\)/.exec(one.value)?.[1] ?? 100) >= 50).slice(0, 3).map((one) => one.value.replace(/ \([^)]*of reports\)/, ''));
const SERIOUS = /fatal|toxic|burns|eye damage|explo|fire|flammable|oxidi|gas|cancer|genetic|unborn|fertility|organs/i;
export function matterFrom(it: Record_, asked: string): Matter | null {
  if (concern(asked, it.title, it.formula) !== null) return null;
  const words = (what: string) => it.facts.filter((one) => one.what === what).map((one) => one.value);
  const figure = (what: string) => { for (const one of words(what)) { const hit = /(-?\d+(?:\.\d+)?)(?: ?(?:to|-) ?-?\d+(?:\.\d+)?)? ?[\u00b0\u00ba]? ?([CF])\b/.exec(one); if (hit !== null) return degrees(hit[1], hit[2]); } return null; };
  const [melts, boils] = [figure('Melting Point'), figure('Boiling Point')];
  const from = it.facts.filter((one) => one.what === 'Solubility');
  const { taken, mixes, none, reacts } = readSolubility(from.map((one) => one.value));
  // A gas, or one that water turns into something else. There is no dissolving of either to be timed.
  if (reacts || (boils !== null && boils < 20)) return null;
  const heavy = words('Density').map((one) => Number(/(\d\.\d+)/.exec(one)?.[1])).find((one) => one > 0.5 && one < 6) ?? null;
  const signal = it.hazards?.some((one) => one.what === 'Signal word') ?? true;
  const warns = labelOf(it);
  const base = { name: it.title.toLowerCase(), species: null, friendly: it.food && !signal && warns.length === 0, from: `PubChem (${[...new Set(from.map((one) => one.source.name))].slice(0, 2).join(', ') || 'its record'})`, ...(warns.length === 0 ? {} : { warns: [`On its label: ${warns.join('; ')}.`] }) };
  const line = curve(taken);
  if (melts !== null && melts < 18) return mixes ? { ...base, kind: 'liquid', density: (heavy ?? 1) * 1_000, mixes: true } : heavy !== null && (none || (line !== null && line.holds.every(([, grams]) => grams < 3))) ? { ...base, kind: 'liquid', density: heavy * 1_000, mixes: false } : null;
  const floats = heavy !== null && heavy < 1;
  if (line === null) return none ? { ...base, kind: 'insoluble', floats } : null;
  const room = line.holds.find(([at]) => at >= 15)?.[1] ?? 0;
  // "Insoluble", and 166 grams in a litre: two different things under one name.
  if ((none && room > 1) || line.apart > 30) return null;
  if (line.holds.every(([, grams]) => grams < 0.02)) return { ...base, kind: 'insoluble', floats };
  const doubts = [
    ...(line.figures === 1 ? ['It rests on a single figure for how much dissolves.'] : line.apart > 2 ? [`The figures for how much dissolves differ ${Math.round(line.apart)} times over, and I took the middle one.`] : []),
    ...(line.guessed ? ['I found how much dissolves near room temperature only, and took it to double for every 35 \u00b0C, as most things do.'] : []),
    ...(heavy === null ? ['I did not find how dense it is, and took a usual value.'] : []), ...(floats ? ['It floats, so this is for when stirring keeps it under.'] : []), 'How fast it spreads is from the size of its molecule.',
  ];
  return { ...base, kind: 'soluble', solid: { holds: line.holds, density: Math.max(1.05, heavy ?? 1.4), spread: spreadOf(it.mass), ...(room > 100 ? { syrup: 2 } : {}) }, taken: doubts.join(' '), shaky: line.figures === 1 || line.apart > 2 };
}
