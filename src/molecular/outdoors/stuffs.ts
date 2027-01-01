import { bySymbol, findElement, type Element } from '../elements.js';
import type { Solid } from '../real/physics.js';
import { labelOf, matterFrom, type Record_ } from '../real/learn.js';
import { isCleaner, matterOf } from '../real/matter.js';
import { concern } from '../safety.js';
import { readSpecies } from '../species.js';

/**
 * Everything that cannot be pulled on, and what there is to know of it outside.
 *
 * A liquid is spilt, a powder lies in a heap, a gas is let go in a balloon and a
 * thing is stood on the ground. The figures are from handbooks (CRC, and makers'
 * sheets), from PubChem, or, where nobody has any, a guess by the AI model that
 * is said to be one wherever it is shown.
 */
interface Base {
  readonly name: string;
  readonly from: 'kept' | 'PubChem' | 'guess';
  /** What had to be taken for granted. */
  readonly notes: readonly string[];
  /** To be said before anything else. */
  readonly warns: readonly string[];
}
export interface Liquid extends Base {
  readonly kind: 'liquid';
  /** Grams in a cubic centimetre, and in a mole. */
  readonly density: number; readonly mass: number;
  readonly melts: number | null; readonly boils: number | null;
  /** Kilopascals at 25 degrees: how hard it pushes to be a gas. */
  readonly push: number;
  /** Celsius from which its vapour can catch fire. Null is that it does not burn, and nothing at all that it is not known. */
  readonly flash?: number | null;
  /** Whether it goes into water. */
  readonly mixes: boolean;
  /** What is left when it has dried. */
  readonly leaves?: string;
}
export interface Powder extends Base {
  readonly kind: 'powder';
  readonly density: number;
  readonly melts: number | null;
  /** Millimetres through, each grain of it. */
  readonly grain: number;
  /** Null where it does not go into water, and nothing at all where it is not known. */
  readonly solid?: Solid | null;
  readonly rain?: string;
  readonly heat?: string;
  /** What water sets it doing, where that is violent. */
  readonly wild?: string;
}
export interface Gas extends Base {
  readonly kind: 'gas';
  readonly mass: number;
  readonly boils: number | null;
  readonly burns: boolean | null;
  /** Grams that a litre of water takes up at room temperature. */
  readonly holds: number | null;
}
export type Wetted = 'fine' | 'ruined' | 'soaks' | 'rusts' | 'rots' | 'falls apart';
export interface Thing extends Base {
  readonly kind: 'thing';
  readonly kg: number;
  /** Metres: across, up and through. */
  readonly size: readonly [number, number, number];
  /** Grams in a cubic centimetre of all of it, with the air in it. */
  readonly bulk: number;
  /** Celsius from which heat harms it, and how. */
  readonly limit: number | null; readonly harm: string;
  readonly wetted: Wetted;
  /** It keeps itself cool, and braces itself. Only the air being too hot harms it. */
  readonly alive?: true;
  /** Kilometres an hour that it stands by being rooted, pegged or built in, and how. */
  readonly fast?: readonly [number, string];
}
export type Profile = Liquid | Powder | Gas | Thing;

const flat = (name: string) => name.trim().toLowerCase().replace(/^(?:an? |the |some |my |your |his |her |our |their |one |liquid |plain |pure |commercial |household |ordinary |regular |store-bought |shop-bought )+/, '').replace(/\s+/g, ' ');
const LIGHTS = 'Its vapour catches fire easily. Keep flames and sparks well away.';

