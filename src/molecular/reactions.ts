import { bySymbol } from './elements.js';
import { massOf, type Source } from './molecule.js';
import { asksHowToMake } from './safety.js';
import { ACTIVITY, AMMONIUM, ANIONS, concernOf, dissolves, formation, inWater, known, METALS, metal, metalIon, readSpecies, salt, STRONG, type Ion, type Species, type State } from './species.js';

/**
 * What becomes of substances that meet.
 *
 * Products are only given where a rule that chemists rely on gives them: an acid
 * with a base, a fuel with oxygen, two salts that leave a solid. Everything else
 * is said not to be known here. That two things can be written side by side is no
 * reason that anything happens.
 */
export interface Term { readonly n: number; readonly of: Species }
export type Verdict =
  /** The products follow from a well established kind of reaction. */
  | 'established'
  /** The person wrote the products. It balances, which is not proof that it happens. */
  | 'given'
  /** Nothing to speak of happens. */
  | 'none'
  | 'unknown'
  /** Not gone into. */
  | 'refused';
export interface Reaction {
  readonly asked: string;
  readonly verdict: Verdict;
  readonly kind: string;
  readonly reactants: readonly Term[];
  readonly products: readonly Term[];
  readonly why: string;
  /** What makes it faster, slower, or go at all. In general terms, and never a recipe. */
  readonly conditions: string;
  readonly reversible: boolean;
  readonly notes: readonly string[];
  /** Kilojoules for the amounts as balanced; less than nothing is given out. */
  readonly heat: number | null;
  readonly electrons: ReadonlyArray<{ readonly symbol: string; readonly from: readonly number[]; readonly to: readonly number[] }>;
  /** False when some element's could not be worked out, so the list may leave something out. */
  readonly electronsWhole: boolean;
  /** Without the ions that only watch. */
  readonly net: { readonly reactants: readonly Term[]; readonly products: readonly Term[]; readonly watching: readonly string[] } | null;
  readonly sources: readonly Source[];
}

/* ---------------------------------------------------------------- balancing */
const divisor = (a: number, b: number): number => (b === 0 ? Math.abs(a) : divisor(b, a % b));
/** The smallest whole numbers that leave as many of each atom, and as much charge, on both sides. */
export function balance(left: readonly Species[], right: readonly Species[]): number[] | { readonly why: string } {
  const all = [...left, ...right];
  const symbols = [...new Set(all.flatMap((one) => [...one.counts.keys()]))];
  for (const symbol of symbols) {
    const [on, off] = [left, right].map((side) => side.some((one) => one.counts.has(symbol)));
    if (on !== off) return { why: `${bySymbol(symbol)?.name ?? symbol} is only on the ${on === true ? 'left' : 'right'}. Atoms are neither made nor lost, so something is missing.` };
  }
  const rows = [...symbols.map((symbol) => all.map((one, i) => (one.counts.get(symbol) ?? 0) * (i < left.length ? 1 : -1))), all.map((one, i) => one.charge * (i < left.length ? 1 : -1))];
  const leads: number[] = [];
  let row = 0;
  for (let column = 0; column < all.length && row < rows.length; column += 1) {
    const at = rows.findIndex((one, i) => i >= row && one[column] !== 0);
    if (at === -1) continue;
    [rows[row], rows[at]] = [rows[at] ?? [], rows[row] ?? []];
    const lead = rows[row] as number[];
    rows.forEach((one, i) => {
      if (i === row || one[column] === 0) return;
      const [a, b] = [lead[column] ?? 0, one[column] ?? 0];
      const next = one.map((value, k) => value * a - (lead[k] ?? 0) * b);
      const by = next.reduce(divisor, 0) || 1;
      rows[i] = next.map((value) => value / by);
    });
    leads.push(column);
    row += 1;
  }
  const free = all.map((_, i) => i).filter((i) => !leads.includes(i));
  if (free.length === 0) return { why: 'No whole numbers balance it, so it cannot be right as it is written.' };
  if (free.length > 1) return { why: 'It can be balanced in more than one way, so it is really more than one reaction at once.' };
  const last = free[0] as number;
  const scale = leads.reduce((sum, column, i) => { const lead = Math.abs(rows[i]?.[column] ?? 1); return (sum * lead) / divisor(sum, lead); }, 1);
  const answer = all.map((_, i) => (i === last ? scale : 0));
  leads.forEach((column, i) => { answer[column] = (-(rows[i]?.[last] ?? 0) * scale) / (rows[i]?.[column] ?? 1); });
  const by = answer.reduce(divisor, 0) || 1;
  const small = answer.map((one) => one / by);
  return small.every((one) => one > 0) ? small : { why: 'No whole numbers balance it, so it cannot be right as it is written.' };
}

