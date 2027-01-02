import { placeOf, PLACES, pullOn, WEIGHTS, type Place, type PlaceId } from './places.js';
import { likely, pullsBack, type Material } from './materials.js';

/**
 * A line of something, strung up outside.
 *
 * It hangs between two posts, a little slack. Its own weight, whatever is hung
 * from the middle and the wind all pull on it, and it stretches until it pulls
 * back as hard. The push of the wind is that on a round line (White's curve for
 * a cylinder), and how warm the sun makes it is what it takes up against what
 * the air takes away (Churchill and Bernstein). What sun, water and heat leave of
 * its strength is from what has been measured, and is the least sure part.
 */
export interface Weather {
  /** Millimetres through, and metres between the posts. */
  readonly thick: number; readonly long: number;
  /** Kilometres an hour, straight across it. */
  readonly wind: number;
  readonly celsius: number;
  /** In strong sun. Nought is new. */
  readonly months: number;
  readonly wet: boolean;
  /** Kilograms, in the middle. */
  readonly load: number;
  /** Where in the world, or off it. Nothing is the Earth. */
  readonly place?: PlaceId;
}
export const CALM: Weather = { thick: 2, long: 10, wind: 30, celsius: 20, months: 0, wet: false, load: 0 };
export const BOUNDS = { thick: [0.005, 50], long: [0.5, 300], wind: [0, 400], celsius: [-180, 470], months: [0, 240], load: [0, 5_000] } as const;
const held = (value: number, [least, most]: readonly [number, number]) => Math.min(most, Math.max(least, value));
export const weathered = (it: Weather): Weather => ({ ...(it.place === undefined || it.place === 'earth' || !(it.place in PLACES) ? {} : { place: it.place }), wet: placeOf(it).wet ?? it.wet, thick: held(it.thick, BOUNDS.thick), long: held(it.long, BOUNDS.long), wind: held(it.wind, BOUNDS.wind), celsius: held(it.celsius, BOUNDS.celsius), months: held(it.months, BOUNDS.months), load: held(it.load, BOUNDS.load) });

/** Of a cord, as much is fibre that pulls straight along it. The rest is air between them, and their slant. */
const CORD = 0.55;
/** How slack it is hung: this much of its span, at the middle. */
const SLACK = 0.03;
const kelvin = (c: number) => c + 273.15;
const air = (celsius: number, place: Place = PLACES.earth) => { const { density, thick, carries } = place.air(celsius); return { density, slip: density <= 0 ? Infinity : thick / density, carries }; };
/** How much of the wind's push a round line takes. White's fit, good until the flow round it breaks up. */
export const dragOf = (reynolds: number): number => (reynolds <= 0 ? 0 : reynolds > 3.5e5 ? 0.5 : 1 + 10 * reynolds ** (-2 / 3));
/** Newtons on each metre. */
export function push(thick: number, speed: number, celsius = 20, place: Place = PLACES.earth): number {
  const { density, slip } = air(celsius, place);
  const d = thick / 1_000;
  return speed <= 0 || density <= 0 ? 0 : 0.5 * density * speed ** 2 * dragOf((speed * d) / slip) * d;
}
/** Metres a second at which a piece let go of falls and gets no faster, lying across. */
export function falls(thick: number, density: number, celsius = 20, place: Place = PLACES.earth): number {
  // With nothing in the way there is no end to it.
  if (place.air(celsius).density <= 0) return Infinity;
  const weight = (density * 1_000 * pullOn(place, celsius, density) * Math.PI * (thick / 1_000) ** 2) / 4;
  let [low, high] = [0, 500];
  for (let i = 0; i < 60; i += 1) { const m = (low + high) / 2; if (push(thick, m, celsius, place) < weight) low = m; else high = m; }
  return (low + high) / 2;
}
/** Degrees that the noon sun makes it warmer than the air, if it takes up half of the light. */
export function sunned(thick: number, wind: number, celsius = 20, place: Place = PLACES.earth): number {
  const { slip, carries } = air(celsius, place);
  const d = thick / 1_000;
  const re = (Math.max(0.3, wind / 3.6) * d) / slip;
  const nu = 0.3 + (0.62 * Math.sqrt(re) * 0.71 ** (1 / 3)) / (1 + (0.4 / 0.71) ** (2 / 3)) ** 0.25 * (1 + (re / 282_000) ** (5 / 8)) ** (4 / 5);
  const away = (nu * carries) / d + 4 * 0.9 * 5.67e-8 * kelvin(celsius) ** 3;
  return (0.5 * place.sun) / (Math.PI * away);
}