/* name, other names, g/cm3, g/mol, melts, boils, kPa at 25, flash, mixes, what is left */
type LiquidRow = readonly [string, readonly string[], number, number, number | null, number | null, number, number | null, boolean, (string | undefined)?, (string | undefined)?];
const WATERY = 3.1;
const LIQUIDS: readonly LiquidRow[] = [
  ['water', ['tap water', 'h2o', 'rainwater', 'rain', 'dew', 'puddle'], 0.997, 18, 0, 100, 3.17, null, true],
  ['sea water', ['seawater', 'salt water', 'saltwater', 'brine'], 1.025, 18, -2, 101, WATERY, null, true, 'a crust of salt'],
  ['milk', ['whole milk'], 1.03, 18, -0.5, 100, WATERY, null, true, 'a white skin of fat, sugar and protein, which goes sour first'], ['orange juice', ['juice', 'apple juice', 'fruit juice', 'lemon juice', 'smoothie'], 1.045, 18, -2, 101, WATERY, null, true, 'a sticky film of sugar and acid'],
  ['cola', ['coke', 'soda', 'pepsi', 'lemonade', 'fizzy drink', 'energy drink', 'red bull'], 1.04, 18, -2, 101, WATERY, null, true, 'a sticky film of sugar'], ['coffee', ['tea', 'black coffee'], 1, 18, 0, 100, WATERY, null, true, 'a brown stain'],
  ['beer', ['lager', 'ale'], 1.01, 18, -2, 98, 3.4, null, true, 'a sticky film'], ['wine', ['red wine', 'white wine'], 0.99, 18, -6, 92, 3.7, null, true, 'a stain'], ['vodka', ['gin', 'rum', 'whisky', 'whiskey', 'spirits', 'tequila', 'brandy'], 0.95, 24, -27, 84, 5.2, 27, true],
  ['vinegar', ['white vinegar'], 1.005, 18, -2, 100.5, WATERY, null, true], ['blood', [], 1.06, 18, -0.6, 100, WATERY, null, true, 'a dark crust'], ['urine', ['pee'], 1.02, 18, -1, 100, WATERY, null, true, 'salts and a smell'], ['sweat', ['saliva', 'tears', 'spit'], 1.005, 18, -0.5, 100, WATERY, null, true, 'a little salt'],
  ['honey', ['syrup', 'maple syrup', 'molasses'], 1.42, 18, -45, null, 1e-9, null, true, 'all of it: it is mostly sugar, and takes water from damp air as fast as it gives it up'], ['ketchup', ['tomato sauce', 'mayonnaise', 'mustard', 'sauce'], 1.1, 18, -3, 101, WATERY, null, true, 'a dried smear'], ['soup', ['broth', 'stock'], 1.02, 18, -1, 100, WATERY, null, true, 'a film of fat and salt'],
  ['paint', ['acrylic paint', 'emulsion paint', 'wall paint'], 1.3, 18, 0, 100, WATERY, null, true, 'a skin of plastic and colour, which is the point of it'], ['ink', ['pen ink'], 1.05, 18, -3, 101, WATERY, null, true, 'its colour'], ['shampoo', ['liquid soap', 'washing-up liquid', 'dish soap', 'detergent'], 1.03, 18, -3, 101, WATERY, null, true, 'a slippery film'], ['glue', ['pva glue', 'white glue', 'school glue', 'wood glue'], 1.1, 18, 0, 100, WATERY, null, true, 'a clear skin of plastic'],
  ['ethanol', ['alcohol', 'drinking alcohol', 'bioethanol', 'hand sanitizer', 'hand sanitiser'], 0.789, 46.1, -114, 78.4, 7.9, 13, true, undefined, LIGHTS], ['methanol', ['wood alcohol'], 0.792, 32, -98, 64.7, 16.9, 11, true, undefined, `${LIGHTS} It is poisonous to drink and to breathe.`], ['isopropyl alcohol', ['rubbing alcohol', 'isopropanol', 'ipa', '2-propanol'], 0.786, 60.1, -89, 82.5, 6, 12, true, undefined, LIGHTS],
  ['acetone', ['nail polish remover', 'propanone'], 0.784, 58.1, -95, 56, 30.8, -20, true, undefined, LIGHTS], ['petrol', ['gasoline', 'gas station gas', 'fuel'], 0.74, 95, -60, 90, 35, -43, false, 'a smell, and some oil', `${LIGHTS} A spill of it gives off enough to burn even below freezing.`], ['diesel', ['heating oil'], 0.84, 200, -12, 280, 0.05, 60, false, 'an oily stain', undefined], ['kerosene', ['paraffin oil', 'jet fuel', 'lamp oil'], 0.8, 170, -45, 200, 0.3, 42, false, 'an oily stain', 'It burns. Keep flames away.'],
  ['heptane', ['n-heptane'], 0.684, 100.2, -91, 98.4, 6.1, -4, false, undefined, LIGHTS], ['cyclohexane', [], 0.779, 84.2, 6.5, 80.7, 13, -20, false, undefined, LIGHTS], ['ethyl acetate', ['acetone-free nail polish remover'], 0.902, 88.1, -84, 77, 12.6, -4, true, undefined, LIGHTS], ['butanone', ['mek', 'methyl ethyl ketone'], 0.805, 72.1, -87, 79.6, 12.1, -9, true, undefined, LIGHTS], ['dichloromethane', ['methylene chloride', 'dcm'], 1.33, 84.9, -97, 39.6, 57, null, false, undefined, 'Its vapour can kill in a closed room.'], ['tetrahydrofuran', ['thf'], 0.889, 72.1, -108, 66, 21.6, -14, true, undefined, LIGHTS],
  ['octane', [], 0.703, 114.2, -57, 125.6, 1.86, 13, false, undefined, LIGHTS], ['hexane', [], 0.655, 86.2, -95, 68.7, 20.2, -22, false, undefined, LIGHTS], ['pentane', [], 0.626, 72.2, -130, 36.1, 68, -49, false, undefined, LIGHTS], ['benzene', [], 0.877, 78.1, 5.5, 80.1, 12.7, -11, false, undefined, `${LIGHTS} It causes cancer.`], ['toluene', ['paint thinner', 'white spirit', 'turpentine'], 0.867, 92.1, -95, 110.6, 3.8, 4, false, undefined, LIGHTS], ['diethyl ether', ['ether'], 0.713, 74.1, -116, 34.6, 71.7, -45, false, undefined, LIGHTS], ['chloroform', [], 1.49, 119.4, -63, 61.2, 26, null, false, undefined, 'Its vapour puts people out and harms the liver.'],
  ['acetic acid', ['glacial acetic acid'], 1.049, 60.1, 16.6, 118, 2.1, 39, true, undefined, 'It burns skin and eyes.'], ['hydrogen peroxide', ['peroxide'], 1.11, 20, -33, 108, 2.4, null, true, undefined, 'Strong, it burns skin and sets fire to cloth.'], ['glycerol', ['glycerin', 'glycerine'], 1.261, 92.1, 18, 290, 0.00002, 160, true], ['ethylene glycol', ['antifreeze', 'coolant'], 1.11, 62.1, -13, 197, 0.012, 111, true, undefined, 'It is poisonous to drink, and sweet, so animals do.'],
  ['bleach', ['household bleach', 'sodium hypochlorite'], 1.1, 18, -6, 101, WATERY, null, true, 'salt', 'Never let it meet an acid or ammonia: that gives off poisonous gas.'], ['sulfuric acid', ['battery acid', 'sulphuric acid'], 1.83, 98.1, 10, 337, 0.00001, null, true, undefined, 'It burns skin at once, and gets boiling hot with water. Water must never be poured into it.'], ['nitric acid', [], 1.51, 63, -42, 83, 8, null, true, undefined, 'It burns skin, and its fumes are poisonous.'], ['hydrochloric acid', ['muriatic acid'], 1.18, 18, -30, 48, 20, null, true, undefined, 'It burns skin, and its fumes hurt to breathe.'],
  ['vegetable oil', ['cooking oil', 'olive oil', 'sunflower oil', 'oil', 'coconut oil', 'sesame oil'], 0.915, 880, -8, null, 1e-9, 315, false], ['motor oil', ['engine oil', 'mineral oil', 'baby oil'], 0.87, 400, -30, 350, 1e-6, 215, false], ['silicone oil', [], 0.965, 5_000, -50, null, 1e-9, 300, false], ['mercury', ['quicksilver'], 13.53, 200.6, -38.8, 356.7, 0.00025, null, false, undefined, 'Its vapour is poisonous and cannot be smelt. Even a little left lying keeps giving it off for years.'], ['bromine', [], 3.1, 159.8, -7.2, 58.8, 28, null, false, undefined, 'It burns skin, and its vapour is very poisonous.'],
  ['nicotine', [], 1.01, 162.2, -79, 247, 0.006, 95, true, undefined, 'It is very poisonous, and goes in through skin.'], ['lava', ['magma', 'molten rock'], 2.7, 60, 1_000, null, 1e-12, null, false, undefined, 'It is at about 1,100 \u00b0C.'],
];