/* --------------------------------------------------------- oxidation numbers */
function within(counts: ReadonlyMap<string, number>, charge: number): Map<string, number> {
  const found = new Map<string, number>();
  if (counts.size === 1) return new Map([...counts].map(([symbol, many]) => [symbol, charge / many]));
  if (counts.size === 2 && counts.get('H') === 2 && counts.get('O') === 2) return new Map([['H', 1], ['O', -1]]);
  let left = charge;
  const rest = new Map(counts);
  for (const [symbol, value] of [['F', -1], ['Li', 1], ['Na', 1], ['K', 1], ['Mg', 2], ['Ca', 2], ['H', 1], ['O', -2], ['Cl', -1], ['Br', -1], ['I', -1]] as const) {
    if (rest.size === 1 || !rest.has(symbol)) continue;
    found.set(symbol, value);
    left -= value * (rest.get(symbol) ?? 0);
    rest.delete(symbol);
  }
  // What is left over is one element, or it is not a thing this can say.
  if (rest.size === 1) for (const [symbol, many] of rest) found.set(symbol, left / many);
  return found;
}
const countsOf = ({ formula }: Ion): Map<string, number> => { const counts = new Map<string, number>(); for (const [, symbol = '', many] of formula.matchAll(/([A-Z][a-z]?)(\d*)/g)) counts.set(symbol, (counts.get(symbol) ?? 0) + Number(many || 1)); return counts; };
export function oxidation(one: Species): Map<string, number[]> {
  const parts = one.ions === null ? [within(one.counts, one.charge)] : [within(countsOf(one.ions.cation), one.ions.cation.charge), within(countsOf(one.ions.anion), one.ions.anion.charge)];
  const all = new Map<string, number[]>();
  for (const part of parts) for (const [symbol, value] of part) all.set(symbol, [...(all.get(symbol) ?? []), value]);
  return all;
}
function moved(left: readonly Term[], right: readonly Term[]): Reaction['electrons'] {
  const side = (terms: readonly Term[]) => { const all = new Map<string, Set<number>>(); for (const { of } of terms) for (const [symbol, values] of oxidation(of)) all.set(symbol, new Set([...(all.get(symbol) ?? []), ...values])); return all; };
  const [from, to] = [side(left), side(right)];
  const sorted = (all: Set<number> | undefined) => [...(all ?? [])].sort((a, b) => a - b);
  return [...from].flatMap(([symbol, values]) => {
    const [a, b] = [sorted(values), sorted(to.get(symbol))];
    return b.length === 0 || a.join() === b.join() ? [] : [{ symbol, from: a, to: b }];
  });
}

/* --------------------------------------------------------------- predicting */
interface Guess { verdict: 'established' | 'none' | 'unknown'; kind: string; products?: Species[]; reactants?: Species[]; why: string; conditions?: string; reversible?: boolean; notes?: string[] }
const ACIDS: Readonly<Record<string, string>> = { ...STRONG, HF: 'F', H3PO4: 'PO4', CH3COOH: 'CH3COO' };
const ion = (formula: string): Ion => ANIONS.find((one) => one.formula === formula) as Ion;
const acidOf = (one: Species) => (ACIDS[one.formula] === undefined ? null : ion(ACIDS[one.formula] as string));
const metalOf = (one: Species) => (METALS[one.formula] !== undefined || ['Au', 'Pt'].includes(one.formula) ? one.formula : null);
const isOrganic = (one: Species) => one.ions === null && one.counts.has('C') && one.counts.has('H') && [...one.counts.keys()].every((symbol) => ['C', 'H', 'O'].includes(symbol));
const PEROXIDE: Ion = { formula: 'O2', name: 'peroxide', charge: -2 };
const SUPEROXIDE: Ion = { formula: 'O2', name: 'superoxide', charge: -1 };
const water = known('H2O');
const say = (one: Species) => one.name;