/** What is left of its strength, and what took the rest. Each is 0 to 1. */
export interface Left { readonly sun: number; readonly wet: number; readonly heat: number; readonly rust: number; readonly all: number }
export type Side = 'low' | 'likely' | 'high';
const pick = (span: readonly [number, number], side: Side) => (side === 'low' ? span[0] : side === 'high' ? span[1] : likely(span));
/** Light goes about so far in (mm). Past that, the middle is in the shade of the outside. */
const DEEP = 0.3;
export function left(it: Material, how: Weather, side: Side = 'likely'): Left {
  const half = it.sun == null ? null : pick(it.sun, side) * Math.max(1, Math.sqrt(how.thick / DEEP));
  const place = placeOf(how);
  const sun = half === null ? 1 : 0.5 ** ((how.months * place.fades) / half);
  const wet = how.wet ? it.wet : 1;
  const warm = (how.celsius - 20) / (it.melts - 20);
  // What melts below an ordinary day is either there or it is not.
  const heat = it.melts <= 20 ? (how.celsius >= it.melts ? 0 : 1) : warm <= 0 ? 1 : Math.max(0, 1 - warm ** 1.3);
  const gone = it.rusts === undefined ? 0 : (2 * (side === 'low' ? it.rusts[1] : side === 'high' ? it.rusts[0] : likely(it.rusts)) * how.months * place.rusts) / 12 / 1_000;
  const rust = Math.max(0, 1 - gone / how.thick) ** 2;
  return { sun, wet, heat, rust, all: sun * wet * heat * rust };
}
/** Newtons that it breaks at, pulled straight. */
export function breaks(it: Material, how: Weather, side: Side = 'likely'): number {
  return pick(it.strength, side) * ((Math.PI * how.thick ** 2) / 4) * (it.form === 'fibre' && how.thick > 0.15 ? CORD : 1) * left(it, how, side).all;
}

export interface Strung {
  /** Newtons along it. */
  readonly tension: number;
  /** Newtons on each metre: of wind, and of its own weight. */
  readonly wind: number; readonly weight: number;
  /** Metres that the middle is out of line, and how far round it is swung, in degrees from straight down. */
  readonly out: number; readonly swing: number;
  /** Of what it can take. Past 1 it has gone. */
  readonly used: number;
}
export function strung(it: Material, how: Weather, side: Side = 'likely'): Strung {
  const { thick, long, load } = how;
  const place = placeOf(how);
  const [G, own] = [pullOn(place, how.celsius, WEIGHTS), pullOn(place, how.celsius, it.density)];
  const wind = push(thick, how.wind / 3.6, how.celsius, place);
  const fill = it.form === 'fibre' && thick > 0.15 ? CORD : 1;
  const area = ((Math.PI * thick ** 2) / 4) * fill;
  const weight = it.density * 1e-3 * area * own;
  const along = (weight * long ** 2) / 8 + (load * G * long) / 4;
  const across = (wind * long ** 2) / 8;
  const bends = Math.hypot(along, across);
  // A weight in the middle makes a corner, and a load all along it a curve.
  const corner = bends === 0 ? 0 : ((load * G * long) / 4) / (along + across);
  const extra = (y: number) => ((8 / 3) * (1 - corner) + 2 * corner) * (y / long) ** 2;
  const slack = (8 / 3) * SLACK ** 2;
  const share = left(it, how, side);
  const back = pullsBack(pick(it.strength, side), pick(it.stretch, side), pick(it.stiff, side));
  const pulls = (y: number) => back(Math.max(0, (extra(y) - slack) / (1 + slack))) * area * share.heat * share.wet;
  // Further out it is pulled less by what is on it, and pulls back more.
  let [low, high] = [1e-6, long * 6];
  for (let i = 0; i < 80; i += 1) { const m = (low + high) / 2; if (bends / m > pulls(m)) low = m; else high = m; }
  const out = (low + high) / 2;
  const tension = bends / out;
  const most = breaks(it, how, side);
  return { tension, wind, weight, out, swing: (Math.atan2(across, along) * 180) / Math.PI, used: most <= 0 ? Infinity : tension / most };
}
const until = (gone: (x: number) => boolean, most: number): number | null => { if (!gone(most)) return null; if (gone(0)) return 0; let [low, high] = [0, most]; for (let i = 0; i < 50; i += 1) { const m = (low + high) / 2; if (gone(m)) high = m; else low = m; } return (low + high) / 2; };