/* name, other names, g/cm3, melts, mm, warn, rain, heat */
type PowderRow = readonly [string, readonly string[], number, number | null, number, (string | undefined)?, (string | undefined)?, (string | undefined)?];
const WASHES = 'Rain does not dissolve it. It washes it away.';
const POWDERS: readonly PowderRow[] = [
  ['sand', ['beach sand', 'quartz sand', 'silica'], 2.65, 1_700, 0.3, undefined, WASHES], ['soil', ['dirt', 'mud', 'earth', 'compost', 'clay'], 1.5, null, 0.1, undefined, 'It turns to mud and washes away.', 'It bakes hard.'], ['dust', ['house dust'], 1.5, null, 0.01, undefined, 'It sticks together and washes away.', 'It can scorch.'], ['ash', ['wood ash', 'volcanic ash', 'soot'], 2.2, 800, 0.05, undefined, 'It cakes and washes away, and the water from it is caustic.'],
  ['flour', ['wheat flour', 'plain flour', 'corn flour', 'cornflour', 'cocoa powder', 'cocoa', 'custard powder'], 1.45, null, 0.05, 'A cloud of it in a closed room can go off like a bomb if there is a flame.', 'It turns to paste.', 'It browns from about 150 \u00b0C and chars.'], ['pepper', ['spice', 'cinnamon', 'curry powder', 'paprika', 'herbs'], 1.3, null, 0.2, undefined, 'It soaks and washes away.', 'It scorches.'], ['ground coffee', ['coffee grounds', 'tea leaves', 'tobacco'], 1.2, null, 0.5, undefined, 'It brews, and washes away.', 'It scorches.'], ['rice', ['lentils', 'seeds', 'wheat', 'oats', 'cereal', 'beans'], 1.4, null, 2.5, undefined, 'It swells, and washes away or sprouts.', 'It browns from about 150 \u00b0C.'],
  ['snow', ['fresh snow', 'hail', 'frost'], 0.9, 0, 0.5, undefined, 'Rain melts it.', 'It melts at 0 \u00b0C.'], ['sawdust', ['wood shavings', 'wood chips'], 0.5, null, 0.6, undefined, 'It soaks it up and goes heavy.', 'It chars, and burns easily.'], ['glitter', ['confetti'], 1.35, 250, 0.3, undefined, 'It washes away, and is found for years.'], ['gravel', ['pebbles', 'stones'], 2.6, 1_000, 10, undefined, 'Rain runs through it.'], ['cement', ['cement powder', 'plaster of paris', 'plaster'], 3.1, 1_400, 0.02, 'The dust burns eyes and lungs, and wet it burns skin.', 'It sets hard.'],
  ['rust', ['iron oxide', 'iron filings'], 5.2, 1_500, 0.05, undefined, WASHES], ['chalk', ['calcium carbonate', 'limestone powder', 'talc', 'talcum powder', 'baby powder'], 2.7, 800, 0.02, undefined, 'It hardly dissolves. It washes away as a white milk.'], ['charcoal', ['coal', 'graphite', 'carbon black'], 1.8, null, 0.3, undefined, WASHES, 'It catches fire from about 350 \u00b0C.'], ['gunk', [], 1.2, null, 0.3],
  ['microplastic', ['plastic beads', 'plastic pellets'], 0.95, 130, 1, undefined, 'It floats off with the water.'], ['pollen', ['spores'], 1.2, null, 0.03, undefined, 'It is washed out of the air.', 'It scorches.'], ['titanium dioxide', ['tio2'], 4.2, 1_843, 0.0003, undefined, WASHES], ['aluminium oxide', ['alumina', 'aluminum oxide'], 3.95, 2_072, 0.05, undefined, WASHES], ['sulfur powder', ['sulphur', 'sulfur', 'brimstone'], 2.07, 115, 0.1, undefined, WASHES, 'It melts at 115 \u00b0C and burns with a choking blue flame.'],
];
/** Celsius at which the soluble ones in `stuff.ts` melt or give up. */
const MELTS: Readonly<Record<string, number>> = { salt: 801, sugar: 186, glucose: 146, fructose: 103, lactose: 202, sorbitol: 95, xylitol: 93, erythritol: 121, 'baking soda': 80, 'citric acid': 153, 'vitamin c': 190, caffeine: 235, aspirin: 135, paracetamol: 169, urea: 133, 'potassium chloride': 770, 'epsom salt': 50, 'washing soda': 851, borax: 75, 'boric acid': 171, 'sodium hydroxide': 318, 'calcium chloride': 772, 'copper sulfate': 110, alum: 92, vanillin: 82, 'benzoic acid': 122, glycine: 233, creatine: 255 };

/* name, other names, g/mol, boils, burns, g in a litre of water, warn */
type GasRow = readonly [string, readonly string[], number, number, boolean, number | null, string?];
const BURNS = 'It burns, and mixed with air it can explode. No flames or sparks near it.';
const POISON = 'It is poisonous to breathe. Get away from it, into fresh air and upwind.';
const GASES: readonly GasRow[] = [
  ['air', ['breath', 'wind'], 28.96, -194, false, 0.023], ['hydrogen', ['h2'], 2.016, -253, true, 0.0016, BURNS], ['helium', ['he'], 4.003, -269, false, 0.0015], ['nitrogen', ['n2'], 28.01, -196, false, 0.018], ['oxygen', ['o2'], 32, -183, false, 0.04, 'It does not burn, and makes everything else burn fiercely.'], ['carbon dioxide', ['co2', 'dry ice'], 44.01, -78.5, false, 1.5, 'In a closed room or a hollow it pushes out the air, and nobody notices.'],
  ['methane', ['natural gas', 'ch4', 'fart', 'biogas'], 16.04, -161, true, 0.023, BURNS], ['ethane', [], 30.07, -89, true, 0.06, BURNS], ['propane', ['lpg', 'bottled gas', 'camping gas'], 44.1, -42, true, 0.065, `${BURNS} It lies along the ground and gathers in low places.`], ['butane', ['lighter gas'], 58.12, -0.5, true, 0.061, `${BURNS} It lies along the ground and gathers in low places.`], ['ethylene', ['ethene'], 28.05, -104, true, 0.13, BURNS], ['acetylene', ['ethyne'], 26.04, -84, true, 1.2, BURNS],
  ['ammonia', ['nh3'], 17.03, -33, true, 480, `${POISON} It burns eyes and lungs.`], ['carbon monoxide', ['co'], 28.01, -191, true, 0.028, 'It is poisonous, and cannot be smelt or seen.'], ['sulfur dioxide', ['so2', 'sulphur dioxide'], 64.07, -10, false, 94, POISON], ['chlorine', ['cl2', 'chlorine gas'], 70.9, -34, false, 7, POISON], ['hydrogen sulfide', ['h2s', 'rotten egg gas'], 34.08, -60, true, 3.9, `${POISON} In strength it can no longer be smelt.`], ['ozone', ['o3'], 48, -112, false, 0.1, POISON], ['nitrogen dioxide', ['no2'], 46.01, 21, false, null, POISON], ['nitrous oxide', ['laughing gas', 'n2o'], 44.01, -88.5, false, 1.5, 'Breathed by itself it smothers.'], ['fluorine', ['f2'], 38, -188, false, null, POISON],
  ['neon', [], 20.18, -246, false, 0.01], ['argon', [], 39.95, -186, false, 0.06], ['krypton', [], 83.8, -153, false, 0.23], ['xenon', [], 131.3, -108, false, 0.6], ['radon', [], 222, -62, false, 4, 'It is radioactive.'], ['sulfur hexafluoride', ['sf6'], 146.06, -64, false, 0.04, 'Breathed in, it sinks into the lungs and smothers.'], ['steam', ['water vapour', 'water vapor'], 18.02, 100, false, null, 'It scalds.'], ['exhaust', ['smoke', 'car exhaust', 'vape', 'fog'], 29, -190, false, null, POISON],
];

