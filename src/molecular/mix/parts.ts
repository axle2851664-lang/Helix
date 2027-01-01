import { likely, materialNamed, type Material } from '../outdoors/materials.js';
import { profileKept, type Gas, type Liquid, type Powder, type Profile } from '../outdoors/stuffs.js';

/**
 * What is in the pot.
 *
 * A thing off a shelf is seldom one thing. Rubber cement is a little rubber in a
 * lot of heptane, and white glue is specks of plastic in water. So each is taken
 * apart into what makes up its weight before anything is worked out. The shares
 * are usual ones from safety data sheets, and a brand may differ.
 */
export type Sets = { readonly by: 'water' | 'light' | 'time'; readonly minutes: readonly [number, number]; readonly says: string };
interface Common { readonly name: string; /** Of the weight of the whole, 0 to 1. */ readonly share: number; /** Becomes solid by itself, and how. */ readonly sets?: Sets; /** Specks of it afloat in water, and not dissolved. */ readonly afloat?: true }
export type Part = Common & ({ readonly kind: 'solid'; readonly material: Material } | { readonly kind: 'liquid'; readonly profile: Liquid } | { readonly kind: 'powder'; readonly profile: Powder } | { readonly kind: 'gas'; readonly profile: Gas });

type Row = readonly [names: readonly string[], parts: ReadonlyArray<readonly [name: string, share: number, sets?: Sets]>, says: string, afloat?: true];
const DAMP: Sets = { by: 'water', minutes: [0.2, 5], says: 'The damp in the air sets it, and a drop of water does so at once.' };
const PRODUCTS: readonly Row[] = [
  [['rubber cement', 'rubber solution', 'rubber glue', 'bicycle patch glue', 'vulcanizing glue'], [['raw rubber', 0.1], ['heptane', 0.9]], 'about a tenth rubber, dissolved in heptane'],
  [['contact cement', 'contact adhesive', 'barge cement', 'shoe glue'], [['neoprene', 0.2], ['toluene', 0.5], ['heptane', 0.3]], 'about a fifth neoprene, dissolved in toluene and heptane'],
  [['glue', 'pva glue', 'white glue', 'school glue', 'elmers glue', 'elmer\'s glue', 'elmer\'s', 'wood glue', 'craft glue', 'clear glue', 'pva'], [['polyvinyl acetate', 0.45], ['water', 0.55]], 'about half polyvinyl acetate, as specks in water', true],
  [['liquid latex', 'latex', 'latex milk', 'latex glue'], [['rubber', 0.6], ['water', 0.4]], 'about three fifths rubber, as specks in water', true],
  [['acrylic paint', 'paint', 'emulsion paint', 'wall paint', 'latex paint'], [['paint film', 0.5], ['water', 0.5]], 'about half plastic and colour, as specks in water', true],
  [['superglue', 'super glue', 'krazy glue', 'cyanoacrylate'], [['superglue', 1, DAMP]], 'all cyanoacrylate, still as single molecules'],
  [['silicone sealant', 'silicone caulk', 'caulk', 'silicone', 'bathroom sealant'], [['silicone', 1, { by: 'water', minutes: [600, 2_900], says: 'The damp in the air sets it, a few millimetres a day.' }]], 'all silicone, not yet cured'],
  [['gorilla glue', 'polyurethane glue', 'pu glue', 'expanding foam'], [['polyurethane', 1, { by: 'water', minutes: [20, 240], says: 'Damp sets it, and it foams as it does.' }]], 'all polyurethane, not yet cured'],
  [['epoxy', 'epoxy glue', 'epoxy resin', 'araldite', 'jb weld', 'two part epoxy'], [['epoxy', 1, { by: 'time', minutes: [5, 1_440], says: 'Once its two parts have met it sets by itself.' }]], 'resin and hardener together'],
  [['uv resin', 'uv glue', 'printer resin', '3d printer resin', 'resin'], [['uv resin', 1, { by: 'light', minutes: [0.5, 10], says: 'The ultraviolet in sunlight sets it.' }]], 'all resin, not yet cured'],
  [['gelatin solution', 'gelatine solution', 'liquid jelly', 'jelly mix'], [['gelatin', 0.08], ['water', 0.92]], 'gelatin in warm water'],
  [['slime'], [['polyvinyl alcohol', 0.05], ['water', 0.95]], 'a little polyvinyl alcohol in water'],
  [['syrup', 'honey', 'sugar syrup', 'maple syrup', 'corn syrup'], [['sugar', 0.8], ['water', 0.2]], 'about four fifths sugar in water'],
  [['cement', 'cement powder', 'mortar mix', 'plaster of paris', 'plaster', 'concrete mix'], [['concrete', 1, { by: 'water', minutes: [30, 1_440], says: 'Water sets it, over hours.' }]], 'a powder that water sets'],
  [['sea water', 'seawater', 'salt water', 'brine'], [['salt', 0.035], ['water', 0.965]], 'salt in water'], [['vinegar', 'white vinegar'], [['acetic acid', 0.05], ['water', 0.95]], 'a twentieth acetic acid in water'],
  [['vodka', 'rum', 'gin', 'whisky', 'whiskey'], [['ethanol', 0.34], ['water', 0.66]], 'about a third alcohol by weight'], [['rubbing alcohol'], [['isopropyl alcohol', 0.7], ['water', 0.3]], 'isopropyl alcohol with a little water'], [['hand sanitizer', 'hand sanitiser'], [['ethanol', 0.62], ['water', 0.36], ['glycerol', 0.02]], 'mostly alcohol and water'],
  [['styrofoam', 'polystyrene foam', 'packing peanuts'], [['polystyrene', 1]], 'polystyrene, and mostly air'], [['cornstarch', 'corn starch', 'cornflour', 'potato starch'], [['starch', 1]], 'all starch'], [['gelatine', 'jello', 'jelly', 'jelly powder'], [['gelatin', 1]], 'gelatin'],
];
const plainly = (name: string) => name.trim().toLowerCase().replace(/\u2019/g, "'").replace(/^(?:(?:an?|the|some|my|commercial|household|ordinary|regular|store-bought|shop-bought|plain|pure|liquid(?= (?:heptane|acetone|water|toluene)))\s+)+/, '').replace(/\s+/g, ' ');
const productNamed = (said: string): Row | undefined => PRODUCTS.find(([names]) => names.includes(said));
/** How a thing that is known by name goes into the pot. */
function single(name: string, share: number): Part | string | null {
  const material = materialNamed(name);
  // Solvents come before plastics of nearly the same name.
  const kept = profileKept(name);
  if (typeof kept === 'string') return kept;
  if (kept !== null && kept.kind !== 'thing') return asPart(kept, share);
  if (material !== null) return { name: material.name, share, kind: 'solid', material };
  return kept === null ? null : `${kept.name} is a thing, and not something that can be mixed in. Name what it is made of.`;
}
export function asPart(profile: Profile, share: number): Part | string {
  if (profile.kind === 'thing') return `${profile.name} is a thing, and not something that can be mixed in. Name what it is made of.`;
  return { name: profile.name, share, kind: profile.kind, profile } as Part;
}
export interface Taken { readonly parts: readonly Part[]; /** What it was taken to be. */ readonly says: string | null }
/** One ingredient taken apart. Null where nothing here knows it, and why where it cannot go in. */
export function partsKept(name: string, share = 1): Taken | string | null {
  const said = plainly(name);
  const row = productNamed(said);
  if (row !== undefined) {
    const [, parts, says, afloat] = row;
    const made = parts.map(([one, of, sets]): Part | string | null => { const part = single(one, share * of); return part === null || typeof part === 'string' ? part : { ...part, ...(sets === undefined ? {} : { sets }), ...(afloat === true && part.kind === 'solid' ? { afloat: true as const } : {}) }; });
    if (made.every((one): one is Part => one !== null && typeof one !== 'string')) return { parts: made, says: `I took ${said} as ${says}.` };
  }
  const one = single(said, share);
  if (one !== null) return typeof one === 'string' ? one : { parts: [one], says: null };
  // "Acetone/heptane": one of each, in halves, since nobody said otherwise.
  const names = said.split(/\s*(?:\/|&|\+|,|\band\b)\s*/).filter((each) => each !== '');
  if (names.length < 2 || names.length > 6) return null;
  const all = names.map((each) => partsKept(each, share / names.length));
  const wrong = all.find((each) => typeof each === 'string');
  if (wrong !== undefined) return wrong as string;
  if (all.some((each) => each === null)) return null;
  const taken = all as Taken[];
  return { parts: taken.flatMap((each) => each.parts), says: [`I took ${said} as equal weights of ${names.slice(0, -1).join(', ')} and ${names.at(-1)}.`, ...taken.map((each) => each.says).filter((each) => each !== null)].join(' ') };
}
/** The same thing from two bottles is one thing. */
export function gathered(parts: readonly Part[]): Part[] {
  const all = new Map<string, Part>();
  for (const one of parts) { const had = all.get(one.name); all.set(one.name, had === undefined ? one : { ...had, ...one, share: had.share + one.share } as Part); }
  const whole = [...all.values()].reduce((sum, one) => sum + one.share, 0);
  return [...all.values()].map((one) => ({ ...one, share: one.share / whole })).sort((a, b) => b.share - a.share);
}
export const densityOf = (one: Part): number => (one.kind === 'solid' ? one.material.density : one.kind === 'gas' ? 0.0013 : one.profile.density);

