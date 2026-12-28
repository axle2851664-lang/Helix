import { findElement, type Element } from './elements.js';
import { hill, type Source } from './molecule.js';
import { ACTIVITY, METALS } from './species.js';

/**
 * What two elements can make.
 *
 * The brief's hard rule: a combination that follows from their valences is not
 * the same as a substance anybody has made. So the two are kept apart. The
 * formulas here come from charges and usual valences, which is arithmetic and
 * says nothing about whether the thing exists; each is then looked for in
 * PubChem, and what is found is marked as found.
 */
export type Standing =
  /** PubChem has a compound of exactly this formula. */
  | 'found'
  /** PubChem has no such compound. It may still exist; its records are not the world. */
  | 'not in PubChem'
  | 'looking'
  /** Asked, and it would not answer. */
  | 'could not ask'
  | 'not looked for';
export interface Candidate {
  readonly formula: string;
  readonly name: string;
  readonly why: string;
  readonly standing: Standing;
  readonly cid?: number;
  readonly title?: string;
  readonly url?: string;
}
export interface Combination {
  readonly elements: readonly [Element, Element];
  readonly kind: string;
  readonly why: string;
  readonly candidates: readonly Candidate[];
  readonly notes: readonly string[];
  readonly source: Source;
}
const RULES: Source = { origin: 'theory', name: 'worked out from their valences and oxidation states', note: 'Arithmetic on charges. It says what would balance, not what exists.' };

/** How many bonds each non-metal usually makes, commonest first. */
const VALENCES: Readonly<Record<string, readonly number[]>> = {
  H: [1], B: [3], C: [4, 2], N: [3, 5], O: [2], F: [1], Si: [4], P: [3, 5], S: [2, 4, 6], Cl: [1, 3, 5, 7], Se: [2, 4, 6], Br: [1, 3, 5], I: [1, 3, 5, 7], As: [3, 5], Te: [2, 4, 6], Xe: [2, 4, 6], Kr: [2], Ge: [4], Sb: [3, 5], At: [1], Rn: [2],
};
/** What a non-metal becomes as an ion, where it does. */
const AS_ION: Readonly<Record<string, number>> = { F: -1, Cl: -1, Br: -1, I: -1, O: -2, S: -2, Se: -2, Te: -2, N: -3, P: -3, H: -1, C: -4 };
const ENDING: Readonly<Record<string, string>> = { O: 'oxide', S: 'sulfide', Se: 'selenide', Te: 'telluride', N: 'nitride', P: 'phosphide', C: 'carbide', F: 'fluoride', Cl: 'chloride', Br: 'bromide', I: 'iodide', H: 'hydride' };
const COUNTS = ['', 'mono', 'di', 'tri', 'tetra', 'penta', 'hexa', 'hepta', 'octa', 'nona', 'deca'];
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
/**
 * The order a binary compound is written in.
 *
 * Not by electronegativity, which would give H3N for ammonia. This is the
 * sequence chemists actually use, where hydrogen sits after nitrogen and
 * before the chalcogens: NH3 and PH3, but H2O and HCl.
 */
const ORDER = ['Rn', 'Xe', 'Kr', 'B', 'Si', 'C', 'Sb', 'As', 'P', 'N', 'H', 'Te', 'Se', 'S', 'At', 'I', 'Br', 'Cl', 'O', 'F'];
const metal = (one: Element) => METALS[one.symbol] !== undefined || /metal(?!loid)/i.test(one.kind) && one.kind !== 'Nonmetal';
const split = (a: number, b: number): number => (b === 0 ? a : split(b, a % b));
const written = (symbol: string, many: number) => `${symbol}${many > 1 ? many : ''}`;

/** The formula that balances `a` of charge `pa` against `b` of charge `pb`. */
function balanced(a: string, pa: number, b: string, pb: number): { formula: string; counts: [number, number] } {
  const by = split(pa, -pb);
  const [na, nb] = [-pb / by, pa / by];
  return { formula: `${written(a, na)}${written(b, nb)}`, counts: [na, nb] };
}