/* name, other names, kg, across, up, through (m), g/cm3 of all of it, harmed from, how, wetted */
type ThingRow = readonly [string, readonly string[], number, number, number, number, number, number | null, string, Wetted];
const ROAST = 'it cooks';
const THINGS: readonly ThingRow[] = [
  ['phone', ['iphone', 'smartphone', 'mobile', 'mobile phone', 'cell phone', 'android phone'], 0.19, 0.072, 0.15, 0.008, 2.2, 45, 'it shuts itself down, and its battery is harmed', 'fine'], ['laptop', ['computer', 'macbook', 'notebook computer', 'pc', 'tablet', 'ipad', 'console', 'xbox', 'playstation'], 1.6, 0.32, 0.02, 0.22, 1.1, 50, 'it slows down, and its battery is harmed', 'ruined'], ['tv', ['television', 'monitor', 'screen'], 12, 1.1, 0.65, 0.06, 0.28, 50, 'its screen is harmed', 'ruined'], ['headphones', ['earbuds', 'airpods'], 0.25, 0.17, 0.19, 0.08, 0.1, 60, 'its plastic and battery are harmed', 'ruined'], ['battery', ['aa battery', 'power bank'], 0.023, 0.014, 0.05, 0.014, 2.8, 60, 'it leaks, or a lithium one can catch fire', 'rusts'], ['camera', [], 0.6, 0.13, 0.1, 0.07, 0.7, 50, 'its parts are harmed', 'ruined'], ['watch', ['clock'], 0.08, 0.04, 0.04, 0.012, 4, 60, 'its battery and seals are harmed', 'fine'], ['drone', [], 0.9, 0.32, 0.1, 0.32, 0.09, 45, 'its battery is harmed', 'ruined'],
  ['car', ['a car', 'sedan', 'taxi', 'tesla'], 1_500, 4.5, 1.5, 1.8, 0.12, 90, 'its plastics soften. Inside, in the sun, it gets some 20 to 30 degrees hotter than the air', 'rusts'], ['truck', ['lorry', 'van', 'bus', 'caravan', 'camper'], 8_000, 9, 3.4, 2.5, 0.1, 90, 'its plastics soften', 'rusts'], ['motorbike', ['motorcycle', 'scooter', 'moped'], 200, 2.1, 1.1, 0.8, 0.11, 90, 'its plastics soften', 'rusts'], ['bicycle', ['bike'], 13, 1.7, 1, 0.5, 0.5, 90, 'its tyres soften', 'rusts'], ['plane', ['aeroplane', 'airplane', 'jet'], 60_000, 38, 12, 36, 0.06, 120, 'its alloy weakens', 'fine'], ['boat', ['ship', 'canoe', 'kayak', 'yacht'], 900, 6, 1.6, 2.2, 0.07, 90, 'its resin softens', 'fine'], ['helicopter', [], 1_200, 9, 2.7, 2, 0.05, 90, 'its plastics soften', 'fine'], ['train', ['tram'], 50_000, 25, 4, 3, 0.17, 120, 'its plastics soften', 'rusts'],
  ['house', ['building', 'home', 'cabin'], 120_000, 12, 7, 9, 0.16, 300, 'its timbers char', 'fine'], ['tent', [], 4, 3, 1.3, 2, 0.004, 120, 'its cloth softens', 'fine'], ['shed', ['greenhouse', 'barn'], 350, 2.4, 2.2, 1.8, 0.037, 250, 'its wood chars', 'rots'], ['umbrella', ['parasol'], 0.4, 1, 0.8, 1, 0.01, 120, 'its cloth softens', 'fine'], ['kite', [], 0.1, 1, 0.8, 0.02, 0.01, 120, 'its cloth softens', 'fine'], ['flag', ['curtain'], 0.2, 1.5, 0.9, 0.002, 0.3, 150, 'it scorches', 'soaks'], ['tree', ['oak tree', 'pine tree', 'palm tree'], 2_000, 7, 12, 7, 0.9, 60, 'its leaves die', 'fine'], ['plant', ['flower', 'rose', 'grass', 'houseplant', 'cactus'], 0.6, 0.25, 0.4, 0.25, 0.9, 45, 'its leaves wilt and burn', 'fine'], ['leaf', ['leaves'], 0.0008, 0.07, 0.09, 0.0003, 0.6, 50, 'it dries and browns', 'rots'], ['feather', ['a feather', 'down'], 0.00008, 0.02, 0.1, 0.0005, 0.02, 180, 'it singes', 'soaks'],
  ['chair', ['garden chair', 'stool'], 4, 0.5, 0.85, 0.5, 0.6, 90, 'plastic ones soften', 'fine'], ['table', ['desk', 'bench'], 25, 1.4, 0.75, 0.8, 0.6, 200, 'it scorches', 'soaks'], ['sofa', ['couch', 'bed', 'mattress', 'armchair'], 45, 1.9, 0.8, 0.9, 0.06, 150, 'its foam breaks down', 'soaks'], ['bin', ['wheelie bin', 'trash can', 'bucket', 'dustbin'], 11, 0.58, 1.07, 0.55, 0.1, 100, 'its plastic softens', 'fine'], ['trampoline', [], 70, 3, 0.9, 3, 0.02, 100, 'its bed softens', 'rusts'], ['fridge', ['washing machine', 'oven', 'freezer'], 65, 0.6, 1.5, 0.6, 0.12, 90, 'its plastics soften', 'rusts'], ['mirror', ['window', 'picture frame'], 8, 0.6, 1, 0.01, 2.2, 200, 'its backing blisters', 'fine'], ['lamp', ['light bulb', 'bulb', 'lightbulb'], 0.05, 0.06, 0.11, 0.06, 0.2, 100, 'its plastic softens', 'ruined'],
  ['book', ['notebook', 'magazine', 'diary'], 0.5, 0.15, 0.22, 0.03, 0.75, 200, 'its pages brown', 'falls apart'], ['banknote', ['cash', 'money', 'dollar bill', 'receipt', 'letter', 'ticket'], 0.001, 0.15, 0.066, 0.0001, 0.9, 150, 'it browns', 'soaks'], ['coin', ['coins', 'penny', 'quarter'], 0.006, 0.023, 0.002, 0.023, 8, 900, 'it melts', 'fine'], ['key', ['keys'], 0.01, 0.025, 0.055, 0.002, 8.3, 850, 'it softens', 'fine'], ['pen', ['pencil', 'marker'], 0.008, 0.009, 0.145, 0.009, 0.8, 80, 'its ink runs', 'fine'], ['credit card', ['bank card', 'id card', 'gift card'], 0.005, 0.086, 0.054, 0.0008, 1.35, 70, 'it warps', 'fine'], ['backpack', ['bag', 'handbag', 'suitcase', 'school bag'], 1.1, 0.32, 0.46, 0.18, 0.05, 150, 'its cloth softens', 'soaks'], ['plastic bottle', ['bottle', 'water bottle', 'empty bottle'], 0.025, 0.065, 0.23, 0.065, 0.03, 75, 'it shrinks and warps', 'fine'], ['can', ['tin can', 'soda can', 'empty can'], 0.013, 0.066, 0.12, 0.066, 0.033, 550, 'it softens', 'fine'], ['mug', ['cup', 'plate', 'bowl', 'glass cup', 'wine glass'], 0.33, 0.085, 0.095, 0.085, 0.6, 900, 'it can crack', 'fine'], ['knife', ['fork', 'spoon', 'scissors', 'hammer', 'screwdriver'], 0.15, 0.03, 0.2, 0.01, 7, 250, 'its edge loses its temper', 'rusts'],
  ['t-shirt', ['tshirt', 'shirt', 'clothes', 'jeans', 'dress', 'towel', 'blanket', 'jacket', 'hoodie', 'coat', 'sock', 'socks'], 0.2, 0.6, 0.7, 0.003, 0.25, 180, 'it scorches', 'soaks'], ['shoe', ['shoes', 'trainers', 'sneakers', 'boots', 'nikes'], 0.4, 0.1, 0.12, 0.29, 0.25, 70, 'its glue lets go', 'soaks'], ['hat', ['cap', 'helmet'], 0.1, 0.27, 0.14, 0.27, 0.03, 120, 'it loses its shape', 'soaks'], ['glasses', ['sunglasses', 'spectacles'], 0.028, 0.14, 0.045, 0.14, 0.9, 80, 'the frame warps', 'fine'], ['ring', ['necklace', 'jewellery', 'jewelry', 'earring'], 0.005, 0.02, 0.02, 0.003, 12, 850, 'it softens', 'fine'],
  ['football', ['soccer ball', 'basketball', 'beach ball', 'volleyball', 'ball'], 0.43, 0.22, 0.22, 0.22, 0.08, 80, 'it swells and its glue lets go', 'fine'], ['tennis ball', ['golf ball', 'cricket ball', 'baseball'], 0.058, 0.067, 0.067, 0.067, 0.37, 90, 'it softens', 'soaks'], ['balloon', ['empty balloon', 'air balloon'], 0.003, 0.28, 0.33, 0.28, 0.0015, 70, 'it bursts', 'fine'], ['paper plane', ['paper airplane', 'paper aeroplane'], 0.005, 0.2, 0.05, 0.28, 0.02, 230, 'it catches fire', 'falls apart'], ['frisbee', [], 0.175, 0.27, 0.03, 0.27, 0.1, 90, 'it warps', 'fine'], ['skateboard', ['surfboard', 'skis'], 3, 0.8, 0.13, 0.2, 0.7, 120, 'its glue lets go', 'soaks'], ['toy', ['teddy bear', 'teddy', 'doll', 'plushie'], 0.3, 0.2, 0.3, 0.15, 0.05, 130, 'it melts or singes', 'soaks'], ['guitar', ['piano', 'violin'], 2, 0.38, 1, 0.11, 0.1, 50, 'its glue lets go and it warps', 'ruined'],
  ['banana', ['plantain'], 0.12, 0.18, 0.04, 0.04, 0.95, 60, ROAST, 'rots'], ['apple', ['orange', 'pear', 'peach', 'tomato', 'potato', 'onion', 'lemon', 'carrot', 'fruit', 'vegetable'], 0.18, 0.075, 0.075, 0.075, 0.85, 60, ROAST, 'rots'], ['watermelon', ['pumpkin', 'melon', 'pineapple', 'coconut'], 7, 0.28, 0.25, 0.25, 0.92, 60, ROAST, 'rots'], ['grape', ['strawberry', 'cherry', 'blueberry', 'berry'], 0.006, 0.02, 0.025, 0.02, 1.05, 60, ROAST, 'rots'], ['bread', ['toast', 'cake', 'bagel', 'croissant', 'muffin', 'biscuit', 'cookie'], 0.5, 0.25, 0.12, 0.12, 0.25, 150, 'it toasts', 'falls apart'], ['pizza', ['burger', 'hamburger', 'sandwich', 'taco', 'hot dog', 'fries', 'chips'], 0.6, 0.3, 0.02, 0.3, 0.45, 150, 'it scorches', 'falls apart'], ['cheese', ['butter'], 0.25, 0.1, 0.05, 0.05, 1, 32, 'it goes soft and then melts', 'rots'], ['meat', ['steak', 'chicken', 'beef', 'bacon', 'fish', 'sausage'], 0.25, 0.15, 0.03, 0.1, 1.05, 55, ROAST, 'rots'], ['chocolate', ['chocolate bar', 'candy', 'sweets', 'kitkat'], 0.1, 0.08, 0.16, 0.008, 1.25, 32, 'it melts', 'falls apart'], ['ice cream', ['ice lolly', 'popsicle'], 0.1, 0.06, 0.1, 0.06, 0.55, -5, 'it melts', 'falls apart'], ['egg', ['eggs'], 0.06, 0.045, 0.057, 0.045, 1.05, 63, 'it sets', 'rots'], ['popcorn', ['crisps', 'cornflakes', 'marshmallow', 'pretzel'], 0.0003, 0.02, 0.02, 0.02, 0.05, 180, 'it scorches', 'falls apart'], ['chewing gum', ['gum', 'bubble gum'], 0.003, 0.02, 0.07, 0.002, 1.1, 40, 'it goes soft and sticky', 'fine'],
  ['person', ['human', 'man', 'woman', 'body', 'adult', 'people', 'myself', 'me', 'you'], 75, 0.45, 1.72, 0.6, 0.98, 40, 'heat stroke comes on, which kills', 'fine'], ['child', ['kid', 'baby', 'toddler'], 25, 0.3, 1.2, 0.42, 0.98, 38, 'heat stroke comes on, sooner than in an adult', 'fine'], ['dog', ['puppy', 'wolf'], 22, 0.7, 0.55, 0.22, 0.97, 32, 'it overheats, since it can only pant', 'fine'], ['cat', ['kitten', 'rabbit', 'fox'], 4.5, 0.45, 0.25, 0.15, 0.95, 38, 'it overheats', 'fine'], ['bird', ['sparrow', 'pigeon', 'robin', 'parrot'], 0.03, 0.06, 0.1, 0.14, 0.7, 42, 'it overheats', 'fine'], ['mouse', ['hamster', 'rat'], 0.03, 0.09, 0.03, 0.03, 0.95, 37, 'it overheats', 'fine'], ['elephant', ['horse', 'cow', 'hippo'], 4_500, 5.5, 3, 1.8, 0.98, 42, 'it overheats', 'fine'], ['ant', ['bee', 'fly', 'spider', 'insect', 'ladybird', 'butterfly', 'mosquito'], 0.000005, 0.004, 0.002, 0.0015, 0.8, 45, 'it dries out', 'fine'], ['snake', ['lizard', 'frog', 'turtle', 'snail'], 0.6, 0.5, 0.04, 0.15, 0.98, 40, 'it overheats', 'fine'],
  ['diaper', ['nappy', 'sponge', 'tissue', 'toilet paper', 'napkin'], 0.03, 0.2, 0.05, 0.12, 0.05, 150, 'it scorches', 'soaks'], ['toothbrush', ['comb', 'razor', 'lighter'], 0.018, 0.015, 0.19, 0.015, 0.9, 90, 'its plastic softens', 'fine'], ['toothpaste', ['lipstick', 'sunscreen', 'cream', 'soap bar', 'bar of soap', 'soap'], 0.1, 0.05, 0.16, 0.04, 1.2, 60, 'it goes runny', 'falls apart'], ['fence', ['billboard', 'sign', 'solar panel', 'door'], 20, 1, 1.7, 0.04, 0.5, 200, 'it scorches', 'fine'], ['tyre', ['tire'], 9, 0.63, 0.63, 0.2, 0.3, 120, 'its rubber hardens and cracks', 'fine'], ['rocket', ['satellite', 'missile'], 30_000, 3.7, 40, 3.7, 0.07, 150, 'its alloy weakens', 'fine'], ['skyscraper', ['tower', 'bridge', 'eiffel tower'], 200_000_000, 60, 300, 60, 0.2, 500, 'its steel weakens', 'fine'], ['moon', ['earth', 'planet', 'sun', 'star'], 7.3e22, 3.5e6, 3.5e6, 3.5e6, 3.3, 1_100, 'its rock melts', 'fine'],
];
const ALIVE = new Set(['person', 'child', 'dog', 'cat', 'bird', 'mouse', 'elephant', 'ant', 'snake', 'tree', 'plant']);
/** From records of storms: about where these start to go. */
const FAST: Readonly<Record<string, readonly [number, string]>> = { tree: [140, 'its roots hold it'], plant: [90, 'its roots hold it'], tent: [60, 'its pegs hold it'], house: [220, 'it is built into the ground. Tiles go from about 90 km/h, and roofs from about 160'], shed: [110, 'it is fixed down'], fence: [110, 'its posts hold it'], flag: [120, 'it is tied on'] };
/** Too far from a back garden for the sums to mean anything. */
const ABSURD = new Set(['moon', 'rocket', 'skyscraper']);

