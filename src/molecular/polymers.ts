/**
 * Gums, fibres, proteins and plastics: things that are chains and not molecules.
 *
 * No database has a structure for xanthan gum, because there is no one molecule
 * of it. What every piece of it is made of is well known, though, so a short
 * piece of the chain can be shown and simulated, and said to be a piece. The
 * sugars are joined up here from their own structures, and the tests take each
 * piece apart again and compare what falls out with ChEBI.
 */
export interface Chain {
  readonly name: string;
  readonly also: readonly string[];
  /** A short piece, ended with hydrogens where the chain would go on. */
  readonly smiles: string;
  readonly piece: string;
  readonly what: string;
  readonly uses: string;
  /** What the whole of it does in water, which a short piece cannot show. */
  readonly wet: string;
}

/** Which way each ring carbon faces, with what hangs on it. `O` is a free OH, `%nn` a join to another sugar. */
interface Sugar { readonly kind: 'Glc' | 'Man' | 'Gal' | 'GlcA' | 'GalA'; readonly alpha?: boolean; readonly up?: string; readonly on?: Readonly<Partial<Record<2 | 3 | 4 | 6, string>>> }
export function sugar({ kind, alpha = false, up, on = {} }: Sugar): string {
  const c2 = kind === 'Man' ? '[C@@H]' : '[C@H]';
  const c4 = kind === 'Gal' || kind === 'GalA' ? '[C@@H]' : '[C@H]';
  // Joined by its first carbon, that bond is written before the ring's, which
  // turns the two round and so the mark with them.
  const c1 = up === undefined ? `${alpha ? '[C@H]' : '[C@@H]'}(O1)O` : `${alpha ? '[C@@H]' : '[C@H]'}${up}(O1)`;
  const o = (place: 2 | 3 | 4) => `O${on[place] ?? ''}`;
  const end = kind === 'GlcA' || kind === 'GalA' ? `(=O)O${on[6] ?? ''}` : `O${on[6] ?? ''}`;
  return `C([C@@H]1${c4}([C@@H](${c2}(${c1})${o(2)})${o(3)})${o(4)})${end}`;
}
/** A chain joined first carbon to fourth, which is how most of these go. */
const chain = (many: number, of: (i: number, joins: { up?: string; on: Record<number, string> }) => string) =>
  Array.from({ length: many }, (_, i) => of(i, { ...(i < many - 1 ? { up: `%${20 + i}` } : {}), on: i > 0 ? { 4: `%${19 + i}` } : {} })).join('.');

const xanthan = [
  sugar({ kind: 'Glc', up: '%20' }), sugar({ kind: 'Glc', on: { 4: '%20', 3: '%21' } }),
  sugar({ kind: 'Man', alpha: true, up: '%21', on: { 6: 'C(C)=O', 2: '%22' } }), sugar({ kind: 'GlcA', up: '%22', on: { 4: '%23' } }), sugar({ kind: 'Man', up: '%23' }),
].join('.');
const guar = [sugar({ kind: 'Man', up: '%20' }), sugar({ kind: 'Man', up: '%21', on: { 4: '%20', 6: '%22' } }), sugar({ kind: 'Man', on: { 4: '%21' } }), sugar({ kind: 'Gal', alpha: true, up: '%22' })].join('.');
const glucan = (alpha: boolean) => chain(4, (_, { up, on }) => sugar({ kind: 'Glc', alpha, ...(up === undefined ? {} : { up }), on }));
const pectin = chain(4, (i, { up, on }) => sugar({ kind: 'GalA', alpha: true, ...(up === undefined ? {} : { up }), on: { ...on, ...(i % 2 === 1 ? { 6: 'C' } : {}) } }));

