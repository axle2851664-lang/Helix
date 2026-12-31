import type { Conditions } from './conditions.js';
import type { Look, Kind, Trust } from './estimate.js';
import type { Matter } from './matter.js';
import { fading, type Course } from './physics.js';

/**
 * Things that are not one substance, and have a time of their own that everybody
 * who has done it knows: tea, ice, yeast, plaster.
 *
 * The times are the usual ones, moved by warmth and stirring in the way that such
 * things are, and are never said to be surer than that.
 */
export interface Told {
  readonly kind: Kind; readonly trust: Trust; readonly because: string;
  readonly course: Course;
  readonly headline: (range: string) => string;
  readonly facts?: readonly string[];
  readonly stages: ReadonlyArray<readonly [share: number, says: string]>;
  readonly look: (part: number) => Partial<Look>;
  readonly safety?: readonly string[];
  /** Nothing that happens by itself, however long it is left. */
  readonly never?: true;
}
type Try = readonly [string, Partial<Conditions>, string];
export interface Story { readonly put: string; readonly into: string; readonly usual: Partial<Conditions>; readonly conditions: boolean; readonly solid: boolean; readonly tell: (how: Conditions) => Told; readonly tries: readonly Try[]; readonly tips: ReadonlyArray<readonly [what: string, why: string, when?: (how: Conditions) => boolean]> }
const hot = (how: Conditions) => how.celsius >= 60;
const [MIN, HOUR, DAY] = [60, 3_600, 86_400];
/** Quicker by half for so many degrees warmer. */
const warmth = (celsius: number, at: number, each: number) => 2 ** ((at - celsius) / each);
const by = (how: Conditions, still: number, shaken: number) => ({ still, stirred: 1, shaken })[how.mixing];
const cut = (how: Conditions, fine: number, lumps: number) => ({ fine, grains: 1, lumps })[how.grain];
const HOT = { celsius: 95 } as const;
const mostly = (seconds: number): Course => fading(seconds / 3);
const ACIDS = /^(?:vinegar|lemon juice)$/;
const DRY = /^(?:citric acid|tartaric acid|malic acid|cream of tartar)$/;
type Making = Omit<Story, 'put' | 'into'>;
const powder = (how: Conditions, seconds: number, says: string, more: Pick<Told, 'headline' | 'facts' | 'stages'>): Told => ({ kind: 'mixing', trust: 'fair', because: `${says} Brands differ.`, course: mostly(seconds), look: (part) => ({ solid: 0.4 * (1 - part), grain: how.mixing === 'still' ? 1 : 0.35, spread: how.mixing === 'still' ? 0 : 1, stain: 0.75 * part }), ...more });

