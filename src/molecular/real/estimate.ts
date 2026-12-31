import type { Source } from '../molecule.js';
import { chainNamed } from '../polymers.js';
import { react, type Reaction } from '../reactions.js';
import { between, inWords, lasting, USUAL, within, type Conditions } from './conditions.js';
import { matterOf, neverTogether, type Matter } from './matter.js';
import { storyOf } from './stories.js';
import { COLOURS, GRAINS, HEAT } from './stuff.js';
import { blending, dissolving, fading, falling, glass, holdsAt, rising, thickness, type Course } from './physics.js';

/**
 * What two things do in a glass on a table, in seconds, minutes, hours or years.
 *
 * Not from the atoms: they can be followed for trillionths of a second, and this
 * is about how salt sinks and water swirls. Each kind of thing that can happen has
 * its own law here, or measured times where there is no good law, and says how far
 * off it could be. Where there is neither, there is no figure.
 */
export type Kind = 'dissolving' | 'thickening' | 'separating' | 'mixing' | 'fizzing' | 'clouding' | 'taking up gas' | 'rusting' | 'plating' | 'breaking down' | 'reacting' | 'steeping' | 'melting' | 'waking' | 'losing gas' | 'setting' | 'curdling' | 'nothing';
export type Trust = 'good' | 'fair' | 'rough';
/** What it looks like, for drawing. All 0 to 1. */
export interface Look { readonly solid: number; readonly grain: number; readonly spread: number; readonly haze: number; readonly bubbles: number; readonly drops: number; readonly layer: number; readonly thick: number; readonly crust: number; /** One piece of metal, skating on the top. */ readonly skates: number; /** How much of its colour the water has. */ readonly stain: number; /** What is left of ice that floats. */ readonly ice: number; /** One egg, and how much of its shell there is. */ readonly egg: number }
export interface Stage { readonly from: number; readonly says: string }
export interface Tip {
  readonly what: string;
  /** To be tried on the screen. Null for one that is not a matter of these settings. */
  readonly change: Partial<Conditions> | null;
  /** How long it takes with it, when that can be worked out. */
  readonly then: number | null;
  readonly why: string;
}
export interface Estimate {
  readonly put: string;
  readonly into: string;
  readonly kind: Kind;
  readonly how: Conditions;
  /** What is put in is a solid, so there is a weight of it, and a grain. */
  readonly solid: boolean;
  /** Red, green and blue, of what it gives the water. */
  readonly colour: string | null;
  readonly grains: string | null;
  /** Each of them is something with atoms to show, and not hundreds of things at once, as tea is. */
  readonly atoms: boolean;
  /** Whether how it is done makes any difference to it. */
  readonly usesConditions: boolean;
  /** Seconds until it is nearly over, and what it might be instead. Null where nobody could say. */
  readonly takes: { readonly likely: number; readonly low: number; readonly high: number } | null;
  /** How far along a film of it goes. */
  readonly ends: number;
  readonly part: (seconds: number) => number;
  readonly look: (seconds: number) => Look;
  readonly stages: readonly Stage[];
  readonly headline: string;
  readonly facts: readonly string[];
  readonly trust: Trust;
  readonly because: string;
  readonly tips: readonly Tip[];
  /** Why there are none. */
  readonly noTips: string | null;
  readonly safety: readonly string[];
  readonly source: Source;
}
const OFF: Readonly<Record<Trust, number>> = { good: 1.8, fair: 3, rough: 6 };
export const TRUST: Readonly<Record<Trust, string>> = { good: 'within about a factor of two', fair: 'within about a factor of three', rough: 'only the right size of number, and could be several times off' };
const BLANK: Look = { solid: 0, grain: 0.4, spread: 0, haze: 0, bubbles: 0, drops: 0, layer: 0, thick: 0, crust: 0, skates: 0, stain: 0, ice: 0, egg: 0 };
const low = (name: string) => (/^[A-Z]{2,}\b/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1));
const round = (n: number) => (n >= 10 ? Math.round(n).toString() : n.toFixed(1).replace(/\.0$/, ''));
const LAW = (name: string): Source => ({ origin: 'computed', name });
const KNOWN: Source = { origin: 'theory', name: 'usual times, from general reference' };
const NOT_FOR_THIS = 'I will say how this goes and how to stay safe with it, and not how to push it along.';
/** When so much of it has happened. */
export function when(course: Course, share: number): number { let [a, b] = [0, course.over]; for (let i = 0; i < 50; i += 1) { const m = (a + b) / 2; if (course.part(m) >= share) b = m; else a = m; } return b; }

interface Made extends Partial<Omit<Estimate, 'put' | 'into' | 'how' | 'takes' | 'tips'>> { readonly kind: Kind; readonly course?: Course; readonly headline: string; readonly trust: Trust; readonly because: string; readonly takes?: Estimate['takes']; readonly draw?: (part: number, t: number) => Partial<Look>; readonly share?: number }
type Maker = (how: Conditions) => Made;

/** How much each could be bettered, by doing the sum again that way. */
function tipsFor(make: Maker, how: Conditions, tries: ReadonlyArray<readonly [string, Partial<Conditions>, string]>): Tip[] {
  const time = (one: Conditions) => { const { course, share = 0.95 } = make(one); return course === undefined ? null : when(course, share); };
  const now = time(how);
  return tries.flatMap(([what, change, why]): Tip[] => {
    if (Object.entries(change).every(([key, value]) => how[key as keyof Conditions] === value)) return [];
    const then = time({ ...how, ...change });
    return then === null || now === null || then > now * 0.8 ? [] : [{ what, change, then, why }];
  }).sort((a, b) => (a.then ?? 0) - (b.then ?? 0));
}

