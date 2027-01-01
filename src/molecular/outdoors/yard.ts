import type { Moment } from '../aware/moment.js';
import { holdsAt } from '../real/physics.js';
import { lasting } from '../real/conditions.js';
import { num, weigh } from './say.js';
import type { Gas, Liquid, Powder, Profile, Thing } from './stuffs.js';
import { Told } from './Trial.js';

/**
 * Anything at all, put outside.
 *
 * A spill dries as fast as its vapour can get away, and no faster than sun, air
 * and ground can bring it the heat for that. A heap is moved by wind once that
 * drags harder on its grains than their weight and stickiness hold them (Shao and
 * Lu). A balloon goes up or down by what its gas weighs beside air. A thing slides
 * or tips when the wind pushes harder than it rubs, or than its weight holds it up.
 */
export interface Air {
  /** Kilometres an hour, and the air's temperature. */
  readonly wind: number; readonly celsius: number;
  readonly wet: boolean; readonly sunny: boolean;
  /** Millilitres of a liquid, grams of a powder, litres of a gas. */
  readonly amount: number;
}
export const USUALLY: Readonly<Record<Profile['kind'], number>> = { liquid: 250, powder: 100, gas: 14, thing: 1 };
export const MOST: Readonly<Record<Profile['kind'], readonly [number, number]>> = { liquid: [1, 100_000], powder: [1, 100_000], gas: [1, 10_000], thing: [1, 1] };
export const UNIT: Readonly<Record<Profile['kind'], string>> = { liquid: 'ml', powder: 'g', gas: 'litres', thing: '' };
const held = (n: number, least: number, most: number) => Math.min(most, Math.max(least, n));
export const aired = (it: Profile, how: Partial<Air> = {}): Air => {
  const wet = how.wet ?? false;
  return { wind: held(how.wind ?? 20, 0, 400), celsius: held(how.celsius ?? 20, -60, 300), wet, sunny: wet ? false : how.sunny ?? true, amount: held(how.amount ?? USUALLY[it.kind], ...MOST[it.kind]) };
};

const [G, R] = [9.81, 8.314];
const kelvin = (c: number) => c + 273.15;
const airDensity = (c: number) => 101_325 / (287.05 * kelvin(c));
const SLIP = 1.55e-5;
/** How deep a spill lies on paving, in metres. */
const DEEP = 0.002;
/** Of what the air could hold, on an ordinary day, and in the rain. */
const DAMP = 0.5;
const NOON = 1_000;
const RAIN = 5 / 3_600; // kilograms on a square metre each second: 5 mm an hour

/** Metres a second at which a ball of it falls. */
export function ballFalls(across: number, density: number, celsius = 20): number {
  const rho = airDensity(celsius);
  let v = 1;
  for (let i = 0; i < 60; i += 1) { const re = Math.max(1e-9, (v * across) / SLIP); const drag = re > 3e5 ? 0.2 : 24 / re + 6 / (1 + Math.sqrt(re)) + 0.4; v = (v + Math.sqrt((4 * G * across * Math.max(0, density - rho)) / (3 * rho * drag))) / 2; }
  return v;
}
/** Watts that a flat thing so long loses to the air, for each square metre and degree. */
function blown(long: number, wind: number): number {
  // Near the ground it is about half of what the forecast says.
  const re = (Math.max(0.2, wind / 3.6 / 2) * long) / SLIP;
  return Math.max(5, ((re < 5e5 ? 0.664 * Math.sqrt(re) : 0.037 * re ** 0.8) * 0.89 * 0.026) / long);
}
/** Degrees over the air that the noon sun brings something dark and flat to. */
export const baked = (long: number, wind: number, takes = 0.7): number => (takes * NOON) / (blown(long, wind) + 5.7);

