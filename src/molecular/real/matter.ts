import { chainNamed } from '../polymers.js';
import { concern } from '../safety.js';
import { dissolves, readSpecies, type Species } from '../species.js';
import type { Solid } from './physics.js';
import { ALIASES, GUM_NAMES, LIQUIDS, SOLIDS, STUFF, WARNS } from './stuff.js';

/** What there is to know of a thing as it comes in a jar, and not as a molecule. */
export interface Matter {
  readonly name: string;
  readonly kind: 'soluble' | 'insoluble' | 'gum' | 'plastic' | 'liquid' | 'gas' | 'metal' | 'stuff' | 'other';
  readonly species: Species | null;
  readonly solid?: Solid;
  /** Of a liquid, and whether it goes into water. */
  readonly density?: number;
  readonly mixes?: boolean;
  /** Everyday, and safe to be told how to do better. */
  readonly friendly: boolean;
  /** Looked up, and by whom, when it is not one of those kept here. */
  readonly from?: string;
  /** What had to be taken for granted of one that was looked up. */
  readonly taken?: string;
  /** On one figure only, or on figures that disagree. */
  readonly shaky?: boolean;
  readonly floats?: boolean;
  /** What anybody near it should know first. */
  readonly warns?: readonly string[];
  /** How much slower it is to stir in, being thick. */
  readonly thick?: number;
}
const BY = new Map(SOLIDS.flatMap((one) => [one[0], ...one[1]].map((name) => [name, one] as const)));
const GUMS = /^(?:Xanthan gum|Guar gum|Pectin|Gelatin|Starch|Soap|Lecithin)$/;
/** Found out in PubChem, by the name that was asked for. Kept with their experiments. */
const LEARNT = new Map<string, Matter>();
export const learn = (name: string, it: Matter): void => { LEARNT.set(plainly(name), it); };
export const learnt = (): Array<[string, Matter]> => [...LEARNT];
export const relearn = (all: ReadonlyArray<readonly [string, Matter]>): void => { for (const [name, it] of all) if (typeof name === 'string' && concern(name, it?.name) === null && typeof it?.kind === 'string') LEARNT.set(name, it); };
export const forget = (): void => LEARNT.clear();
const plainly = (name: string) => { const said = name.trim().toLowerCase().replace(/^(?:some |the |an? )/, '').replace(/\s+/g, ' '); return ALIASES[said] ?? said; };

export function matterOf(name: string): Matter | null {
  const it = known(name);
  const warns = it === null || it.warns !== undefined ? undefined : WARNS[it.name] ?? WARNS[it.species?.formula ?? ''];
  return warns === undefined || it === null ? it : { ...it, warns };
}
/** Nothing is kept of how it dissolves, and it could be looked up. */
export const unknown = (name: string): boolean => {
  const it = known(name);
  return concern(name) === null && (it === null || (it.kind === 'soluble' && it.solid === undefined));
};
function known(name: string): Matter | null {
  const said = plainly(name);
  const of = (kind: Matter['kind'], more: Partial<Matter> = {}): Matter => ({ name: said, kind, species: readSpecies(said), friendly: false, ...more });
  if (concern(said) !== null) return of('other');
  const stuff = STUFF[said];
  if (stuff !== undefined) return of('stuff', { name: stuff, species: null, friendly: true });
  const gum = GUM_NAMES[said];
  if (gum !== undefined) return of('gum', { name: gum, species: null, friendly: true });
  const solid = BY.get(said);
  if (solid !== undefined) return of('soluble', { name: solid[0], species: readSpecies(said) ?? readSpecies(solid[0]), solid: solid[2], friendly: solid[3] });
  const liquid = LIQUIDS[said];
  if (liquid !== undefined) return of('liquid', { name: said === 'acetic acid' ? 'vinegar' : said, density: liquid[0], mixes: liquid[1], friendly: liquid[2], ...(liquid[3] === undefined ? {} : { thick: liquid[3] }) });
  const chain = chainNamed(said);
  if (chain !== null) return chain.name === 'Vegetable oil' ? of('liquid', { name: 'vegetable oil', density: 915, mixes: false, friendly: true }) : chain.name === 'Silicone' ? of('liquid', { name: 'silicone oil', density: 965, mixes: false, friendly: true }) : of(GUMS.test(chain.name) ? 'gum' : 'plastic', { name: chain.name, friendly: true });
  const species = readSpecies(said);
  const found = LEARNT.get(said);
  if (found !== undefined && (species === null || species.ions === null || found.solid !== undefined)) return found;
  if (species === null) return null;
  if (species.ions !== null) return of(dissolves(species.ions.cation, species.ions.anion) === true ? 'soluble' : 'insoluble', { species, name: species.name });
  if (species.counts.size === 1 && species.state === 's' && !['C', 'S', 'P', 'I'].includes([...species.counts.keys()][0] ?? '')) return of('metal', { species, name: species.name, friendly: species.formula === 'Fe' || species.formula === 'Cu' });
  return of(species.state === 'g' ? 'gas' : species.state === 's' ? 'insoluble' : species.state === 'aq' || species.state === 'l' ? 'liquid' : 'other', { species, name: species.name, density: 1_000, mixes: true, friendly: /^(?:CO2|O2|N2)$/.test(species.formula) });
}
/** Things that must not be put together at home, whatever they are for by themselves. */
const NEVER: ReadonlyArray<readonly [RegExp, RegExp, string]> = [
  [/bleach|hypochlorite/i, /ammoni|vinegar|acid|lemon|lime juice|toilet cleaner|limescale remover|descaler|drain cleaner|alcohol|ethanol|vodka|acetone|peroxide|\burea\b|cream of tartar|alum\b/i, 'Never put these together. Bleach with an acid, ammonia or alcohol gives off poisonous gas, in seconds, and people die of it at home. If it has happened: leave, let air in from outside, and do not go back to clean it up. If anybody is coughing or short of breath, call for help.'],
  [/drain cleaner|caustic soda|\blye\b/i, /drain cleaner|toilet cleaner|\bacid\b|bleach/i, 'Do not put these together. They can boil up and throw caustic liquid out, and one brand of drain cleaner on top of another, or on top of bleach, can give off poisonous gas. Use one, rinse it away with plenty of cold water, and do not follow it with another.'],
  [/potassium permanganate|condy/i, /glycer|sugar|sucrose|glucose|ethanol|vodka|alcohol|acetone|petrol|\boil\b|sulfuric/i, 'Do not put these together. Potassium permanganate can set fire to things that burn, by itself and without a flame, after a wait. If they are together already, keep away and keep water at hand.'],
  [/peroxide/i, /vinegar|acetic acid/i, 'Do not keep these together in one container. They slowly make peracetic acid, which burns skin, eyes and lungs.'],
];
export function neverTogether(a: string, b: string): string | null {
  // By what they said, and by what it is: vodka is alcohol, and lye is lye.
  const [one, two] = [a, b].map((name) => `${name} ${plainly(name)}`) as [string, string];
  return NEVER.find(([x, y]) => (x.test(one) && y.test(two)) || (x.test(two) && y.test(one)))?.[2] ?? null;
}
/** Sold under a name and not as one substance, and still to be answered about. */
export const isCleaner = (name: string): boolean => /\b(?:bleach|drain cleaner|toilet cleaner|limescale remover|descaler)\b/i.test(name);