/** Those that are mostly water, so that what is known of water will do for them. */
const WATERY = /^(?:water|milk|vinegar|lemon juice|orange juice|tea|coffee)$/;
const watery = (one: Matter) => one.species?.formula === 'H2O' || WATERY.test(one.name);
function dissolve(put: Matter, liquid: string): Maker {
  const solid = put.solid!;
  const cube = put.name === 'sugar';
  return (how) => {
    // A sugar cube is grains pressed together. It falls to pieces first, and then they dissolve.
    const crumbles = cube && how.grain === 'lumps' ? (how.mixing === 'still' ? 90 : 25) * (thickness(how.celsius) / thickness(22)) : 0;
    const worked = dissolving(solid, crumbles > 0 ? { ...how, grain: 'grains' } : how);
    const course: Course = { over: worked.over + crumbles, part: (t) => (crumbles === 0 ? worked.part(t) : 0.15 * Math.min(1, t / crumbles) + 0.85 * worked.part(Math.max(0, t - crumbles))) };
    const left = how.grams - worked.most;
    const holds = holdsAt(solid, how.celsius);
    const t95 = when(course, 0.95);
    const still = how.mixing === 'still';
    return {
      kind: 'dissolving', course, trust: still || put.shaky === true ? 'rough' : put.from === undefined && liquid === 'water' ? 'good' : 'fair', safety: put.warns ?? [], source: LAW(`worked out from how grains sink and wear away (Noyes and Whitney; Ranz and Marshall), with ${put.from === undefined ? 'measured solubility' : `solubility from ${put.from}`}`),
      because: put.taken !== undefined ? `I looked it up. ${put.taken}` : still ? 'Left still, it all hangs on the faint currents in the glass, from a warm hand or a cool window, and nobody can know those.' : 'Its solubility and how fast it spreads in water are measured. How hard you stir and how large the grains are is guessed.',
      headline: worked.fills ? `It dissolves until the water is full, in ${between(t95 / 1.8, t95 * 1.8)}, and about ${round(left)} g of it never will.` : still ? `It sinks, and dissolves slowly from the bottom. All of it takes ${between(t95 / 6, t95 * 2)}.` : `It is gone in ${between(t95 / 1.8, t95 * 1.8)}.`,
      facts: [`${Math.round(how.ml)} ml of ${liquid} at ${Math.round(how.celsius)} \u00b0C can hold about ${round((holds * how.ml) / 100)} g of ${low(put.name)}, and you are putting in ${round(how.grams)} g.`, ...heat(put.name, Math.min(how.grams, worked.most), how.ml), ...(still ? ['What dissolves makes the water at the bottom heavier, so it stays there. It would taste strong at the bottom and of nothing at the top for days.'] : [])],
      stages: [{ from: 0, says: still ? 'It sinks to the bottom.' : 'It swirls through the water.' }, { from: when(course, 0.1), says: still ? 'A heavy, clear layer gathers under the rest.' : 'The smallest grains have gone.' }, { from: when(course, 0.5), says: 'Half of what will dissolve has.' }, { from: t95, says: worked.fills ? 'The water is full. What is left lies at the bottom, and will stay.' : 'Nothing can be seen of it any more. It is all still there, and drying the water gives it back.' }],
      draw: (part) => ({ solid: (how.grams - part * worked.most) / how.grams * Math.min(1, 0.35 + how.grams / 40), grain: { fine: 0.12, grains: 0.4, lumps: 1 }[how.grain], spread: still ? 0 : 1, haze: still ? 0 : 0.06 * part, layer: still ? 0.25 * part : 0, stain: COLOURS[put.name] === undefined ? 0 : 0.55 * part * (still ? 0.4 : 1) }),
    };
  };
}
/** Whether a hand on the glass would feel it. */
function heat(name: string, grams: number, ml: number): string[] {
  const up = (grams * (HEAT[name] ?? 0)) / (4.18 * (ml + grams));
  return Math.abs(up) < 1 ? [] : [`The water gets about ${Math.round(Math.min(75, Math.abs(up)))} \u00b0C ${up > 0 ? 'hotter' : 'colder'} as it dissolves.`];
}
/** Minutes, stirred at room temperature, for a dilute amount: until thick, and until it is as thick as it gets. */
const GUMS: Readonly<Record<string, { readonly minutes: readonly [number, number]; readonly says: string; readonly needs?: number; readonly safety?: readonly string[]; /** Seeds and beads, that are not whisked or ground. */ readonly whole?: true; /** Not something to eat. */ readonly shed?: true; readonly tips: ReadonlyArray<readonly [string, string]> }>> = {
  Agar: { minutes: [2, 5], needs: 85, says: 'It melts near boiling, and sets firm at about 35 to 40 \u00b0C, with no fridge needed. About 1 g sets 100 ml.', tips: [['Stir it into cold water first, then boil it for two minutes', 'Dropped into hot water it clumps, and short of boiling it does not all melt.'], ['Use more of it with sour fruit', 'Acid cuts its chains while it is hot.']] },
  'Psyllium husk': { minutes: [1, 10], says: 'It drinks up to forty times its weight, and turns to gel.', safety: ['Taken by mouth it needs a full glass of water, straight away. Too little, and it can swell in the throat and block it.'], tips: [['Stir it fast, and drink or use it at once', 'It is a drink for a minute, and a gel after five.']] },
  'Chia seeds': { whole: true, minutes: [5, 20], says: 'Each seed grows a coat of gel, about ten times its own weight.', tips: [['Stir it again after five minutes', 'The coats stick to each other while they grow, and make one lump.'], ['Leave it in the fridge overnight for a pudding', 'About 3 tablespoons to a cup.']] },
  'Gum arabic': { minutes: [20, 180], says: 'It dissolves completely, and stays thin until there is a great deal of it.', tips: [['Leave it overnight and strain it', 'Lumps of the raw gum take hours, and carry bits of bark.']] },
  'Locust bean gum': { minutes: [2, 10], needs: 80, says: 'It thickens once it has been heated. With xanthan gum it sets to a stretchy gel, which neither does alone.', tips: [['Mix it with sugar first', 'It keeps the grains apart.']] },
  Carrageenan: { minutes: [2, 10], needs: 70, says: 'It dissolves hot, and gels as it cools, best with milk.', tips: [['Mix it with sugar first, and heat it to 80 \u00b0C', 'It clumps in cold water, and only melts when hot.']] },
  'Cellulose gum': { minutes: [5, 60], says: 'It thickens to a clear, smooth liquid.', tips: [['Sprinkle it into a whirl of water', 'Each grain is wet before it touches another.']] },
  Glucomannan: { minutes: [5, 60], says: 'It is among the thickest there are. It drinks fifty times its weight or more.', safety: ['Never take it dry. It can swell in the throat and block it.'], tips: [['Mix it with sugar first, and whisk', 'It clumps faster than almost any other.']] },
  'Sodium alginate': { minutes: [10, 120], says: 'It thickens slowly. A drop of it in water with calcium in it gets a skin of gel at once.', tips: [['Use a stick blender, then leave it an hour', 'It is slow to wet, and the bubbles need time to leave.'], ['Use water without much calcium', 'Hard water sets it before it has dissolved.']] },
  'Water beads': { whole: true, shed: true, minutes: [60, 480], says: 'They swell to a hundred times their size or more.', safety: ['Keep them away from small children and pets. Swallowed, they go on swelling inside and can block the gut, and children have died of it.'], tips: [['Use clean, soft water', 'Salts in the water keep them small.']] },
  'Sodium polyacrylate': { shed: true, minutes: [0.1, 0.7], says: 'It drinks hundreds of times its weight in pure water, in seconds, and only about fifty times in salty water.', safety: ['Not in eyes, noses or drains. It swells where it lands.'], tips: [['Use distilled water', 'The salts in tap water hold it back.'], ['A spoon of salt undoes it', 'It lets go of the water again, which is how to clear it up.']] },
  'Xanthan gum': { minutes: [2, 30], says: 'It swells into a smooth, slippery thickness. A quarter of a gram in 100 ml is already like thin sauce, and one gram like a gel.', tips: [['Sprinkle it in slowly while whisking hard, or stir it into a little oil or sugar first', 'Dropped in all at once, the outside swells to a skin and the middle stays dry. That is what the lumps are.'], ['Use less of it', 'It is very strong. 0.2 to 0.5 g for 100 ml thickens a sauce, and much more turns it to slime.'], ['Put salt in after it has thickened, not before', 'Its chains uncurl more slowly in salty water.']] },
  'Guar gum': { minutes: [3, 60], says: 'It swells and thickens the water strongly.', tips: [['Mix it with the dry things first, or whisk it in slowly', 'It clumps as soon as it is wet, and keeping the grains apart is all it needs.']] },
  Pectin: { minutes: [5, 20], needs: 60, says: 'It dissolves, and sets to a gel as it cools if there is acid and a lot of sugar.', tips: [['Stir it into some of the sugar before it goes in', 'It keeps the grains apart, so they do not clump.'], ['Add lemon juice', 'Its chains only join to a gel when the water is sour.']] },
  Gelatin: { minutes: [2, 10], needs: 38, says: 'It swells in cold water and dissolves when warmed. Cooled in a fridge, it sets in two to four hours.', tips: [['Let it soak in cold water for five to ten minutes, and warm it only then', 'Swollen first, it melts evenly. Dry grains in hot water get a sticky skin.'], ['Never boil it', 'Boiling cuts its chains, and it sets softer.']] },
  Starch: { minutes: [1, 5], needs: 65, says: 'In cold water it only clouds it and sinks. Heated past about 65 \u00b0C its grains burst and it thickens within a minute or two.', tips: [['Stir it into a little cold water first, and pour that into the hot', 'Hot water sets the outside of each clump before the middle is wet.'], ['Take it off once it has thickened', 'Boiled long, or with acid, the swollen grains break and it thins again.']] },
  Soap: { minutes: [5, 60], says: 'It dissolves slowly, and shaking makes foam.', tips: [['Use soft or boiled water', 'The calcium in hard water turns soap to scum, and that much of it is wasted.'], ['Grate it', 'More of it touches the water at once.']] },
  Lecithin: { minutes: [10, 120], says: 'It swells and turns the water milky, and holds oil and water together.', tips: [['Mix it into the oil first', 'It goes into oil easily and into water slowly.']] },
};
function thicken(put: Matter): Maker {
  const gum = GUMS[put.name]!;
  return (how) => {
    const cold = gum.needs !== undefined && how.celsius < gum.needs;
    const by = (how.mixing === 'still' ? 12 : how.mixing === 'shaken' ? 0.5 : 1) * { fine: 0.6, grains: 1, lumps: 4 }[how.grain] * (gum.needs === undefined ? thickness(how.celsius) / thickness(22) : 1);
    const [first, last] = [gum.minutes[0] * 60 * by, gum.minutes[1] * 60 * by];
    const course: Course = { over: last * 1.2, part: (t) => (cold ? 0.15 : 1) * (1 - Math.exp((-t / last) * 3)) };
    return {
      kind: 'thickening', course, share: cold ? 0.14 : 0.95, trust: 'fair', source: KNOWN, because: gum.shed === true ? 'These are the usual times. Brands and sizes differ.' : 'These are the usual times for food grades. Brands and grain sizes differ, and so do whisks.',
      headline: cold ? `At ${Math.round(how.celsius)} \u00b0C it swells or clouds the water and goes no further. It needs about ${gum.needs} \u00b0C.` : how.mixing === 'still' ? `It clumps. The lumps take ${between(last / 3, last * 2)} to wet through, if they ever do.` : `${gum.whole === true ? 'It shows a coat of gel' : 'It begins to thicken'} in ${between(first / 2, first * 2)}, and is as ${gum.whole === true ? 'large' : 'thick'} as it gets in ${between(last / 3, last * 1.5)}.`,
      facts: [gum.says], safety: gum.safety ?? [], takes: cold ? null : { likely: last, low: last / 3, high: last * 3 },
      stages: [{ from: 0, says: gum.whole === true ? 'They begin to drink.' : how.mixing === 'still' ? 'It floats and clumps, and each lump gets a slippery skin.' : 'The grains spread out and begin to drink.' }, ...(cold ? [] : [{ from: first, says: gum.whole === true ? 'Each has a coat of gel.' : 'It is noticeably thicker.' }, { from: last, says: gum.whole === true ? 'They have drunk as much as they will.' : 'Its chains have uncurled as far as they will. It is as thick as it gets.' }])],
      draw: (part) => ({ thick: cold ? 0.05 : part, haze: 0.18 * part, solid: how.mixing === 'still' ? 0.5 * (1 - part * 0.6) : 0.35 * (1 - part), grain: how.mixing === 'still' ? 1 : 0.35, spread: how.mixing === 'still' ? 0 : 1 }),
    };
  };
}
function part2(a: Matter, b: Matter): Maker {
  const [oil, water] = a.mixes === false ? [a, b] : [b, a];
  const lighter = (water.density ?? 998) - (oil.density ?? 915);
  return (how) => {
    const course = rising(lighter, how);
    const t95 = Math.max(1, when(course, 0.95));
    return {
      kind: 'separating', course, trust: how.mixing === 'still' ? 'good' : 'fair', source: LAW('worked out from how fast drops rise (Stokes; Schiller and Naumann)'), because: 'How heavy each is is measured. How small the drops are depends on how hard it is mixed, and that is guessed.',
      headline: `They do not mix. The ${low(oil.name)} is back ${lighter > 0 ? 'on top' : 'underneath'} in ${between(t95 / 3, t95 * 3)}.`,
      facts: [`Shaken into drops a tenth of a millimetre across, ${low(oil.name)} rises about ${round(falling(1.2e-4, lighter, how.celsius) * 60_000)} mm a minute. Drops ten times larger rise more than fifty times faster.`],
      stages: [{ from: 0, says: how.mixing === 'still' ? 'It floats, in one layer.' : 'The drops swirl about, and it looks cloudy.' }, { from: t95 * 0.3, says: 'The largest drops are up already, and joining.' }, { from: t95, says: 'Two clear layers, with a line between them.' }],
      draw: (part) => ({ drops: how.mixing === 'still' ? 0 : 1 - part, haze: how.mixing === 'shaken' ? 0.5 * (1 - part) : 0.12 * (1 - part), layer: -0.22 * (how.mixing === 'still' ? 1 : part) }),
    };
  };
}
const MOLES = 24.0; // litres of gas to a mole, in a room
/** What there is of each, in moles, and which runs out. */
function fizz(base: string, mass: number, gas: number, acid: string, strength: number, needs: number, how: Conditions) {
  const [n, h] = [how.grams / mass, (how.ml / 1_000) * strength];
  const used = Math.min(n, h / needs);
  const enough = Math.round((n * needs * 1_000) / strength);
  return { litres: used * gas * MOLES, all: n * needs <= h, enough, says: n * needs <= h ? `There is acid enough for all of the ${base}.` : `The ${acid} runs out first. About ${round((n - used) * mass)} g of the ${base} is left over, and ${enough} ml of ${acid} would use it all.` };
}
function fizzing(base: Matter, acid: Matter): Maker | null {
  // Moles of acid in a litre: vinegar at 5%, and what lemons and oranges have.
  const strength = acid.species?.formula === 'CH3COOH' || acid.name === 'vinegar' ? 0.83 : acid.name === 'lemon juice' ? 0.9 : acid.name === 'orange juice' ? 0.15 : null;
  if (strength === null) return null;
  const [liquid, salt] = strength === 0.83 ? ['vinegar', 'acetate'] : [acid.name, 'citrate'];
  const of = base.species?.formula ?? '';
  const FACTS: Readonly<Record<string, readonly [mass: number, needs: number]>> = { NaHCO3: [84, 1], Na2CO3: [106, 2], CaCO3: [100.1, 2], KHCO3: [100.1, 1] };
  const [mass, needs] = FACTS[of] ?? [];
  if (mass === undefined || needs === undefined) return null;
  const chalk = of === 'CaCO3';
  return (how) => {
    const warm = 2 ** ((how.celsius - 22) / (chalk ? 14 : 18));
    // Chalk and shells are eaten from the outside, at about a hundred-millionth of a metre a second.
    const tau = chalk ? ({ fine: 25e-6, grains: 2e-4, lumps: 1e-3 }[how.grain] / 1.2e-8 / 3) * (how.mixing === 'still' ? 1.6 : 1) / warm : (({ fine: 5, grains: 9, lumps: 60 }[how.grain]) * (how.mixing === 'still' ? 2.2 : how.mixing === 'shaken' ? 0.6 : 1)) / warm;
    const course = fading(tau);
    const { litres, says, enough, all } = fizz(low(base.name), mass, 1, liquid, strength, needs, how);
    const t95 = when(course, 0.94);
    return {
      kind: 'fizzing', course, share: 0.94, trust: chalk ? 'rough' : 'fair', source: LAW('amounts from the balanced equation, and times from how such fizzing usually goes'), because: chalk ? 'How fast it goes depends on how the piece was made, and that is not something I can know.' : 'How much gas comes is sure. How fast depends on the grains and how they were tipped in.',
      headline: `It fizzes at once, and is nearly over in ${between(t95 / (chalk ? 5 : 2.5), t95 * (chalk ? 4 : 2.5))}. That is about ${litres >= 1 ? `${round(litres)} litres` : `${Math.round(litres * 1_000)} ml`} of carbon dioxide.`,
      facts: [says, `What is left is water with ${chalk ? 'calcium' : of === 'KHCO3' ? 'potassium' : 'sodium'} ${salt} in it.${chalk ? '' : ' It gets a little colder and not warmer.'}`, strength === 0.83 ? 'The vinegar is taken to be ordinary, at 5%.' : `The ${liquid} is taken to be ordinary. Fruit differs.`],
      stages: [{ from: 0, says: 'It foams up at once, as the gas leaves.' }, { from: tau, says: 'The worst of the foam is over. Two thirds of the gas is out.' }, { from: t95, says: all ? 'A few last bubbles, and it is done.' : 'The bubbles stop, with some of the solid left at the bottom.' }],
      draw: (part) => ({ bubbles: Math.exp(-3 * part) * (chalk ? 0.4 : 1), solid: 0.3 * (1 - part * (all ? 1 : 0.7)), haze: 0.15 * (1 - part), spread: how.mixing === 'still' ? 0 : 1, grain: { fine: 0.12, grains: 0.35, lumps: 1 }[how.grain] }),
      safety: ['Never do it in a closed bottle or jar. The gas has nowhere to go, and the bottle bursts.', `Leave room for the foam${enough > how.ml ? '' : ': several times the height of the liquid'}.`],
    };
  };
}