export interface Drying { /** Kilograms from a square metre each second. */ readonly rate: number; /** Celsius at its surface. */ readonly skin: number; /** Seconds until it is gone. */ readonly gone: number }
export function drying(it: Liquid, how: Air): Drying {
  const volume = how.amount * 1e-6;
  const long = Math.sqrt(volume / DEEP);
  const M = it.mass / 1_000;
  const heat = it.boils === null || it.push <= 0 || it.boils < 30 ? 30_000 : Math.max(20_000, (Math.log(101.325 / it.push) * R) / (1 / 298.15 - 1 / kelvin(it.boils)));
  const pressure = (c: number) => it.push * 1_000 * Math.exp((-heat / R) * (1 / kelvin(c) - 1 / 298.15));
  const passes = blown(long, how.wind);
  // Vapour gets away as heat does, by how fast each spreads in air (Lewis).
  const spread = 2.5e-5 * Math.sqrt(18 / Math.max(2, it.mass));
  const away = passes / (airDensity(how.celsius) * 1_006 * (2.2e-5 / spread) ** (2 / 3));
  const there = it.mass < 30 && it.mixes ? pressure(how.celsius) * (how.wet ? 0.95 : DAMP) : 0;
  const leaves = (c: number) => Math.max(0, (away * M * (pressure(c) - there)) / (R * kelvin(c)));
  const gains = (c: number) => (how.sunny ? 0.6 * NOON : 0) + (passes + 5.5 + 15) * (how.celsius - c);
  let [low, high] = [-120, Math.max(how.celsius + 90, 100)];
  if (it.boils !== null) high = Math.min(high, it.boils);
  for (let i = 0; i < 60; i += 1) { const m = (low + high) / 2; if ((leaves(m) * heat) / M < gains(m)) low = m; else high = m; }
  const skin = (low + high) / 2;
  // Held at its boiling point, all the heat that comes in goes to driving it off.
  const boiling = it.boils !== null && how.celsius >= it.boils;
  const rate = boiling ? Math.max(leaves(it.boils - 0.5), ((gains(it.boils) + 400 * Math.max(5, how.celsius - it.boils)) * M) / heat) : leaves(skin);
  return { rate, skin, gone: rate <= 1e-12 ? Infinity : (it.density * 1_000 * DEEP) / rate };
}
/** Kilometres an hour, as a forecast gives it, that starts grains of that size moving. */
export function lifts(grain: number, density: number, celsius = 20): number {
  const [d, rho] = [grain / 1_000, airDensity(celsius)];
  const rub = Math.sqrt(0.0123 * (((density * 1_000) / rho) * G * d + 3e-4 / (rho * d)));
  return (rub / 0.4) * Math.log(10 / 0.001) * 3.6;
}
const heap = (grams: number, density: number) => Math.cbrt((3 * (grams / 1_000 / (density * 600))) / (Math.PI * 0.7));
/** Seconds for the wind to carry the heap off (Lettau). */
function carried(it: Powder, how: Air): number {
  const [now, least] = [how.wind, lifts(it.grain, it.density, how.celsius)].map((v) => (v / 3.6) * 0.4 / Math.log(10 / 0.001)) as [number, number];
  if (now <= least) return Infinity;
  const flow = 4 * (airDensity(how.celsius) / G) * (now - least) * now ** 2;
  return how.amount / 1_000 / (flow * 2 * heap(how.amount, it.density));
}
/** Seconds for rain to take it into solution, at the soonest: no more than the rain that falls on it can hold. */
function rinsed(it: Powder, how: Air): number | null {
  if (it.solid == null) return null;
  const area = Math.PI * heap(how.amount, it.density) ** 2 * 1.5;
  return how.amount / 1_000 / (RAIN * area * (holdsAt(it.solid, Math.max(1, how.celsius)) / 100));
}
export interface Lift { /** Grams that it pulls up with, or down if less than nothing. */ readonly grams: number; /** Metres a second, up. */ readonly speed: number; readonly across: number; /** Of the gas, in kilograms to a cubic metre. */ readonly density: number }
/** Let go in a rubber balloon, blown to that size. */
export function floating(it: Gas, how: Air): Lift {
  const volume = how.amount / 1_000;
  const across = Math.cbrt((6 * volume) / Math.PI);
  const density = ((it.mass / 1_000) * 101_325) / (R * kelvin(how.celsius));
  const rubber = 0.003 * (volume / 0.014) ** (2 / 3);
  const net = (airDensity(how.celsius) - density) * volume - rubber;
  const speed = Math.sign(net) * Math.sqrt((2 * Math.abs(net) * G) / (airDensity(how.celsius) * 0.45 * (Math.PI / 4) * across ** 2));
  return { grams: net * 1_000, speed, across, density };
}
export interface Stance { /** Kilometres an hour that moves it. */ readonly moves: number; readonly tips: boolean; readonly lifted: number; /** Metres a second. */ readonly falls: number; readonly skin: number }
/** Of the wind in the forecast, which is at ten metres, how much there is so near to the ground. */
const sheltered = (height: number): number => Math.max(0.2, Math.min(1, Math.log(Math.max(0.006, height * 0.7) / 0.005) / Math.log(10 / 0.005)));
/** As it would be put down: what is thin lies flat, and what is long and narrow lies along. */
function lying(it: Thing): readonly [across: number, up: number, through: number] {
  const [a, b, c] = [...it.size].sort((x, y) => y - x) as [number, number, number];
  return it.fast === undefined && it.alive !== true && it.kg < 5 && (c < b * 0.3 || a > b * 5) ? [a, c, b] : it.size;
}
export function standing(it: Thing, how: Air): Stance {
  const [w, h, d] = lying(it);
  const rho = airDensity(how.celsius);
  const weight = it.kg * G;
  const near = sheltered(h);
  const speedFor = (force: number, area: number, drag = 1.1) => (Math.sqrt((2 * force) / (rho * drag * area)) * 3.6) / near;
  // A ball rolls, where anything else has to be dragged.
  const round_ = Math.max(...it.size) < Math.min(...it.size) * 1.15 && it.kg < 20;
  const slides = speedFor(weight * (round_ ? 0.06 : how.wet ? 0.35 : 0.5), w * h);
  const tips = speedFor((weight * Math.min(d, w)) / h, w * h);
  // Flat on the ground, the wind gets under it.
  const lifted = speedFor(weight, w * d, it.kg < 0.01 ? 1.2 : 0.45);
  const all = [...it.size].sort((x, y) => y - x);
  const moves = it.fast?.[0] ?? Math.min(slides, tips, lifted);
  return { moves, tips: it.fast !== undefined || (tips < slides && tips < lifted), lifted: it.fast === undefined ? lifted : Infinity, falls: Math.sqrt((2 * weight) / (rho * all[0]! * all[1]! * 0.6)), skin: how.celsius + (how.sunny && it.alive !== true ? baked(Math.max(0.03, all[1]!), how.wind, 0.6) : 0) };
}

