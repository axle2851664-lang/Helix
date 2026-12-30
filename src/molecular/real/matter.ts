import { chainNamed } from '../polymers.js';
import { concern } from '../safety.js';
import { dissolves, readSpecies, type Species } from '../species.js';
import type { Solid } from './physics.js';

/** What there is to know of a thing as it comes in a jar, and not as a molecule. */
export interface Matter {
  readonly name: string;
  readonly kind: 'soluble' | 'insoluble' | 'gum' | 'plastic' | 'liquid' | 'gas' | 'metal' | 'other';
  readonly species: Species | null;
  readonly solid?: Solid;
  /** Of a liquid, and whether it goes into water. */
  readonly density?: number;
  readonly mixes?: boolean;
  /** Everyday, and safe to be told how to do better. */
  readonly friendly: boolean;
}
/** Solubilities from the CRC Handbook. How fast each spreads in water at 25 degrees, from Cussler\u2019s Diffusion and the CRC. */
const SOLIDS: ReadonlyArray<readonly [string, readonly string[], Solid, boolean]> = [
  ['salt', ['sodium chloride', 'table salt', 'nacl'], { holds: [[0, 35.7], [20, 35.9], [60, 37.1], [100, 39.1]], density: 2.165, spread: 1.61e-9 }, true],
  ['sugar', ['sucrose', 'table sugar', 'cane sugar'], { holds: [[0, 179], [20, 204], [60, 287], [100, 487]], density: 1.587, spread: 5.2e-10, syrup: 3 }, true],
  ['glucose', ['dextrose', 'd-glucose'], { holds: [[0, 54], [20, 90], [30, 120], [50, 244]], density: 1.54, spread: 6.7e-10, syrup: 2.5 }, true],
  ['baking soda', ['sodium bicarbonate', 'sodium hydrogencarbonate', 'nahco3', 'bicarbonate of soda'], { holds: [[0, 6.9], [20, 9.6], [60, 16.4], [100, 23.6]], density: 2.2, spread: 1.26e-9 }, true],
  ['washing soda', ['sodium carbonate', 'na2co3', 'soda ash'], { holds: [[0, 7], [20, 21.5], [40, 49], [100, 45.5]], density: 2.54, spread: 1.16e-9 }, true],
  ['potassium chloride', ['kcl', 'low-sodium salt'], { holds: [[0, 28], [20, 34.2], [60, 45.8], [100, 56.3]], density: 1.984, spread: 1.99e-9 }, true],
  ['citric acid', [], { holds: [[10, 117.6], [20, 147.8], [60, 277], [100, 526]], density: 1.665, spread: 6.6e-10, syrup: 2.5 }, true],
  ['vitamin c', ['ascorbic acid'], { holds: [[20, 33]], density: 1.65, spread: 8.4e-10 }, true],
  ['epsom salt', ['magnesium sulfate', 'magnesium sulphate', 'mgso4', 'epsom salts'], { holds: [[0, 22], [20, 35.1], [60, 54.6], [100, 50.2]], density: 1.68, spread: 8.5e-10 }, true],
  ['calcium chloride', ['cacl2'], { holds: [[0, 59.5], [20, 74.5], [60, 137], [100, 159]], density: 2.15, spread: 1.34e-9 }, false],
  ['copper sulfate', ['copper(ii) sulfate', 'cuso4', 'copper sulphate'], { holds: [[0, 14.3], [20, 32], [60, 61.8], [100, 114]], density: 2.29, spread: 8.6e-10 }, false],
  ['ammonium chloride', ['nh4cl'], { holds: [[0, 29.4], [20, 37.2], [60, 55.3], [100, 77.3]], density: 1.53, spread: 1.99e-9 }, false],
  ['caffeine', [], { holds: [[16, 1.35], [25, 2.2], [80, 18], [100, 67]], density: 1.23, spread: 7.6e-10 }, false],
  ['aspirin', ['acetylsalicylic acid'], { holds: [[10, 0.25], [25, 0.46], [37, 1]], density: 1.4, spread: 7.6e-10 }, false],
];
const BY = new Map(SOLIDS.flatMap((one) => [one[0], ...one[1]].map((name) => [name, one] as const)));
const LIQUIDS: Readonly<Record<string, readonly [density: number, mixes: boolean, friendly: boolean]>> = {
  water: [998, true, true], vinegar: [1_005, true, true], 'acetic acid': [1_005, true, true], ethanol: [789, true, false], alcohol: [789, true, false], glycerol: [1_261, true, true], glycerin: [1_261, true, true], honey: [1_420, true, true], milk: [1_030, true, true],
  octane: [703, false, false], petrol: [740, false, false], benzene: [877, false, false], methanol: [792, true, false], acetone: [784, true, false], silicone: [965, false, true], 'vegetable oil': [915, false, true],
};
const GUMS = /^(?:Xanthan gum|Guar gum|Pectin|Gelatin|Starch|Soap|Lecithin)$/;