export type Verdict = 'holds' | 'might snap' | 'most likely snaps' | 'snaps' | 'falls apart';
export interface Outlook {
  readonly verdict: Verdict;
  readonly strung: Strung;
  readonly left: Left; readonly leftSpan: readonly [number, number];
  /** Newtons. */
  readonly breaks: readonly [low: number, likely: number, high: number];
  /** Kilograms hung straight down from it until it goes, and that one could trust it with. */
  readonly holds: number; readonly safe: number;
  /** Kilometres an hour that would snap it, or null when no wind would. */
  readonly snapsAt: readonly [low: number, high: number] | null;
  /** Months outside until this wind and weight are too much for it. */
  readonly lasts: readonly [low: number | null, high: number | null];
  readonly falls: number;
  /** Times a second that it hums. Null in air too still for it. */
  readonly hums: number | null;
  /** Celsius, in the noon sun. */
  readonly skin: number;
}
/** Nothing outside of a tornado is faster. */
export const WORST = 500;
/** Nobody trusts a line with more than a fifth of what breaks it. */
export const TIMES_SAFE = 5;
export function outlook(it: Material, how: Weather): Outlook {
  const now = strung(it, how);
  const [weak, strong] = [strung(it, how, 'low'), strung(it, how, 'high')];
  const all = (['low', 'likely', 'high'] as const).map((side) => breaks(it, how, side)) as [number, number, number];
  const mine = left(it, how);
  const wind = (side: Side) => until((v) => strung(it, { ...how, wind: v }, side).used >= 1, WORST);
  const [a, b] = [wind('low'), wind('high')];
  const time = (side: Side) => until((months) => strung(it, { ...how, months }, side).used >= 1, BOUNDS.months[1]);
  const place = placeOf(how);
  const G = pullOn(place, how.celsius, WEIGHTS);
  const { slip } = air(how.celsius, place);
  const [speed, d] = [how.wind / 3.6, how.thick / 1_000];
  return {
    verdict: mine.wet < 0.1 ? 'falls apart' : strong.used >= 1 ? 'snaps' : now.used >= 1 ? 'most likely snaps' : weak.used >= 1 ? 'might snap' : 'holds',
    strung: now, left: mine, leftSpan: [left(it, how, 'low').all, left(it, how, 'high').all], breaks: all,
    holds: all[1] / G, safe: all[0] / G / TIMES_SAFE,
    snapsAt: a === null ? null : [a, b ?? WORST], lasts: [time('low'), time('high')],
    falls: falls(how.thick, it.density * (it.form === 'fibre' && how.thick > 0.15 ? CORD : 1), how.celsius, place),
    hums: (speed * d) / slip < 60 ? null : (0.2 * speed) / d,
    skin: how.celsius + sunned(how.thick, how.wind, how.celsius, place),
  };
}
