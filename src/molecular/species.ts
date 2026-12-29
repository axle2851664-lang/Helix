import { concern } from './safety.js';
import { bySymbol, findElement } from './elements.js';
import { hill, readFormula } from './molecule.js';

/**
 * The substances of a reaction: what each is called, how it is written, what
 * ions it is made of, and how much energy it took to form.
 */
export type State = 's' | 'l' | 'g' | 'aq';
export interface Ion { readonly formula: string; readonly name: string; readonly charge: number }
export interface Species {
  /** As chemists write it: "Ca(OH)2". */
  readonly formula: string;
  readonly name: string;
  readonly counts: ReadonlyMap<string, number>;
  readonly charge: number;
  readonly state: State | null;
  /** Of a salt or a base: the ions, and how many of each. */
  readonly ions: { readonly cation: Ion; readonly cations: number; readonly anion: Ion; readonly anions: number } | null;
}

export const ANIONS: readonly Ion[] = ([
  ['F', 'fluoride', -1], ['Cl', 'chloride', -1], ['Br', 'bromide', -1], ['I', 'iodide', -1], ['O', 'oxide', -2], ['S', 'sulfide', -2], ['OH', 'hydroxide', -1], ['NO3', 'nitrate', -1],
  ['SO4', 'sulfate', -2], ['CO3', 'carbonate', -2], ['HCO3', 'hydrogencarbonate', -1], ['PO4', 'phosphate', -3], ['CH3COO', 'acetate', -1],
] as const).map(([formula, name, charge]) => ({ formula, name, charge }));
export const AMMONIUM: Ion = { formula: 'NH4', name: 'ammonium', charge: 1 };
/** The charge each metal nearly always takes, the commoner first where there are two. */
export const METALS: Readonly<Record<string, readonly number[]>> = { Li: [1], Na: [1], K: [1], Rb: [1], Cs: [1], Ag: [1], Mg: [2], Ca: [2], Sr: [2], Ba: [2], Zn: [2], Cd: [2], Ni: [2], Al: [3], Cu: [2, 1], Fe: [3, 2], Pb: [2, 4], Sn: [2, 4], Co: [2, 3], Mn: [2, 4], Cr: [3, 2] };
/** The keenest to give up its electrons first. Hydrogen is in it, to say which acids a metal answers to. */
export const ACTIVITY = ['Li', 'K', 'Ba', 'Sr', 'Ca', 'Na', 'Mg', 'Al', 'Mn', 'Zn', 'Cr', 'Fe', 'Cd', 'Co', 'Ni', 'Sn', 'Pb', 'H', 'Cu', 'Ag', 'Pt', 'Au'];

export const metalIon = (symbol: string, charge: number): Ion => {
  const name = bySymbol(symbol)?.name.toLowerCase() ?? symbol;
  return { formula: symbol, name: (METALS[symbol]?.length ?? 0) > 1 ? `${name}(${['', 'I', 'II', 'III', 'IV'][charge] ?? charge})` : name, charge };
};
const split = (a: number, b: number): number => (b === 0 ? a : split(b, a % b));
const written = (ion: Ion, many: number) => (many === 1 ? ion.formula : /^[A-Z][a-z]?$/.test(ion.formula) ? `${ion.formula}${many}` : `(${ion.formula})${many}`);

export function salt(cation: Ion, anion: Ion, state: State | null = null): Species {
  const by = split(cation.charge, -anion.charge);
  const [cations, anions] = [-anion.charge / by, cation.charge / by];
  const formula = anion.formula === 'CH3COO' ? `${written(anion, anions)}${written(cation, cations)}` : `${written(cation, cations)}${written(anion, anions)}`;
  return { formula, name: `${cation.name} ${anion.name}`, counts: readFormula(formula)?.counts ?? new Map(), charge: 0, state, ions: { cation, cations, anion, anions } };
}