/* ---------------- what goes into what ---------------- */

/**
 * Like dissolves like, put as a number (Hildebrand's parameter, in root
 * megapascals, from Brandrup's handbook). `grips` is a liquid that holds on by
 * hydrogen bonds, and will not let go of itself for a greasy plastic.
 */
const LIQUIDS: Readonly<Record<string, readonly [delta: number, grips: boolean, smiles: string]>> = {
  heptane: [15.3, false, 'CCCCCCC'], hexane: [14.9, false, 'CCCCCC'], pentane: [14.5, false, 'CCCCC'], octane: [15.5, false, 'CCCCCCCC'], petrol: [15.8, false, 'CCCCCCC'], diesel: [16, false, 'CCCCCCCCCCCC'], kerosene: [16, false, 'CCCCCCCCCC'], cyclohexane: [16.8, false, 'C1CCCCC1'], toluene: [18.2, false, 'Cc1ccccc1'], benzene: [18.5, false, 'c1ccccc1'], 'diethyl ether': [15.5, false, 'CCOCC'], chloroform: [18.9, false, 'ClC(Cl)Cl'], dichloromethane: [20.2, false, 'ClCCl'], tetrahydrofuran: [19.5, false, 'C1CCOC1'], 'ethyl acetate': [18.2, false, 'CCOC(C)=O'], butanone: [19, false, 'CCC(C)=O'], acetone: [19.9, false, 'CC(C)=O'],
  'isopropyl alcohol': [23.6, true, 'CC(C)O'], ethanol: [26.5, true, 'CCO'], methanol: [29.6, true, 'CO'], 'acetic acid': [20.7, true, 'CC(=O)O'], 'ethylene glycol': [33, true, 'OCCO'], glycerol: [36, true, 'OCC(O)CO'], water: [47.8, true, 'O'], 'vegetable oil': [16.5, false, ''], 'motor oil': [16, false, 'CCCCCCCCCCCCCCCC'], 'silicone oil': [15, false, ''],
};
const NAMES: Readonly<Record<string, string>> = { 'nail polish remover': 'acetone', propanone: 'acetone', gasoline: 'petrol', alcohol: 'ethanol', 'paint thinner': 'toluene', mek: 'butanone', thf: 'tetrahydrofuran', dcm: 'dichloromethane', 'methylene chloride': 'dichloromethane', isopropanol: 'isopropyl alcohol', glycerin: 'glycerol', glycerine: 'glycerol', oil: 'vegetable oil', 'olive oil': 'vegetable oil', 'cooking oil': 'vegetable oil', 'sunflower oil': 'vegetable oil', 'baby oil': 'motor oil', 'mineral oil': 'motor oil', 'engine oil': 'motor oil', 'tap water': 'water', rainwater: 'water', 'glacial acetic acid': 'acetic acid' };
export const solventOf = (name: string): readonly [number, boolean, string] | null => LIQUIDS[NAMES[name.toLowerCase()] ?? name.toLowerCase()] ?? null;
const plain = (name: string) => NAMES[name.toLowerCase()] ?? name.toLowerCase();
/** A number is how close a liquid has to come. A list is that only those will do, and an empty one that nothing will at room temperature. */
const PLASTICS: Readonly<Record<string, number | readonly string[]>> = {
  'Raw rubber': 16.7, Rubber: 16.7, Neoprene: 18.8, Polystyrene: 18.6, 'Acrylic glass': 19, ABS: 19.5, 'Polyvinyl acetate': 19.4, 'Hot glue': 17.4, 'Paint film': 19.2, Silicone: 15.3, Superglue: 20.3, 'UV resin': 20, Epoxy: 20.5, Polyurethane: 20.5,
  PVC: ['tetrahydrofuran', 'butanone'], PLA: ['chloroform', 'dichloromethane'], Polycarbonate: ['chloroform', 'dichloromethane', 'tetrahydrofuran'], Wax: ['heptane', 'hexane', 'petrol', 'toluene', 'kerosene', 'diesel', 'cyclohexane', 'motor oil', 'vegetable oil'],
  'Polyvinyl alcohol': ['water'], Starch: ['water'], Gelatin: ['water'], Pectin: ['water'], 'Xanthan gum': ['water'], 'Guar gum': ['water'],
};
/** In the words of a cook: gone into it, swollen by it, or lying at the bottom. */
export type Fate = 'dissolved' | 'afloat' | 'swollen' | 'apart' | 'melted';
export function fateOf(one: Part, parts: readonly Part[]): Fate {
  const liquids = parts.filter((each): each is Part & { kind: 'liquid' } => each.kind === 'liquid');
  if (one.sets !== undefined && one.sets.by !== 'water') return 'dissolved';
  if (one.sets !== undefined) return one.name === 'Concrete' ? 'apart' : 'dissolved';
  if (liquids.length === 0) return 'apart';
  const volume = liquids.reduce((sum, each) => sum + each.share / each.profile.density, 0);
  const water = liquids.filter((each) => plain(each.name) === 'water').reduce((sum, each) => sum + each.share / each.profile.density, 0) / volume;
  if (one.kind === 'powder') return one.profile.solid != null && water > 0.3 ? 'dissolved' : 'apart';
  if (one.kind !== 'solid') return 'apart';
  // Specks in water stay afloat until something that is not water is poured in, and then they clot.
  if (one.afloat === true) return water > 0.75 ? 'afloat' : 'swollen';
  const rule = PLASTICS[one.material.name] ?? [];
  const known = liquids.map((each) => [solventOf(each.name), each.share / each.profile.density, plain(each.name)] as const);
  if (typeof rule !== 'number') { const good = known.filter(([, , name]) => rule.includes(name)).reduce((sum, [, v]) => sum + v, 0) / volume; return good > 0.6 ? 'dissolved' : good > 0.25 ? 'swollen' : 'apart'; }
  const all = known.filter(([solvent]) => solvent !== null).reduce((sum, [, v]) => sum + v, 0);
  if (all === 0) return 'apart';
  const delta = known.reduce((sum, [solvent, v]) => sum + (solvent?.[0] ?? 0) * v, 0) / all;
  const grips = known.reduce((sum, [solvent, v]) => sum + (solvent?.[1] === true ? v : 0), 0) / all;
  if (grips > 0.35) return 'apart';
  const off = Math.abs(delta - rule);
  // Cured, its chains are tied to each other. It swells and cannot go in.
  if (one.name === 'Rubber') return off < 4.2 ? 'swollen' : 'apart';
  // Acetone poured into rubber cement brings the rubber down in clots, long before the sum for other plastics says so.
  return off < (one.name === 'Raw rubber' ? 1.6 : 2.2) ? 'dissolved' : off < 4.2 ? 'swollen' : 'apart';
}
/** Two liquids that lie one on top of the other. */
export function partsInTwo(parts: readonly Part[]): boolean {
  const liquids = parts.filter((each): each is Part & { kind: 'liquid' } => each.kind === 'liquid' && each.share > 0.03);
  const wet = liquids.some((each) => plain(each.name) === 'water' || (solventOf(each.name)?.[0] ?? 0) > 30);
  const greasy = liquids.some((each) => !each.profile.mixes && (solventOf(each.name)?.[0] ?? 0) < 19);
  return wet && greasy;
}
export const strongest = (parts: readonly Part[]): number => Math.max(0, ...parts.map((one) => (one.kind === 'solid' ? likely(one.material.strength) : 0)));