const WITH_WATER: Readonly<Record<string, Making>> = {
  tea: { usual: { grams: 2, ml: 240, ...HOT, mixing: 'still' }, conditions: true, solid: true,
    tell: (how) => ({ kind: 'steeping', trust: 'good', because: 'When tea is ready is a matter of taste, and green, black and herb teas differ.', course: mostly(4 * MIN * warmth(how.celsius, 95, 13) * by(how, 1, 0.5) * (how.mixing === 'stirred' ? 0.65 : 1) * cut(how, 0.5, 1.5)),
      headline: (range) => (how.celsius >= 60 ? `It is fully brewed in ${range}.` : `Water this cool still makes tea, in ${range}. It comes out milder and less bitter.`), facts: ['The caffeine and the colour come out first, and the bitter tannins later.'],
      stages: [[0, 'Colour trails off the leaves.'], [0.4, 'It is weak tea. Half of the caffeine is out.'], [0.95, 'It is as strong as these leaves will make it. From here it only gets more bitter.']], look: (part) => ({ stain: 0.6 * part, solid: 0.35, grain: 0.5, spread: how.mixing === 'still' ? 0 : 1 }) }),
    tries: [['Use water just off the boil', HOT, 'Hotter water gets more out, sooner. That is for black tea.'], ['Stir it', { mixing: 'stirred' }, 'It takes the strong tea away from the leaves.'], ['Use finer leaves, or a bag', { grain: 'fine' }, 'Small pieces have more outside.']],
    tips: [['For green tea, use water at about 75 to 80 \u00b0C', 'Boiling water brings the bitter part out of green leaves.', hot], ['Take the leaves out after 3 to 5 minutes', 'Left in, it gets bitter and hardly any stronger.', hot], ['For iced tea, leave it in the fridge overnight', 'Cold water leaves most of the bitterness in the leaf.']] },
  coffee: { usual: { grams: 15, ml: 240, ...HOT, mixing: 'stirred' }, conditions: true, solid: true,
    tell: (how) => ({ kind: 'steeping', trust: 'good', because: 'It depends on the roast and the grind, and on your taste.', course: mostly(4 * MIN * warmth(how.celsius, 93, 11.5) * by(how, 1.4, 0.7) * cut(how, 0.35, 5)),
      headline: (range) => (how.celsius >= 60 ? `It is brewed in ${range}.` : `This is cold brew, and takes ${range}. It is smoother and less sour.`), facts: ['About a fifth of the weight of the coffee should go into the water. Less tastes sour, and more tastes bitter.'],
      stages: [[0, 'The grounds swell, and fresh ones foam as gas leaves them.'], [0.5, 'It is brown and sour. The acids come out first.'], [0.95, 'It is balanced. What is left to come is mostly bitter.']], look: (part) => ({ stain: 0.9 * part, solid: 0.5, grain: 0.4, spread: how.mixing === 'still' ? 0 : 1 }) }),
    tries: [['Use water just off the boil, about 93 \u00b0C', { celsius: 93 }, 'Hotter water gets more out, sooner.'], ['Grind it finer', { grain: 'fine' }, 'More of it touches the water. Finer needs less time, or it turns bitter.'], ['Stir it', { mixing: 'stirred' }, 'It wets every ground, and takes the strong coffee away from them.']],
    tips: [['Grind it just before', 'Ground coffee loses its smell in minutes to days.'], ['Weigh it: 15 g to 240 ml', 'Spoons of coffee differ by half, and that is more than anything else here.'], ['If it is bitter, use less time or a coarser grind. If sour, more or finer', 'It tells you which way you missed.']] },
  'instant coffee': { usual: { grams: 2, ml: 240, celsius: 90, mixing: 'stirred' }, conditions: true, solid: true,
    tell: (how) => powder(how, 8 * warmth(how.celsius, 90, 20) * by(how, 15, 0.6), 'It is coffee that was brewed and dried, so it has only to dissolve.', { headline: (range) => `It is all dissolved in ${range}.`, stages: [[0, 'Dark trails come off the grains.'], [0.95, 'Clear and brown, with nothing left at the bottom.']] }),
    tries: [['Use hot water', { celsius: 85 }, 'It dissolves in cold water too, only slowly.'], ['Stir it', { mixing: 'stirred' }, 'It brings fresh water to the grains.']], tips: [['For iced coffee, dissolve it in a splash of hot water first', 'Then add the cold water and ice.']] },
  cocoa: { usual: { grams: 10, ml: 240, celsius: 80, mixing: 'stirred' }, conditions: true, solid: true,
    tell: (how) => powder(how, 40 * warmth(how.celsius, 80, 25) * by(how, 40, 0.4), 'It is not dissolving but spreading out.', { headline: (range) => `It is spread all through in ${range}. It never dissolves, and settles again over ten minutes or so.`, facts: ['Cocoa is ground bean with fat in it. The fat keeps water off, which is why it clumps.'], stages: [[0, 'It floats in dry clumps.'], [0.5, 'The clumps are breaking up.'], [0.95, 'Smooth and brown all through.']] }),
    tries: [['Whisk it', { mixing: 'shaken' }, 'It breaks the clumps.'], ['Use hot water', { celsius: 80 }, 'It melts the fat that keeps the water off.']], tips: [['Make a paste with a spoonful of hot water or with the sugar first', 'A thick paste rubs the clumps apart, and then takes the rest of the water easily.'], ['Milk holds it up for longer than water does', 'It is thicker, and has fat in it.']] },
  'milk powder': { usual: { grams: 25, ml: 240, celsius: 40, mixing: 'stirred' }, conditions: true, solid: true,
    tell: (how) => powder(how, 40 * warmth(how.celsius, 40, 22) * by(how, 40, 0.4), 'It hangs on whether the powder clumps.', { headline: (range) => `It is milk again in ${range}.`, stages: [[0, 'It floats, and soaks up water.'], [0.95, 'White and even all through.']] }),
    tries: [['Warm the water to 45 \u00b0C', { celsius: 45 }, 'The powder wets sooner. Much hotter, and it clumps.'], ['Whisk it', { mixing: 'shaken' }, 'It breaks up what has clumped.']], tips: [['Put the powder onto the water, not the water onto the powder', 'Each grain is wetted by itself, instead of a skin forming over a dry heap.'], ['Leave it ten minutes in the fridge', 'The last grains finish by themselves, and it tastes better.']] },
  'protein powder': { usual: { grams: 30, ml: 300, celsius: 15, mixing: 'shaken' }, conditions: true, solid: true,
    tell: (how) => powder(how, 40 * by(how, 60, 0.5) * (how.mixing === 'stirred' ? 3 : 1), 'It hangs on the brand, and on whether it was made to mix easily.', { headline: (range) => `It is smooth in ${range}${how.mixing === 'shaken' ? ', and the foam settles in about five minutes' : ', with some lumps left'}.`, facts: how.celsius > 70 ? [`At ${Math.round(how.celsius)} \u00b0C whey sets, like egg, so it will go lumpy whatever you do.`] : [], stages: [[0, 'It floats, and the outside of each clump turns to gel.'], [0.6, 'Most clumps are broken.'], [0.95, 'Smooth, with foam on top.']] }),
    tries: [['Shake it hard in a closed shaker', { mixing: 'shaken' }, 'It tears the clumps apart faster than they can form a skin.']], tips: [['Put the water in first, then the powder', 'Powder under water sticks to the bottom and stays dry inside.'], ['Use cool or lukewarm water, not hot', 'Above about 70 \u00b0C whey sets into lumps that no shaking undoes.'], ['Put a wire ball in the shaker', 'It goes through the clumps like a whisk.']] },
  ice: { usual: { grams: 25, ml: 240, mixing: 'still', grain: 'lumps' }, conditions: true, solid: true,
    tell: (how) => {
      // The warmth of the water pays for the melting: 334 joules a gram, against 4.18 for each degree of a gram of water.
      const end = (how.ml * how.celsius * 4.18 - how.grams * 334) / ((how.ml + how.grams) * 4.18);
      const half = { fine: 2.5e-3, grains: 7e-3, lumps: 14e-3 }[how.grain];
      const between_ = Math.max(1.5, (how.celsius + Math.max(0, end)) / 2);
      const seconds = (917 * 334_000 * half) / (({ still: 500, stirred: 1_400, shaken: 3_000 })[how.mixing] * between_);
      const over = end > 0 ? seconds : 5 * HOUR;
      return { kind: 'melting', trust: 'fair', because: end > 0 ? 'How much warmth it takes is sure. How fast it gets there depends on the shape of the ice and how the water moves.' : 'It is the room that has to melt the rest, and that depends on the glass and the room.', course: { over, part: (t) => 1 - Math.max(0, 1 - t / over) ** 1.5 },
        headline: (range) => (end > 0 ? `It is melted in ${range}, and the water ends at about ${Math.round(end)} \u00b0C.` : `There is more ice than this water can melt. It goes to 0 \u00b0C and stays there while the room melts the rest, over ${range}.`), facts: ['The water does not rise as floating ice melts. It already pushes its own weight aside.'],
        stages: [[0, 'It floats, with nine tenths of it under the water.'], [0.5, 'Half is gone, and the corners are round.'], [0.95, end > 0 ? 'Nothing is left of it but cold water.' : 'The last of it goes.']], look: (part) => ({ ice: 1 - part, grain: how.grain === 'lumps' ? 1 : 0.4 }) };
    },
    tries: [['Stir it', { mixing: 'stirred' }, 'It takes the cold water away from the ice, so it also cools the drink sooner.'], ['Crush the ice', { grain: 'fine' }, 'More of it touches the water.']], tips: [['To keep it longer, use one large piece and do not stir', 'It has the least outside for its weight.']] },
  yeast: { usual: { grams: 7, ml: 120, celsius: 38, mixing: 'stirred' }, conditions: true, solid: true,
    tell: (how) => { const dead = how.celsius >= 57; return { kind: 'waking', trust: 'good', because: 'It depends on how old the yeast is.', ...(dead ? { never: true as const } : {}), course: mostly((dead ? 10 : 9 * warmth(how.celsius, 38, 11)) * MIN),
      headline: (range) => (dead ? `At ${Math.round(how.celsius)} \u00b0C the yeast dies, within a minute or two. Nothing will rise with it.` : `It is awake and foaming in ${range}.`), facts: dead ? [] : ['If there is no foam after 15 minutes in warm water with a pinch of sugar, it is dead.'],
      stages: dead ? [[0, 'It sinks, and stays there.']] : [[0, 'The grains soak up water and sink.'], [0.4, 'It turns cloudy and smells of bread.'], [0.95, 'A cap of foam. It is making gas from the sugar.']], look: (part) => (dead ? { haze: 0.25 * part, solid: 0.2 } : { haze: 0.5 * part, bubbles: 0.35 * part, solid: 0.3 * (1 - part) }) }; },
    tries: [['Use water at about 38 \u00b0C', { celsius: 38 }, 'It is warm to a finger and not hot. Yeast works fastest there, and dies from about 55 \u00b0C.']], tips: [['Add a pinch of sugar', 'It is food that it can use at once.', (how) => how.celsius < 57], ['Keep salt away from it at first', 'Strong salt draws the water out of it.', (how) => how.celsius < 57], ['Start again with fresh yeast, in water at about 38 \u00b0C', 'It should feel warm to a finger and not hot. The dead yeast will not come back.', (how) => how.celsius >= 57]] },
  plaster: { usual: { grams: 200, ml: 130 }, conditions: false, solid: true,
    tell: () => ({ kind: 'setting', trust: 'good', because: 'It is from how plaster of Paris is usually sold. Age, salt and stirring all change it.', course: mostly(30 * MIN), headline: (range) => `It thickens within 10 minutes, and is hard in ${range}. It takes a day or more to dry through.`, facts: ['It sets by taking water into its crystals, and gets warm as it does. It is not drying that makes it hard.'],
      stages: [[0, 'A smooth cream, that pours.'], [0.6, 'It is as thick as butter, and can no longer be poured.'], [0.95, 'Hard, and warm to the touch.']], look: (part) => ({ haze: 0.85, thick: part }), safety: ['Never put a hand, foot or any part of anybody in setting plaster. It gets hot enough to burn deeply, and cannot be taken off. People have lost fingers.', 'Do not pour it down a drain, where it sets.'] }),
    tries: [], tips: [['Sprinkle the plaster into the water until it stands in little islands, wait a minute, and stir then', 'It takes up what it needs, without lumps.'], ['Stir slowly', 'Fast stirring puts in bubbles, and makes it set sooner.'], ['Use cold water and clean tools for more time', 'Bits of old plaster set it off at once.']] },
  cement: { usual: { grams: 300, ml: 150 }, conditions: false, solid: true,
    tell: () => ({ kind: 'setting', trust: 'good', because: 'It is for ordinary Portland cement in mild weather. Cold slows it to nearly nothing.', course: fading(6 * DAY), headline: () => 'It can be worked for about 2 hours, can be walked on after a day or two, and has nearly all of its strength after 28 days.', facts: ['It hardens by taking the water into its crystals, so it hardens under water too. Drying early is what weakens it.'],
      stages: [[0, 'A grey paste, that can be shaped.'], [0.02, 'It begins to set.'], [0.2, 'Hard, at about a fifth of its strength.'], [0.67, 'A week has gone by, and two thirds of its strength is there.'], [0.95, 'Nearly all of its strength.']], look: (part) => ({ haze: 0.8, thick: Math.min(1, part * 4) }), safety: ['Wet cement is caustic and burns skin slowly, often without hurting at first. Gloves, long sleeves and goggles, and wash it off at once. Do not breathe the dust.'] }),
    tries: [], tips: [['Use as little water as still lets you work it', 'What the crystals do not take leaves holes. Too much water can halve the strength.'], ['Keep it damp and covered for a week', 'It goes on hardening only while there is water.'], ['Keep it above 5 \u00b0C', 'Frozen before it has set, it crumbles.']] },
  'washing powder': { usual: { grams: 30, ml: 3_000, celsius: 30, mixing: 'stirred' }, conditions: true, solid: true,
    tell: (how) => powder(how, 3 * MIN * warmth(how.celsius, 30, 25) * by(how, 12, 0.5), 'It is several things at once, and each goes in at its own speed.', { headline: (range) => `It is dissolved in ${range}.`, stages: [[0, 'It sinks, and foam begins.'], [0.95, 'All in, but for a little white dust that never dissolves.']] }),
    tries: [['Warm the water to 50 \u00b0C', { celsius: 50 }, 'It all goes in sooner. Mind what the label on the clothes says.'], ['Swirl it hard', { mixing: 'shaken' }, 'It brings fresh water to the grains.']], tips: [['Put the powder in before the clothes', 'Trapped in a fold, it stays dry and leaves marks.']] },
  'fizzy tablet': { usual: { grams: 3, ml: 200, mixing: 'still', grain: 'lumps' }, conditions: true, solid: true,
    tell: (how) => ({ kind: 'fizzing', trust: 'good', because: 'It has been timed in more classrooms than almost anything else.', course: mostly(55 * warmth(how.celsius, 22, 27) * cut(how, 0.25, 1) * by(how, 1, 0.8)), headline: (range) => `It fizzes away in ${range}.`, facts: ['There is a dry acid in it and baking soda. They can only meet once they are wet.'],
      stages: [[0, 'It sinks, and streams with bubbles.'], [0.6, 'It is thin enough to float on its own gas.'], [0.95, 'Gone, but for the last bubbles.']], look: (part) => ({ bubbles: 0.8 * (1 - part) + 0.05, solid: 0.35 * (1 - part), grain: how.grain === 'fine' ? 0.12 : 1 }), safety: ['Not in a closed bottle or jar, unless it is one made to pop its lid. The gas bursts it.'] }),
    tries: [['Use warm water, about 50 \u00b0C', { celsius: 50 }, 'The two react about twice as fast for every 25 \u00b0C or so.'], ['Break it up', { grain: 'fine' }, 'More of it gets wet at once.']], tips: [] },
  'bath bomb': { usual: { grams: 120, ml: 5_000, celsius: 38, mixing: 'still', grain: 'lumps' }, conditions: true, solid: true,
    tell: (how) => ({ kind: 'fizzing', trust: 'fair', because: 'It depends on how hard it was pressed.', course: mostly(4 * MIN * warmth(how.celsius, 38, 27) * cut(how, 0.2, 1)), headline: (range) => `It fizzes away in ${range}.`, stages: [[0, 'It fizzes and spins.'], [0.95, 'Gone, with the colour and scent in the water.']], look: (part) => ({ bubbles: 0.8 * (1 - part), solid: 0.6 * (1 - part), grain: 1 }) }),
    tries: [['Use warmer water, up to 40 \u00b0C', { celsius: 40 }, 'It reacts sooner. Hotter than that is not for bathing.'], ['Crumble it', { grain: 'fine' }, 'All of it is wet at once.']], tips: [['Keep it dry in its wrapper until then', 'Damp air sets it off slowly, and it goes flat.']] },
};
const OTHERS: ReadonlyArray<readonly [RegExp, RegExp, Making]> = [
  [/^rust$/, ACIDS, { usual: {}, conditions: false, solid: true,
    tell: () => ({ kind: 'reacting', trust: 'fair', because: 'It depends on how thick the rust is.', course: mostly(14 * HOUR), headline: (range) => `Light rust wipes off after an hour or two, and heavy rust after ${range}.`, stages: [[0, 'Nothing much, and a few bubbles.'], [0.35, 'The top of the rust is loose, and wipes off.'], [0.95, 'Grey metal under a dark film that scrubs away.']], look: (part) => ({ crust: 1 - part, solid: 1, grain: 1, stain: 0.3 * part }) }),
    tries: [], tips: [['Scrub off what is loose first, and again halfway', 'The acid then gets at what is under it.'], ['Rinse it, dip it in baking soda and water, dry it at once and oil it', 'Bare wet metal rusts again within minutes. This is the step that people miss.'], ['Do not leave it for days', 'When the rust has gone the acid starts on the metal.']] }],
  [/^egg$/, ACIDS, { usual: {}, conditions: false, solid: true,
    tell: () => ({ kind: 'reacting', trust: 'good', because: 'It is known from doing it. Shells differ in thickness.', course: mostly(30 * HOUR), headline: (range) => `The shell is gone in ${range}, and leaves a rubbery egg in its skin.`, facts: ['The shell is calcium carbonate. The acid turns it to a salt that dissolves, and carbon dioxide.'], stages: [[0, 'Bubbles cover the shell, and the egg turns and floats.'], [0.5, 'A brown scum has come off, and the shell is thin.'], [0.95, 'Only the skin is left. It has swollen, and bends.']], look: (part) => ({ bubbles: 0.3 * (1 - part), egg: 1 - 0.75 * part }), safety: ['The egg is raw. Wash your hands, and do not eat it.'] }),
    tries: [], tips: [['Change the vinegar after a day', 'The first is mostly used up.'], ['Rub it gently under a tap', 'It takes the last soft shell off.']] }],
  [ACIDS, /^milk$/, { usual: { grams: 20 }, conditions: true, solid: false,
    tell: (how) => ({ kind: 'curdling', trust: 'fair', because: 'It depends on the milk and on how much acid.', course: mostly(5 * MIN * warmth(how.celsius, 22, 18)), headline: (range) => `It thickens and splits into curds and whey in ${range}.`, facts: ['The acid takes away the charge that keeps the milk proteins apart, so they clump.'], stages: [[0, 'It looks like milk.'], [0.4, 'It is thicker, with small grains.'], [0.95, 'White curds in clear, yellowish whey.']], look: (part) => ({ haze: 0.85 - 0.4 * part, solid: 0.5 * part, grain: 0.7, spread: 1 - part }) }),
    tries: [['Warm the milk to 60 \u00b0C', { celsius: 60 }, 'Warm proteins clump sooner, and firmer.']], tips: [['For buttermilk, use a tablespoon to a cup and wait 5 to 10 minutes', 'That is all baking needs.'], ['To keep it from curdling in a sauce, add the acid last and off the heat', 'Cream curdles less than milk, since its fat gets in the way.']] }],
  [/^mentos$/, /^fizzy drink$/, { usual: {}, conditions: false, solid: true,
    tell: () => ({ kind: 'losing gas', trust: 'fair', because: 'It has been filmed many times.', course: mostly(4), headline: () => 'It shoots out within a second, and is over in about 5 seconds.', facts: ['Nothing new is made. The sweets are rough all over, and the gas that was in the drink comes out on every tiny pit at once.'], stages: [[0, 'Foam bursts up from the bottom.'], [0.95, 'It is over, and half the drink is on the ground.']], look: (part) => ({ bubbles: 1 - part, solid: 0.2, grain: 1, stain: 0.8 }), safety: ['Out of doors, with your face well away, and never with the lid put back on.'] }),
    tries: [], tips: [['Drop them all in at the same moment', 'It is the first second that counts.'], ['Use a diet drink that is not chilled', 'Its sweeteners make foam easier, and a warm drink lets go of its gas sooner.']] }],
  [/^(?:salt|sugar)$/, /^fizzy drink$/, { usual: {}, conditions: false, solid: true,
    tell: () => ({ kind: 'losing gas', trust: 'fair', because: 'It is known from doing it.', course: mostly(20), headline: (range) => `It foams up at once, and dies down in ${range}. The drink is flatter after it.`, facts: ['Each grain is somewhere for the gas to come out. Nothing new is made.'], stages: [[0, 'Foam rises, over the edge if the glass is full.'], [0.95, 'The foam has gone, and the grains have dissolved.']], look: (part) => ({ bubbles: 0.9 * (1 - part), solid: 0.3 * (1 - part), stain: 0.8 }) }), tries: [], tips: [] }],
  [/^baking soda$/, DRY, { usual: {}, conditions: false, solid: true,
    tell: () => ({ kind: 'nothing', trust: 'good', because: 'It is what baking powder and bath bombs are, and they keep for months.', never: true, course: { over: 60, part: () => 0 }, headline: () => 'Nothing, while both are dry. With a drop of water it fizzes at once.', stages: [[0, 'Two white powders.']], look: () => ({ solid: 0.7, grain: 0.2 }), safety: ['Do not shut it damp in a jar. It makes gas, and can burst.'] }), tries: [], tips: [['Keep it dry, with a little cornstarch in it', 'The starch takes up damp before the other two can.']] }],
];
/** The one that is of these two, whichever way round they were said. */
export function storyOf(a: Matter, b: Matter): Story | null {
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const wet = y.species?.formula === 'H2O' || (y.name === 'milk' && /^(?:cocoa|instant coffee|protein powder|milk powder|tea|ice)$/.test(x.name));
    const one = wet && x.kind === 'stuff' ? WITH_WATER[x.name] : OTHERS.find(([of, into]) => of.test(x.name) && into.test(y.name))?.[2];
    if (one !== undefined) return { ...one, put: x.name, into: y.name };
  }
  return null;
}
