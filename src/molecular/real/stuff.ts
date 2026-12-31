import type { Solid } from './physics.js';

/**
 * Things as they come out of a cupboard, a shed or a chemist's, with what has
 * been measured of them.
 *
 * Grams that 100 g of water holds are from the CRC Handbook and the makers' own
 * sheets, and are for the form it is sold in. How fast each spreads in water at 25
 * degrees is from Cussler's Diffusion and the CRC, or from the size of the
 * molecule where nobody has measured it (see `spreadOf`). A test holds the list
 * against PubChem's figures.
 *
 * The last says whether it is an everyday thing, safe to be told how to do better.
 */
export const SOLIDS: ReadonlyArray<readonly [string, readonly string[], Solid, boolean]> = [
  /* the kitchen */
  ['salt', ['sodium chloride', 'table salt', 'nacl', 'sea salt', 'rock salt', 'kosher salt'], { holds: [[0, 35.7], [20, 35.9], [60, 37.1], [100, 39.1]], density: 2.165, spread: 1.61e-9 }, true],
  ['sugar', ['sucrose', 'table sugar', 'cane sugar', 'brown sugar', 'icing sugar', 'caster sugar', 'powdered sugar', 'granulated sugar'], { holds: [[0, 179], [20, 204], [60, 287], [100, 487]], density: 1.587, spread: 5.2e-10, syrup: 3 }, true],
  ['glucose', ['dextrose', 'd-glucose', 'grape sugar'], { holds: [[0, 54], [20, 90], [30, 120], [50, 244]], density: 1.54, spread: 6.7e-10, syrup: 2.5 }, true],
  ['fructose', ['fruit sugar', 'd-fructose'], { holds: [[20, 375], [30, 440], [50, 740]], density: 1.69, spread: 7e-10, syrup: 4 }, true],
  ['lactose', ['milk sugar'], { holds: [[0, 11.9], [25, 21.6], [60, 58]], density: 1.53, spread: 5.3e-10 }, true],
  ['sorbitol', [], { holds: [[20, 220], [25, 235], [40, 400]], density: 1.489, spread: 6.5e-10, syrup: 3 }, true],
  ['xylitol', [], { holds: [[20, 168], [50, 400]], density: 1.52, spread: 7.4e-10, syrup: 2.5 }, true],
  ['erythritol', [], { holds: [[20, 53], [25, 61], [60, 180]], density: 1.45, spread: 8.1e-10 }, true],
  ['msg', ['monosodium glutamate', 'e621', 'sodium glutamate'], { holds: [[0, 64], [20, 72], [60, 100]], density: 1.62, spread: 7.4e-10 }, true],
  ['baking soda', ['sodium bicarbonate', 'sodium hydrogencarbonate', 'nahco3', 'bicarbonate of soda', 'bicarb'], { holds: [[0, 6.9], [20, 9.6], [60, 16.4], [100, 23.6]], density: 2.2, spread: 1.26e-9 }, true],
  ['citric acid', ['e330'], { holds: [[10, 117.6], [20, 147.8], [60, 277], [100, 526]], density: 1.665, spread: 6.6e-10, syrup: 2.5 }, true],
  ['tartaric acid', ['e334'], { holds: [[0, 115], [20, 139], [50, 195], [100, 343]], density: 1.76, spread: 8e-10, syrup: 2 }, true],
  ['malic acid', ['e296', 'dl-malic acid'], { holds: [[20, 55.8]], density: 1.61, spread: 8.2e-10 }, true],
  ['cream of tartar', ['potassium bitartrate', 'potassium hydrogen tartrate'], { holds: [[0, 0.32], [20, 0.57], [60, 2.5], [100, 6.1]], density: 1.98, spread: 9e-10 }, true],
  ['potassium bicarbonate', ['khco3', 'potassium hydrogencarbonate'], { holds: [[0, 22.5], [20, 33.7], [60, 65.6]], density: 2.17, spread: 1.3e-9 }, true],
  ['sodium citrate', ['trisodium citrate', 'e331'], { holds: [[25, 72], [100, 167]], density: 1.76, spread: 7e-10 }, true],
  ['sodium acetate', [], { holds: [[0, 36.2], [20, 46.4], [60, 139], [100, 170]], density: 1.528, spread: 1.19e-9 }, true],
  /* what people take, sold as powders */
  ['vitamin c', ['ascorbic acid'], { holds: [[20, 33], [45, 40], [80, 80]], density: 1.65, spread: 8.4e-10 }, true],
  ['creatine', ['creatine monohydrate'], { holds: [[4, 0.6], [20, 1.4], [50, 3.4], [60, 4.5]], density: 1.33, spread: 8.8e-10 }, true],
  ['glycine', [], { holds: [[0, 14.2], [25, 25], [50, 39.1], [100, 67.2]], density: 1.61, spread: 1.06e-9 }, true],
  ['potassium chloride', ['kcl', 'low-sodium salt', 'lite salt'], { holds: [[0, 28], [20, 34.2], [60, 45.8], [100, 56.3]], density: 1.984, spread: 1.99e-9 }, true],
  ['epsom salt', ['magnesium sulfate', 'magnesium sulphate', 'mgso4', 'epsom salts', 'bath salts'], { holds: [[0, 22], [20, 35.1], [60, 54.6], [100, 50.2]], density: 1.68, spread: 8.5e-10 }, true],
  ['caffeine', [], { holds: [[16, 1.35], [25, 2.2], [80, 18], [100, 67]], density: 1.23, spread: 7.6e-10 }, false],
  ['aspirin', ['acetylsalicylic acid'], { holds: [[10, 0.25], [25, 0.46], [37, 1]], density: 1.4, spread: 7.6e-10 }, false],
  ['paracetamol', ['acetaminophen', 'tylenol', 'panadol'], { holds: [[5, 0.82], [25, 1.45], [37, 2.2], [100, 5]], density: 1.29, spread: 7.6e-10 }, false],
  ['glutamine', ['l-glutamine'], { holds: [[0, 1.76], [18, 2.6], [25, 4.13], [30, 4.8]], density: 1.364, spread: 7.6e-10 }, true],
  ['taurine', [], { holds: [[12, 6.45], [25, 9.5]], density: 1.7, spread: 9e-10 }, true],
  ['beta-alanine', ['beta alanine'], { holds: [[25, 82]], density: 1.44, spread: 9.3e-10 }, true],
  ['leucine', ['l-leucine', 'bcaa', 'bcaas'], { holds: [[0, 2.27], [25, 2.43], [50, 2.89], [75, 3.82], [100, 5.64]], density: 1.293, spread: 7.3e-10 }, true],
  ['citrulline', ['l-citrulline'], { holds: [[20, 22.8]], density: 1.4, spread: 7e-10 }, true],
  ['arginine', ['l-arginine'], { holds: [[25, 20.5]], density: 1.4, spread: 7e-10 }, true],
  ['theanine', ['l-theanine'], { holds: [[0, 38.5], [100, 55.6]], density: 1.2, spread: 7e-10 }, true],
  ['inositol', ['myo-inositol'], { holds: [[25, 14], [60, 28]], density: 1.75, spread: 7e-10 }, true],
  ['vanillin', [], { holds: [[25, 1.1]], density: 1.056, spread: 8.1e-10 }, true],
  ['sucralose', ['splenda'], { holds: [[20, 28.3]], density: 1.69, spread: 5e-10 }, true],
  ['aspartame', [], { holds: [[25, 1]], density: 1.35, spread: 5.4e-10 }, true],
  ['sodium benzoate', ['e211'], { holds: [[20, 63], [100, 71]], density: 1.5, spread: 8.4e-10 }, true],
  ['potassium sorbate', ['e202'], { holds: [[20, 139]], density: 1.363, spread: 8.2e-10 }, true],
  /* cleaning, garden and shed */
  ['boric acid', [], { holds: [[0, 2.59], [20, 4.95], [40, 8.79], [60, 14.9], [80, 23.6], [100, 38]], density: 1.435, spread: 1.1e-9 }, false],
  ['oxygen bleach', ['sodium percarbonate', 'percarbonate', 'oxiclean'], { holds: [[20, 14]], density: 2.1, spread: 1.1e-9 }, false],
  ['washing soda', ['sodium carbonate', 'na2co3', 'soda ash', 'soda crystals'], { holds: [[0, 7], [20, 21.5], [40, 49], [100, 45.5]], density: 2.54, spread: 1.16e-9 }, true],
  ['borax', ['sodium tetraborate', 'sodium borate'], { holds: [[0, 2.1], [20, 5.1], [60, 30], [80, 65]], density: 1.73, spread: 1e-9 }, false],
  ['alum', ['potassium alum', 'potash alum', 'pickling alum'], { holds: [[0, 5.7], [20, 11.4], [60, 57.4], [90, 109]], density: 1.76, spread: 8e-10 }, true],
  ['urea', ['carbamide'], { holds: [[0, 67], [20, 108], [40, 167], [60, 251], [80, 400]], density: 1.32, spread: 1.38e-9, syrup: 1.3 }, true],
  ['ammonium sulfate', ['ammonium sulphate', 'sulfate of ammonia'], { holds: [[0, 70.6], [20, 75.4], [60, 88], [100, 103]], density: 1.77, spread: 1.53e-9 }, true],
  ['potassium sulfate', ['potassium sulphate', 'sulfate of potash'], { holds: [[0, 7.4], [20, 11.1], [60, 18.2], [100, 24.1]], density: 2.66, spread: 1.53e-9 }, true],
  ['magnesium chloride', ['mgcl2'], { holds: [[0, 52.9], [20, 54.6], [60, 61], [100, 73.3]], density: 2.32, spread: 1.25e-9 }, true],
  ['calcium chloride', ['cacl2', 'de-icer'], { holds: [[0, 59.5], [20, 74.5], [60, 137], [100, 159]], density: 2.15, spread: 1.34e-9 }, false],
  ['ammonium chloride', ['nh4cl', 'sal ammoniac'], { holds: [[0, 29.4], [20, 37.2], [60, 55.3], [100, 77.3]], density: 1.53, spread: 1.99e-9 }, false],
  ['copper sulfate', ['copper(ii) sulfate', 'cuso4', 'copper sulphate', 'bluestone'], { holds: [[0, 14.3], [20, 32], [60, 61.8], [100, 114]], density: 2.29, spread: 8.6e-10 }, false],
  ['iron sulfate', ['ferrous sulfate', 'iron(ii) sulfate', 'ferrous sulphate', 'feso4'], { holds: [[0, 15.7], [20, 26.5], [50, 48.6]], density: 1.9, spread: 8.5e-10 }, false],
  ['potassium permanganate', ['kmno4', 'condy\u2019s crystals'], { holds: [[0, 2.8], [20, 6.4], [60, 22.2]], density: 2.7, spread: 1.5e-9 }, false],
  ['benzoic acid', [], { holds: [[0, 0.17], [20, 0.29], [60, 1.15], [90, 4.55]], density: 1.27, spread: 1e-9 }, false],
  ['sodium hydroxide', ['naoh', 'caustic soda', 'lye'], { holds: [[0, 42], [20, 109], [60, 174], [100, 347]], density: 2.13, spread: 2.13e-9 }, false],
];