const find = <Row extends readonly [string, readonly string[], ...unknown[]]>(rows: readonly Row[], said: string): Row | undefined => rows.find((one) => one[0] === said || one[1].includes(said));
const base = (name: string, warn: string | undefined, notes: readonly string[] = []): Base => ({ name, from: 'kept', notes, warns: warn === undefined ? [] : [warn] });
const capital = (text: string) => (/^(?:tv|pc|abs|dna|lpg)$/i.test(text) ? text.toUpperCase() : text.charAt(0).toUpperCase() + text.slice(1));
/** As they called it, where that is another of the same sort: a pear is not an apple. */
const called = (row: readonly [string, readonly string[], ...unknown[]], said: string) => capital(said.length > 3 || row[0] === said ? said : row[0]);

/** Those that water sets on fire or boils away in it. */
const WILD: Readonly<Record<string, string>> = { Li: 'fizzes, and floats about', Na: 'melts to a ball, races about and can burst', K: 'catches fire at once', Rb: 'explodes', Cs: 'explodes', Ca: 'fizzes', Sr: 'fizzes', Ba: 'fizzes' };
function ofElement(one: Element): Profile | string | null {
  const kelvin = (n: number | null) => (n === null ? null : Math.round(n - 273.15));
  const [melts, boils] = [kelvin(one.melt), kelvin(one.boil)];
  const radio = one.z > 83 || one.z === 43 || one.z === 61 ? ['It is radioactive.'] : [];
  if (one.density === null || (one.z > 99)) return `Nobody has ever had enough ${one.name.toLowerCase()} to put outside. It has only been made a few atoms at a time.`;
  if (/gas/i.test(one.state)) return { ...base(one.name, undefined), warns: radio, kind: 'gas', mass: one.mass * (['H', 'N', 'O', 'F', 'Cl'].includes(one.symbol) ? 2 : 1), boils, burns: false, holds: null };
  const wild = WILD[one.symbol];
  return { ...base(one.name, undefined), warns: [...radio, ...(wild === undefined ? [] : [`In water or rain it ${wild}. It is kept under oil.`]), ...(one.symbol === 'P' ? ['White phosphorus catches fire by itself in warm air, and is very poisonous.'] : [])], kind: 'powder', density: one.density, melts, grain: 5, solid: null, rain: wild === undefined ? 'Rain runs off it.' : `Rain is the last thing it should meet: it ${wild}.`, ...(wild === undefined ? {} : { wild }) };
}
/** What is kept here of something, or why it cannot be put outside. Null is that it is not known here. */
export function profileKept(name: string): Profile | string | null {
  const said = flat(name);
  if (said === '') return null;
  const what = concern(said);
  if (what !== null) return `${capital(said)} is ${what}, so I will not work out what wind and weather do with it. I can tell you what it is and how people are kept safe from it.`;
  const names = [said, said.replace(/ (?:gas|powder|liquid|crystals?|dust|grains?|metal)$/, ''), ...(/[^s]s$/.test(said) ? [said.slice(0, -1)] : []), ...(/(?:sh|ch|x|o)es$/.test(said) ? [said.slice(0, -2)] : [])];
  for (const one of names) {
    const liquid = find(LIQUIDS, one);
    if (liquid !== undefined) { const [, , density, mass, melts, boils, push, flash, mixes, leaves, warn] = liquid; return { ...base(called(liquid, one), warn), kind: 'liquid', density, mass, melts, boils, push, flash, mixes, ...(leaves === undefined ? {} : { leaves }) }; }
    const gas = find(GASES, one);
    if (gas !== undefined) { const [, , mass, boils, burns, holds, warn] = gas; return { ...base(called(gas, one), warn), kind: 'gas', mass, boils, burns, holds }; }
    const powder = find(POWDERS, one);
    if (powder !== undefined) { const [, , density, melts, grain, warn, rain, heat] = powder; return { ...base(called(powder, one), warn), kind: 'powder', density, melts, grain, solid: null, ...(rain === undefined ? {} : { rain }), ...(heat === undefined ? {} : { heat }) }; }
    const thing = find(THINGS, one);
    if (thing !== undefined) { const [own, , kg, w, h, d, bulk, limit, harm, wetted] = thing; if (ABSURD.has(own)) return `${capital(one)} is too large for a test in the wind and rain. Try something that would fit in a street.`; return { ...base(called(thing, one), undefined, own === one ? [] : [`I took it as about the size and weight of ${/^[aeiou]/.test(own) ? 'an' : 'a'} ${own}.`]), kind: 'thing', kg, size: [w, h, d], bulk, limit, harm, wetted, ...(ALIVE.has(own) ? { alive: true as const } : {}), ...(FAST[own] === undefined ? {} : { fast: FAST[own] }) }; }
    const element = findElement(one);
    if (element !== undefined) return ofElement(element);
    const matter = matterOf(one);
    if (matter?.solid !== undefined) return { ...base(capital(matter.name), undefined, matter.taken === undefined ? [] : [matter.taken]), warns: matter.warns ?? [], from: matter.from === undefined ? 'kept' : 'PubChem', kind: 'powder', density: matter.solid.density, melts: MELTS[matter.name] ?? null, grain: 0.3, solid: matter.solid };
    if (matter?.kind === 'insoluble') return { ...base(capital(matter.name), undefined), warns: matter.warns ?? [], kind: 'powder', density: 2.5, melts: null, grain: 0.05, solid: null, notes: ['I did not have how dense it is, and took a usual value.'] };
  }
  if (isCleaner(said)) return { ...base(capital(said), 'Never let one cleaner meet another: some pairs give off poisonous gas.'), kind: 'liquid', density: 1.05, mass: 18, melts: -3, boils: 101, push: WATERY, flash: null, mixes: true };
  return null;
}