/* ---------------- what there is to say ---------------- */

export interface Report {
  readonly verdict: string;
  readonly tone: 'good' | 'care' | 'bad';
  readonly figures: ReadonlyArray<readonly [what: string, value: string]>;
  readonly parts: ReadonlyArray<readonly [what: string, says: string]>;
  /** Seconds that there is something to watch for. Nought where nothing changes. */
  readonly ends: number;
  /** What it is doing, for the picture. */
  readonly does: 'dries' | 'freezes' | 'boils' | 'washes' | 'blows' | 'dissolves' | 'melts' | 'rises' | 'sinks' | 'hangs' | 'tips' | 'slides' | 'flies' | 'stays';
}
const YEAR = 365 * 86_400;
const speedy = (metres: number) => (metres < 0.01 ? `${num(metres * 1_000)} mm` : metres < 1 ? `${num(metres * 100)} cm` : `${num(metres)} m`);
const deg = (c: number) => `${Math.round(c)} \u00b0C`;
const roughly = (seconds: number) => (seconds > 3 * YEAR ? 'years' : `about ${lasting(seconds)}`);
const gale = (kmh: number) => (kmh > 400 ? 'more than any wind there is' : kmh > 118 ? 'a hurricane' : kmh > 88 ? 'a storm' : kmh > 61 ? 'a gale' : kmh > 38 ? 'a strong wind' : kmh > 11 ? 'a breeze' : 'hardly a breath of wind');