/** Times that are known from doing it, for what reactions have no simple law. Seconds: likely, and how far it might be either way. */
interface Timed { readonly kind: Kind; readonly takes: readonly [number, number, number]; readonly headline: (time: string) => string; readonly stages: ReadonlyArray<readonly [number, string]>; readonly look: (part: number) => Partial<Look>; readonly safety?: readonly string[]; readonly tips?: ReadonlyArray<readonly [string, string]>; readonly because: string; readonly facts?: readonly string[] }
const [MIN, HOUR, DAY, YEAR] = [60, 3_600, 86_400, 365.25 * 86_400];
const AIR = 'Hydrogen comes off, which burns or explodes with a spark. Only small amounts, in the open, with no flame near.';
function timed(it: Pick<Reaction, 'kind' | 'products'>, a: Matter, b: Matter): Timed | null {
  const [x, y] = [a, b].map((one) => one.species?.formula ?? '') as [string, string];
  const has = (one: string) => x === one || y === one;
  const metal = [a, b].find((one) => one.kind === 'metal')?.species?.formula;
  const wet = has('H2O');
  if (metal === 'Fe' && (has('O2') || wet)) return { kind: 'rusting', takes: [YEAR, YEAR / 5, YEAR * 4], headline: (time) => `Bare iron that stays damp shows orange within a day. It loses roughly a tenth of a millimetre in ${time}.`, because: 'Rusting hangs on damp, salt and the kind of iron, and these differ a hundredfold between a desert and a beach.',
    stages: [[0, 'Bright, with nothing to see.'], [0.003, 'The first orange spots, where water sits.'], [0.08, 'A brown skin all over. It is full of holes, so it does not protect what is under it.'], [1, 'About a tenth of a millimetre is gone, and it goes on.']], look: (part) => ({ crust: Math.min(1, part ** 0.4), solid: 1, grain: 1 }),
    tips: [['Keep it dry', 'Rust needs water as well as air. Below about 50% humidity, iron hardly rusts at all.'], ['Oil it, paint it or wax it', 'It keeps both water and air from the metal. The cheapest cure there is, for as long as the coat is whole.'], ['Rinse salt off', 'Salt water carries the current that rusting runs on, and makes it several times faster.'], ['Use galvanised or stainless steel', 'Zinc is eaten instead of the iron. Chromium makes a tight skin that heals itself.']] };
  if (metal === 'Cu' && has('O2')) return { kind: 'rusting', takes: [YEAR * 0.5, YEAR / 12, YEAR * 3], headline: (time) => `It dulls to brown over ${time}, and out of doors turns green over 10 to 30 years.`, because: 'It depends on the air it is in.', stages: [[0, 'Bright and pink.'], [0.05, 'It loses its shine.'], [1, 'Brown all over. The skin is tight, and protects what is under it.']], look: (part) => ({ crust: 0.5 * part, solid: 1, grain: 1 }), tips: [['Lacquer or wax it', 'It keeps the air off, and the shine on.'], ['Clean it with vinegar and salt, and rinse it well', 'The acid takes the oxide off and leaves the metal.']] };
  if (metal === 'Al' && has('O2')) return { kind: 'rusting', takes: [0.001, 0.0001, 0.1], headline: () => 'It has happened before you can look. A skin a few millionths of a millimetre thick forms at once, and stops it there.', because: 'It is known from experiments in a vacuum.', stages: [[0, 'A clear, hard skin forms at once.']], look: () => ({ solid: 1, grain: 1 }) };
  if (metal !== undefined && wet) {
    const TIMES: Readonly<Record<string, readonly [number, number, number, string]>> = { Li: [90, 30, 300, 'It floats and fizzes steadily.'], Na: [5, 2, 20, 'It melts to a ball, darts about, and may flash or burst.'], K: [2, 0.5, 8, 'It catches fire at once, with a lilac flame.'], Rb: [0.2, 0.05, 1, 'It explodes on touching the water.'], Cs: [0.1, 0.02, 0.5, 'It explodes on touching the water, and breaks glass.'], Ca: [5 * MIN, MIN, 20 * MIN, 'It sinks, and fizzes steadily, and the water turns milky.'], Sr: [2 * MIN, 30, 8 * MIN, 'It fizzes fast.'], Ba: [MIN, 15, 4 * MIN, 'It fizzes fast.'] };
    const one = TIMES[metal];
    return one === undefined ? null : { kind: 'reacting', takes: [one[0], one[1], one[2]], headline: (time) => `${one[3]} A piece the size of a lentil is gone in ${time}.`, because: 'It is known from demonstrations with small pieces. A larger piece is not slower but far more violent.', stages: [[0, one[3]], [1, 'What is left is a strong alkali that burns skin.']], look: (part) => (['Ca', 'Sr', 'Ba'].includes(metal) ? { bubbles: 0.7 * (1 - part), solid: 0.35 * (1 - part), grain: 1, haze: 0.4 * part } : { bubbles: 0.25 * (1 - part), skates: 1 - part }), safety: ['This is not one to try. It throws burning metal and caustic water about, and people have lost eyes to it. The hydrogen that comes off can catch fire or explode.'] };
  }
  if (it.kind === 'combustion' || /combustion/.test(it.kind)) return { kind: 'reacting', takes: [Infinity, Infinity, Infinity], headline: () => 'Nothing happens until something lights it. After that it goes as fast as the two can meet: thousandths of a second if they are mixed already, and as long as the fuel lasts in a flame.', because: 'A flame has no fixed time. How they are mixed decides it.', stages: [], look: () => ({}), safety: ['Mixed with air beforehand and lit, a gas or vapour explodes. If you smell gas: no switches, no flames, open the windows, leave, and ring the gas emergency number from outside.'] };
  if (metal !== undefined && it.kind === 'single displacement' && it.products.some(({ of }) => of.formula === 'H2')) {
    const TIMES: Readonly<Record<string, readonly [number, number, number]>> = { Mg: [2 * MIN, 20, 15 * MIN], Al: [30 * MIN, 5 * MIN, 5 * HOUR], Zn: [40 * MIN, 5 * MIN, 5 * HOUR], Fe: [6 * HOUR, HOUR, 3 * DAY] };
    const one = TIMES[metal];
    return one === undefined ? null : { kind: 'fizzing', takes: one, headline: (time) => `It fizzes, and a small strip is eaten away in ${time}.`, because: 'It hangs on how strong the acid is, which I was not told, and that can change it tenfold.', stages: [[0, 'Bubbles gather on the metal and leave.'], [0.5, 'The metal is thin and pitted.'], [1, 'It is gone, and the metal is in the water as ions.']], look: (part) => ({ bubbles: 0.7 * (1 - part), solid: 0.6 * (1 - part), grain: 1 }), safety: [AIR, 'The acid burns skin and eyes, and its spray does too. Goggles, and water at hand.'] };
  }
  if (metal !== undefined && it.kind === 'single displacement') return { kind: 'plating', takes: [2 * HOUR, 20 * MIN, 12 * HOUR], headline: (time) => `The metal is coated within a minute or so. The rest goes on underneath for ${time}, slower and slower.`, because: 'The coat gets in the way of what is under it, and how much is chance.', stages: [[0, 'The metal goes in bright.'], [0.01, 'A coat of the other metal can be seen.'], [0.3, 'The coat is thick, and flakes. The colour of the water has changed.'], [1, 'It has nearly stopped.']], look: (part) => ({ crust: Math.min(1, part * 3), solid: 1, grain: 1 }) };
  if (it.kind === 'precipitation' || /precipitation/.test(it.kind)) return { kind: 'clouding', takes: [30 * MIN, 5 * MIN, 5 * HOUR], headline: (time) => `It turns cloudy in under a second, wherever the two meet. The cloud takes ${time} to settle.`, because: 'That it clouds at once is sure. How fast it settles depends on how the grains clump.', stages: [[0, 'It clouds at once.'], [0.15, 'The top begins to clear.'], [1, 'A layer of solid at the bottom, with clear water over it.']], look: (part) => ({ haze: 0.85 * (1 - part), layer: 0.12 * part }) };
  if (/^acid.base$/.test(it.kind)) return { kind: 'reacting', takes: [2, 0.5, 10], headline: (time) => `It is over as fast as they mix: ${time} when stirred. The change itself takes less than a millionth of a second wherever they touch.`, because: 'Only the stirring takes any time.', stages: [[0, 'Streaks where the two meet, and it warms.'], [1, 'Done. It is a salt in water now.']], look: (part) => ({ haze: 0.1 * Math.sin(Math.PI * part) }), safety: ['It gives out heat. With strong ones it can boil and spit, so it is done weak, slowly and in goggles.'] };
  if (has('H2O2') && it.kind === 'decomposition') return { kind: 'breaking down', takes: [2 * YEAR, YEAR / 2, 6 * YEAR], headline: (time) => `In a dark, closed bottle the ordinary 3% sort lasts ${time}. On a cut it foams in seconds, because blood has an enzyme that does nothing else.`, because: 'It depends on light, heat and dirt.', stages: [[0, 'Nothing can be seen.'], [1, 'Most of it has gone to water and oxygen.']], look: (part) => ({ bubbles: 0.05 * (1 - part) }), tips: [['Keep it dark, cool and in its own bottle', 'Light and warmth split it, and dust or metal sets it off.']] };
  if (has('NaHCO3') && it.kind === 'decomposition') return { kind: 'breaking down', takes: [15 * MIN, 5 * MIN, HOUR], headline: (time) => `Nothing happens in a cupboard. In an oven at 180 \u00b0C a thin layer is done in ${time}.`, because: 'It depends on how deep the layer is.', stages: [[0, 'It looks the same all through.'], [1, 'It is washing soda now, and a third lighter.']], look: () => ({ solid: 1, grain: 0.2 }) };
  if (has('CaO') && wet) return { kind: 'reacting', takes: [5 * MIN, MIN, 20 * MIN], headline: (time) => `It hisses, swells and steams, and is done in ${time}.`, because: 'Fresh lime is fast, and old lime slow.', stages: [[0, 'It soaks up the water and is quiet.'], [0.2, 'It gets hot enough to boil the water, and crumbles.'], [1, 'A dry white powder, or a paste.']], look: (part) => ({ bubbles: Math.sin(Math.PI * part), solid: 0.8, haze: 0.6 * part }), safety: ['It gets hotter than boiling water, and blinds if it gets in the eyes.'] };
  return null;
}
const amount = (ml: number) => (ml < 1_000 ? `${Math.ceil(ml)} ml` : `${round(Math.ceil(ml / 100) / 10)} litres`);
const seen = (a: Matter, b: Matter, kind: Matter['kind']) => (a.kind === kind ? [a, b] as const : b.kind === kind ? [b, a] as const : null);