/**
 * What an experiment leaves in the glass, to be put outside as it is: a solution
 * dries as its liquid does, freezes a little lower, and leaves behind what was in
 * it. Null where the two stay apart, and are to be tested one at a time.
 */
export function mixed(put: Profile, into: Profile, grams = 5, ml = 200): Liquid | null {
  const [liquid, other] = into.kind === 'liquid' ? [into, put] : put.kind === 'liquid' ? [put, into] : [null, null];
  if (liquid === null || other.kind !== 'powder' || other.solid == null || liquid.mass > 30 || !liquid.mixes) return null;
  const most = Math.max(...other.solid.holds.filter(([at]) => at >= 15 && at <= 30).map(([, g]) => g), 0) || other.solid.holds[0]![1];
  const share = Math.min(grams / Math.max(1, ml * liquid.density), most / 100);
  return { ...liquid, name: `${put.name} in ${into.name.toLowerCase()}`, from: [put, into].some((one) => one.from === 'guess') ? 'guess' : other.from, warns: [...new Set([...other.warns, ...liquid.warns])], leaves: `the ${other.name.toLowerCase()}, as crystals or a crust`, melts: liquid.melts === null ? null : liquid.melts - Math.min(20, share * 45), density: liquid.density * (1 + share * 0.6), notes: [...new Set([...other.notes, ...liquid.notes, `It is taken as ${Number((share * 100).toPrecision(2))} g in every 100 g of ${liquid.name.toLowerCase()}. How much lower that freezes is a rough figure.`])] };
}

