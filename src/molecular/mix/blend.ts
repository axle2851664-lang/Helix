import { neverTogether } from '../real/matter.js';
import { lasting } from '../real/conditions.js';
import { concern } from '../safety.js';
import { likely, materialNamed, type Material } from '../outdoors/materials.js';
import { num, press } from '../outdoors/say.js';
import type { Liquid } from '../outdoors/stuffs.js';
import { aired, drying } from '../outdoors/yard.js';
import { densityOf, fateOf, gathered, partsInTwo, type Fate, type Part } from './parts.js';

/**
 * What several things make when they are put together.
 *
 * Nobody can say exactly how strong a blend is without making it. What can be
 * said is between what: two plastics side by side share the pull at best, and at
 * worst come apart where they meet. Powder in a plastic stiffens it and takes its
 * stretch away (Nielsen; Nicolais and Narkis), and a liquid that stays in makes it
 * softer. So every strength here is a range, and a wide one.
 */
export type Form = 'liquid' | 'solid' | 'gas';
export type Meets = 'air' | 'water' | 'heat' | 'cold' | 'light';
export interface Ingredient { readonly name: string; /** Grams. */ readonly amount: number }
export interface Wants {
  readonly start: Form | null;
  /** Null is that it need not change. */
  readonly when: Meets | null; readonly becomes: Form | null;
  /** Megapascals, at the least. */
  readonly strength: number | null;
  /** Hundredths of its length that it stretches by: at the least, or at the most. */
  readonly stretch: readonly [least: number, most: number] | null;
  /** Millimetres through, as a thread. */
  readonly thick: number;
  /** Pulled out longer while it sets, which lines its chains up. */
  readonly drawn: boolean;
}
export const NO_WANTS: Wants = { start: null, when: null, becomes: null, strength: null, stretch: null, thick: 1, drawn: false };
export const MEETS: Readonly<Record<Meets, readonly [name: string, saying: string]>> = { air: ['Air', 'left in the air'], water: ['Water', 'put in water'], heat: ['Heat', 'heated to 100 \u00b0C'], cold: ['Cold', 'cooled to \u221220 \u00b0C'], light: ['Sunlight', 'put in sunlight'] };