function ofLiquid(it: Liquid, how: Air): Report {
  const dry = drying(it, how);
  const frozen = it.melts !== null && how.celsius < it.melts;
  const boiling = it.boils !== null && how.celsius >= it.boils;
  const quick = dry.gone < YEAR;
  const washes = how.wet && !frozen && !boiling;
  const burns = it.flash != null;
  const lights = burns && how.celsius >= it.flash!;
  const verdict = frozen ? `${it.name} ${it.melts! > 20 ? 'is solid' : 'freezes'}. At ${deg(how.celsius)} it is below the ${deg(it.melts!)} at which it melts.`
    : boiling ? `${it.name} boils away in ${roughly(dry.gone)}. It boils at ${deg(it.boils!)}.`
      : washes ? (it.mixes ? `${it.name} is washed away. The rain thins it faster than it can dry.` : `${it.name} does not wash away. Water and it do not mix, so it ${it.density < 1 ? 'spreads over the wet as a film' : 'lies under the water'}.`)
        : quick ? `${it.name} dries up in ${roughly(dry.gone)}.` : `${it.name} hardly dries at all. It would still be there after a year.`;
  const other = drying(it, { ...how, wind: how.wind < 5 ? 40 : 0 }).gone;
  const shade = drying(it, { ...how, sunny: false }).gone;
  const wash: Report['parts'][number] = ['Rain', it.mixes ? 'It goes into water, so rain thins it and carries it off.' : `It does not mix with water. ${it.density < 1 ? 'It floats, and spreads as a film on puddles and drains.' : 'It sinks, and lies at the bottom.'}`];
  return {
    verdict, tone: lights || boiling ? 'bad' : frozen ? 'care' : 'good', does: frozen ? 'freezes' : boiling ? 'boils' : washes ? 'washes' : 'dries',
    ends: frozen ? 0 : washes ? 1_800 : Number.isFinite(dry.gone) && quick ? dry.gone : 0,
    figures: [['Dries in', frozen || washes ? '\u2013' : quick ? roughly(dry.gone) : 'over a year'], ['Its surface is at', frozen ? deg(how.celsius) : deg(dry.skin)], ['Freezes at', it.melts === null ? 'not known' : deg(it.melts)], ['Boils at', it.boils === null ? 'not before it breaks down' : deg(it.boils)], ['Can catch fire from', it.flash === undefined ? 'not known' : it.flash === null ? 'it does not burn' : deg(it.flash)], ['Weight of a litre', `${num(it.density)} kg`]],
    parts: [
      ['Wind', frozen ? 'It is frozen, so the wind only carries off a little as frost does.' : !quick && other >= YEAR ? 'Wind makes no difference to it: it gives off next to no vapour.' : how.wind < 5 ? `There is no wind. In a 40 km/h wind it would dry in ${roughly(other)}.` : `The wind carries its vapour off. In still air it would take ${roughly(other)}.`],
      ['Air resistance', `A drop of it 3 mm across falls at ${speedy(ballFalls(0.003, it.density * 1_000, how.celsius))} a second and no faster. Mist of it, at a hundredth of a millimetre, hangs in the air at ${speedy(ballFalls(1e-5, it.density * 1_000, how.celsius))} a second.`],
      ['Sun', frozen ? 'The sun would melt it where it lies in the light.' : !quick ? 'The sun warms it and hardly dries it.' : how.sunny ? `The sun brings it the heat to dry with. In the shade it would take ${roughly(shade)}.` : 'It is out of the sun.'],
      wash, ['Heat and cold', `${it.melts === null ? '' : `It freezes at ${deg(it.melts)}. `}${it.boils === null ? 'It breaks down before it boils.' : `It boils at ${deg(it.boils)}.`}`.trim()],
      ...(it.flash === undefined ? [] : [['Fire', burns ? `${lights ? `At ${deg(how.celsius)} its vapour can be set alight.` : `Its vapour can be set alight from ${deg(it.flash!)}, and it is cooler than that here.`}` : 'It does not burn.'] as const]),
      ...(it.leaves === undefined ? [] : [['What is left', `When it has dried there is ${it.leaves}.`] as const]),
    ],
  };
}
function ofPowder(it: Powder, how: Air): Report {
  const least = lifts(it.grain, it.density, how.celsius);
  const blows = carried(it, how);
  const wash = rinsed(it, how);
  const lump = it.grain >= 2;
  const melted = it.melts !== null && how.celsius >= it.melts;
  const skin = how.celsius + (how.sunny ? baked(Math.max(0.05, heap(how.amount, it.density)), how.wind) : 0);
  const name = it.name;
  const wild = it.wild !== undefined && how.wet;
  const does = melted ? 'melts' : how.wet ? (wash === null ? 'washes' : 'dissolves') : blows < Infinity ? 'blows' : 'stays';
  const plural = /s$/.test(name) && !/(?:ss|us)$/.test(name);
  const v = (one: string, many: string) => (plural ? many : one);
  const verdict = wild ? `${name} should never be rained on. In water it ${it.wild}.` : melted ? `${name} ${v('melts', 'melt')}. ${v('It melts', 'They melt')} at ${deg(it.melts!)}.`
    : how.wet ? (wash === null ? (it.solid === undefined && it.rain === undefined ? `${name} ${v('gets', 'get')} wet. I have no figure for how much of it water takes up.` : `${name} ${v('is', 'are')} soaked. ${it.rain ?? 'It does not dissolve. Rain only washes it about.'}`) : wash < YEAR ? `${name} ${v('dissolves', 'dissolve')}. The rain carries it off in ${roughly(wash)}, or a little longer.` : `${name} hardly ${v('dissolves', 'dissolve')}. Rain would need years.`)
      : blows < Infinity ? `${name} ${v('blows', 'blow')} away${blows < 60 ? ' within a minute' : blows < 86_400 ? ` in ${roughly(blows)}` : ', slowly'}. Grains of that size move from about ${num(least)} km/h.` : `${name} ${v('stays', 'stay')} put. It would take ${least > 400 ? 'more wind than there is' : `a ${num(least)} km/h wind`} to move ${v('it', 'them')}.`;
  const fall = ballFalls(it.grain / 1_000, it.density * 1_000, how.celsius);
  return {
    verdict, tone: melted || wild ? 'bad' : does === 'stays' ? 'good' : 'care', does,
    ends: melted ? 600 : how.wet ? (wash === null ? 1_800 : wash < YEAR ? wash : 0) : blows < 30 * 86_400 ? Math.max(1, blows) : 0,
    figures: [['Wind that moves it', least > 400 ? 'none there is' : `${num(least)} km/h`], ['Melts at', it.melts === null ? it.heat === undefined ? 'not known' : 'it does not' : deg(it.melts)], ['Water holds', it.solid === undefined ? 'not known' : it.solid === null ? 'next to none' : `${num(holdsAt(it.solid, Math.max(1, how.celsius)))} g in 100 g`], ['Falls at', `${speedy(fall)} a second`], ['In the noon sun', deg(skin)], ['Each grain', it.grain < 0.1 ? `${num(it.grain * 1_000)} micron` : `${num(it.grain)} mm`]],
    parts: [
      ['Wind', `${least > 400 ? 'No wind there is would move it.' : `It starts to move in ${/^(?:hardly|more)/.test(gale(least)) ? gale(least) : gale(least)}, at about ${num(least)} km/h.`} ${it.grain < 0.06 ? 'Fine as it is, the grains stick together, and once up it stays in the air as dust.' : lump ? 'It is in lumps.' : 'Grains of this size hop along the ground.'}`],
      ['Air resistance', `A grain of it falls at ${speedy(fall)} a second. Dropped from a metre in this wind, it would land about ${speedy((how.wind / 3.6 / 2) * (1 / Math.max(1e-6, fall)))} away.`.replace(/land about 0 m? ?away/, 'fall straight down')],
      ['Sun', `${how.sunny ? `Noon sun brings it to about ${deg(skin)}.` : 'It is out of the sun.'}${it.melts !== null && skin >= it.melts && !melted ? ' That is enough to melt it at the surface.' : ''} ${/^(?:sand|salt|chalk|gravel|rust)/i.test(name) ? 'Light does nothing else to it.' : 'I have no figures for what the light itself does to it.'}`],
      ['Rain', it.rain ?? (it.solid === undefined ? 'I have no figure for how much of it water takes up.' : it.solid === null ? 'It does not dissolve. Rain only washes it about.' : `It dissolves: ${num(holdsAt(it.solid, Math.max(1, how.celsius)))} g goes into 100 g of water. ${wash === null ? '' : `In 5 mm an hour of rain it would be gone in ${roughly(wash)}, or a little longer.`}`.trim())],
      ['Heat', `${it.heat ?? (it.melts === null ? 'I have no figure for where it melts.' : `It melts or breaks down at ${deg(it.melts)}.`)}`],
    ],
  };
}
function ofGas(it: Gas, how: Air): Report {
  const up = floating(it, how);
  const liquid = it.boils !== null && how.celsius < it.boils;
  const beside = up.density / airDensity(how.celsius);
  const does = liquid ? 'freezes' : up.speed > 0.15 ? 'rises' : up.speed < -0.15 ? 'sinks' : 'hangs';
  const kind = beside < 0.97 ? 'lighter than air' : beside > 1.03 ? 'heavier than air' : 'about as heavy as air';
  const verdict = liquid ? `${it.name} is no longer a gas. Below ${deg(it.boils!)} it turns to a liquid, or to frost.` : does === 'rises' ? `A balloon of ${it.name.toLowerCase()} flies off, at ${speedy(up.speed)} a second.` : does === 'sinks' ? `A balloon of ${it.name.toLowerCase()} sinks, at ${speedy(-up.speed)} a second.` : `A balloon of ${it.name.toLowerCase()} neither rises nor falls.`;
  const angle = Math.round((Math.atan2(how.wind / 3.6, Math.abs(up.speed)) * 180) / Math.PI);
  return {
    verdict, tone: it.warns.length > 0 ? 'care' : 'good', does, ends: liquid ? 0 : 12,
    figures: [['Beside air', beside > 0.97 && beside < 1.03 ? 'about the same' : `${num(beside)} times as heavy`], ['A cubic metre weighs', weigh(up.density)], ['A litre lifts', beside < 0.97 ? `${num(airDensity(how.celsius) - up.density)} g` : 'nothing'], ['Turns liquid at', it.boils === null ? 'not known' : deg(it.boils)], ['Burns', it.burns === null ? 'not known' : it.burns ? 'yes' : 'no'], ['A litre of water takes up', it.holds === null ? 'not known' : `${num(it.holds)} g`]],
    parts: [
      ['Wind', how.wind < 1 ? 'There is no wind, so it goes straight.' : `The wind carries it along at ${num(how.wind)} km/h, ${angle} degrees off straight ${up.speed >= 0 ? 'up' : 'down'}.`],
      ['Air resistance', `Air holds a balloon this size (${speedy(up.across)} across) to ${speedy(Math.abs(up.speed))} a second.`],
      ['Let out of it', `It is ${kind}. ${beside > 1.15 ? 'Let out in still air it runs along the ground and gathers in low places before it mixes.' : beside < 0.85 ? 'Let out it goes up, and under a roof it gathers at the top.' : 'Let out it just mixes with the air.'} Any wind mixes it in quickly.`],
      ['Sun', 'Sunlight warms the balloon, which swells and lifts a little more, and the rubber goes weak within days.'],
      ['Rain', it.holds === null ? 'I have no figure for how much of it water takes up.' : it.holds > 50 ? 'Water drinks it up, so rain washes it out of the air.' : 'Rain takes up hardly any of it. Drops on the balloon weigh it down.'],
      ['Heat and cold', `${it.boils === null ? '' : `It turns liquid at ${deg(it.boils)}. `}Warmer, it swells by a third of a hundredth for each degree.`],
      ['Fire', it.burns === null ? 'I have no figure for whether it burns.' : it.burns ? 'It burns. A spark near it is dangerous.' : 'It does not burn.'],
    ],
  };
}
const WETTED: Readonly<Record<Thing['wetted'], readonly [short: string, says: string]>> = {
  fine: ['no harm', 'Rain does it no harm.'], ruined: ['ruins it', 'Rain gets into it and can ruin it.'], soaks: ['soaks it', 'It soaks the rain up, gets heavy, and has to be dried.'], rusts: ['rusts it', 'One shower does nothing. Left out, it rusts.'], rots: ['rots it', 'Rain does it no harm at once. Left out damp, it rots within weeks or months.'], 'falls apart': ['falls apart', 'It goes soft and falls apart.'],
};
function ofThing(it: Thing, how: Air): Report {
  const at = standing(it, how);
  const goes = how.wind >= at.moves;
  const hot = it.limit !== null && Math.max(how.celsius, at.skin) >= it.limit;
  const wet = how.wet && /ruined|falls apart/.test(it.wetted);
  const floats = it.bulk < 1;
  const plural = /s$/.test(it.name) && !/(?:ss|us)$/.test(it.name);
  const does = !goes ? 'stays' : at.lifted <= how.wind ? 'flies' : at.tips ? 'tips' : 'slides';
  const moved = { flies: ['blows away', 'blow away'], tips: ['is blown over', 'are blown over'], slides: ['is pushed along', 'are pushed along'], stays: ['stays where it is', 'stay where they are'] }[does][plural ? 1 : 0];
  const trouble = [hot ? `At ${deg(Math.max(how.celsius, at.skin))}, ${it.harm}.` : '', wet ? WETTED[it.wetted][1] : ''].filter((one) => one !== '').join(' ');
  return {
    verdict: `${it.name} ${moved}. ${goes ? `It takes a ${num(at.moves)} km/h wind to do that.` : at.moves > 400 ? 'No wind there is would move it.' : `It would take a ${num(at.moves)} km/h wind to move ${plural ? 'them' : 'it'}.`}${trouble === '' ? '' : ` ${trouble}`}`,
    tone: hot || wet ? 'bad' : goes ? 'care' : 'good', does, ends: goes ? 6 : 0,
    figures: [['Weighs', weigh(it.kg)], ['Wind that moves it', at.moves > 400 ? 'none there is' : `${num(at.moves)} km/h`], ['Falls at most at', `${num(at.falls * 3.6)} km/h`], ['In water', floats ? 'floats' : 'sinks'], ['In the noon sun', it.alive === true ? 'cools itself' : deg(how.sunny ? at.skin : how.celsius)], ['Rain', WETTED[it.wetted][0]], ['Heat harms it from', it.limit === null ? 'not known' : deg(it.limit)]],
    parts: [
      ['Wind', it.fast !== undefined ? `It stands up to about ${num(it.fast[0])} km/h, because ${it.fast[1]}.` : at.moves > 400 ? 'No wind there is would move it.' : `It is ${at.lifted <= at.moves + 0.1 ? 'picked up' : at.tips ? 'blown over' : 'pushed along'} from about ${num(at.moves)} km/h, which is ${gale(at.moves)}.`],
      ['Air resistance', `Dropped from high up it falls at ${num(at.falls * 3.6)} km/h at the most.${at.falls < 3 ? ' It would flutter down and come to no harm.' : ''}`],
      ['Sun', it.alive === true ? `It keeps itself cooler than a stone would be, by giving off water. ${how.sunny ? 'In the noon sun it feels some 8 degrees hotter than the forecast says.' : ''}`.trim() : `${how.sunny ? `Noon sun brings a dark one to about ${deg(at.skin)} in this wind.` : 'It is out of the sun.'}${hot && how.sunny ? ` Then ${it.harm}.` : ''} Over months, colours fade and plastic and rubber go brittle.`],
      ['Rain', `${WETTED[it.wetted][1]} ${floats ? 'It floats.' : 'It sinks.'}`],
      ['Heat', it.limit === null ? 'I have no figure for what heat does to it.' : `From about ${deg(it.limit)}, ${it.harm}.`],
    ],
  };
}
export const report = (it: Profile, how: Air): Report => (it.kind === 'liquid' ? ofLiquid(it, how) : it.kind === 'powder' ? ofPowder(it, how) : it.kind === 'gas' ? ofGas(it, how) : ofThing(it, how));