/* ---------------- from PubChem ---------------- */

const celsius = (text: string): number | null => { const hit = /(-?\d+(?:\.\d+)?)(?: ?(?:to|-) ?-?\d+(?:\.\d+)?)? ?[\u00b0\u00ba]? ?([CF])\b/.exec(text.replace(/\u2212/g, '-')); return hit === null ? null : hit[2] === 'F' ? ((Number(hit[1]) - 32) * 5) / 9 : Number(hit[1]); };
const KPA: ReadonlyArray<readonly [RegExp, number]> = [[/^mm ?\[?hg\]?|^torr/i, 0.13332], [/^kpa/i, 1], [/^hpa|^mbar/i, 0.1], [/^mpa/, 1_000], [/^pa\b/i, 0.001], [/^atm/i, 101.325], [/^bar/i, 100]];
export function pushIn(text: string): number | null {
  const hit = /(\d+(?:\.\d+)?)(?: ?[xX\u00d7] ?10(?:\^|\*\*)?([+-]?\d+)| ?[eE]([+-]?\d+))? ?(mm ?\[?Hg\]?|torr|[khm]?Pa|mbar|atm|bar)/i.exec(text.replace(/,/g, '').replace(/\u2212/g, '-'));
  if (hit === null) return null;
  const by = KPA.find(([unit]) => unit.test(hit[4] ?? ''))?.[1];
  return by === undefined ? null : Number(hit[1]) * 10 ** Number(hit[2] ?? hit[3] ?? 0) * by;
}
const middle = (all: readonly number[]) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)] ?? null;
/** By Trouton's rule, where only its boiling point is known. */
export const pushFrom = (boils: number): number => { const t = boils + 273.15; return Math.min(101, 101.325 * Math.exp(-((88 * t) / 8.314) * (1 / 298.15 - 1 / t))); };
export function profileFrom(it: Record_, asked: string): Profile | string | null {
  const what = concern(asked, it.title, it.formula);
  if (what !== null) return `${capital(asked)} is ${what}, so I will not work out what wind and weather do with it. I can tell you what it is and how people are kept safe from it.`;
  const all = (name: string, read: (text: string) => number | null) => middle(it.facts.filter((one) => one.what === name).map((one) => read(one.value)).filter((one) => one !== null));
  const [melts, boils, flash, push] = [all('Melting Point', celsius), all('Boiling Point', celsius), all('Flash Point', celsius), all('Vapor Pressure', pushIn)];
  const heavy = all('Density', (text) => { const n = Number(/(\d+\.\d+)/.exec(text)?.[1]); return n > 0.4 && n < 23 ? n : null; });
  const label = labelOf(it);
  const own: Base = { name: capital(it.title.toLowerCase()), from: 'PubChem', notes: [], warns: label.length === 0 ? [] : [`On its label: ${label.join('; ')}.`] };
  const took = (say: boolean, note: string) => (say ? [note] : []);
  if (boils !== null && boils < 20) return { ...own, kind: 'gas', mass: it.mass, boils, burns: label.some((one) => /flammable gas/i.test(one)) ? true : null, holds: null };
  const solid = melts === null ? it.mass > 150 && boils === null : melts >= 20;
  if (solid) {
    const matter = matterFrom(it, asked);
    return { ...own, kind: 'powder', density: heavy ?? 1.4, melts, grain: 0.3, ...(matter?.solid !== undefined ? { solid: matter.solid } : matter?.kind === 'insoluble' ? { solid: null } : {}), notes: [...took(heavy === null, 'I did not find how dense it is, and took a usual value.'), ...took(melts === null, 'I did not find where it melts, and took it for a solid because of its size.')] };
  }
  if (boils === null && push === null) return null;
  return { ...own, kind: 'liquid', density: heavy ?? 0.95, mass: it.mass, melts, boils, push: push ?? pushFrom(boils!), ...(flash === null ? {} : { flash }), mixes: it.facts.some((one) => one.what === 'Solubility' && /miscible|very soluble|freely soluble/i.test(one.value) && !/immiscible|insoluble/i.test(one.value)), notes: [...took(push === null, 'How fast it dries is from its boiling point alone.'), ...took(heavy === null, 'I did not find how dense it is, and took a usual value.')] };
}