export interface Change { readonly form: Form; /** Seconds until it has, or null where it stays as it is. */ readonly takes: readonly [number, number] | null; readonly why: string; readonly danger?: string }
export interface Blend {
  readonly parts: readonly Part[];
  readonly fates: ReadonlyArray<readonly [name: string, fate: Fate]>;
  readonly start: { readonly form: Form; readonly says: string; /** 0 is as thin as water, and 1 a stiff paste. */ readonly thick: number };
  readonly changes: Readonly<Record<Meets, Change>>;
  /** What is left once every liquid that can has gone. Null where that is nothing that holds together. */
  readonly dry: Material | null;
  /** As a spill, where it is a liquid. */
  readonly spill: Liquid | null;
  readonly warns: readonly string[];
  readonly notes: readonly string[];
}
/** What a plastic comes to when it is only dried or melted, and not drawn out into a thread. */
const CAST: Readonly<Record<string, readonly [strength: readonly [number, number], stretch: readonly [number, number], stiff: readonly [number, number]]>> = {
  Nylon: [[45, 85], [30, 300], [1, 3]], PET: [[45, 72], [30, 300], [2, 4]], Polypropylene: [[25, 40], [50, 600], [1, 1.7]], 'Spider silk': [[20, 130], [3, 60], [1, 6]], Silk: [[15, 90], [2, 30], [1, 5]], Cellulose: [[30, 110], [3, 20], [1, 6]], 'Acrylic fibre': [[35, 65], [3, 15], [2, 4]], 'PVA fibre': [[30, 90], [80, 300], [0.3, 2.5]], Wool: [[20, 60], [2, 15], [1, 3]], Spandex: [[20, 50], [300, 700], [0.005, 0.03]], Dyneema: [[18, 40], [100, 500], [0.4, 1.2]],
};
/** Kilograms from a square metre each second, in still shade. The same few liquids are asked about over and over while changes are tried out. */
const RATES = new Map<string, number>();
function rateOf(one: Liquid, celsius: number): number {
  const key = `${one.name} ${one.push} ${one.density} ${celsius}`;
  const had = RATES.get(key);
  if (had !== undefined) return had;
  const rate = Math.max(1e-9, drying(one, aired(one, { wind: 5, celsius, sunny: false })).rate);
  RATES.set(key, rate);
  return rate;
}
const volatile = (one: Part): one is Part & { kind: 'liquid' } => one.kind === 'liquid' && one.profile.boils !== null && one.profile.boils < 180 && one.profile.push > 0.02;
const times = ([a, b]: readonly [number, number], by: number): [number, number] => [a * by, b * by];
const list = (all: readonly string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
const low = (name: string) => (/^[A-Z]{2,}|^UV/.test(name) ? name : name.toLowerCase());

/** Why these are not to be put together, or null. */
export function forbidden(names: readonly string[], parts: readonly Part[]): string | null {
  const all = [...new Set([...names, ...parts.map((one) => one.name)])];
  for (const one of all) { const what = concern(one); if (what !== null) return `${one} is ${what}, so I will not mix it with anything.`; }
  for (let i = 0; i < all.length; i += 1) for (let j = i + 1; j < all.length; j += 1) { const why = neverTogether(all[i]!, all[j]!); if (why !== null) return why; }
  return null;
}

function dried(name: string, parts: readonly Part[], fates: ReadonlyMap<string, Fate>, drawn: boolean): Material | null {
  const kept = parts.filter((one) => !volatile(one) && one.kind !== 'gas');
  const volume = kept.reduce((sum, one) => sum + one.share / densityOf(one), 0);
  if (volume === 0) return null;
  const part = (one: Part) => one.share / densityOf(one) / volume;
  const holds = kept.filter((one): one is Part & { kind: 'solid' } => one.kind === 'solid');
  // What went in as pieces and never dissolved, melted or set comes out as the same pieces.
  if (parts.some((one) => one.kind === 'liquid') && holds.every((one) => one.sets === undefined && fates.get(one.name) === 'apart')) return null;
  const body = holds.reduce((sum, one) => sum + part(one), 0);
  // Powder with too little between it to hold it together is still powder.
  if (body < 0.25) return null;
  const main = [...holds].sort((a, b) => part(b) - part(a))[0]!;
  const figures = holds.map((one) => { const cast = one.material.form === 'fibre' ? CAST[one.material.name] : undefined; return { of: part(one) / body, strength: cast?.[0] ?? one.material.strength, stretch: cast?.[1] ?? one.material.stretch, stiff: cast?.[2] ?? one.material.stiff }; });
  const single = figures.length === 1;
  const side = (get: (one: (typeof figures)[number]) => readonly [number, number], i: 0 | 1) => figures.reduce((sum, one) => sum + one.of * get(one)[i], 0);
  const across = (get: (one: (typeof figures)[number]) => readonly [number, number]) => 1 / figures.reduce((sum, one) => sum + one.of / get(one)[0], 0);
  let strength: [number, number] = single ? [...figures[0]!.strength] : [across((one) => one.strength) * 0.5, side((one) => one.strength, 1)];
  let stretch: [number, number] = single ? [...figures[0]!.stretch] : [Math.min(...figures.map((one) => one.stretch[0])) * 0.6, side((one) => one.stretch, 1)];
  let stiff: [number, number] = single ? [...figures[0]!.stiff] : [across((one) => one.stiff), side((one) => one.stiff, 1)];
  // What never went into the liquid dries as lumps, and lumps come apart.
  if (holds.some((one) => ['apart', 'swollen'].includes(fates.get(one.name) ?? '')) && parts.some((one) => one.kind === 'liquid')) { strength = [strength[0] * 0.1, strength[1] * 0.6]; stretch = [stretch[0] * 0.2, stretch[1] * 0.8]; }
  const grit = kept.filter((one) => one.kind === 'powder').reduce((sum, one) => sum + part(one), 0);
  // Concrete is stones and sand already, and its figures are with them in.
  if (grit > 0.005 && main.name !== 'Concrete') { strength = [strength[0] * Math.max(0.08, 1 - 1.21 * grit ** (2 / 3)), strength[1] * (1 + 0.3 * Math.min(0.3, grit))]; stretch = times(stretch, Math.max(0.03, 1 - grit ** (1 / 3))); stiff = times(stiff, 1 + 2.5 * grit + 14.1 * grit ** 2); }
  const wet = kept.filter((one) => one.kind === 'liquid').reduce((sum, one) => sum + part(one), 0);
  if (wet > 0.005) { strength = times(strength, Math.exp(-4 * wet)); stiff = times(stiff, Math.exp(-7 * wet)); stretch = [stretch[0], stretch[1] * (1 + 3 * wet)]; }
  // Drawing lines the chains up. Rubber only springs back.
  const springy = likely(stretch) > 250 && likely(stiff) < 0.02;
  if (drawn && !springy) { strength = [strength[0] * 1.5, strength[1] * 5]; stretch = [Math.max(2, stretch[0] / 4), Math.max(4, stretch[1] / 2)]; stiff = [stiff[0] * 1.5, stiff[1] * 4]; }
  const density = kept.reduce((sum, one) => sum + one.share, 0) / volume;
  const suns = holds.map((one) => one.material.sun).filter((one): one is readonly [number, number] => one != null);
  const soggy = Math.min(...holds.map((one) => one.material.wet));
  const { material } = main;
  return {
    name, also: [], form: 'solid', strength, stretch, stiff, density, wet: part(main) > 0.8 ? material.wet : Math.min(material.wet, soggy * 1.4), rain: material.rain, melts: Math.min(...holds.filter((one) => part(one) > 0.15).map((one) => one.material.melts)), heat: material.heat,
    ...(holds.some((one) => one.material.sun === undefined) && suns.length === 0 ? {} : { sun: suns.length === 0 ? null : [Math.min(...suns.map(([a]) => a)), Math.min(...suns.map(([, b]) => b))] as const }), light: material.light, cost: material.cost, chain: material.chain ?? material.name,
  };
}

export function blend(name: string, given: readonly Part[], { thick, drawn }: Pick<Wants, 'thick' | 'drawn'>): Blend {
  const parts = gathered(given);
  const fates = new Map(parts.filter((one) => one.kind === 'solid' || one.kind === 'powder').map((one) => [one.name, fateOf(one, parts)]));
  const liquids = parts.filter((one): one is Part & { kind: 'liquid' } => one.kind === 'liquid');
  const gases = parts.filter((one) => one.kind === 'gas');
  const solids = parts.filter((one) => one.kind === 'solid' || one.kind === 'powder');
  const runny = solids.filter((one) => one.sets !== undefined && one.name !== 'Concrete');
  const waits = solids.find((one) => one.sets !== undefined);
  const firm = solids.filter((one) => one.sets === undefined || one.name === 'Concrete');
  const wetness = liquids.reduce((sum, one) => sum + one.share, 0) + runny.reduce((sum, one) => sum + one.share, 0);
  const goes = (one: Part) => ['dissolved', 'afloat'].includes(fates.get(one.name) ?? '');
  const inIt = firm.filter(goes).reduce((sum, one) => sum + one.share, 0);
  const lying = firm.filter((one) => !goes(one));
  const swollen = lying.filter((one) => fates.get(one.name) === 'swollen');
  const dry = dried(name, parts, fates, drawn);
  const names = (all: readonly Part[]) => list(all.map((one) => low(one.name)));
  const many = (all: readonly Part[], one: string, more: string) => (all.length > 1 ? more : one);

  /* ---- as it is in the pot ---- */
  const afloat = firm.some((one) => fates.get(one.name) === 'afloat');
  // Long chains thicken a liquid long before there is much of them. Specks do not.
  const load = inIt / Math.max(1e-6, inIt + wetness);
  const thickness = afloat ? load * 1.1 : Math.min(1, load * (solids.some((one) => one.kind === 'solid' && goes(one)) ? 3.2 : 0.9) + (runny.length > 0 ? 0.35 : 0));
  const form: Form = gases.length === parts.length ? 'gas' : wetness < (waits?.name === 'Concrete' ? 0.08 : 0.25) || lying.filter((one) => one.name !== 'Concrete' && waits?.name !== 'Concrete').reduce((sum, one) => sum + one.share, 0) > 0.7 ? 'solid' : 'liquid';
  const feel = thickness < 0.12 ? 'as thin as water' : thickness < 0.35 ? 'like cream' : thickness < 0.65 ? 'like syrup' : thickness < 0.95 ? 'like honey' : 'a stiff paste';
  const two = partsInTwo(parts);
  const start = {
    form, thick: thickness,
    says: form === 'gas' ? 'It is a gas.' : form === 'solid' ? (liquids.length === 0 ? (solids.length > 1 ? `They are all solids, so they only lie side by side. To make one thing of them they have to be melted, or dissolved in something.` : 'It is a solid.') : `There is too little liquid to go round, so it is a damp solid.`)
      : `It is a liquid, ${feel}.${lying.length === 0 ? '' : swollen.length > 0 ? ` The ${names(swollen)} ${many(swollen, 'goes to a soft lump', 'go to soft lumps')} in it and ${many(swollen, 'does', 'do')} not dissolve.` : waits?.name === 'Concrete' ? ' It is a wet paste.' : ` The ${names(lying)} ${many(lying, 'does', 'do')} not dissolve in it, and ${many(lying, 'lies', 'lie')} at the bottom unless it is stirred.`}${two ? ' Its liquids do not mix, and part into two layers.' : ''}`,
  };

  /* ---- and what becomes of it ---- */
  const leaving = parts.filter(volatile);
  const mass = parts.reduce((sum, one) => sum + one.share, 0) / parts.reduce((sum, one) => sum + one.share / densityOf(one), 0);
  const dries = (celsius: number): [number, number] => {
    // So much liquid under each square metre of the thread, and four times the pace of a puddle, being thin.
    const under = (mass * 1_000 * (thick / 1_000)) / 4;
    const seconds = leaving.reduce((sum, one) => sum + (under * one.share) / (4 * rateOf(one.profile, celsius)), 0);
    return [Math.max(0.5, seconds / 3), Math.max(2, seconds * 4)];
  };
  const inMinutes = (one: Part): [number, number] => [one.sets!.minutes[0] * 60, one.sets!.minutes[1] * 60];
  const stays = (why: string): Change => ({ form, takes: null, why });
  const left = parts.filter((one) => !volatile(one) && one.kind !== 'gas');
  // More of what never dries than of anything else, and it stays a wet mess.
  const wetly = left.length > 0 && left.filter((one) => one.kind === 'liquid').reduce((sum, one) => sum + one.share, 0) > 0.5 * left.reduce((sum, one) => sum + one.share, 0);
  const air: Change = form === 'gas' ? stays('It only spreads.') : waits !== undefined && waits.sets!.by !== 'light' && !(waits.name === 'Concrete' && liquids.length === 0) ? { form: 'solid', takes: inMinutes(waits), why: waits.sets!.says }
    : waits !== undefined && leaving.length === 0 ? stays(waits.sets!.by === 'light' ? 'Air does nothing to it. It waits for light.' : 'It waits for water.')
      : leaving.length === 0 ? stays(form === 'solid' ? 'It is solid already, and there is nothing in it to dry.' : 'Nothing in it dries, so it stays wet.')
        : left.length === 0 || (dry === null && wetly) ? { form: left.length === 0 ? 'gas' : 'liquid', takes: dries(20), why: left.length === 0 ? `All of it dries up and nothing is left. There is nothing solid in it.` : `The ${names(leaving)} ${many(leaving, 'dries', 'dry')} off and the ${names(left)} ${many(left, 'stays', 'stay')} wet${left.some((one) => one.kind !== 'liquid') ? ', as a mush' : ''}.` }
          : { form: 'solid', takes: dries(20), why: `The ${names(leaving)} ${many(leaving, 'dries', 'dry')} off, and the ${names(left)} ${many(left, 'is', 'are')} left${dry === null ? solids.some((one) => one.kind === 'solid') ? ', in the same pieces that went in' : ', as a crust or a powder that does not hold together' : ''}.` };
  const fire = parts.filter((one): one is Part & { kind: 'liquid' } => one.kind === 'liquid' && one.profile.flash != null && one.profile.flash < 60);
  const melts = Math.min(Infinity, ...solids.map((one) => (one.kind === 'solid' ? one.material.melts : one.kind === 'powder' ? one.profile.melts ?? Infinity : Infinity)));
  const heat: Change = { ...(form === 'gas' ? stays('It only swells.') : leaving.length > 0 ? { ...air, form: left.length === 0 ? 'gas' : dry !== null && dry.melts > 100 ? 'solid' : dry === null ? air.form : 'liquid', takes: times(dries(60), 0.5), why: left.length === 0 ? 'It boils away.' : `The liquid is driven off fast${dry !== null && dry.melts <= 100 ? `, and what is left melts at about ${Math.round(dry.melts)} \u00b0C` : ''}.` } as Change : waits !== undefined ? { form: 'solid', takes: times(inMinutes(waits), 0.3), why: 'Heat makes it set faster.' } as Change : melts <= 100 ? { form: 'liquid', takes: [60, 900], why: `It melts at about ${Math.round(melts)} \u00b0C.` } as Change : stays(`It would take about ${Number.isFinite(melts) ? `${Math.round(melts)} \u00b0C` : 'far more'} to melt it.`)), ...(fire.length === 0 ? {} : { danger: `Never heat this. The vapour catches fire, and a hot pan is enough to light it.` }) };
  const main = [...solids].sort((a, b) => b.share - a.share)[0];
  const freezes = liquids.filter((one) => one.profile.melts !== null && one.profile.melts > -20).reduce((sum, one) => sum + one.share, 0);
  const jellies = solids.some((one) => one.name === 'Gelatin') && liquids.some((one) => /water/i.test(one.name));
  const cold: Change = form === 'solid' ? stays('It only goes stiffer.') : form === 'gas' ? stays('It stays a gas, unless it is colder than it boils at.') : freezes > wetness * 0.5 || jellies ? { form: 'solid', takes: [300, 3_600], why: jellies ? 'Gelatin sets to a jelly as it cools, from about 20 \u00b0C.' : 'It freezes. Warm it, and it is a liquid again.' } : stays(liquids.length === 0 ? 'It only goes thicker, and sets more slowly.' : `It only goes thicker. Its liquid would freeze far colder than that.`);
  const wetted = solids.find((one) => one.sets?.by === 'water');
  const thirsty = main !== undefined && main.kind === 'solid' && ['Polyvinyl alcohol', 'Starch', 'Gelatin', 'Pectin', 'Xanthan gum', 'Guar gum'].includes(main.name);
  const mixes = liquids.filter((one) => one.profile.mixes && !/water/i.test(one.name)).reduce((sum, one) => sum + one.share, 0);
  const water: Change = wetted !== undefined ? { form: 'solid', takes: times(inMinutes(wetted), wetted.name === 'Superglue' ? 0.05 : 1), why: wetted.sets!.says }
    : thirsty || (main?.kind === 'powder' && main.profile.solid != null) ? { form: 'liquid', takes: [30, 3_600], why: `Water dissolves ${low(main.name)}, so it only thins out.` }
      : form !== 'liquid' ? stays('Water does nothing to it.')
        : mixes > wetness * 0.5 && main?.kind === 'solid' && goes(main) ? { form: 'solid', takes: [0.5, 30], why: `The ${names(liquids.filter((one) => one.profile.mixes))} runs off into the water, and water cannot hold ${low(main.name)}, so it comes out solid. Many threads are spun this way.` }
          : afloat ? { form: 'liquid', takes: [1, 60], why: 'It only thins out.' } : mixes > wetness * 0.5 || liquids.some((one) => /water/i.test(one.name)) ? { form: 'liquid', takes: [1, 60], why: 'It only thins out.' } : stays('It does not mix with water, so it lies under it or floats.');
  const lit = solids.find((one) => one.sets?.by === 'light');
  const light: Change = lit !== undefined ? { form: 'solid', takes: inMinutes(lit), why: lit.sets!.says } : leaving.length > 0 && form === 'liquid' ? { ...air, takes: air.takes === null ? null : times(air.takes, 0.6), why: `Light itself does nothing quickly. The warmth of it helps: ${air.why.charAt(0).toLowerCase()}${air.why.slice(1)}` } : stays('Light does nothing to it quickly. It only ages.');

  const warned = [...new Set(parts.flatMap((one) => (one.kind === 'solid' ? [] : one.profile.warns)))];
  const warns = [...(fire.length === 0 ? [] : [`${list(fire.map((one) => one.name))} ${fire.length > 1 ? 'catch' : 'catches'} fire easily, and the vapour is not to be breathed. Outdoors or by an open window, and no flames, sparks or heaters.`]), ...warned.filter((one) => !/catches fire easily|^It burns\./.test(one)), ...(solids.some((one) => one.name === 'Superglue') ? ['Superglue sticks skin in seconds and burns eyes.'] : []), ...(solids.some((one) => one.name === 'Rubber' && one.afloat === true) ? ['Liquid latex gives off some ammonia, and a few people are badly allergic to it. Try a dab on your skin first.'] : [])];
  const guessed = parts.filter((one) => one.kind !== 'solid' && one.profile.from === 'guess').map((one) => one.name);
  const lone = liquids.length === 0 ? null : [...liquids].sort((a, b) => b.share - a.share)[0]!;
  const melted = liquids.length === 0 && solids.length > 1 && waits === undefined && dry !== null;
  return {
    parts, fates: [...fates], start, changes: { air, water, heat, cold, light }, dry,
    spill: lone === null || form !== 'liquid' ? null : { ...lone.profile, name: `${name}, still wet`, warns, density: mass, ...(left.length === 0 ? {} : { leaves: `the ${names(left)}` }), notes: liquids.length > 1 ? [`It dries as its main liquid, ${low(lone.name)}, does.`] : [] },
    warns, notes: [...(melted ? ['Its strength is as if they had been melted together. Lying side by side they are two things.'] : []), ...(parts.filter((one) => one.kind === 'solid').length > 1 && !melted && dry !== null ? ['Most plastics do not join well to each other, so the low end is the likelier.'] : []), ...(guessed.length === 0 ? [] : [`The figures for ${list(guessed)} are a guess by the AI model.`]), ...(two ? ['Its liquids part into layers, so it has to be shaken all the while.'] : [])],
  };
}

/* ---------------- against what was asked for ---------------- */

export interface Check { readonly what: string; readonly wanted: string; readonly got: string; readonly is: 'yes' | 'close' | 'no' }
const HARDLY = 1e9;
const about = ([a, b]: readonly [number, number]) => (a >= 86_400 * 365 ? 'years' : `${lasting(a)} to ${lasting(b)}`);
export const takesSay = (it: Change): string => (it.takes === null ? 'It does not change.' : `It takes ${about(it.takes)}.`);
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export function checks(it: Blend, wants: Wants): Check[] {
  const all: Check[] = [];
  if (wants.start !== null) all.push({ what: 'To begin with', wanted: capital(wants.start), got: capital(it.start.form), is: it.start.form === wants.start ? 'yes' : 'no' });
  if (wants.when !== null && wants.becomes !== null) { const change = it.changes[wants.when]; const right = change.form === wants.becomes; all.push({ what: capital(MEETS[wants.when][1]), wanted: `Turns ${wants.becomes === 'gas' ? 'to gas' : wants.becomes}`, got: change.takes === null ? `Stays ${change.form === 'gas' ? 'a gas' : change.form}` : `Turns ${change.form === 'gas' ? 'to gas' : change.form} in ${about(change.takes)}`, is: !right ? 'no' : change.danger !== undefined ? 'close' : change.takes !== null || it.start.form === wants.becomes ? 'yes' : 'no' }); }
  if (wants.strength !== null) { const got = it.dry?.strength ?? null; all.push({ what: 'Tensile strength', wanted: `${num(wants.strength)} MPa or more`, got: got === null ? 'Nothing to pull on' : press(got), is: got === null || got[1] < wants.strength ? 'no' : got[0] >= wants.strength || likely(got) >= wants.strength ? 'yes' : 'close' }); }
  if (wants.stretch !== null) { const [least, most] = wants.stretch; const got = it.dry?.stretch ?? null; const fits = (n: number) => n >= least && n <= most; all.push({ what: 'Stretch', wanted: most >= HARDLY ? `${num(least)}% or more` : `${num(most)}% or less`, got: got === null ? 'Nothing to pull on' : `${num(got[0])} to ${num(got[1])}%`, is: got === null || (got[1] < least || got[0] > most) ? 'no' : fits(likely(got)) ? 'yes' : 'close' }); }
  return all;
}
export const scoreOf = (all: readonly Check[]): number => all.reduce((sum, one) => sum + (one.is === 'yes' ? 1 : one.is === 'close' ? 0.5 : 0), 0);
export { materialNamed };