/** By formula. The state is as it is at room temperature, or for a salt, whether water takes it up. */
const MOLECULES: ReadonlyArray<readonly [string, string, State, readonly string[]]> = [
  ['H2O', 'water', 'l', []], ['H2O2', 'hydrogen peroxide', 'aq', []], ['CO2', 'carbon dioxide', 'g', []], ['CO', 'carbon monoxide', 'g', []], ['SO2', 'sulfur dioxide', 'g', []], ['NO', 'nitric oxide', 'g', ['nitrogen monoxide']], ['NO2', 'nitrogen dioxide', 'g', []],
  ['NH3', 'ammonia', 'g', []], ['CH4', 'methane', 'g', ['natural gas']], ['C2H6', 'ethane', 'g', []], ['C3H8', 'propane', 'g', []], ['C4H10', 'butane', 'g', []], ['C8H18', 'octane', 'l', ['petrol', 'gasoline']], ['C2H4', 'ethene', 'g', ['ethylene']], ['C2H2', 'ethyne', 'g', ['acetylene']], ['C6H6', 'benzene', 'l', []],
  ['CH3OH', 'methanol', 'l', ['ch4o']], ['C2H5OH', 'ethanol', 'l', ['alcohol', 'c2h6o', 'ch3ch2oh']], ['C6H12O6', 'glucose', 's', ['sugar', 'd-glucose']],
  ['HF', 'hydrofluoric acid', 'aq', ['hydrogen fluoride']], ['HCl', 'hydrochloric acid', 'aq', ['hydrogen chloride', 'stomach acid', 'muriatic acid']], ['HBr', 'hydrobromic acid', 'aq', ['hydrogen bromide']], ['HI', 'hydroiodic acid', 'aq', ['hydrogen iodide']],
  ['HNO3', 'nitric acid', 'aq', []], ['H2SO4', 'sulfuric acid', 'aq', ['sulphuric acid', 'battery acid']], ['H3PO4', 'phosphoric acid', 'aq', []], ['CH3COOH', 'acetic acid', 'aq', ['vinegar', 'c2h4o2', 'ethanoic acid']],
  ['H2', 'hydrogen', 'g', ['hydrogen gas']], ['O2', 'oxygen', 'g', ['oxygen gas', 'air']], ['N2', 'nitrogen', 'g', ['nitrogen gas']], ['F2', 'fluorine', 'g', []], ['Cl2', 'chlorine', 'g', ['chlorine gas']], ['Br2', 'bromine', 'l', []], ['I2', 'iodine', 's', []],
];
const EVERYDAY: Readonly<Record<string, string>> = { salt: 'NaCl', 'table salt': 'NaCl', 'baking soda': 'NaHCO3', 'sodium bicarbonate': 'NaHCO3', limestone: 'CaCO3', chalk: 'CaCO3', 'washing soda': 'Na2CO3', lye: 'NaOH', 'caustic soda': 'NaOH', 'slaked lime': 'Ca(OH)2', limewater: 'Ca(OH)2', quicklime: 'CaO', lime: 'CaO', rust: 'Fe2O3', 'milk of magnesia': 'Mg(OH)2', charcoal: 'C', coal: 'C', graphite: 'C' };

const molecule = ([formula, name, state]: (typeof MOLECULES)[number]): Species => ({ formula, name, state, counts: readFormula(formula)?.counts ?? new Map(), charge: 0, ions: null });
const BY_FORMULA = new Map(MOLECULES.map((one) => [one[0], molecule(one)]));
const BY_NAME = new Map(MOLECULES.flatMap((one) => [one[0], one[1], ...one[3]].map((name) => [name.toLowerCase(), molecule(one)] as const)));
/** Every name this answers to, for telling what a misspelt one was meant to be. */
export const KNOWN_NAMES: readonly string[] = [...MOLECULES.flatMap((one) => [one[1], ...one[3]]), ...Object.keys(EVERYDAY)].filter((one) => /^[a-z][a-z -]{3,}$/.test(one));
/** One that is in the list above, which is where the products come from. */
export const known = (formula: string, state?: State): Species => {
  const one = BY_FORMULA.get(formula) as Species;
  return state === undefined ? one : { ...one, state };
};
export const metal = (symbol: string): Species => ({ formula: symbol, name: bySymbol(symbol)?.name.toLowerCase() ?? symbol, counts: new Map([[symbol, 1]]), charge: 0, state: symbol === 'Hg' ? 'l' : bySymbol(symbol)?.state === 'Gas' ? 'g' : 's', ions: null });