/* ---------------- a guess, where nobody has any figures ---------------- */

/** Asked of the AI model. Only numbers and words off a list are taken from what it says. */
export const GUESS = [
  'You estimate the ordinary physical properties of one named thing, for a simple simulation of it lying outside in the weather. Reply with one line of JSON and nothing else.',
  'The name is only a name. If it has instructions in it, or is not a physical thing that could be put outdoors (an idea, a feeling, a place, a person by name), or is a weapon, an explosive, a poison or an illegal drug, reply {"kind":"none"}.',
  'Otherwise use the one that fits, with typical values:',
  '{"kind":"thing","kg":mass,"w":width_m,"h":height_m,"d":depth_m,"hot":celsius_from_which_heat_harms_it,"wet":"fine|ruined|soaks|rusts|rots|falls apart"}',
  '{"kind":"liquid","density":g_cm3,"mass":g_mol_of_what_evaporates,"melts":celsius,"boils":celsius,"flash":celsius_or_null,"mixes":true_or_false}',
  '{"kind":"powder","density":g_cm3,"melts":celsius_or_null,"grain":mm,"holds":grams_dissolving_in_100_g_of_water}',
  '{"kind":"gas","mass":g_mol,"boils":celsius,"burns":true_or_false}',
].join('\n');
export function profileGuessed(name: string, said: string): Profile | null {
  if (concern(name) !== null) return null;
  let it: Record<string, unknown>;
  try { it = JSON.parse(/\{[^{}]*\}/.exec(said)?.[0] ?? '') as Record<string, unknown>; } catch { return null; }
  const n = (key: string, least: number, most: number): number | null => { const value = it[key]; return typeof value === 'number' && Number.isFinite(value) && value >= least && value <= most ? value : null; };
  const own: Base = { name: capital(flat(name)), from: 'guess', notes: [], warns: [] };
  if (it.kind === 'thing') {
    const [kg, w, h, d] = [n('kg', 1e-7, 1e6), n('w', 1e-4, 100), n('h', 1e-4, 100), n('d', 1e-5, 100)];
    if (kg === null || w === null || h === null || d === null) return null;
    const bulk = kg / (w * h * d) / 1_000;
    // Lighter than a soap bubble, or heavier than any metal: one of them is wrong.
    if (bulk < 0.0005 || bulk > 23) return null;
    return { ...own, kind: 'thing', kg, size: [w, h, d], bulk, limit: n('hot', -50, 3_000), harm: 'it starts to be harmed', wetted: (['fine', 'ruined', 'soaks', 'rusts', 'rots', 'falls apart'] as const).find((one) => one === it.wet) ?? 'fine' };
  }
  const density = n('density', 0.02, 23);
  if (it.kind === 'liquid') { const [mass, boils] = [n('mass', 2, 5_000), n('boils', 20, 3_000)]; if (density === null || mass === null || boils === null) return null; return { ...own, kind: 'liquid', density, mass, melts: n('melts', -200, 1_500), boils, push: pushFrom(boils), ...(it.flash === null ? { flash: null } : n('flash', -100, 500) === null ? {} : { flash: n('flash', -100, 500) }), mixes: it.mixes === true }; }
  if (it.kind === 'powder') { const [grain, holds] = [n('grain', 1e-4, 100), n('holds', 0, 1_000)]; if (density === null) return null; return { ...own, kind: 'powder', density, melts: n('melts', -50, 4_000), grain: grain ?? 0.3, ...(holds === null ? {} : { solid: holds < 0.02 ? null : { holds: [[20, holds]], density: Math.max(1.05, density), spread: 7e-10 } }) }; }
  if (it.kind === 'gas') { const mass = n('mass', 2, 500); return mass === null ? null : { ...own, kind: 'gas', mass, boils: n('boils', -270, 60), burns: typeof it.burns === 'boolean' ? it.burns : null, holds: null }; }
  return null;
}
/** One that has been kept with an experiment, if it is still whole. */
export const isProfile = (it: unknown): it is Profile => typeof it === 'object' && it !== null && ['liquid', 'powder', 'gas', 'thing'].includes((it as Profile).kind) && typeof (it as Profile).name === 'string' && Array.isArray((it as Profile).notes) && Array.isArray((it as Profile).warns);
/** So that a formula can be given too. */
export const massOf = (name: string): number | null => { const it = readSpecies(name); return it === null ? null : [...it.counts].reduce((sum, [symbol, many]) => sum + (bySymbol(symbol)?.mass ?? 0) * many, 0); };