export function matterOf(name: string): Matter | null {
  const said = name.trim().toLowerCase().replace(/^(?:some |the |an? )/, '');
  const of = (kind: Matter['kind'], more: Partial<Matter> = {}): Matter => ({ name: said, kind, species: readSpecies(said), friendly: false, ...more });
  if (concern(said) !== null) return of('other');
  const solid = BY.get(said);
  if (solid !== undefined) return of('soluble', { name: solid[0], species: readSpecies(said) ?? readSpecies(solid[0]), solid: solid[2], friendly: solid[3] });
  const liquid = LIQUIDS[said];
  if (liquid !== undefined) return of('liquid', { name: said === 'acetic acid' ? 'vinegar' : said, density: liquid[0], mixes: liquid[1], friendly: liquid[2] });
  const chain = chainNamed(said);
  if (chain !== null) return chain.name === 'Vegetable oil' ? of('liquid', { name: 'vegetable oil', density: 915, mixes: false, friendly: true }) : chain.name === 'Silicone' ? of('liquid', { name: 'silicone oil', density: 965, mixes: false, friendly: true }) : of(GUMS.test(chain.name) ? 'gum' : 'plastic', { name: chain.name, friendly: true });
  const species = readSpecies(said);
  if (species === null) return null;
  if (species.ions !== null) return of(dissolves(species.ions.cation, species.ions.anion) === true ? 'soluble' : 'insoluble', { species, name: species.name });
  if (species.counts.size === 1 && species.state === 's' && !['C', 'S', 'P', 'I'].includes([...species.counts.keys()][0] ?? '')) return of('metal', { species, name: species.name, friendly: species.formula === 'Fe' || species.formula === 'Cu' });
  return of(species.state === 'g' ? 'gas' : species.state === 's' ? 'insoluble' : species.state === 'aq' || species.state === 'l' ? 'liquid' : 'other', { species, name: species.name, density: 1_000, mixes: true, friendly: /^(?:CO2|O2|N2)$/.test(species.formula) });
}
/** Things that must not be put together at home, whatever they are for by themselves. */
const NEVER: ReadonlyArray<readonly [RegExp, RegExp, string]> = [
  [/bleach|hypochlorite/i, /ammonia|vinegar|acid|toilet cleaner|limescale|alcohol|ethanol|acetone|peroxide/i, 'Never put these together. Bleach with an acid, ammonia or alcohol gives off poisonous gas, in seconds, and people die of it at home. If it has happened: leave, let air in from outside, and do not go back to clean it up. If anybody is coughing or short of breath, call for help.'],
  [/peroxide/i, /vinegar|acetic acid/i, 'Do not keep these together in one container. They slowly make peracetic acid, which burns skin, eyes and lungs.'],
];
export const neverTogether = (a: string, b: string): string | null => NEVER.find(([x, y]) => (x.test(a) && y.test(b)) || (x.test(b) && y.test(a)))?.[2] ?? null;