export function combine(one: Element, two: Element): Combination {
  const of = (kind: string, why: string, candidates: Candidate[] = [], notes: string[] = []): Combination => ({ elements: [one, two], kind, why, candidates, notes, source: RULES });
  if (one.symbol === two.symbol) return of('the same element', `${one.name} with itself is just ${one.name.toLowerCase()}. Many elements do join to themselves, which is why oxygen is O\u2082 and sulfur is S\u2088.`);
  const noble = [one, two].find((each) => each.kind === 'Noble gas');
  const other = noble === one ? two : one;
  if (noble !== undefined) {
    const can = ['Xe', 'Kr', 'Rn'].includes(noble.symbol) && ['F', 'O', 'Cl'].includes(other.symbol);
    if (!can) return of('no compound', `${noble.name} has a full outer shell, so it has nothing to gain by giving, taking or sharing electrons. No ordinary compound of it with ${other.name.toLowerCase()} is known.`);
  }
  if (metal(one) && metal(two)) {
    const [keen, held] = ACTIVITY.indexOf(one.symbol) < ACTIVITY.indexOf(two.symbol) ? [one, two] : [two, one];
    return of('an alloy, not a compound', `Two metals usually mix in almost any proportion, with all their outer electrons shared between them. That is an alloy and not a compound with one formula.`, [], [`Some pairs do make definite compounds in the solid, and ${keen.name.toLowerCase()} gives up its electrons more readily than ${held.name.toLowerCase()}. Which pairs do is not something I can get from rules alone.`]);
  }

  const candidates: Candidate[] = [];
  const add = (formula: string, name: string, why: string) => { if (!candidates.some((each) => each.formula === formula)) candidates.push({ formula, name, why, standing: 'not looked for' }); };
  const [metallic, rest] = metal(one) ? [one, two] : metal(two) ? [two, one] : [null, null];
  if (metallic !== null && rest !== null) {
    const charge = AS_ION[rest.symbol];
    if (charge === undefined) return of('not determined', `I have no reliable rule for what ${one.name.toLowerCase()} and ${two.name.toLowerCase()} make.`);
    const charges = METALS[metallic.symbol] ?? [];
    if (charges.length === 0) return of('not determined', `${metallic.name} takes several charges and I have no settled list for it, so I will not guess at a formula.`);
    for (const each of charges) {
      const { formula, counts } = balanced(metallic.symbol, each, rest.symbol, charge);
      const many = charges.length > 1 ? `(${ROMAN[each]})` : '';
      add(formula, `${metallic.name.toLowerCase()}${many} ${ENDING[rest.symbol] ?? `${rest.name.toLowerCase()}ide`}`, `${metallic.name} gives up ${each} electron${each === 1 ? '' : 's'} and ${rest.name.toLowerCase()} takes ${Math.abs(charge)}, so ${counts[0]} of one balances ${counts[1]} of the other.`);
    }
    const peroxide = rest.symbol === 'O' && ['Li', 'Na', 'K', 'Rb', 'Cs', 'Ca', 'Sr', 'Ba', 'Mg', 'Zn'].includes(metallic.symbol);
    if (peroxide) {
      const first = charges[0] ?? 1;
      const { formula } = balanced(metallic.symbol, first, 'O2', -2);
      add(formula.replace('(O2)', 'O2').replace('O2', 'O2'), `${metallic.name.toLowerCase()} peroxide`, 'Oxygen can also come as O\u2082\u00b2\u207b, two oxygens sharing one bond, which is a peroxide.');
    }
    return of('an ionic compound', `${metallic.name} is a metal and ${rest.name.toLowerCase()} is not, so the metal hands over electrons and the two are held by opposite charge. How many of each follows from the charges balancing.`, candidates, [metallic.symbol === 'Na' || metallic.symbol === 'K' ? 'Burning these in air gives the peroxide or superoxide rather than the plain oxide, which the charges alone would not tell you.' : '']. filter((each) => each !== ''));
  }

  // Two non-metals: what their usual numbers of bonds allow.
  const [first, second] = ORDER.indexOf(one.symbol) <= ORDER.indexOf(two.symbol) ? [one, two] : [two, one];
  const [va, vb] = [VALENCES[first.symbol], VALENCES[second.symbol]];
  if (va === undefined || vb === undefined) return of('not determined', `I have no settled list of how many bonds ${(va === undefined ? first : second).name.toLowerCase()} makes, so I will not guess at a formula.`);
  for (const a of va) for (const b of vb) {
    const { formula, counts } = balanced(first.symbol, a, second.symbol, -b);
    if (counts[0] + counts[1] > 12) continue;
    const name = `${counts[0] === 1 ? '' : COUNTS[counts[0]]}${first.name.toLowerCase()} ${COUNTS[counts[1]]}${(ENDING[second.symbol] ?? `${second.name.toLowerCase()}ide`).replace(/^o/, counts[1] > 1 && COUNTS[counts[1]]?.endsWith('a') === true ? 'o' : 'o')}`.replace(/([ao])(?=o)/, '');
    add(formula, name, `${first.name} makes ${a} bond${a === 1 ? '' : 's'} and ${second.name.toLowerCase()} ${b}, so ${counts[0]} of one shares with ${counts[1]} of the other.`);
  }
  const water = first.symbol === 'H' || second.symbol === 'H';
  return of('a covalent compound', `Neither is a metal, so they share electrons rather than hand them over. ${water ? 'Hydrogen brings one electron to each bond.' : 'Both can often share more than one pair, which is why there is more than one formula below.'}`, candidates, ['Which of these actually forms depends on how much of each there is, and how hot it is.']);
}

/** The order to look them up in: the commonest arrangement first. */
export const toCheck = (it: Combination): readonly string[] => it.candidates.map((one) => one.formula);
export function withStanding(it: Combination, formula: string, standing: Standing, found?: { cid: number; title: string; url: string }): Combination {
  return { ...it, candidates: it.candidates.map((one) => (one.formula === formula ? { ...one, standing, ...(found ?? {}) } : one)) };
}
export const tidyFormula = (formula: string): string => hill(new Map(Object.entries(formula.match(/[A-Z][a-z]?\d*/g)?.reduce<Record<string, number>>((all, part) => { const [, symbol = '', many = ''] = /([A-Z][a-z]?)(\d*)/.exec(part) ?? []; return { ...all, [symbol]: (all[symbol] ?? 0) + Number(many || 1) }; }, {}) ?? {})));
export const elementsOf = (text: string): [Element, Element] | null => {
  const words = text.split(/\s*(?:,|\+| and | with | & )\s*/i).map((one) => one.trim()).filter((one) => one !== '');
  if (words.length !== 2) return null;
  const [a, b] = words.map((one) => findElement(one));
  return a === undefined || b === undefined ? null : [a, b];
};