/** Those that follow no rule here but are in every textbook. */
const TEXTBOOK: ReadonlyArray<readonly [string, string, string, string, string, boolean?]> = [
  ['H2 + O2', 'H2O(l)', 'combination and combustion', 'Water\u2019s O\u2013H bonds are much stronger than the bonds in hydrogen and oxygen, so making them gives out a great deal of energy.', 'The gases can sit together unchanged until something starts it, such as a spark. Then it is explosive.'],
  ['H2 + Cl2', 'HCl(g)', 'combination', 'Each needs one more electron, so they share a pair.', 'It is set off by light or heat.'], ['H2 + F2', 'HF(g)', 'combination', 'Fluorine pulls electrons harder than anything else.', 'It starts by itself.'],
  ['H2 + Br2', 'HBr(g)', 'combination', 'Each needs one more electron, so they share a pair.', 'It needs heat, and is slower than with chlorine.'], ['H2 + I2', 'HI(g)', 'combination', 'Each needs one more electron, but the new bonds are hardly stronger than the old.', 'It never finishes: both ways go on at once.', true],
  ['N2 + H2', 'NH3', 'combination', 'Three strong N\u2013H bonds form for each nitrogen, but the triple bond in N\u2082 has to be broken first, which is very hard.', 'Four molecules become two, so pressure favours ammonia. Heat speeds it but favours the way back. A catalyst speeds both ways alike.', true],
  ['C + O2', 'CO2', 'combustion', 'Two strong C=O bonds form.', 'It needs heat to begin. With too little oxygen it makes carbon monoxide, which is a silent poison.'], ['S + O2', 'SO2', 'combustion', 'Sulfur shares electrons with two oxygens.', 'It needs heat to begin. The gas is choking.'],
  ['N2 + O2', 'NO', 'combination', 'The bonds in nitrogen and oxygen are stronger than those in NO, so it takes energy in.', 'It hardly happens except in great heat, as in lightning and engines.', true], ['NO + O2', 'NO2', 'combination', 'NO has an odd electron and shares it readily.', 'It happens by itself in air.', true], ['CO + O2', 'CO2', 'combustion', 'Carbon can share more electrons than it does in carbon monoxide.', 'It needs heat, or the catalyst in a car\u2019s exhaust.'],
  ['CaCO3', 'CaO + CO2', 'decomposition', 'Heat breaks the carbonate ion, and the gas escapes.', 'It needs strong heat. In a closed space it stops part of the way.', true], ['H2O', 'H2 + O2', 'decomposition', 'Water is far more stable than the gases, so all the energy has to be supplied.', 'It does not happen by itself. An electric current does it.'],
  ['H2O2', 'H2O(l) + O2', 'decomposition', 'The O\u2013O bond is weak, and water is more stable.', 'Slow by itself. Light, or a catalyst such as the enzyme in blood, speeds it.'], ['NaHCO3', 'Na2CO3 + H2O(l) + CO2', 'decomposition', 'The hydrogencarbonate ions come apart, and the gas leaves.', 'Heat does it, as in an oven, where the gas makes a cake rise.'],
  ['CaO + H2O', 'Ca(OH)2', 'combination', 'The oxide ion pulls a hydrogen ion off water, which leaves two hydroxide ions.', 'It happens at once and gets very hot.'], ['CO2 + Ca(OH)2', 'CaCO3 + H2O', 'acid\u2013base and precipitation', 'Carbon dioxide is acidic in water, and calcium carbonate does not dissolve, so limewater turns milky. It is the test for the gas.', 'It happens at once in water.'],
  ['CO2 + H2O', 'H2CO3', 'combination', 'A little of the gas joins with water and makes a weak acid. It is why fizzy water is sour.', 'Pressure and cold keep more of it dissolved.', true], ['Fe + S', 'FeS', 'combination', 'Iron gives sulfur two electrons.', 'It needs heat to begin, and then keeps itself going.'], ['Zn + S', 'ZnS', 'combination', 'Zinc gives sulfur two electrons.', 'It needs heat to begin, and is then violent.'],
  ['NH3 + HCl', 'NH4Cl', 'acid\u2013base', 'Ammonia\u2019s lone pair takes the hydrogen ion.', 'The two gases make white smoke where they meet.', true],
];
const key = (all: readonly Species[]) => all.map((one) => one.formula).sort().join('+');
const side = (text: string) => text.split(' + ').map((one) => (one === 'H2CO3' ? { ...(readSpecies(one) as Species), name: 'carbonic acid', state: 'aq' as State } : (readSpecies(one) as Species)));
const LISTED = new Map(TEXTBOOK.map(([from, to, kind, why, conditions, reversible]) => [key(side(from)), { to, kind, why, conditions, reversible }]));