/** Kilograms in a cubic metre, whether it goes into water, whether it is everyday, and how much slower it is to stir in, being thick. */
export const LIQUIDS: Readonly<Record<string, readonly [density: number, mixes: boolean, friendly: boolean, thick?: number]>> = {
  water: [998, true, true], vodka: [950, true, true], vinegar: [1_005, true, true], 'acetic acid': [1_005, true, true], 'lemon juice': [1_030, true, true], milk: [1_030, true, true], 'soy sauce': [1_180, true, true], 'orange juice': [1_045, true, true], 'washing-up liquid': [1_030, true, true, 5],
  honey: [1_420, true, true, 12], syrup: [1_330, true, true, 6], glycerol: [1_261, true, true, 4], ethanol: [789, true, false], 'isopropyl alcohol': [786, true, false], methanol: [792, true, false], acetone: [784, true, false],
  'vegetable oil': [915, false, true], 'coconut oil': [920, false, true], 'mineral oil': [850, false, true], 'silicone oil': [965, false, true], 'sesame oil': [918, false, true], octane: [703, false, false], petrol: [740, false, false], diesel: [840, false, false], paraffin: [805, false, false], benzene: [877, false, false], toluene: [867, false, false],
};
/** Names that mean one of the others, as people say them. */
export const ALIASES: Readonly<Record<string, string>> = {
  alcohol: 'ethanol', spirits: 'vodka', gin: 'vodka', rum: 'vodka', whisky: 'vodka', whiskey: 'vodka', 'rubbing alcohol': 'isopropyl alcohol', isopropanol: 'isopropyl alcohol', 'white vinegar': 'vinegar', 'cider vinegar': 'vinegar', 'apple cider vinegar': 'vinegar', 'balsamic vinegar': 'vinegar', 'lime juice': 'lemon juice', lemon: 'lemon juice', glycerin: 'glycerol', glycerine: 'glycerol', 'maple syrup': 'syrup', 'corn syrup': 'syrup', 'golden syrup': 'syrup', molasses: 'syrup', treacle: 'syrup', 'agave syrup': 'syrup', 'dish soap': 'washing-up liquid', 'washing up liquid': 'washing-up liquid', 'dishwashing liquid': 'washing-up liquid', detergent: 'washing-up liquid', 'baby oil': 'mineral oil', gasoline: 'petrol', kerosene: 'paraffin',
  limescale: 'calcium carbonate', eggshell: 'calcium carbonate', eggshells: 'calcium carbonate', 'egg shell': 'calcium carbonate', marble: 'calcium carbonate', seashell: 'calcium carbonate', seashells: 'calcium carbonate', shell: 'calcium carbonate', antacid: 'calcium carbonate', 'tap water': 'water', 'hot water': 'water',
  steel: 'iron', nail: 'iron', nails: 'iron', 'iron nail': 'iron', 'cast iron': 'iron', penny: 'copper', foil: 'aluminium', 'aluminum foil': 'aluminium', 'aluminium foil': 'aluminium', aluminum: 'aluminium', silverware: 'silver', 
};
/** Those that swell and thicken, beside the ones whose molecules are kept. */
export const GUM_NAMES: Readonly<Record<string, string>> = { agar: 'Agar', 'agar agar': 'Agar', 'agar-agar': 'Agar', psyllium: 'Psyllium husk', 'psyllium husk': 'Psyllium husk', metamucil: 'Psyllium husk', 'chia seeds': 'Chia seeds', chia: 'Chia seeds', 'gum arabic': 'Gum arabic', 'acacia gum': 'Gum arabic', 'locust bean gum': 'Locust bean gum', 'carob gum': 'Locust bean gum', carrageenan: 'Carrageenan', 'cellulose gum': 'Cellulose gum', cmc: 'Cellulose gum', carboxymethylcellulose: 'Cellulose gum', glucomannan: 'Glucomannan', konjac: 'Glucomannan', 'sodium alginate': 'Sodium alginate', alginate: 'Sodium alginate', 'water beads': 'Water beads', 'sodium polyacrylate': 'Sodium polyacrylate', 'instant snow': 'Sodium polyacrylate', 'super slurper': 'Sodium polyacrylate', cornstarch: 'Starch', 'potato starch': 'Starch', tapioca: 'Starch' };
/** Those with a story of their own, that no one law tells. */
export const STUFF: Readonly<Record<string, string>> = {
  tea: 'tea', coffee: 'coffee', cola: 'fizzy drink', coke: 'fizzy drink', 'diet coke': 'fizzy drink', pepsi: 'fizzy drink', soda: 'fizzy drink', 'soda water': 'fizzy drink', 'sparkling water': 'fizzy drink', lemonade: 'fizzy drink', egg: 'egg', eggs: 'egg', 'an egg': 'egg', 'raw egg': 'egg',
  'tea leaves': 'tea', 'tea bag': 'tea', teabag: 'tea', 'green tea': 'tea', 'black tea': 'tea', 'ground coffee': 'coffee', 'coffee grounds': 'coffee', 'coffee beans': 'coffee', 'instant coffee': 'instant coffee', 'cocoa powder': 'cocoa', cocoa: 'cocoa', 'hot chocolate': 'cocoa', 'milk powder': 'milk powder', 'powdered milk': 'milk powder', 'protein powder': 'protein powder', 'whey protein': 'protein powder', whey: 'protein powder',
  ice: 'ice', 'ice cube': 'ice', 'ice cubes': 'ice', yeast: 'yeast', plaster: 'plaster', 'plaster of paris': 'plaster', cement: 'cement', concrete: 'cement', 'washing powder': 'washing powder', 'laundry detergent': 'washing powder', 'effervescent tablet': 'fizzy tablet', 'fizzy tablet': 'fizzy tablet', 'alka-seltzer': 'fizzy tablet', 'alka seltzer': 'fizzy tablet', 'vitamin tablet': 'fizzy tablet', 'bath bomb': 'bath bomb', rust: 'rust', mentos: 'mentos',
};

