import { likely, stretchedBy, type Material } from './materials.js';
import { placeOf, pullOn, WEIGHTS } from './places.js';
import { formOf, num, size, weigh } from './say.js';
import type { Trial } from './Trial.js';
import { BOUNDS, breaks, TIMES_SAFE, type Outlook, type Weather } from './weather.js';

/** A short piece of it held at the top, with a weight on its lower end. */
export interface Hanging {
  readonly kilos: number;
  /** What a weak piece of it, a usual one and the best of it go at, and what one could trust it with. In kilograms. */
  readonly weak: number; readonly most: number; readonly best: number; readonly safe: number;
  /** Of what a usual piece takes. Past 1 it has gone. */
  readonly used: number;
  /** Percent longer than it was. */
  readonly stretch: number;
  readonly snapped: boolean;
  /** Melted, or come apart in the wet: there is nothing to hang anything from. */
  readonly gone: boolean;
}
export function hanging(it: Material, out: Outlook, kilos: number, how: Pick<Weather, 'place' | 'celsius'> = { celsius: 20 }): Hanging {
  const G = pullOn(placeOf(how), how.celsius, WEIGHTS);
  const [weak, most, best] = out.breaks.map((one) => one / G) as [number, number, number];
  const gone = out.left.all < 0.02;
  const used = kilos <= 0 ? 0 : most <= 0 ? Infinity : kilos / most;
  const [s, e] = [likely(it.strength), likely(it.stretch)];
  return { kilos, weak, most, best, safe: weak / TIMES_SAFE, used, stretch: used >= 1 ? e : stretchedBy(s, e, likely(it.stiff))(used * s), snapped: used >= 1, gone };
}
/** One, two or five, and noughts. */
const round = (n: number) => { const ten = 10 ** Math.floor(Math.log10(n)); const lead = n / ten; return (lead >= 5 ? 5 : lead >= 2 ? 2 : 1) * ten; };
/** Weights that are worth adding to one that takes so much: a little, some, and a lot. */
export const stepsFor = (most: number): readonly number[] => (most > 0 ? [round(most / 50), round(most / 10), round(most / 3)] : []);
/** A weight as it was given, and not rounded to two figures as what is worked out is. */
export const heavy = (kg: number): string => { const [n, unit] = kg >= 1_000 ? [kg / 1_000, 'tonnes'] : kg >= 1 ? [kg, 'kg'] : kg >= 0.001 ? [kg * 1_000, 'g'] : [kg * 1e6, 'mg']; return `${Number(n.toPrecision(4))} ${unit}`; };
/** What is on it, to two figures where it was piled on and not given. */
export const onIt = (trial: Trial): string => (trial.roughly ? weigh : heavy)(trial.hung);
/** How thick it would have to be for even a weak piece to carry it five times over. Null where that is thicker than is tried here. */
export function thickFor(it: Material, how: Weather, kilos: number): number | null {
  const does = (thick: number) => breaks(it, { ...how, thick }, 'low') >= kilos * pullOn(placeOf(how), how.celsius, WEIGHTS) * TIMES_SAFE;
  const most: number = BOUNDS.thick[1];
  if (kilos <= 0 || !does(most)) return null;
  let [low, high] = [how.thick, most];
  for (let i = 0; i < 40; i += 1) { const m = (low + high) / 2; if (does(m)) high = m; else low = m; }
  // Two figures, and never thinner than it has to be.
  const figures = 10 ** (Math.floor(Math.log10(high)) - 1);
  return Math.min(most, Number((Math.ceil(high / figures - 1e-9) * figures).toPrecision(2)));
}
const ALIKE: ReadonlyArray<readonly [number, string]> = [[0.001, 'a paperclip'], [0.0045, 'a sheet of paper'], [0.06, 'an egg'], [0.18, 'an apple'], [0.45, 'a full can of soup'], [1, 'a litre of water'], [4.5, 'a cat'], [10, 'a bucket of water'], [23, 'a packed suitcase'], [70, 'a washing machine'], [1_500, 'a car']];
/** Something that weighs about as much, where there is one. */
export const alike = (kg: number): string | null => { const near = ALIKE.reduce((a, b) => (Math.abs(Math.log(b[0] / kg)) < Math.abs(Math.log(a[0] / kg)) ? b : a)); return Math.abs(Math.log(near[0] / kg)) < Math.log(1.4) ? near[1] : null; };

/** What is happening to it, in a line. */
export function hangSaid(trial: Trial): string {
  const { material, how, hanging: it } = trial;
  const one = `${size(how.thick)} ${material.form === 'solid' && how.thick < 5 ? 'strand' : formOf(material, how)}`;
  if (it.gone) return `There is nothing left of it to hang anything from. ${how.wet && material.wet < 0.1 ? material.rain : material.heat}`;
  if (it.kilos <= 0) { const like = alike(it.most); return `Nothing is on it yet. This ${one} should take about ${weigh(it.most)}${like === null ? '' : `, as much as ${like}`}.`; }
  if (it.snapped) return it.used < 1.05 ? `It snapped at about ${weigh(it.most)}. A weak piece goes at ${weigh(it.weak)}, and the best at ${weigh(it.best)}.` : `It snapped. ${onIt(trial)} is ${it.used >= 1.95 ? `about ${num(it.used)} times` : 'more than'} what this ${one} takes${it.kilos < it.best ? ', though the best of it would hold' : ''}.`;
  const share = it.used < 0.01 ? 'under 1%' : `about ${Math.min(99, Math.round(it.used * 100))}%`;
  const longer = it.stretch < 0.1 ? 'hardly stretches' : `stretches by ${num(it.stretch)}%`;
  return `It holds ${onIt(trial)}, which is ${share} of what it takes, and ${longer}. ${it.kilos <= it.safe ? 'You could trust it with that.' : it.kilos >= it.weak ? 'A weak piece of it would snap.' : 'It is more than I would trust it with for long.'}`;
}
export const HANG_SURE = 'This is a short piece pulled straight down, by figures for the material. A knot takes up to half off. Left hanging for hours, rubber and soft plastics go on stretching and snap at less. Never hang a person from it, or anything over one.';
export function sayHang(trial: Trial, aloud = false): string {
  const { hanging: it } = trial;
  const said = hangSaid(trial);
  const most = it.gone ? '' : `A weak piece of it goes at ${weigh(it.weak)}, a usual one at ${weigh(it.most)} and the best at ${weigh(it.best)}. I would trust it with ${weigh(it.safe)}.`;
  if (aloud) return `${said} ${most}`.trim().replace(/\bmm\b/g, 'millimetre').replace(/(\d) kg\b/g, '$1 kilos').replace(/(\d) mg\b/g, '$1 milligrams').replace(/(\d) g\b/g, '$1 grams');
  return [`**${said}**`, ...(most === '' ? [] : [most]), 'It is under **Hang weights** on the Molecular screen. Add weights with the buttons there, or tell me how much, such as \u201chang 50 g on it\u201d.', `_${HANG_SURE}_`].join('\n\n');
}