/** Grams of gas that a litre of water takes up at 25 degrees, under the gas by itself. */
const GASES: Readonly<Record<string, number>> = { CO2: 1.45, O2: 0.04, N2: 0.017, H2: 0.0016, CH4: 0.022, C2H4: 0.13 };
/** What happens in real life, and how long it takes. Null when there is nothing that I can honestly go by. */
export function estimate(put: string, into: string, given: Partial<Conditions> = {}, tuned = 1): Estimate | null {
  const [first, second] = [matterOf(put), matterOf(into)];
  if (first !== null && second?.kind === 'soluble' && /^(?:tea|coffee|instant coffee)$/.test(first.name)) return estimate(into, put, given, tuned);
  // Tea is leaves until something is put into it, and then it is a hot drink.
  const cup = first !== null && second !== null && /^(?:tea|coffee|instant coffee)$/.test(second.name) && (first.kind === 'soluble' || first.kind === 'liquid') && first.species?.formula !== 'H2O' && first.name !== 'milk' ? { ...second, name: second.name === 'tea' ? 'tea' : 'coffee', kind: 'liquid' as const, density: 998, mixes: true } : null;
  const [a, b] = [first, cup ?? second];
  const story = a === null || b === null ? null : storyOf(a, b);
  // As much as anybody would put in, unless they said.
  const room = a?.solid === undefined ? null : (holdsAt(a.solid, 22) * (given.ml ?? USUAL.ml)) / 100;
  const usual = story !== null ? story.usual : cup !== null ? { celsius: 70 } : /limescale|shell|marble|chalk/i.test(put) ? { grain: 'lumps' as const } : room !== null && room < 1 ? { grams: Math.max(0.1, Math.round(room * 5) / 10) } : [a, b].some((one) => one?.kind === 'gum') ? { grams: 1 } : /caffeine|aspirin|paracetamol|acetaminophen|vanillin|aspartame|permanganate|benzoic/i.test(`${put} ${a?.name ?? ''} ${b?.name ?? ''}`) ? { grams: 0.3 } : {};
  const how = within({ ...USUAL, ...usual, ...given });
  const never = neverTogether(put, into);
  // Whichever way round it was said, it is the solid that goes into the liquid.
  const turned = story !== null ? matterOf(put)?.name !== story.put : a?.kind === 'liquid' && !['liquid', 'gas', undefined].includes(b?.kind);
  const names = turned ? { put: low(into), into: low(put) } : { put: low(put), into: low(into) };
  const finish = (make: Maker, tries: Parameters<typeof tipsFor>[2], plain: ReadonlyArray<readonly [string, string]>, friendly: boolean, usesConditions = true): Estimate => {
    const slowed: Maker = (one) => { const made = make(one); const { course } = made; return course === undefined || tuned === 1 ? made : { ...made, course: { over: course.over * tuned, part: (t) => course.part(t / tuned) } }; };
    const made = slowed(how);
    const { course, share = 0.95 } = made;
    const likely = course === undefined ? made.takes?.likely ?? null : when(course, share);
    const off = OFF[made.trust] / (tuned === 1 ? 1 : 1.4);
    const takes = made.takes === null ? null : tuned === 1 && made.takes !== undefined ? made.takes : likely === null || !Number.isFinite(likely) ? null : { likely, low: likely / off, high: likely * off };
    const ends = Math.max(course?.over ?? 0, takes === null ? 0 : takes.likely * 1.15, 3);
    const part = course?.part ?? ((t: number) => Math.min(1, t / (takes?.likely ?? 1)));
    const draw = made.draw ?? (() => ({}));
    const tips = friendly ? [...tipsFor(slowed, how, tries), ...plain.map(([what, why]): Tip => ({ what, change: null, then: null, why }))] : [];
    return {
      ...names, kind: made.kind, how, usesConditions, solid: story?.solid ?? ['dissolving', 'fizzing', 'thickening'].includes(made.kind), colour: COLOURS[story?.put ?? ''] ?? COLOURS[a?.name ?? ''] ?? COLOURS[b?.name ?? ''] ?? null, grains: GRAINS[story?.put ?? ''] ?? GRAINS[a?.name ?? ''] ?? GRAINS[b?.name ?? ''] ?? null, atoms: a?.kind !== 'stuff' && b?.kind !== 'stuff' && cup === null, takes, ends, part, look: (t) => ({ ...BLANK, ...draw(part(t), t) }),
      stages: made.stages ?? [], headline: tuned === 1 || takes === null ? made.headline : `Going by what you timed, it takes about ${lasting(takes.likely)}.`, facts: made.facts ?? [], trust: made.trust, because: tuned === 1 ? made.because : `It has been set by your own timing. ${made.because}`, tips, noTips: friendly ? null : NOT_FOR_THIS, safety: made.safety ?? [], source: made.source ?? KNOWN,
    };
  };
  if (never !== null) return finish(() => ({ kind: 'reacting', headline: never, trust: 'good', because: 'It is known from accidents.', takes: null }), [], [], false, false);
  if (a === null || b === null || a.kind === 'other' || b.kind === 'other') return null;
  if (story !== null) return finish((one) => {
    const told = story.tell(one);
    const likely = when(told.course, 0.95);
    const off = OFF[told.trust];
    const takes = told.never === true ? null : { likely, low: likely / off, high: likely * off };
    return { kind: told.kind, trust: told.trust, because: told.because, course: told.course, share: 0.95, takes, headline: told.headline(takes === null ? '' : between(takes.low, takes.high)), facts: told.facts ?? [], safety: told.safety ?? [], stages: told.stages.map(([share, says]) => ({ from: share === 0 ? 0 : when(told.course, share), says })), draw: told.look };
  }, story.tries, story.tips.filter(([, , fits]) => fits?.(how) ?? true).map(([what, why]) => [what, why] as const), true, story.conditions);
  const friendly = a.friendly && b.friendly;
  const STIR: ReadonlyArray<readonly [string, Partial<Conditions>, string]> = [
    ['Stir it', { mixing: 'stirred' }, 'It keeps bringing fresh water to the grains. Without it, each sits in water that is already full.'],
    [`Warm the ${names.into} to 50 \u00b0C`, { celsius: Math.max(50, how.celsius) }, 'Warm water is thinner and holds more, and everything in it moves faster.'],
    ['Crush it to a powder', { grain: 'fine' }, 'It dissolves from the outside, and a powder is nearly all outside.'],
    ['Shake it or whisk it hard', { mixing: 'shaken' }, 'The faster the water goes past, the thinner the full layer round each grain.'],
  ];
  // It makes a little acid too, but what anybody would notice is the gas going in.
  const soda = a.species?.formula === 'CO2' && b.species?.formula === 'H2O' || b.species?.formula === 'CO2' && a.species?.formula === 'H2O';
  for (const [base, acid] of [[a, b], [b, a]] as const) {
    const juice = acid.species === null ? fizzing(base, acid) : null;
    if (juice !== null) return finish(juice, STIR.filter(([, change]) => change.mixing === undefined || how.mixing === 'still'), [], true);
  }
  if (!soda && a.species !== null && b.species !== null) {
    const it = react(`${put} + ${into}`, [a.species, b.species], []);
    if (it.verdict === 'refused') return null;
    // Put iron in water and nothing happens, for an hour or so. That is all the rules look at.
    const rusts = [a, b].some((one) => one.species?.formula === 'Fe') && [a, b].some((one) => ['H2O', 'O2'].includes(one.species?.formula ?? ''));
    if (it.verdict === 'established' || rusts) {
      const [base, acid] = a.species.ions !== null ? [a, b] : [b, a];
      const gas = fizzing(base, acid);
      if (gas !== null) return finish(gas, STIR.filter(([, change]) => change.mixing === undefined || how.mixing === 'still'), [['Match the amounts', `What there is too much of is wasted. ${gas({ ...how, ml: 1 }).facts?.[0]?.replace(/^.*and (\d+) ml of (\w+) would use it all\.$/, `For ${round(how.grams)} g, $1 ml of $2 is just enough.`) ?? ''}`], ['Tip the powder into the vinegar for the most foam, or the vinegar onto the powder for more control', 'All the powder at once starts everywhere together.']], true);
      const one = timed(it, a, b);
      if (one === null) return null;
      const [likely, least, most] = one.takes;
      return finish(() => ({ kind: one.kind, trust: 'rough', because: one.because, takes: Number.isFinite(likely) ? { likely, low: least, high: most } : null, headline: one.headline(between(least, most)), facts: one.facts ?? [], safety: one.safety ?? [], stages: one.stages.map(([share, says]) => ({ from: share * likely, says })), draw: (part) => one.look(part) }), [], one.tips ?? [], one.tips !== undefined, false);
    }
  }
  const solid = seen(a, b, 'soluble');
  if (solid !== null && solid[0].solid !== undefined && solid[1].kind === 'liquid' && watery(solid[1]) && (solid[1].species?.formula === 'H2O' || solid[0].friendly)) {
    const make = dissolve(solid[0], solid[1].name);
    const { most, fills } = dissolving(solid[0].solid, how);
    return finish(make, STIR, fills ? [[`Use at least ${amount((how.grams * 100) / holdsAt(solid[0].solid, how.celsius))} of ${solid[1].name}`, `No amount of stirring gets more than ${round(most)} g into this much. More or warmer water does.`]] : [], solid[0].friendly && solid[1].friendly);
  }
  const gum = seen(a, b, 'gum');
  if (gum !== null && gum[1].species?.formula === 'H2O') return finish(thicken(gum[0]), [['Whisk or blend it', { mixing: 'shaken' }, 'It tears the clumps apart before they get a skin.'], ['Warm the water', { celsius: Math.max(how.celsius, (GUMS[gum[0].name]?.needs ?? 45) + 5) }, 'It wets and swells sooner in warm water.'], ['Use a fine powder', { grain: 'fine' }, 'Small grains are wet through at once.']].filter(([what]) => GUMS[gum[0].name]?.whole !== true || what === 'Warm the water') as unknown as Parameters<typeof tipsFor>[2], GUMS[gum[0].name]?.tips ?? [], true);
  if (a.kind === 'liquid' && b.kind === 'liquid') {
    const [oil, other] = a.mixes === false ? [a, b] : [b, a];
    // Oil goes into spirit or into petrol, more or less, and there is no short answer to how much.
    if (oil.mixes === false && !/^(?:water|vinegar|milk|honey|glycerol|syrup|lemon juice|orange juice|soy sauce)$/.test(other.name)) return null;
    const warns = [...(a.warns ?? []), ...(b.warns ?? [])];
    const thick = Math.max(a.thick ?? 1, b.thick ?? 1);
    const warned = (make: Maker): Maker => (one) => ({ ...make(one), ...(warns.length === 0 ? {} : { safety: warns }) });
    if (oil.mixes === false) return finish(warned(part2(a, b)), [], [['To keep them together, add mustard, egg yolk, lecithin or a drop of soap', 'Each of its molecules has an end that likes oil and an end that likes water, and sits round the drops so that they cannot join.'], ['Shake it as hard as you can', 'Drops half as wide rise four times slower. A salad dressing that is shaken hard stays mixed for minutes, and one that is stirred for seconds.'], ['A pinch of xanthan gum', 'It makes the water thick between shakes, so the drops hardly move.']], oil.friendly && other.friendly);
    return finish(warned((one) => { const slow = thick === 1 ? 1 : thick * (thickness(one.celsius) / thickness(22)) ** 1.6; const plain = blending(one); const course: Course = { over: plain.over * slow, part: (t) => plain.part(t / slow) }; const t95 = when(course, 0.95); return { kind: 'mixing', course, trust: one.mixing === 'still' ? 'rough' : 'fair', because: one.mixing === 'still' ? 'Left still, small currents do far more than spreading by itself, and nobody can know them.' : 'It is only as sure as how hard it is stirred.', headline: one.mixing === 'still' ? `By spreading alone it would take ${lasting(t95)}. In a real glass, small currents do it in hours to days.` : `They mix completely in ${between(t95 / 3, t95 * 3)}.`, facts: [], source: LAW('worked out from how fast liquids spread into each other'), takes: one.mixing === 'still' ? { likely: DAY, low: 2 * HOUR, high: 5 * DAY } : { likely: t95, low: t95 / 3, high: t95 * 3 }, stages: [{ from: 0, says: 'Streaks and swirls, where one bends light more than the other.' }, { from: t95, says: 'The same all through. They will not come apart again by themselves.' }], draw: (part) => ({ haze: 0.12 * (1 - part), layer: one.mixing === 'still' ? 0.3 * (1 - part) : 0, stain: 0.4 * part }) }; }), [...STIR.slice(0, 1), ...(thick > 1 ? [['Warm it to 50 \u00b0C', { celsius: Math.max(50, how.celsius) }, 'What is thick runs far more easily when it is warm.'] as const, ['Shake it', { mixing: 'shaken' }, 'It pulls the thick one out into threads, and those mix at once.'] as const] : [])], [], friendly);
  }
  const gas = seen(a, b, 'gas');
  if (gas !== null && gas[1].species?.formula === 'H2O') {
    const holds = GASES[gas[0].species?.formula ?? ''];
    if (holds === undefined) return null;
    return finish((one) => {
      const cold = Math.exp(-0.026 * (one.celsius - 25));
      const course = fading(glass(one.ml).deep / ({ still: 4e-6, stirred: 3e-5, shaken: 4e-4 }[one.mixing] * (thickness(25) / thickness(one.celsius)) ** 0.5));
      const t95 = when(course, 0.94);
      return { kind: 'taking up gas', course, share: 0.94, trust: 'fair', source: LAW('worked out from Henry\u2019s law and how fast gas crosses a water surface'), because: 'How much it holds is measured. How fast it goes in depends on how the surface is stirred.', headline: `The water takes it up through its surface, in ${between(t95 / 3, t95 * 3)}, and then it is full.`, facts: [`Full, ${Math.round(one.ml)} ml holds about ${round((holds * cold * one.ml))} mg, if the air over it is all ${low(gas[0].name)}.`], stages: [{ from: 0, says: 'Nothing can be seen. It goes in at the surface.' }, { from: t95, says: 'As much leaves as goes in.' }], draw: (part) => ({ spread: part }) };
    }, [['Shake it with the gas', { mixing: 'shaken' }, 'It makes far more surface.'], ['Stir it', { mixing: 'stirred' }, 'It takes the full water away from the surface.']], [['Chill the water', 'Cold water holds about twice as much gas at 0 \u00b0C as at 25. It is why warm fizzy drinks go flat.'], ['Raise the pressure, as a soda siphon does', 'Twice the pressure is twice the gas. Only in something made to take it.']], gas[0].friendly);
  }
  // What is left is things that do nothing to each other, which is an answer, and the commonest one.
  const idle = [a, b].find((one) => one.kind === 'plastic' || one.kind === 'gum' || one.kind === 'insoluble' || one.kind === 'metal');
  const other = idle === a ? b : a;
  if (idle === undefined || (other.kind !== 'gas' && other.species?.formula !== 'H2O')) return null;
  const wet = other.species?.formula === 'H2O';
  const burns = other.kind === 'gas' && ['H2', 'CH4', 'C2H6', 'C3H8', 'C4H10', 'C2H2', 'C2H4'].includes(other.species?.formula ?? '');
  const lasts = chainNamed(idle.name)?.wet;
  return finish(() => ({
    kind: 'nothing', trust: 'good', source: KNOWN, takes: null, because: idle.from === undefined ? 'It is known from things that have sat together for years.' : `I looked it up, and ${idle.from} has next to none of it going into water.`,
    headline: wet ? `Nothing to see, after a minute, a day or a year${lasts === undefined ? `. ${idle.floats === true ? 'It floats there' : 'It sinks, and lies there'}` : `: ${lasts}`}.` : `Nothing, after a second, an hour or a year. The ${low(other.name)} drifts round the ${low(idle.name)} and leaves it as it was.`,
    facts: burns ? [`What does happen is that the ${low(other.name)} gets out. In an open room it is spread through the air in under a minute.`] : [], stages: [{ from: 0, says: 'It looks as it did.' }], safety: burns ? [`The danger is the ${low(other.name)} and not the ${low(idle.name)}: mixed with air, a spark sets it off.`] : [], draw: () => ({ solid: 0.6, grain: 0.6 }), course: { over: 60, part: () => 0 },
  }), [], [], true, false);
}