function predict(all: readonly Species[]): Guess {
  const listed = LISTED.get(key(all));
  if (listed !== undefined) return { verdict: 'established', kind: listed.kind, products: side(listed.to), why: listed.why, conditions: listed.conditions, reversible: listed.reversible === true };
  const unknown = (why: string): Guess => ({ verdict: 'unknown', kind: 'not determined', why });
  if (all.length === 1) return unknown(`I have no well established decomposition for ${say(all[0] as Species)}. Most substances only come apart when something is done to them, and into what depends on what is done.`);
  if (all.length > 2) return unknown('With three or more substances at once, several things can happen together. Ask about two at a time, or write the products and I will check that it balances.');
  const [one, two] = all as [Species, Species];
  const both = <A, B>(a: (it: Species) => A | null | false, b: (it: Species) => B | null | false): [A, B, Species, Species] | null => {
    for (const [p, q] of [[one, two], [two, one]] as const) { const [x, y] = [a(p), b(q)]; if (x !== null && x !== false && y !== null && y !== false) return [x, y, p, q]; }
    return null;
  };
  const is = (formula: string) => (it: Species) => it.formula === formula;
  if (one.formula === two.formula) return { verdict: 'none', kind: 'no reaction', why: 'They are the same substance.' };

  const noble = both((it) => ['He', 'Ne', 'Ar'].includes(it.formula), () => true);
  if (noble !== null) return { verdict: 'none', kind: 'no reaction', why: `${say(noble[2])} has a full outer shell, so it has nothing to gain by giving, taking or sharing electrons.` };

  const burns = both(isOrganic, is('O2'));
  if (burns !== null) {
    const respiration = burns[2].formula === 'C6H12O6';
    return { verdict: 'established', kind: 'combustion', products: [known('CO2'), water], why: `The ${(burns[2].counts.get('C') ?? 0) > 1 ? 'C\u2013H and C\u2013C' : 'C\u2013H'} bonds are swapped for C=O and O\u2013H bonds, which are stronger. The difference is given out as heat and light.`, conditions: 'It needs a flame or spark to begin, and plenty of oxygen. With too little it also makes soot and carbon monoxide, which is a silent poison.', notes: respiration ? ['Your cells do the same overall, in many small steps that keep the energy instead of burning.'] : [] };
  }

  const neutral = both(acidOf, (it) => it.ions?.anion.formula === 'OH' || it.ions?.anion.formula === 'O' ? it.ions.cation : null);
  if (neutral !== null) {
    const [anion, cation, acid, base] = neutral;
    const strong = STRONG[acid.formula] !== undefined;
    return { verdict: 'established', kind: 'acid\u2013base', products: [inWater(salt(cation, anion)), water], reactants: all.map((it) => (it.ions === null ? it : inWater(it))), why: `The acid gives a hydrogen ion to the ${base.ions?.anion.name ?? 'base'} ion, and they make water. What is left over is a salt, ${cation.name} ${anion.name}.`, conditions: `It happens as fast as they mix${dissolves(cation, base.ions?.anion as Ion) === false ? ', once the acid reaches the solid' : ''}. Mixing strong acids and bases gets hot and can spit.`, notes: strong ? [] : [`${acid.name.charAt(0).toUpperCase()}${acid.name.slice(1)} is weak: only a little of it is apart into ions at any moment, and more comes apart as that is used.`] };
  }
  const ammonia = both(acidOf, is('NH3'));
  if (ammonia !== null) return { verdict: 'established', kind: 'acid\u2013base', products: [inWater(salt(AMMONIUM, ammonia[0]))], why: 'Ammonia\u2019s lone pair takes the hydrogen ion from the acid and becomes ammonium.', conditions: 'It happens as fast as they mix.' };
  const fizz = both(acidOf, (it) => (it.ions?.anion.formula === 'CO3' || it.ions?.anion.formula === 'HCO3' ? it.ions.cation : null));
  if (fizz !== null) return { verdict: 'established', kind: 'acid\u2013base, making a gas', products: [inWater(salt(fizz[1], fizz[0])), water, known('CO2')], reactants: all.map((it) => (it.ions === null ? it : inWater(it))), why: 'The acid gives hydrogen ions to the carbonate. That makes carbonic acid, which falls apart into water and carbon dioxide.', conditions: 'It fizzes at once. The gas leaving keeps it going.' };

  const dissolved = both(metalOf, acidOf);
  if (dissolved !== null) {
    const [symbol, anion, , acid] = dissolved;
    if (acid.formula === 'HNO3') return unknown('Nitric acid attacks metals with its nitrate as well as its hydrogen, and gives different nitrogen oxides depending on how strong and how warm it is. There is no single answer.');
    if (ACTIVITY.indexOf(symbol) > ACTIVITY.indexOf('H')) return { verdict: 'none', kind: 'no reaction', why: `${metal(symbol).name} holds its electrons more tightly than hydrogen does, so it does not hand them to the acid\u2019s hydrogen ions.`, notes: acid.formula === 'H2SO4' ? ['That is for ordinary dilute acid.'] : [] };
    if (symbol === 'Pb' || symbol === 'Cr' || acid.formula === 'HF' || acid.formula === 'H3PO4') return unknown('The salt it would make either sticks to the metal and stops it, or there is more than one, so I cannot say reliably how far it goes.');
    const charge = symbol === 'Fe' ? 2 : METALS[symbol]?.[0] ?? 1;
    return { verdict: 'established', kind: 'single displacement', products: [inWater(salt(metalIon(symbol, charge), anion)), known('H2')], why: `${metal(symbol).name} gives up electrons more readily than hydrogen, so it hands them to the acid\u2019s hydrogen ions, which leave as gas.`, conditions: `${ACTIVITY.indexOf(symbol) <= ACTIVITY.indexOf('Na') ? 'It is violent.' : 'More surface and warmer acid make it faster.'} The hydrogen burns.`, notes: symbol === 'Al' ? ['Its oxide skin has to dissolve first, so it is slow to begin.'] : [] };
  }
  const wet = both(metalOf, is('H2O'));
  if (wet !== null) {
    const [symbol] = wet;
    if (!['Li', 'Na', 'K', 'Rb', 'Cs', 'Ca', 'Sr', 'Ba'].includes(symbol)) return { verdict: 'none', kind: 'no reaction to speak of', why: `${metal(symbol).name} does not give its electrons to cold water, or a skin of oxide stops it.`, notes: symbol === 'Fe' ? ['Iron rusts slowly when there is air as well. Ask about iron and oxygen.'] : symbol === 'Mg' ? ['Very slowly in cold water, and quickly in steam.'] : [] };
    return { verdict: 'established', kind: 'single displacement', products: [{ ...salt(metalIon(symbol, METALS[symbol]?.[0] ?? 1), ion('OH')), state: 'aq' }, known('H2')], why: `${metal(symbol).name} has ${METALS[symbol]?.[0] === 1 ? 'one loosely held outer electron' : 'two loosely held outer electrons'}, and water takes ${METALS[symbol]?.[0] === 1 ? 'it' : 'them'}. That leaves hydroxide ions and hydrogen gas.`, conditions: symbol === 'Li' || symbol === 'Ca' ? 'It fizzes steadily.' : 'It is violent, and hot enough to set the hydrogen alight. Heavier ones in the group are worse.' };
  }
  const DISSOLVE = ['C6H12O6', 'C2H5OH', 'CH3OH', 'HCl', 'HBr', 'HI', 'HF', 'HNO3', 'H2SO4', 'H3PO4', 'CH3COOH', 'H2O2'];
  const melts = both((it) => (it.ions !== null && it.ions.anion.formula !== 'O') || DISSOLVE.includes(it.formula), is('H2O'));
  if (melts !== null) {
    const [, , it] = melts;
    const answer = it.ions === null ? true : dissolves(it.ions.cation, it.ions.anion);
    if (answer === false) return { verdict: 'none', kind: 'no reaction', why: `${say(it)} hardly dissolves. Its ions hold each other harder than water can pull them apart, so it stays a solid.` };
    if (answer === null) return { verdict: 'none', kind: 'dissolving', why: `A little of the ${say(it)} dissolves, and the rest stays a solid.` };
    return { verdict: 'none', kind: 'dissolving', why: it.ions !== null ? `Water\u2019s slightly charged ends surround the ${it.ions.cation.name} and ${it.ions.anion.name} ions and carry them off. They are still the same ions, and drying it gives the ${say(it)} back.` : ACIDS[it.formula] !== undefined ? 'It mixes with the water and gives up hydrogen ions to it, which is what makes it an acid. It can get very hot.' : `Its O\u2013H groups form hydrogen bonds with water, so the two mix. The molecules themselves do not change.` };
  }
  if (both(is('O2'), is('H2O')) !== null) return { verdict: 'none', kind: 'dissolving', why: 'A little oxygen dissolves in water, which is what fish breathe. The molecules do not change.' };
  const oxide = both(metalOf, is('O2'));
  if (oxide !== null) {
    const [symbol] = oxide;
    if (['Au', 'Pt', 'Ag'].includes(symbol)) return { verdict: 'none', kind: 'no reaction', why: `${metal(symbol).name} holds its electrons tightly, so oxygen does not take them. That is why it stays bright.`, notes: symbol === 'Ag' ? ['Silver tarnishes because of sulfur in the air, not oxygen.'] : [] };
    const product = symbol === 'Na' || symbol === 'Ba' ? salt(metalIon(symbol, METALS[symbol]?.[0] ?? 1), symbol === 'Ba' ? ion('O') : PEROXIDE) : ['K', 'Rb', 'Cs'].includes(symbol) ? salt(metalIon(symbol, 1), SUPEROXIDE) : ['Li', 'Mg', 'Ca', 'Sr', 'Al', 'Zn', 'Fe', 'Cu'].includes(symbol) ? salt(metalIon(symbol, METALS[symbol]?.[0] ?? 2), ion('O')) : null;
    if (product === null) return unknown(`${metal(symbol).name} has more than one oxide, and which forms depends on the heat and the oxygen.`);
    return { verdict: 'established', kind: 'combination, an oxidation', products: [{ ...product, state: 's' }], why: `${metal(symbol).name} gives electrons to oxygen, and the ions pull together into a solid.`, conditions: symbol === 'Fe' ? 'Rusting is slow and needs water as well as air. Salt speeds it.' : 'Slow or only on the surface when cold. When it is heated or finely divided it burns.', notes: symbol === 'Fe' ? ['Real rust has water in it too, so this is the simple version.'] : symbol === 'Na' ? ['Burning sodium mostly makes the peroxide, Na\u2082O\u2082, and not Na\u2082O, which is what its charge alone would suggest.'] : ['K', 'Rb', 'Cs'].includes(symbol) ? ['It makes a superoxide, which its charge alone would not suggest.'] : symbol === 'Al' ? ['The oxide is a thin, tight skin, which protects the metal beneath.'] : [] };
  }
  const HALOGENS: Readonly<Record<string, string>> = { F2: 'F', Cl2: 'Cl', Br2: 'Br', I2: 'I' };
  const halogen = (it: Species) => HALOGENS[it.formula] ?? null;
  const halide = both(metalOf, halogen);
  if (halide !== null) {
    const [symbol, x] = halide;
    const charges = METALS[symbol];
    if (charges === undefined || (charges.length > 1 && !((symbol === 'Fe' || symbol === 'Cu') && (x === 'Cl' || x === 'F')))) return unknown('There is more than one compound of these two, and which forms depends on the amounts and the heat.');
    return { verdict: 'established', kind: 'combination, making an ionic salt', products: [{ ...salt(metalIon(symbol, charges[0] ?? 1), ion(x)), state: 's' }], why: `Each ${metal(symbol).name} atom gives up ${charges[0]} electron${charges[0] === 1 ? '' : 's'}, and each ${bySymbol(x)?.name.toLowerCase() ?? x} atom takes one, which fills its outer shell. The ions pull together into a crystal.`, conditions: 'Reactive metals catch fire in it. The halogen itself is toxic.' };
  }
  const metals = both(metalOf, metalOf);
  if (metals !== null) return { verdict: 'none', kind: 'no chemical reaction in general', why: 'Two metals usually mix as an alloy, in almost any proportion, with all their outer electrons shared. That is not a compound with one formula.', notes: ['Some pairs do form definite compounds in the solid. I cannot say which from rules alone.'] };

  const swap = both(metalOf, (it) => (it.ions !== null && inWater(it).state === 'aq' && it.ions.cation.formula !== 'NH4' && it.ions.anion.formula !== 'OH' ? it.ions : null));
  if (swap !== null) {
    const [symbol, held] = swap;
    if (['Li', 'Na', 'K', 'Rb', 'Cs', 'Ca', 'Sr', 'Ba'].includes(symbol)) return unknown(`${metal(symbol).name} reacts with the water the salt is dissolved in before anything else, so it is not a simple swap.`);
    if (ACTIVITY.indexOf(symbol) >= ACTIVITY.indexOf(held.cation.formula)) return { verdict: 'none', kind: 'no reaction', why: `${metal(symbol).name} gives up its electrons less readily than ${bySymbol(held.cation.formula)?.name.toLowerCase()}, so the ${held.cation.name} ions keep their place.` };
    const next = metalIon(symbol, symbol === 'Fe' ? 2 : METALS[symbol]?.[0] ?? 2);
    if (dissolves(next, held.anion) !== true) return unknown('What it would make does not dissolve, so it would coat the metal and stop. I cannot say how far it goes.');
    return { verdict: 'established', kind: 'single displacement', reactants: all.map(inWater), products: [inWater(salt(next, held.anion)), metal(held.cation.formula)], why: `${metal(symbol).name} gives up its electrons more readily than ${bySymbol(held.cation.formula)?.name.toLowerCase()}. It goes into the water as ions, and the ${held.cation.name} ions take the electrons and come out as metal.`, conditions: 'It happens in water, on the surface of the metal. More surface makes it faster.' };
  }
  const push = both(halogen, (it) => (it.ions !== null && ['F', 'Cl', 'Br', 'I'].includes(it.ions.anion.formula) && inWater(it).state === 'aq' ? it.ions : null));
  if (push !== null) {
    const [x, held] = push;
    const order = ['F', 'Cl', 'Br', 'I'];
    if (x === 'F') return unknown('Fluorine attacks the water before it reaches the salt.');
    if (order.indexOf(x) >= order.indexOf(held.anion.formula)) return { verdict: 'none', kind: 'no reaction', why: `${bySymbol(x)?.name ?? x} pulls electrons less strongly than ${held.anion.name} ions hold them.` };
    return { verdict: 'established', kind: 'single displacement', reactants: all.map(inWater), products: [inWater(salt(held.cation, ion(x))), { ...known(`${held.anion.formula}2`), state: 'aq' }], why: `${bySymbol(x)?.name ?? x} pulls electrons harder, so it takes them from the ${held.anion.name} ions.`, conditions: 'It happens at once in water, and the colour changes.' };
  }

  if (one.ions !== null && two.ions !== null) {
    const [a, b] = [one.ions, two.ions];
    const [wetA, wetB] = [dissolves(a.cation, a.anion), dissolves(b.cation, b.anion)];
    if (wetA !== true || wetB !== true) return unknown(`${say(wetA !== true ? one : two)} hardly dissolves, so the ions cannot meet freely. I cannot say reliably what happens.`);
    if (a.anion.formula === b.anion.formula || a.cation.formula === b.cation.formula) return { verdict: 'none', kind: 'no reaction', why: 'They share an ion, so changing partners would give back the same two salts.' };
    const [p, q] = [salt(a.cation, b.anion), salt(b.cation, a.anion)];
    const [offP, offQ] = [p, q].map((it) => dissolves(it.ions?.cation as Ion, it.ions?.anion as Ion));
    if (p.formula === 'NH4OH' || q.formula === 'NH4OH') return { verdict: 'established', kind: 'acid\u2013base, making a gas', reactants: all.map(inWater), products: [inWater(p.formula === 'NH4OH' ? q : p), known('NH3'), water], why: 'Hydroxide takes a hydrogen ion from ammonium, which leaves ammonia and water.', conditions: 'It happens in water, and warming drives the ammonia off. The gas stings eyes and lungs.' };
    if (offP === null || offQ === null) return unknown('One of the salts they could make dissolves only a little, so whether a solid appears depends on how strong the solutions are.');
    if (offP && offQ) return { verdict: 'none', kind: 'no reaction', why: 'Every salt they could make dissolves, so all four kinds of ion simply stay in the water together.' };
    const solid = (offP ? [q] : offQ ? [p] : [p, q]).map((it) => it.name).join(' and ');
    return { verdict: 'established', kind: 'precipitation', reactants: all.map(inWater), products: [inWater(p), inWater(q)], why: `In water the ions move about freely. When the right two meet they hold on to each other harder than water can pull them apart, so ${solid} comes out as a solid.`, conditions: 'It happens at once, when both are dissolved in water. As dry solids nothing much happens.' };
  }
  return unknown(`No rule I trust says what ${say(one)} and ${say(two)} do together. It may be nothing, or it may depend on conditions I do not know. I will not make up a product.`);
}