/** Joules that a gram gives out as it dissolves, from the CRC Handbook's heats of solution. Below nothing, it takes them in and the water gets colder. */
export const HEAT: Readonly<Record<string, number>> = { 'sodium hydroxide': 1_112, 'calcium chloride': 732, urea: -257, 'ammonium chloride': -277, 'potassium chloride': -231, xylitol: -153, erythritol: -180, sorbitol: -111, 'baking soda': -223, salt: -66 };
/** Colours that it gives the water. */
export const COLOURS: Readonly<Record<string, string>> = { 'copper sulfate': '40,130,220', 'potassium permanganate': '130,20,130', 'iron sulfate': '130,180,130', tea: '150,75,20', coffee: '60,30,14', 'instant coffee': '70,36,16', cocoa: '96,56,34', 'milk powder': '240,236,226', 'protein powder': '236,226,206', honey: '220,150,40', 'fizzy drink': '70,34,14', 'soy sauce': '60,28,14', 'orange juice': '240,160,40' };
/** Of the thing itself, where it is not white. */
export const GRAINS: Readonly<Record<string, string>> = { tea: '74,46,24', coffee: '58,34,20', 'instant coffee': '84,48,26', cocoa: '104,64,42', 'copper sulfate': '60,130,220', 'potassium permanganate': '70,16,74', 'iron sulfate': '150,200,160', yeast: '196,164,116', cement: '140,140,142', 'chia seeds': '80,74,72', 'fizzy drink': '70,36,16', egg: '226,196,166' };
const BURNS_EYES = 'It burns skin, and eyes worst of all. Goggles and gloves, and if it gets on you, plenty of water for a long time.';
const LIGHTS = 'Its vapour catches fire easily. No flames near it, and open a window.';
/** To be said before anything else is, by name or by formula. */
export const WARNS: Readonly<Record<string, readonly string[]>> = {
  'sodium hydroxide': [`${BURNS_EYES} It gets hot enough to spit, so it always goes into cold water a little at a time, and water never onto it.`], KOH: [`${BURNS_EYES} It gets hot enough to spit, so it always goes into cold water a little at a time, and water never onto it.`],
  H2SO4: [`${BURNS_EYES} With water it gets hot enough to boil and throw acid about. Water must never be poured into it.`], HCl: [`${BURNS_EYES} Its fumes hurt to breathe.`], HNO3: [`${BURNS_EYES} Its fumes are poisonous.`],
  'calcium chloride': ['It gets hot as it dissolves. A lot at once in a little water can scald.'], 'potassium permanganate': ['It stains skin and everything else brown, and is harmful swallowed. Kept dry, it can set fire to glycerol, sugar and other things that burn.'], 'copper sulfate': ['It is harmful swallowed, hurts eyes, and is deadly to fish. Not down a drain that leads to a pond.'], 'iron sulfate': ['It is poisonous to small children who swallow it, and stains.'],
  borax: ['It is not to be eaten, and is kept from children.'], 'boric acid': ['It is not to be eaten, and is kept from children.'], 'oxygen bleach': ['It gives off oxygen once it is wet, so never keep the mix in a closed bottle, which can burst. Keep it out of eyes.'],
  caffeine: ['The powder is very strong. A teaspoon of it can kill, and it cannot be measured safely in spoons.'], paracetamol: ['More than it says on the packet damages the liver, a day or more before anybody feels it.'],
  ethanol: [LIGHTS], methanol: [`${LIGHTS} Swallowed, a little of it blinds.`], acetone: [LIGHTS], 'isopropyl alcohol': [LIGHTS], petrol: [LIGHTS], octane: [LIGHTS], diesel: ['It burns, and its fumes should not be breathed.'], paraffin: ['It burns, and swallowed it harms the lungs.'], benzene: [`${LIGHTS} It causes cancer.`], toluene: [LIGHTS],
};