const low = (name: string) => (/^[A-Z]{2,}/.test(name) ? name : name.toLowerCase());
export const inAir = (it: Profile, how: Air): string => `${it.kind === 'liquid' ? `${num(how.amount)} ml spilt on the ground` : it.kind === 'powder' ? `a heap of ${num(how.amount)} g` : it.kind === 'gas' ? `a balloon of ${num(how.amount)} litres` : 'stood outside'}, at ${deg(how.celsius)}${how.wind < 1 ? ' in still air' : ` in a ${num(how.wind)} km/h wind`}${how.wet ? ', in the rain' : how.sunny ? ', in the noon sun' : ', in the shade'}`;
export function sureOfYard(it: Profile): string {
  if (it.from === 'guess') return 'Nobody I asked has measured figures for this. Its size, weight and the rest are a guess by the AI model, and only the sums from there are mine. Take it as the right sort of answer and no more.';
  const worked = it.kind === 'liquid' ? 'How fast it dries is worked out, and could be out by about two times: it depends on the ground, how damp the air is, and how far it spreads.' : it.kind === 'powder' ? 'The wind that moves it is worked out for dry, loose, round grains, and is good to about a third. Damp or packed down, it takes much more.' : it.kind === 'gas' ? 'What it weighs and lifts is as good as exact. How fast the balloon goes is good to about a fifth.' : 'It goes by a usual size and weight for one of these. The wind that moves it is good to about a third, and a gust does it sooner.';
  return `${worked}${it.from === 'PubChem' ? ' The figures it starts from are PubChem\u2019s.' : ''}`;
}
/** Kept with an experiment, whole, so that nothing has to be looked up or guessed again. */
export interface KeptYard { readonly profile: Profile; readonly how: Air; readonly open: boolean }
const FILM_MS = 10_000;
export class Yard extends Told {
  readonly profile: Profile;
  how: Air;
  /** Seconds in. */
  at = 0;
  playing = false;
  touched = false;
  #report: Report | null = null;
  #timer: ReturnType<typeof setInterval> | undefined;
  constructor(profile: Profile, how: Partial<Air> = {}) { super(); this.profile = profile; this.how = aired(profile, how); }
  get report(): Report { return (this.#report ??= report(this.profile, this.how)); }
  get part(): number { const { ends } = this.report; return ends === 0 ? 0 : Math.min(1, this.at / ends); }
  change(how: Partial<Air>): void { this.pause(); this.touched = true; this.how = aired(this.profile, { ...this.how, ...(how.wet === false && !('sunny' in how) ? { sunny: true } : {}), ...how }); this.#report = null; this.at = 0; this.tell(); }
  seek(part: number): void { this.pause(); this.at = this.report.ends * held(part, 0, 1); this.tell(); }
  play(): void {
    this.pause();
    const { ends } = this.report;
    if (ends === 0) return;
    if (this.at >= ends) this.at = 0;
    this.playing = true;
    const [from, start] = [this.part, performance.now()];
    this.#timer = setInterval(() => { this.at = ends * Math.min(1, from + (performance.now() - start) / FILM_MS); if (this.at >= ends) this.pause(); else this.tell(); }, 50);
    this.tell();
  }
  pause(): void { clearInterval(this.#timer); if (!this.playing) return; this.playing = false; this.tell(); }
  kept(open: boolean): KeptYard { return { profile: this.profile, how: this.how, open }; }
  end(): void { clearInterval(this.#timer); this.playing = false; }
}
export function sayYard(yard: Yard, aloud = false): string {
  const { profile: it, how, report: told } = yard;
  const warned = it.warns.length === 0 ? '' : `${it.warns.join(' ')}`;
  if (aloud) return `${warned === '' ? '' : `${warned} `}${told.verdict}${it.from === 'guess' ? ' That goes by a guess of its size and weight.' : ''}`.replace(/\u00b0C/g, 'degrees').replace(/km\/h/g, 'kilometre an hour');
  return [
    `**${told.verdict}** That is ${inAir(it, how)}.`, ...(warned === '' ? [] : [`**Careful:** ${warned}`]),
    told.parts.map(([what, says]) => `- **${what}:** ${says}`).join('\n'),
    `_${[sureOfYard(it), ...it.notes].join(' ')}_`,
  ].join('\n\n');
}
export function momentOfYard(yard: Yard): Moment {
  const { profile: it, how, report: told, at, playing } = yard;
  const chemical = (it.kind === 'thing' && /rusts|rots/.test(it.wetted) && how.wet) || (it.kind === 'powder' && it.wild !== undefined && how.wet);
  const fixed = told.ends === 0;
  return {
    kind: 'glass', title: `${it.name}, outside`, purpose: `To show what wind, sun, rain and heat do to ${low(it.name)}.`,
    where: { says: fixed ? 'It stays as it is.' : at <= 0 ? 'At the start.' : `${lasting(at).charAt(0).toUpperCase()}${lasting(at).slice(1)} in.`, part: yard.part, state: playing ? 'running' : !fixed && at >= told.ends ? 'finished' : 'paused' },
    evidence: { kind: 'computational prediction', says: `${[sureOfYard(it), ...it.notes].join(' ')} The picture is drawn, and is not to scale.` },
    molecules: [], atoms: { total: 0, elements: [] }, bonds: { total: 0, gone: [], made: [], ahead: 0 },
    changes: [{ kind: chemical ? 'chemical transformation' : 'position', says: chemical ? 'Something new is being made of it.' : 'Drying, freezing, melting, dissolving and blowing about are not chemical reactions. It is the same stuff after.' }],
    events: [], involved: 'There are far too many atoms in it to follow one by one.',
    measures: told.figures, result: null,
    now: [[1, `${told.verdict} That is ${inAir(it, how)}.`], ...told.parts.slice(0, 3).map(([what, says]) => [1, `${what}: ${says}`] as const), ...told.parts.slice(3).map(([what, says]) => [2, `${what}: ${says}`] as const)],
    why: told.parts.map(([, says]) => says).join(' '),
    says: { why: told.parts.slice(0, 3).map(([, says]) => says).join(' '), real: [sureOfYard(it), ...it.notes].join(' '), reaction: chemical ? 'Yes. Water and air are changing it into something else.' : 'No. It is the same stuff after as before.' },
  };
}