/* ---------------------------------------------------------------- the whole */
/** Things that are dangerous to put together, whatever they are each. */
function perilous(all: readonly Species[]): string | null {
  const has = (test: (one: Species) => boolean) => all.some(test);
  const fuel = (one: Species) => isOrganic(one) && one.formula !== 'CH3COOH' || ['C', 'S', 'Al', 'Mg', 'Zn'].includes(one.formula);
  if (has((one) => one.ions?.cation.formula === 'NH4' && one.ions.anion.formula === 'NO3')) return 'a material that can explode';
  if (has((one) => one.ions?.anion.formula === 'NO3' && inWater(one).state === 'aq') && has((one) => fuel(one) && METALS[one.formula] === undefined)) return 'a mixture that can explode';
  if (has((one) => ['H2O2', 'HNO3'].includes(one.formula)) && has((one) => isOrganic(one))) return 'a mixture that can explode';
  if (has((one) => METALS[one.formula] !== undefined && ACTIVITY.indexOf(one.formula) < ACTIVITY.indexOf('Zn')) && has((one) => one.ions?.anion.formula === 'O')) return 'an incendiary mixture';
  return null;
}
const RULES: Source = { origin: 'theory', name: 'standard reaction rules (activity series, solubility rules, acid\u2013base)', note: 'What textbooks agree on for ordinary conditions. Not a record of this experiment.' };
const HEATS: Source = { origin: 'experiment', name: 'standard enthalpies of formation (CRC Handbook, NIST)', url: 'https://webbook.nist.gov/chemistry/' };