/** In words, for the chat or aloud. */
export function sayReal(it: Estimate, aloud = false, tips = true): string {
  // The two that save the most, and then what is known from doing it.
  const best = aloud ? it.tips.slice(0, 1) : [...it.tips.filter((one) => one.then !== null).slice(0, 3), ...it.tips.filter((one) => one.then === null).slice(0, 4)];
  const now = it.takes?.likely ?? null;
  const said = (one: Tip) => `${one.what}${one.then === null || now === null ? '' : `: ${lasting(now)} becomes ${lasting(one.then)}`}`;
  if (aloud) return [it.headline, it.safety[0] ?? '', tips && best[0] !== undefined ? `To improve it, ${best[0].what.charAt(0).toLowerCase()}${best[0].what.slice(1)}${best[0].then === null || now === null ? '' : `, which brings ${lasting(now)} down to ${lasting(best[0].then)}`}.` : ''].filter((one) => one !== '').join(' ').replace(/\u00b0C/g, 'degrees').replace(/\bml\b/g, 'millilitres').replace(/(\d) g\b/g, '$1 grams');
  const with_ = it.usesConditions ? ` (${inWords(it.how, it.solid, it.into)})` : '';
  return [
    `**In real life${with_}:** ${it.headline}`,
    ...(it.facts.length === 0 ? [] : [it.facts.join(' ')]),
    ...(it.stages.length < 2 || it.ends > 50 * YEAR ? [] : [`**What you would see**\n${it.stages.filter((one, i) => i === 0 || one.from >= 1 || !(it.stages[i - 1]!.from > 0)).map((one) => `- ${one.from <= 0 ? 'At first' : one.from < 1 ? 'Within a second' : `After ${lasting(one.from)}`}: ${one.says}`).join('\n')}`]),
    ...(it.safety.length === 0 ? [] : [`**Stay safe.** ${it.safety.join(' ')}`]),
    ...(!tips || best.length === 0 ? [] : [`**What you could do to improve it**\n${best.map((one) => `- ${said(one)}. ${one.why}`).join('\n')}`]),
    ...(tips && it.noTips !== null && it.safety.length > 0 ? [it.noTips] : []),
    `_How sure: ${it.trust}${it.takes === null ? '' : `, ${TRUST[it.trust]}`}. ${it.because}${it.usesConditions && it.takes !== null ? ' Time it yourself and tell me, such as \u201cit took 20 seconds\u201d, and I will go by that.' : ''}_`,
  ].join('\n\n');
}