export const CHAINS: readonly Chain[] = [
  { name: 'Xanthan gum', also: ['xanthan', 'e415', 'e-415'], smiles: xanthan, piece: 'one repeating unit: two glucoses, with a side branch of mannose, glucuronic acid and mannose', what: 'A very long sugar chain made by the bacterium Xanthomonas campestris.', uses: 'Thickening sauces and dressings, holding gluten-free dough together, drilling fluids', wet: 'it swells and disperses, and a little makes the water thick' },
  { name: 'Guar gum', also: ['guar', 'e412', 'guaran'], smiles: guar, piece: 'three mannoses with a galactose branch', what: 'A sugar chain from the seeds of the guar bean.', uses: 'Thickening ice cream and sauces, fibre supplements, fracturing fluids', wet: 'it swells and disperses, and a little makes the water thick' },
  { name: 'Cellulose', also: ['cotton', 'paper', 'wood fibre'], smiles: glucan(false), piece: 'four glucoses, joined the way that lies straight', what: 'Straight chains of glucose that lie side by side, which is what makes plants stiff.', uses: 'Paper, cotton, wood, food fibre', wet: 'it gets wet and does not dissolve, because its chains hold each other harder than water can' },
  { name: 'Starch', also: ['amylose', 'corn starch', 'cornstarch', 'corn flour', 'cornflour', 'potato starch', 'flour'], smiles: glucan(true), piece: 'four glucoses, joined the way that coils', what: 'Coiling chains of glucose in which plants keep energy.', uses: 'Food, thickening, paper, glue', wet: 'it does not dissolve in cold water, and swells into a paste when heated' },
  { name: 'Pectin', also: ['e440'], smiles: pectin, piece: 'four galacturonic acids, every other one with a methyl group', what: 'A sugar-acid chain that holds plant cells together.', uses: 'Setting jam and jelly, medicines for the stomach', wet: 'it dissolves, and sets to a gel with sugar and acid' },
  { name: 'Gelatin', also: ['gelatine', 'collagen', 'jello', 'jelly'], smiles: 'NCC(=O)N1CCC[C@H]1C(=O)N1C[C@H](O)C[C@H]1C(=O)NCC(=O)N1CCC[C@H]1C(=O)N[C@@H](C)C(=O)O', piece: 'six amino acids: glycine, proline, hydroxyproline, glycine, proline, alanine', what: 'Broken-down collagen, the protein of skin and bone. Every third part of its chain is glycine.', uses: 'Jelly, sweets, capsules, photographic film', wet: 'it swells in cold water, dissolves in warm, and sets when it cools' },
  { name: 'Polyethylene', also: ['polythene', 'plastic bag', 'hdpe', 'ldpe', 'pe plastic'], smiles: 'CCCCCCCCCCCCCCCC', piece: 'sixteen carbons of the chain', what: 'Nothing but carbon and hydrogen, in very long chains.', uses: 'Bags, bottles, pipes', wet: 'nothing happens, and it floats' },
  { name: 'Polypropylene', also: ['polypropene', 'pp plastic'], smiles: 'CC(C)CC(C)CC(C)CC(C)CC(C)C', piece: 'five units of the chain', what: 'Like polyethylene with a methyl group on every other carbon.', uses: 'Tubs, ropes, car parts', wet: 'nothing happens, and it floats' },
  { name: 'PVC', also: ['polyvinyl chloride', 'vinyl'], smiles: 'CC(Cl)CC(Cl)CC(Cl)CC(Cl)CCCl', piece: 'five units of the chain', what: 'Like polyethylene with a chlorine on every other carbon.', uses: 'Pipes, window frames, cable covers', wet: 'nothing happens, and it sinks' },
  { name: 'Polystyrene', also: ['styrofoam', 'polystyrene foam'], smiles: 'CC(c1ccccc1)CC(c1ccccc1)CC(c1ccccc1)C', piece: 'three units of the chain', what: 'A carbon chain with a ring on every other carbon.', uses: 'Foam packing, cups, insulation', wet: 'nothing happens' },
  { name: 'PTFE', also: ['teflon', 'polytetrafluoroethylene'], smiles: 'FC(F)(F)C(F)(F)C(F)(F)C(F)(F)C(F)(F)C(F)(F)F', piece: 'six carbons of the chain', what: 'A carbon chain wrapped in fluorine, which almost nothing sticks to.', uses: 'Non-stick pans, seals, tape', wet: 'nothing happens, and water rolls off it' },
  { name: 'PET', also: ['polyester', 'polyethylene terephthalate', 'plastic bottle'], smiles: 'COC(=O)c1ccc(cc1)C(=O)OCCOC(=O)c1ccc(cc1)C(=O)OC', piece: 'two units of the chain', what: 'Rings joined by ester links.', uses: 'Drinks bottles, polyester cloth', wet: 'nothing happens that can be seen' },
  { name: 'Nylon', also: ['nylon 6', 'nylon-6', 'polyamide'], smiles: 'CC(=O)NCCCCCC(=O)NCCCCCC(=O)NC', piece: 'two units of the chain', what: 'Carbon chains joined by the same link that joins amino acids.', uses: 'Cloth, rope, gears', wet: 'it takes up a little water and does not dissolve' },
  { name: 'Rubber', also: ['natural rubber', 'latex', 'polyisoprene'], smiles: 'C/C(C)=C\\CC/C(C)=C\\CC/C(C)=C\\C', piece: 'three units of the chain', what: 'A kinked carbon chain with a double bond in every unit, which is why it stretches.', uses: 'Tyres, gloves, seals', wet: 'nothing happens' },
  { name: 'Silicone', also: ['silicone oil', 'pdms', 'polydimethylsiloxane'], smiles: 'C[Si](C)(C)O[Si](C)(C)O[Si](C)(C)O[Si](C)(C)C', piece: 'four units of the chain', what: 'Silicon and oxygen in turn, covered in methyl groups.', uses: 'Sealant, oils, baking moulds', wet: 'nothing happens, and water beads on it' },
  { name: 'Vegetable oil', also: ['cooking oil', 'olive oil', 'sunflower oil', 'oil', 'fat', 'triolein'], smiles: 'CCCCCCCC/C=C\\CCCCCCCC(=O)OCC(COC(=O)CCCCCCC/C=C\\CCCCCCCC)OC(=O)CCCCCCC/C=C\\CCCCCCCC', piece: 'triolein, its commonest molecule', what: 'A mixture of fats. Most of olive oil is this one.', uses: 'Cooking, soap, fuel', wet: 'it floats on top and does not mix' },
  { name: 'Soap', also: ['sodium stearate', 'sodium oleate'], smiles: 'CCCCCCCC/C=C\\CCCCCCCC(=O)[O-].[Na+]', piece: 'sodium oleate, one of its commonest parts', what: 'The salt of a fatty acid: one end likes water and the other likes grease.', uses: 'Washing', wet: 'it dissolves, and gathers into tiny balls with its greasy ends inside' },
  { name: 'Lecithin', also: ['soy lecithin', 'soya lecithin', 'sunflower lecithin', 'e322', 'phosphatidylcholine'], smiles: 'CCCCCCCCCCCC(=O)OC[C@H](COP(=O)([O-])OCC[N+](C)(C)C)OC(=O)CCCCCCCCCCC', piece: 'a phosphatidylcholine with shorter tails than most', what: 'A mixture of fats with a charged head, which sit between oil and water.', uses: 'Keeping chocolate and margarine smooth, cooking spray', wet: 'it swells, and makes sheets and bubbles two molecules thick' },
  { name: 'Spider silk', also: ['dragline silk', 'spidersilk', 'spidroin', 'spider web', 'spiderweb'], smiles: 'CC(=O)N[C@@H](C)C(=O)N[C@@H](C)C(=O)NCC(=O)N[C@@H](C)C(=O)NCC(=O)NC', piece: 'five amino acids of the chain: three alanines and two glycines', what: 'A protein. Runs of alanine pack into tiny stiff crystals, and the glycine between them coils loosely, which is how it is strong and stretchy at once.', uses: 'Webs and safety lines for spiders; studied for stitches, tissue and light fabrics', wet: 'it does not dissolve. It shrinks by up to half and goes rubbery' },
  { name: 'Silk', also: ['silkworm silk', 'fibroin', 'mulberry silk'], smiles: 'CC(=O)NCC(=O)N[C@@H](C)C(=O)NCC(=O)N[C@@H](C)C(=O)NCC(=O)N[C@@H](CO)C(=O)NC', piece: 'the six amino acids that it repeats: glycine and alanine in turn, and a serine', what: 'The protein a silkworm spins. Its chains lie flat against each other in sheets.', uses: 'Cloth, stitches, parachutes once', wet: 'it takes up some water and does not dissolve' },
  { name: 'Kevlar', also: ['aramid', 'para-aramid', 'twaron'], smiles: 'CC(=O)Nc1ccc(cc1)NC(=O)c1ccc(cc1)C(=O)Nc1ccc(cc1)NC(=O)C', piece: 'three rings of the chain', what: 'Stiff rings joined by the same link as in nylon. The chains are rods, and lie side by side like pencils in a box.', uses: 'Body armour, ropes, tyres, gloves that resist cuts', wet: 'nothing happens that can be seen' },
  { name: 'PLA', also: ['polylactic acid', 'polylactide', 'poly lactic acid'], smiles: 'CC(=O)O[C@@H](C)C(=O)O[C@@H](C)C(=O)O[C@@H](C)C(=O)O[C@@H](C)C(=O)OC', piece: 'four units of the chain', what: 'Lactic acid, made from maize or sugar, joined into chains.', uses: '3D printing, compostable cups, stitches that dissolve', wet: 'nothing happens, unless it is kept warm and wet for months' },
  { name: 'Polyvinyl alcohol', also: ['pvoh', 'pva film', 'vinylon'], smiles: 'CC(O)CC(O)CC(O)CC(O)CC(O)CC(O)C', piece: 'six units of the chain', what: 'Like polyethylene with an OH on every other carbon, which water can hold on to.', uses: 'Washing pods, slime, strong fibres for concrete', wet: 'it dissolves, faster in warm water' },
  { name: 'Acrylic fibre', also: ['polyacrylonitrile', 'pan fibre', 'acrylic yarn'], smiles: 'CC(C#N)CC(C#N)CC(C#N)CC(C#N)CC(C#N)C', piece: 'five units of the chain', what: 'A carbon chain with a very polar nitrile on every other carbon. Baked, it becomes carbon fibre.', uses: 'Jumpers, awnings, making carbon fibre', wet: 'nothing happens that can be seen' },
  { name: 'Polycarbonate', also: ['lexan', 'makrolon'], smiles: 'COC(=O)Oc1ccc(cc1)C(C)(C)c1ccc(cc1)OC(=O)OC', piece: 'one unit of the chain', what: 'Pairs of rings joined by carbonate links.', uses: 'Safety glasses, roofing, CDs', wet: 'nothing happens' },
];
const flat = (name: string) => name.trim().toLowerCase().replace(/^(?:an? |the |some )/, '').replace(/\s+/g, ' ');
export const chainNamed = (name: string): Chain | null => CHAINS.find((one) => flat(one.name) === flat(name) || one.also.includes(flat(name))) ?? null;