/** Read as a metal, or ammonium, with something it goes with. Null if the charges cannot come out even. */
function asSalt(formula: string): Species | null {
  for (const anion of [...ANIONS].sort((a, b) => b.formula.length - a.formula.length)) {
    const body = anion.formula;
    const found = new RegExp(`^(\\(NH4\\)|NH4|[A-Z][a-z]?)(\\d*)(?:\\(${body}\\)(\\d+)|${body}${/[a-z]$|^[A-Z]$/.test(body) ? '(\\d*)' : ''})$`).exec(formula) ?? (body === 'CH3COO' ? /^(?:\(CH3COO\)(\d+)|CH3COO)([A-Z][a-z]?)$/.exec(formula) : null);
    if (found === null) continue;
    const acetate = /^\(?CH3COO/.test(formula);
    const symbol = (acetate ? found[2] : found[1])?.replace(/[()]/g, '') ?? '';
    const [cations, anions] = acetate ? [1, Number(found[1] ?? 1)] : [Number(found[2] || 1), Number(found[3] || found[4] || 1)];
    const charge = (-anion.charge * anions) / cations;
    if (symbol === 'NH4' ? charge !== 1 : !(METALS[symbol] ?? []).includes(charge)) continue;
    return salt(symbol === 'NH4' ? AMMONIUM : metalIon(symbol, charge), anion);
  }
  return null;
}

/** Whether water takes it up. The usual rules, and null where they do not say. */
export function dissolves(cation: Ion, anion: Ion): boolean | null {
  const [c, a] = [cation.formula, anion.formula];
  if (['Li', 'Na', 'K', 'Rb', 'Cs', 'NH4'].includes(c)) return c === 'Li' && (a === 'F' || a === 'PO4' || a === 'CO3') ? null : a === 'O' ? null : true;
  if (a === 'NO3' || a === 'CH3COO') return c === 'Ag' && a === 'CH3COO' ? null : true;
  if (['Cl', 'Br', 'I'].includes(a)) return !['Ag', 'Pb'].includes(c) && !(c === 'Cu' && (cation.charge === 1 || a === 'I'));
  if (a === 'SO4') return ['Ba', 'Sr', 'Pb'].includes(c) ? false : ['Ca', 'Ag'].includes(c) ? null : true;
  if (a === 'OH') return c === 'Ba' || c === 'Sr' ? true : c === 'Ca' ? null : false;
  if (a === 'CO3' || a === 'PO4') return false;
  if (a === 'S') return ['Mg', 'Ca', 'Sr', 'Ba', 'Al'].includes(c) ? null : false;
  return null;
}
export const inWater = (one: Species): Species => {
  if (one.ions === null) return one;
  const { cation, anion } = one.ions;
  const answer = dissolves(cation, anion);
  // A sulfate that dissolves a little is mostly left as a solid, and an oxide is one until it has reacted.
  return { ...one, state: answer === false || anion.formula === 'O' || (answer === null && anion.formula === 'SO4') ? 's' : 'aq' };
};

/** From what somebody typed. Null is for the caller to look up. */
export function readSpecies(text: string): Species | null {
  let said = text.trim().replace(/[\u2080-\u2089]/g, (digit) => String(digit.charCodeAt(0) - 0x2080)).replace(/^\d+(?:\.\d+)?\s*(?=[A-Z(])/, '');
  const state = /\s*\((s|l|g|aq)\)$/i.exec(said);
  if (state !== null) said = said.slice(0, state.index).trim();
  const as = (one: Species): Species => (state === null ? one : { ...one, state: state[1]?.toLowerCase() as State });
  const words = said.toLowerCase().replace(/^(?:some |an? |the )/, '').replace(/\s+/g, ' ');
  const plain = EVERYDAY[words] ?? said;
  const listed = BY_NAME.get(words) ?? BY_FORMULA.get(plain);
  if (listed !== undefined) return as(listed);
  const named = /^(.+?)\s*(?:\((i{1,3}|iv)\))? (\w+)$/.exec(words);
  const anion = ANIONS.find((one) => one.name === named?.[3] || (one.formula === 'HCO3' && named?.[3] === 'bicarbonate') || (one.formula === 'SO4' && named?.[3] === 'sulphate'));
  if (named !== null && anion !== undefined) {
    if (named[1] === 'ammonium') return as(salt(AMMONIUM, anion));
    const symbol = findElement(named[1] ?? '')?.symbol ?? '';
    const charges = METALS[symbol];
    const asked = named[2] === undefined ? charges?.[0] : { i: 1, ii: 2, iii: 3, iv: 4 }[named[2]];
    if (charges !== undefined && asked !== undefined && charges.includes(asked)) return as(salt(metalIon(symbol, asked), anion));
  }
  const ionic = asSalt(plain);
  if (ionic !== null) return as(ionic);
  // A number is one an element has, but two and two are not helium.
  const element = /^\d+$/.test(plain) ? undefined : findElement(plain);
  if (element !== undefined) return as(BY_FORMULA.get(`${element.symbol}2`) ?? metal(element.symbol));
  const formula = readFormula(plain);
  // "Cat" would be carbon and astatine. One word that is no known name is looked up instead.
  if (formula === null || !/^[A-Z(\[][A-Za-z0-9()[\]^+\-.]*$/.test(plain)) return null;
  const plainly = hill(formula.counts);
  const same = MOLECULES.filter((one) => hill(readFormula(one[0])?.counts ?? new Map()) === plainly);
  if (same.length === 1 && same[0] !== undefined && formula.charge === 0) return as(molecule(same[0]));
  return as({ formula: plain, name: plain, counts: formula.counts, charge: formula.charge, state: null, ions: null });
}
export const concernOf = (one: Species): string | null => concern(one.name, one.formula, hill(one.counts));

/** Standard enthalpies of formation at 25 C in kJ/mol, as the CRC Handbook and NIST give them. */
const table = (text: string) => new Map(text.trim().split(/\s+/).map((one) => { const at = one.lastIndexOf(':'); return [one.slice(0, at), Number(one.slice(at + 1))] as const; }));
const FORMED = table(`
H2O|l:-285.8 H2O|g:-241.8 H2O2|aq:-191.2 H2O2|l:-187.8 CO2|g:-393.5 CO|g:-110.5 SO2|g:-296.8 NO|g:91.3 NO2|g:33.2 NH3|g:-45.9 NH3|aq:-80.3
CH4|g:-74.6 C2H6|g:-84.0 C3H8|g:-103.8 C4H10|g:-125.7 C8H18|l:-250.1 C2H4|g:52.4 C2H2|g:227.4 C6H6|l:49.1 CH3OH|l:-239.2 C2H5OH|l:-277.6 C6H12O6|s:-1273.3 CH3COOH|aq:-485.8 CH3COOH|l:-484.3
HF|g:-273.3 HCl|g:-92.3 HBr|g:-36.3 HI|g:26.5 HNO3|l:-174.1 H2SO4|l:-814.0
NaCl|s:-411.2 KCl|s:-436.5 LiCl|s:-408.6 MgCl2|s:-641.3 CaCl2|s:-795.4 AlCl3|s:-704.2 FeCl3|s:-399.5 FeCl2|s:-341.8 ZnCl2|s:-415.1 CuCl2|s:-220.1 AgCl|s:-127.0 PbCl2|s:-359.4 BaCl2|s:-855.0
NaF|s:-576.6 KF|s:-567.3 LiF|s:-616.0 CaF2|s:-1228.0 NaBr|s:-361.1 KBr|s:-393.8 AgBr|s:-100.4 NaI|s:-287.8 KI|s:-327.9 AgI|s:-61.8 PbI2|s:-175.5
Li2O|s:-597.9 Na2O2|s:-510.9 KO2|s:-284.9 MgO|s:-601.6 CaO|s:-634.9 BaO|s:-548.0 Al2O3|s:-1675.7 ZnO|s:-350.5 Fe2O3|s:-824.2 CuO|s:-157.3
FeS|s:-100.0 ZnS|s:-206.0 CaCO3|s:-1207.6 MgCO3|s:-1095.8 BaCO3|s:-1213.0 Na2CO3|s:-1130.7 NaHCO3|s:-950.8 BaSO4|s:-1473.2 PbSO4|s:-920.0 CuSO4|s:-771.4 Na2SO4|s:-1387.1
NaOH|s:-425.8 KOH|s:-424.6 LiOH|s:-487.5 Ca(OH)2|s:-985.2 Mg(OH)2|s:-924.5 Cu(OH)2|s:-449.8 Zn(OH)2|s:-641.9`);
const IN_WATER = table('H:0 Li:-278.5 Na:-240.1 K:-252.4 Mg:-466.9 Ca:-542.8 Sr:-545.8 Ba:-537.6 Al3:-531.0 Mn2:-220.8 Zn:-153.9 Fe2:-89.1 Fe3:-48.5 Ni:-54.0 Sn2:-8.8 Pb2:-1.7 Cu2:64.8 Ag:105.6 NH4:-132.5 F:-332.6 Cl:-167.2 Br:-121.6 I:-55.2 OH:-230.0 NO3:-207.4 SO4:-909.3 CO3:-677.1 HCO3:-692.0 S:33.1 PO4:-1277.4 CH3COO:-486.0');
export const STRONG: Readonly<Record<string, string>> = { HCl: 'Cl', HBr: 'Br', HI: 'I', HNO3: 'NO3', H2SO4: 'SO4' };

/** Null where I have no value, and then the whole sum is not given. */
export function formation(one: Species): number | null {
  if (one.counts.size === 1 && one.charge === 0 && (METALS[one.formula] !== undefined || /^(?:H2|O2|N2|F2|Cl2|Br2|I2|C|S|Au|Pt)$/.test(one.formula))) return 0;
  const ion = ({ formula, charge }: Ion) => IN_WATER.get(formula) ?? IN_WATER.get(`${formula}${charge}`);
  if (one.state === 'aq' && one.ions !== null) {
    const [c, a] = [ion(one.ions.cation), ion(one.ions.anion)];
    return c === undefined || a === undefined ? null : c * one.ions.cations + a * one.ions.anions;
  }
  const acid = STRONG[one.formula];
  if (one.state === 'aq' && acid !== undefined) return IN_WATER.get(acid) ?? null;
  return FORMED.get(`${one.formula}|${one.state ?? ''}`) ?? null;
}