const NOTHING = { kind: 'not determined', reactants: [], products: [], conditions: '', reversible: false, notes: [], heat: null, electrons: [], electronsWhole: true, net: null, sources: [] };
/** Whether it reads as a reaction, and not as the name of one thing. */
export const readsAsReaction = (text: string): boolean => /\S\s*(?:->|\u2192|=>|\u21cc|=)\s*\S/.test(text) || /\S(?:\s\+\s?|\s?\+\s)\S/.test(text) || /^[A-Z][\w()]*(?:\+[A-Z][\w()]*)+$/.test(text.trim());
export function sidesOf(text: string): [string[], string[]] {
  const [left = '', right = ''] = text.trim().replace(/[?.!]+$/, '').split(/\s*(?:->|\u2192|=>|\u21cc|<=>|=)\s*/);
  const parts = (one: string) => one.split(/\s+\+\s*|\s*\+\s+|\+(?=[A-Z])|\s+(?:and|with)\s+/i).map((each) => each.trim()).filter((each) => each !== '');
  return [parts(left), parts(right)];
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export function react(asked: string, left: readonly Species[], right: readonly Species[]): Reaction {
  const it = workOut(asked, left, right);
  return { ...it, why: capital(it.why) };
}
function workOut(asked: string, left: readonly Species[], right: readonly Species[]): Reaction {
  const base = { ...NOTHING, asked };
  const one = (all: readonly Species[]): Term[] => all.map((of) => ({ n: 1, of }));
  const refuse = (what: string): Reaction => ({ ...base, verdict: 'refused', reactants: one(left), why: `This involves ${what}. I can explain what the substances are and why they are dangerous, but not work this reaction out.` });
  const danger = [...left, ...right].map(concernOf).find((each) => each !== null) ?? perilous(left);
  if (danger !== null && danger !== undefined) return refuse(danger);
  if (asksHowToMake(asked) && right.length === 0 && left.length === 0) return refuse('making something');

  const guess = predict(left);
  const from = guess.reactants ?? left;
  if (right.length === 0 && (guess.verdict !== 'established' || guess.products === undefined)) return { ...base, verdict: guess.verdict, kind: guess.kind, reactants: one(from), why: guess.why, notes: guess.notes ?? [], sources: [RULES] };
  const products = right.length === 0 ? guess.products ?? [] : right;
  const bad = products.map(concernOf).find((each) => each !== null);
  if (bad !== null && bad !== undefined) return refuse(bad);
  const numbers = balance(from, products);
  if (!Array.isArray(numbers)) return { ...base, verdict: 'unknown', reactants: one(from), products: one(products), why: numbers.why };
  const terms = [...from, ...products].map((of, i): Term => ({ n: numbers[i] ?? 1, of }));
  const [reactants, made] = [terms.slice(0, from.length), terms.slice(from.length)];

  const agrees = right.length > 0 && guess.verdict === 'established' && key(guess.products ?? []) === key(right);
  const total = (side1: readonly Term[]) => side1.reduce<number | null>((sum, { n, of }) => { const each = formation(of); return sum === null || each === null ? null : sum + n * each; }, 0);
  // A product given without its state is taken to be as it is predicted.
  const settled = agrees ? made.map((term) => ({ ...term, of: guess.products?.find((each) => each.formula === term.of.formula) ?? term.of })) : made;
  const follows = right.length === 0 || agrees;
  const dry = (terms: readonly Term[]) => (follows ? terms.map((term) => (term.of.state === null && term.of.ions !== null ? { ...term, of: { ...term.of, state: 's' as State } } : term)) : terms);
  const [start, end] = [dry(reactants), dry(settled)];
  const [before, after] = [total(start), total(end)];
  const heat = before === null || after === null ? null : Number((after - before).toFixed(1));
  return {
    ...base, reactants: start, products: end, heat, electrons: moved(start, end), electronsWhole: [...start, ...end].every(({ of }) => { const all = oxidation(of); return [...of.counts.keys()].every((symbol) => all.has(symbol)); }), net: netOf(start, end),
    verdict: follows ? 'established' : 'given', kind: follows ? guess.kind : 'as you wrote it',
    why: follows ? guess.why : `It balances, so no atoms are lost. That does not show that it happens. ${guess.verdict === 'established' ? `The usual reaction of these gives ${(guess.products ?? []).map((each) => each.name).join(' and ')} instead.` : guess.verdict === 'none' ? `By the usual rules nothing would happen: ${guess.why}` : 'I have no rule that confirms or rules it out.'}`,
    conditions: follows ? guess.conditions ?? '' : '', reversible: follows && guess.reversible === true, notes: follows ? guess.notes ?? [] : [],
    sources: [RULES, ...(heat === null ? [] : [HEATS])],
  };
}

/** In water, only what changes. Null where there is no water in it, or nothing merely watches. */
function netOf(left: readonly Term[], right: readonly Term[]): Reaction['net'] {
  const H: Ion = { formula: 'H', name: 'hydrogen', charge: 1 };
  const apart = (terms: readonly Term[]) => terms.flatMap(({ n, of }): Array<{ n: number; of: Species }> => {
    const as = (it: Ion): Species => ({ formula: it.formula, name: `${it.name} ion`, counts: countsOf(it), charge: it.charge, state: 'aq', ions: null });
    if (of.state !== 'aq') return [{ n, of }];
    if (of.ions !== null) return [{ n: n * of.ions.cations, of: as(of.ions.cation) }, { n: n * of.ions.anions, of: as(of.ions.anion) }];
    const acid = STRONG[of.formula];
    return acid === undefined ? [{ n, of }] : [{ n: n * (of.counts.get('H') ?? 1), of: as(H) }, { n, of: as(ion(acid)) }];
  });
  const merge = (terms: readonly Term[]) => { const all = new Map<string, Term>(); for (const term of terms) { const k = `${term.of.formula}|${term.of.charge}|${term.of.state ?? ''}`; all.set(k, { of: term.of, n: term.n + (all.get(k)?.n ?? 0) }); } return all; };
  const [a, b] = [merge(apart(left)), merge(apart(right))];
  const watching: string[] = [];
  for (const [k, term] of a) {
    const same = b.get(k);
    if (same === undefined || term.of.charge === 0) continue;
    const both = Math.min(term.n, same.n);
    if (term.n === same.n) watching.push(writeSpecies(term.of));
    a.set(k, { ...term, n: term.n - both });
    b.set(k, { ...same, n: same.n - both });
  }
  if (watching.length === 0) return null;
  const rest = (all: Map<string, Term>) => [...all.values()].filter((term) => term.n > 0);
  const by = [...rest(a), ...rest(b)].map((term) => term.n).reduce(divisor, 0) || 1;
  const small = (terms: Term[]) => terms.map((term) => ({ ...term, n: term.n / by }));
  return { reactants: small(rest(a)), products: small(rest(b)), watching };
}

/* ------------------------------------------------------------------- words */
export const writeSpecies = ({ formula, charge }: Species): string => `${formula}${charge === 0 ? '' : `^${Math.abs(charge) > 1 ? Math.abs(charge) : ''}${charge > 0 ? '+' : '-'}`}`;
export const writeSide = (terms: readonly Term[]): string => terms.map(({ n, of }) => `${n === 1 ? '' : `${n} `}${writeSpecies(of)}${of.state === null ? '' : `(${of.state})`}`).join(' + ');
export const writeReaction = ({ reactants, products, reversible }: Pick<Reaction, 'reactants' | 'products'> & { reversible?: boolean }): string => `${writeSide(reactants)} ${reversible === true ? '\u21cc' : '\u2192'} ${writeSide(products)}`;
export const massOfSide = (terms: readonly Term[]): number => terms.reduce((sum, { n, of }) => sum + n * massOf(of.counts), 0);
export const atomsOfSide = (terms: readonly Term[]): Map<string, number> => { const all = new Map<string, number>(); for (const { n, of } of terms) for (const [symbol, many] of of.counts) all.set(symbol, (all.get(symbol) ?? 0) + n * many); return all; };
export const signed = (one: number): string => (Number.isInteger(one) ? `${one > 0 ? '+' : one < 0 ? '\u2212' : ''}${Math.abs(one)}` : `${one > 0 ? '+' : '\u2212'}${Math.abs(one).toFixed(2).replace(/0$/, '')} on average`);
