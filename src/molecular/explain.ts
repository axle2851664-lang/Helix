import { forceIn, commonOf } from './compare.js';
import { bySymbol, placeOf, shells, valence, whyItBehaves, notesOn, type Element } from './elements.js';
import { bondLength, dipole, kindOfBond, lonePairs, pointGroup, polarity, shapeAt, centreOf } from './geometry.js';
import { groupsIn } from './groups.js';
import type { Subject } from './Lab.js';
import { depthOf, type Level } from './levels.js';
import { countAtoms, formulaOf, massOf, neighbours, type Molecule, type Source } from './molecule.js';
import type { Answer } from './quantum/describe.js';
import { eigen } from './quantum/scf.js';
import { massOfSide, writeReaction, writeSide, type Reaction } from './reactions.js';
import { chainNamed } from './polymers.js';
import { GENERAL, MEASURED } from './wellKnown.js';

/**
 * Explaining a thing at four depths, from what is known of it and nothing else.
 *
 * Each level adds what the one before it left out. The simple one is not the
 * technical one cut short: it says the same truth in other words, and gives way
 * to the proper account at the next.
 */
export interface Section { readonly head: string; readonly lines: readonly string[]; readonly source: Source | null; /** Its lines are separate things and not sentences that follow on. */ readonly list?: boolean; /** The first level that has it, 1 to 4. */ readonly from: number }
interface Part extends Section { readonly to?: number }
const STRUCTURE: Source = { origin: 'theory', name: 'worked out from the structure' };
const TABLE: Source = { origin: 'database', name: 'PubChem periodic table', url: 'https://pubchem.ncbi.nlm.nih.gov/periodic-table/' };
const WORKED: Source = { origin: 'computed', name: 'worked out here from the coordinates' };

const list = (all: readonly string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
const low = (name: string) => (/^[A-Z]{2,}\b|^[A-Z]-/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1));
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const nameOf = (symbol: string) => bySymbol(symbol)?.name.toLowerCase() ?? symbol;
const minus = (n: number | string) => String(n).replace('-', '\u2212');
const COUNTING = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const words = (n: number) => COUNTING[n] ?? String(n);
const dot = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
const safety = (text: string) => dot(text.replace(/^Low\b/, 'Low risk'));
const an = (word: string) => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`;

/** What each part of a molecule does and why, for somebody who knows what an orbital is. */
const REASONS: Readonly<Record<string, string>> = {
  'carboxylic acid': 'when the hydrogen leaves, the negative charge is shared over both oxygens by resonance. That stabilises the ion, so it is a far stronger acid than an alcohol',
  ester: 'its carbonyl carbon is electron-poor and open to attack, but less than in an aldehyde, because the other oxygen feeds electrons in',
  amide: 'nitrogen\u2019s lone pair is delocalised into the C=O, so the C\u2013N bond has some double character, does not turn freely, and the nitrogen is hardly basic',
  aldehyde: 'its carbonyl carbon is electron-poor and little shielded, so nucleophiles add to it readily', ketone: 'its carbonyl carbon is electron-poor, and two carbon groups shield it and feed it a little',
  alcohol: 'oxygen holds the O\u2013H electrons, so the hydrogen can be shared with a neighbour\u2019s lone pair. The oxygen is a weak base and a nucleophile', phenol: 'when the hydrogen leaves, the charge is spread into the ring, so it is more acidic than an alcohol',
  ether: 'its lone pairs accept hydrogen bonds, but it has no O\u2013H to give one', amine: 'nitrogen holds its lone pair less tightly than oxygen does, so it takes a proton and attacks electron-poor carbon', nitro: 'it draws electrons through the bonds and by resonance both',
  nitrile: 'its sp carbon and nitrogen are strongly polarised, giving it a large dipole', thiol: 'the S\u2013H bond is longer and weaker than O\u2013H, so it is more acidic and more easily oxidised', sulfide: 'sulfur\u2019s large, soft lone pairs make it a good nucleophile',
  halide: 'the carbon is electron-poor, and the halogen can leave with the pair of electrons', alkene: 'its \u03c0 electrons lie outside the line between the atoms, so they are easily reached by whatever wants electrons', alkyne: 'it has two \u03c0 bonds at right angles, and sp carbon holds electrons close enough that a hydrogen on it is faintly acidic',
  'aromatic ring': 'its six \u03c0 electrons (4n + 2, with n = 1) go all the way round, so it exchanges atoms sooner than lose that by adding to them', phosphate: 'its charge is shared over several oxygens by resonance', sulfonyl: 'its sulfur is strongly electron-poor', carboxylate: 'its charge is shared equally by two oxygens, so both C\u2013O bonds are the same length',
};
const HOLD: Readonly<Record<string, readonly [string, string]>> = {
  'hydrogen bonds': ['Its molecules hold on to each other quite firmly, hydrogen of one to oxygen or nitrogen of the next.', 'The strongest pull between its molecules is the hydrogen bond: a hydrogen on oxygen, nitrogen or fluorine is drawn to a lone pair on another molecule.'],
  dipoles: ['Its molecules pull on each other a little, the slightly negative side of one towards the slightly positive side of the next.', 'Its molecules are drawn together by their dipoles, negative end to positive end, as well as by dispersion.'],
  dispersion: ['Its molecules hardly hold on to each other at all.', 'It is mainly dispersion that holds its molecules together: brief, shifting unevenness in their electrons. It is weak for small molecules and grows with size.'],
};
const water = (text: string) => (text === 'is water' ? '' : /in any amount/.test(text) ? `It mixes with water ${text}.` : /^reacts/.test(text) ? `It ${text.replace('it', 'water')}.` : /well/.test(text) ? `It dissolves in water ${text}.` : /hardly/.test(text) ? 'It hardly dissolves in water at all.' : `It dissolves in water ${text}.`);
const first = (text: string | null) => (text === null ? null : /^[-\u2212]?[\d.]+/.exec(text)?.[0].replace('\u2212', '-') ?? null);
const stateAt = (melts: string | null, boils: string | null): string | null => {
  const [m, b] = [first(melts), first(boils)].map((one) => (one === null ? null : Number(one)));
  return b != null && b < 25 ? 'a gas' : m != null && m > 25 ? 'a solid' : b != null || m != null ? 'a liquid' : null;
};

/** Each kind of bond in it once: how many, how long, and how uneven. */
export function bondsIn(molecule: Molecule): Array<{ a: string; b: string; order: number; count: number; length: number | null; difference: number | null; kind: string }> {
  const all = new Map<string, { a: string; b: string; order: number; count: number; sum: number }>();
  for (const bond of molecule.bonds) {
    const [a, b] = [molecule.atoms[bond.a]!.symbol, molecule.atoms[bond.b]!.symbol].sort((x, y) => (x === 'C' ? -1 : y === 'C' ? 1 : x === 'H' ? 1 : y === 'H' ? -1 : x.localeCompare(y))) as [string, string];
    const key = `${a}${bond.order}${b}`;
    const had = all.get(key) ?? { a, b, order: bond.order, count: 0, sum: 0 };
    all.set(key, { ...had, count: had.count + 1, sum: had.sum + (molecule.flat === true ? 0 : bondLength(molecule, bond)) });
  }
  return [...all.values()].sort((x, y) => y.count - x.count).map(({ sum, ...one }) => { const { kind, difference } = kindOfBond(one.a, one.b); return { ...one, length: molecule.flat === true ? null : sum / one.count, difference, kind }; });
}
const written = ({ a, b, order }: { a: string; b: string; order: number }) => `${a}${['\u2013', '=', '\u2261'][order - 1] ?? '\u2013'}${b}`;
/** Pauling's rule of thumb for how much of a bond is one atom having taken the other's electron. */
export const ionicShare = (difference: number): number => 1 - Math.exp(-(difference ** 2) / 4);
/** How fast it could turn about each of its three axes, in gigahertz, largest first. */
export function rotational(molecule: Molecule): number[] | null {
  if (molecule.flat === true || molecule.lattice !== undefined || molecule.atoms.length < 2) return null;
  const mass = molecule.atoms.map((atom) => bySymbol(atom.symbol)?.mass ?? 0);
  const total = mass.reduce((a, b) => a + b, 0);
  const middle = (['x', 'y', 'z'] as const).map((k) => molecule.atoms.reduce((sum, atom, i) => sum + atom[k] * mass[i]!, 0) / total);
  const tensor = new Float64Array(9);
  molecule.atoms.forEach((atom, i) => {
    const p = [atom.x - middle[0]!, atom.y - middle[1]!, atom.z - middle[2]!];
    const d = p.reduce((sum, v) => sum + v * v, 0);
    for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) tensor[r * 3 + c] = tensor[r * 3 + c]! + mass[i]! * ((r === c ? d : 0) - p[r]! * p[c]!);
  });
  return [...eigen(tensor, 3).values].filter((one) => one > 0.05).map((one) => 505.379 / one).sort((a, b) => b - a);
}
/** Slater's rules for what the outermost electron feels of the nucleus. */
export function effectiveCharge(element: Element): { screen: number; felt: number } {
  const all = shells(element);
  const n = all.length;
  const outer = all.at(-1) ?? 1;
  const screen = (outer - 1) * (n === 1 ? 0.3 : 0.35) + (all[n - 2] ?? 0) * (n === 1 ? 0 : 0.85) + all.slice(0, Math.max(0, n - 2)).reduce((a, b) => a + b, 0);
  return { screen, felt: element.z - screen };
}

const REFERENCES = {
  pauling: 'L. Pauling, The Nature of the Chemical Bond, 3rd ed., Cornell University Press, 1960 (electronegativity, ionic character).',
  vsepr: 'R. J. Gillespie and R. S. Nyholm, Q. Rev. Chem. Soc. 1957, 11, 339 (shapes from electron pairs).',
  mmff: 'T. A. Halgren, J. Comput. Chem. 1996, 17, 490 (MMFF94, the force field behind the shape and partial charges).',
  sto: 'W. J. Hehre, R. F. Stewart and J. A. Pople, J. Chem. Phys. 1969, 51, 2657 (STO-3G, the basis set).',
  slater: 'J. C. Slater, Phys. Rev. 1930, 36, 57 (screening).',
};
const linked = (sources: ReadonlyArray<Source | null | undefined>) => [...new Map(sources.flatMap((one) => (one?.url === undefined ? [] : [[one.url, `${one.name}: ${one.url}`] as const]))).values()];

function aboutElement(element: Element): Part[] {
  const notes = notesOn(element);
  const { period, group } = placeOf(element);
  const outer = valence(element);
  const { screen, felt } = effectiveCharge(element);
  const kind = element.kind.toLowerCase();
  const share = element.isotopes.reduce((sum, [, , part]) => sum + part, 0);
  const none = (value: number | null, unit: string) => (value === null ? 'not measured' : `${value} ${unit}`);
  return [
    { head: 'In short', from: 1, source: GENERAL, lines: [`${element.name} is an element, which means every atom of it has the same number of protons: ${element.z}.`, `At room temperature it is ${/gas|solid|liquid/i.exec(element.state)?.[0].replace(/^/, 'a ').toLowerCase() ?? 'of unknown state'}.`] },
    // Some of these are plain and some need a year of chemistry, and only the plain ones are simple.
    { head: 'How it behaves', from: /\d[spdf+]|shell|octet|valence|polari|covalent|electron|oxidation|bond|\bions?\b|pair/i.test(notes.behaviour) ? 2 : 1, source: GENERAL, lines: [dot(notes.behaviour)] },
    { head: 'Used for', from: 1, source: GENERAL, lines: [dot(notes.uses)] },
    { head: 'Why it behaves so', from: 1, to: 1, source: STRUCTURE, lines: [outer === null ? 'Its atoms can use different numbers of their electrons, so it joins with others in several ways.' : kind === 'noble gas' ? 'Its outer layer of electrons is full, so it has no reason to join with anything.' : outer <= 3 && /metal/.test(kind) && !/metalloid|nonmetal/.test(kind) ? `It has ${words(outer)} loosely held electron${outer === 1 ? '' : 's'} on the outside, and gives ${outer === 1 ? 'it' : 'them'} away easily.` : element.symbol === 'H' ? 'It has just one electron, and room for one more, so it is always looking for a partner.' : `It is ${words(8 - outer)} electron${8 - outer === 1 ? '' : 's'} short of a full outer layer, so it takes or shares electrons to fill it.`] },
    { head: 'Why it behaves so', from: 2, source: STRUCTURE, lines: [whyItBehaves(element)] },
    { head: 'Where it sits', from: 2, source: TABLE, lines: [`It is ${an(kind)} in period ${period}${group === null ? '' : ` and group ${group}`} of the periodic table. ${outer === null ? '' : 'Those above and below it have the same number of outer electrons, so they behave alike. '}`.trim(), `Compounds you may know: ${notes.compounds}.`] },
    { head: 'Atom and electrons', from: 3, source: TABLE, list: true, lines: [
      `Configuration ${element.config}. Oxidation states: ${element.oxidation.map((one) => (one > 0 ? `+${one}` : minus(one))).join(', ') || 'not known'}.`,
      `First ionisation energy ${none(element.ionization, 'eV')}. Electron affinity ${none(element.affinity, 'eV')}. Electronegativity ${none(element.en, 'on Pauling\u2019s scale')}.`,
      'Along a period the nucleus gains charge faster than the outer electrons are screened from it, so atoms shrink and hold electrons harder. Down a group each element begins a new shell further out, and both trends reverse.',
    ] },
    { head: 'The numbers behind it', from: 4, source: WORKED, list: true, lines: [
      `Effective nuclear charge on the outermost electron, by Slater\u2019s rules: Z* = Z \u2212 \u03c3 = ${element.z} \u2212 ${screen.toFixed(2)} = ${felt.toFixed(2)}.`,
      ...(element.isotopes.length === 0 || share < 0.98 ? [] : [`Atomic mass as the average over its isotopes, m = \u03a3 x\u1d62m\u1d62 = ${element.isotopes.map(([, mass, part]) => `${part.toFixed(4)} \u00d7 ${mass.toFixed(3)}`).slice(0, 4).join(' + ')}${element.isotopes.length > 4 ? ' + \u2026' : ''} = ${(element.isotopes.reduce((sum, [, mass, part]) => sum + mass * part, 0) / share).toFixed(3)} u.`]),
      `Melts at ${none(element.melt, 'K')}, boils at ${none(element.boil, 'K')}, density ${none(element.density, 'g/cm\u00b3')}.`,
    ] },
    { head: 'What is assumed', from: 4, source: null, list: true, lines: ['Slater\u2019s screening is a rule fitted to many atoms, good to perhaps a tenth. It treats every electron in a shell alike.', 'Pauling\u2019s electronegativity is a scale made from bond energies, and not a property of an atom by itself.'] },
    { head: 'References', from: 4, source: null, list: true, lines: [REFERENCES.slater, REFERENCES.pauling, ...linked([TABLE])] },
    { head: 'Safety', from: 1, source: GENERAL, lines: [safety(notes.hazards)] },
  ];
}

function aboutCrystal(subject: Subject, molecule: Molecule): Part[] {
  const force = forceIn(molecule);
  const kinds = [...new Set(molecule.atoms.map((atom) => atom.symbol))];
  const charges = kinds.map((symbol) => [symbol, molecule.atoms.find((atom) => atom.symbol === symbol)?.charge ?? 0] as const);
  const [plus, neg] = [charges.find(([, q]) => q > 0), charges.find(([, q]) => q < 0)];
  const near = neighbours(molecule);
  const round = kinds.map((symbol) => [symbol, Math.max(...molecule.atoms.map((atom, i) => (atom.symbol === symbol ? near[i]?.length ?? 0 : 0)))] as const);
  const gap = molecule.bonds.length === 0 ? null : Math.min(...molecule.bonds.map((bond) => bondLength(molecule, bond)));
  const simple = force === 'ionic' && plus !== undefined && neg !== undefined ? [`${subject.title} is not made of separate molecules. Each ${nameOf(plus[0])} atom has given ${plus[1] === 1 ? 'an electron' : `${words(plus[1])} electrons`} to ${nameOf(neg[0])}, so one is left positive and the other negative.`, 'Opposites attract, so they stack in a tidy grid that goes on and on. That is why its crystals have flat faces, and why it takes a lot of heat to melt.']
    : force === 'network' ? [`In ${low(subject.title)} every atom is firmly joined to its neighbours, all the way through, so a whole piece of it is one giant molecule. That is why it is so hard.`]
      : [`In ${low(subject.title)} the atoms are packed in a grid and share their outer electrons between all of them. The electrons can wander, which is why it conducts electricity.`];
  return [
    { head: 'In short', from: 1, source: STRUCTURE, lines: simple },
    { head: 'How it is held together', from: 2, source: STRUCTURE, lines: [force === 'ionic' && plus !== undefined && neg !== undefined ? `It is an ionic lattice of ${plus[0]}${plus[1] > 1 ? plus[1] : ''}+ and ${neg[0]}${neg[1] < -1 ? -neg[1] : ''}\u2212 ions. Nothing in it is a molecule: the formula ${formulaOf(molecule)} only gives the ratio.` : force === 'network' ? 'It is a covalent network: each bond is a shared pair, and to melt it they have to be broken.' : 'It is held by metallic bonding: positive cores in a sea of delocalised electrons.', `The structure shown is ${molecule.lattice}.`, ...(force === 'ionic' ? ['As a solid its ions are fixed, so it does not conduct. Melted or dissolved, they are free to move, and it does.'] : [])] },
    { head: 'Inside the lattice', from: 3, source: molecule.shape, list: true, lines: [`Neighbours of each: ${round.map(([symbol, n]) => `${symbol} has ${n}`).join(', ')}. That is its coordination number.`, ...(gap === null ? [] : [`Nearest neighbours are ${gap.toFixed(2)} \u00c5 apart.`]), ...(plus !== undefined && neg !== undefined ? [`${kindOfBond(plus[0], neg[0]).why}`, 'Smaller ions with more charge sit closer and pull harder, so the lattice energy and the melting point rise with the product of the charges over the distance.'] : [])] },
    { head: 'The numbers behind it', from: 4, source: WORKED, list: true, lines: plus !== undefined && neg !== undefined && gap !== null ? [`One pair of neighbours, by Coulomb\u2019s law: E = q\u2081q\u2082 / (4\u03c0\u03b5\u2080r) = 1389.4 \u00d7 (${plus[1]})(${minus(neg[1])}) / ${gap.toFixed(3)} = ${minus(Math.round((1389.4 * plus[1] * neg[1]) / gap))} kJ/mol.`, 'For the whole crystal that is multiplied by the Madelung constant of the lattice, which adds up all the ions near and far, and lowered by the repulsion of closed shells (the Born\u2013Land\u00e9 equation).'] : [`Molar mass ${massOf(countAtoms(kinds)).toFixed(3)} g/mol for one of each atom in it.`] },
    { head: 'What is assumed', from: 4, source: null, list: true, lines: ['The lattice is drawn perfect and still. A real one has gaps, steps and vibration.', ...(plus === undefined ? [] : ['Whole charges are the ionic model. Measured electron maps show a little sharing in every salt.'])] },
  ];
}

function aboutMolecule(subject: Subject, molecule: Molecule, electrons: Answer | null): Part[] {
  const counts = countAtoms(molecule.atoms.map((atom) => atom.symbol));
  const total = molecule.atoms.length;
  const common = commonOf(subject);
  const near = neighbours(molecule);
  const bonds = bondsIn(molecule);
  const [polar, groups, group, force] = [polarity(molecule), groupsIn(molecule), pointGroup(molecule), forceIn(molecule)];
  const names = [...new Map(groups.map((one) => [one.name, one])).values()];
  const centre = total <= 12 ? centreOf(molecule) : null;
  const shape = centre === null ? null : shapeAt(molecule, centre);
  const made = list([...counts].sort((a, b) => b[1] - a[1]).map(([symbol, n]) => `${words(n)} ${nameOf(symbol)}`));
  const state = common === null ? null : stateAt(common.melts, common.boils);
  const formula = subject.compound?.formula ?? formulaOf(molecule);
  const charge = molecule.atoms.reduce((sum, atom) => sum + atom.charge, 0);
  const uneven = bonds.filter((one) => (one.difference ?? 0) >= 0.4).sort((a, b) => (b.difference ?? 0) - (a.difference ?? 0));
  const greedy = (one: { a: string; b: string }) => ((bySymbol(one.a)?.en ?? 0) > (bySymbol(one.b)?.en ?? 0) ? one.a : one.b);
  const hybrids = new Map<string, number>();
  const pairs = new Map<string, number>();
  molecule.atoms.forEach((atom, i) => {
    if (atom.symbol === 'H') return;
    const at = shapeAt(molecule, i);
    if (at !== null && at.hybrid.startsWith('sp')) hybrids.set(`${at.hybrid} ${atom.symbol}`, (hybrids.get(`${at.hybrid} ${atom.symbol}`) ?? 0) + 1);
    const lone = lonePairs(molecule, i);
    if (lone !== null && lone > 0) pairs.set(atom.symbol, (pairs.get(atom.symbol) ?? 0) + lone);
  });
  const n = (symbol: string) => counts.get(symbol) ?? 0;
  const halogens = n('F') + n('Cl') + n('Br') + n('I');
  const rings = (2 * n('C') + 2 + n('N') + n('P') - n('H') - halogens) / 2;
  const organic = n('C') > 0 && [...counts.keys()].every((symbol) => ['C', 'H', 'N', 'O', 'S', 'F', 'Cl', 'Br', 'I'].includes(symbol)) && charge === 0 && near.length > 1;
  const turning = total <= 90 ? rotational(molecule) : null;
  const moment = dipole(molecule);
  const { compound } = subject;
  const SHAPED: Readonly<Record<string, string>> = { bent: 'It is bent, like a wide V.', linear: 'Its atoms lie in a straight line.', tetrahedral: 'It spreads out evenly in four directions, like a tripod with a mast.', 'trigonal planar': 'It is flat, with three arms like a propeller.', 'trigonal pyramidal': 'It is shaped like a low pyramid.' };
  return [
    { head: 'In short', from: 1, to: 1, source: STRUCTURE, lines: [
      `${subject.title} is a molecule, which means a group of atoms joined together: ${made}.${state === null ? '' : ` At room temperature it is ${state}.`}`,
      ...(shape !== null && total <= 6 && SHAPED[shape.shape] !== undefined ? [SHAPED[shape.shape] as string] : []),
    ] },
    { head: 'What it is', from: 2, source: STRUCTURE, lines: [`${subject.title} is a ${charge === 0 ? 'molecule' : 'charged molecule, an ion,'} of ${total} atoms, ${formula}, with a molar mass of ${(compound?.mass ?? massOf(counts)).toFixed(2)} g/mol. It has ${made}.${state === null ? '' : ` It is ${state} at room temperature.`}`] },
    { head: 'Why it behaves as it does', from: 1, to: 1, source: STRUCTURE, lines: [
      ...(polar === null ? [] : [polar.polar ? `Its atoms share electrons, and ${uneven[0] === undefined ? 'some of them pull' : `${nameOf(greedy(uneven[0]))} pulls`} harder than the rest, so one side of it is slightly negative and the other slightly positive.` : 'The pulls on its electrons balance out all round, so it has no negative or positive side.']),
      ...(force === null || HOLD[force] === undefined ? [] : [`${force === 'hydrogen bonds' ? `Its molecules hold on to each other quite firmly: the hydrogen of one is drawn to the ${n('O') > 0 ? 'oxygen' : n('N') > 0 ? 'nitrogen' : 'fluorine'} of the next.` : force === 'dispersion' && state !== null && state !== 'a gas' ? 'Its molecules hold on to each other only weakly.' : HOLD[force][0]}${state === 'a gas' && force === 'dispersion' ? ' That is why it is a gas.' : state === 'a liquid' && force === 'hydrogen bonds' && total <= 9 ? ' That is why it is a liquid, when most molecules so small are gases.' : ''}`]),
      ...(common === null ? [] : [water(common.water)]),
    ].filter((one) => one !== '') },
    { head: 'Bonds and shape', from: 2, source: STRUCTURE, lines: [
      `Its atoms are held by covalent bonds, which are pairs of electrons shared by two atoms.${uneven[0] === undefined ? ' They are shared evenly.' : ` ${list(uneven.slice(0, 3).map(written))} ${uneven.length === 1 ? 'is a polar covalent bond' : 'are polar covalent bonds'}: ${uneven.length === 1 ? `${nameOf(greedy(uneven[0]))} is` : 'one atom is'} more electronegative, so the shared pair sits nearer to it.`}`,
      ...(shape === null || centre === null ? [] : [`Round the ${nameOf(molecule.atoms[centre]!.symbol)} it is ${shape.shape}. Pairs of electrons keep as far from each other as they can${shape.pairs === 0 ? '' : `, and ${words(shape.pairs)} of them ${shape.pairs === 1 ? 'is a lone pair' : 'are lone pairs'}, which take up room without being seen`} (VSEPR).`]),
    ] },
    { head: 'Polarity', from: 2, source: STRUCTURE, lines: polar === null ? [] : [polar.polar ? 'It is polar. Its bonds pull unevenly on their electrons, and its shape does not let those pulls cancel, so one side is slightly negative and the other slightly positive.' : uneven.length > 0 ? 'It is not polar. Some of its bonds are, but its shape is so even that their pulls cancel.' : 'It is not polar, because none of its bonds pulls unevenly enough to matter.'] },
    { head: 'Between its molecules', from: 2, source: common === null ? STRUCTURE : MEASURED, lines: [...(force === null || HOLD[force] === undefined ? [] : [HOLD[force][1]]), ...(common === null ? [] : [`It ${[common.melts === null ? '' : `melts at ${minus(common.melts)} \u00b0C`, common.boils === null ? '' : /straight/.test(common.boils) ? `${common.melts === null ? 'turns' : 'can turn'} straight from solid to gas at ${minus(first(common.boils) ?? '')} \u00b0C` : /^[-\d]/.test(common.boils) ? `boils at ${minus(common.boils)} \u00b0C` : common.boils].filter((one) => one !== '').join(' and ')}. ${water(common.water)}`.trim()])] },
    { head: 'The parts that do its chemistry', from: 2, source: STRUCTURE, list: true, lines: names.map((one) => `${cap(one.name)}${groups.filter((other) => other.name === one.name).length > 1 ? ` (${groups.filter((other) => other.name === one.name).length} of them)` : ''}: ${one.what}`) },
    { head: 'Bond by bond', from: 3, source: molecule.shape, list: true, lines: bonds.slice(0, 10).map((one) => `${written(one)}, ${one.count} of them${one.length === null ? '' : `, ${one.length.toFixed(2)} \u00c5`}${one.difference === null ? '' : `: \u0394\u03c7 = ${one.difference.toFixed(2)}, ${one.kind}`}.`) },
    { head: 'Orbitals and geometry', from: 3, source: STRUCTURE, list: true, lines: [
      ...(hybrids.size === 0 ? [] : [`Hybridisation: ${[...hybrids].map(([what, count]) => `${count} ${what}`).join(', ')}. Four regions of electrons mix as sp3, three as sp2, two as sp.`]),
      ...(pairs.size === 0 ? [] : [`Lone pairs: ${[...pairs].map(([symbol, count]) => `${count} on ${symbol}`).join(', ')}. They are where it accepts hydrogen bonds or protons, unless they are drawn into a \u03c0 system.`]),
      ...(shape === null || shape.angles.length === 0 ? [] : [`Angles round ${molecule.atoms[centre ?? 0]?.symbol}: ${[...new Set(shape.angles.map((one) => `${one.toFixed(1)}\u00b0`))].join(', ')}; ideally ${shape.ideal}${/\d$/.test(shape.ideal) ? '\u00b0' : ''}.${shape.pairs > 0 && shape.shape !== 'linear' ? ' A lone pair is held by one nucleus and not two, so it spreads and pushes the bonds together.' : ''}`]),
      ...(group === null ? [] : [`Point group ${group}.${polar === null ? '' : ` ${polar.why}`}`]),
    ] },
    { head: 'Why it reacts where it does', from: 3, source: GENERAL, list: true, lines: names.flatMap((one) => (REASONS[one.name] === undefined ? [] : [`${cap(one.name)}: ${REASONS[one.name]}.`])) },
    { head: 'Its frontier orbitals', from: 3, source: { origin: 'computed', name: 'quantum calculation, done here' }, lines: electrons === null ? [] : [`Its highest filled orbital is ${electrons.levels[electrons.filled - 1]?.where}, and that is where it gives electrons from.${electrons.levels[electrons.filled] === undefined ? '' : ` Its lowest empty one is ${electrons.levels[electrons.filled]?.where}, and that is where it takes them.`}`] },
    { head: 'The numbers behind it', from: 4, source: WORKED, list: true, lines: [
      `Molar mass: M = \u03a3 n\u1d62A\u1d62 = ${[...counts].map(([symbol, count]) => `${count} \u00d7 ${bySymbol(symbol)?.mass.toFixed(3)}`).join(' + ')} = ${massOf(counts).toFixed(3)} g/mol.`,
      ...(uneven[0]?.difference == null ? [] : [`Ionic character of ${written(uneven[0])}, by Pauling: 1 \u2212 exp(\u2212\u0394\u03c7\u00b2/4) = 1 \u2212 exp(\u2212${uneven[0].difference.toFixed(2)}\u00b2/4) = ${(ionicShare(uneven[0].difference) * 100).toFixed(0)}%.`]),
      ...(organic && Number.isInteger(rings) && rings >= 0 ? [`Rings and \u03c0 bonds together: (2C + 2 + N \u2212 H \u2212 X)/2 = (${2 * n('C')} + 2 + ${n('N')} \u2212 ${n('H')} \u2212 ${halogens})/2 = ${rings}.`] : []),
      ...(moment === null ? [] : [`Dipole moment from partial charges: \u03bc = |\u03a3 q\u1d62r\u1d62| = ${moment.debye.toFixed(2)} D, with q in units of e, r in \u00c5, and 1 e\u00b7\u00c5 = 4.803 D.`]),
      ...(turning === null || turning.length === 0 ? [] : [`Rotational constants, B = h/(8\u03c0\u00b2I): ${[...new Set(turning.map((one) => (one >= 10 ? one.toFixed(1) : one.toFixed(3))))].join(', ')} GHz, where I is the moment of inertia about each principal axis.`]),
      ...(electrons === null ? [] : [`Hartree\u2013Fock/STO-3G: E = ${minus(electrons.energy.toFixed(4))} hartree, highest filled orbital ${minus((electrons.levels[electrons.filled - 1]?.energy ?? 0).toFixed(1))} eV${electrons.levels[electrons.filled] === undefined ? '' : `, lowest empty ${minus((electrons.levels[electrons.filled]?.energy ?? 0).toFixed(1))} eV`}, dipole ${electrons.dipole.toFixed(2)} D. By Koopmans\u2019 theorem the first with its sign changed approximates the ionisation energy.`]),
    ] },
    { head: 'Names and computed properties', from: 4, source: compound === null ? null : { origin: 'database', name: `PubChem ${compound.cid}`, url: compound.url }, list: true, lines: compound === null ? [] : [...(compound.iupac === null ? [] : [`IUPAC name: ${compound.iupac}.`]), ...(compound.smiles === null ? [] : [`SMILES: ${compound.smiles}`]), ...(compound.xlogp === null ? [] : [`XLogP ${minus(compound.xlogp)}: log\u2081\u2080 of its concentration in octanol over water, predicted by a program. Polar surface ${compound.tpsa ?? '?'} \u00c5\u00b2.`])] },
    { head: 'What is assumed', from: 4, source: null, list: true, lines: [
      `The shape: ${molecule.shape.note ?? molecule.shape.name}`,
      ...(/MMFF94/.test(molecule.shape.note ?? '') ? ['Lengths from a force field are usually good to a few hundredths of an \u00e5ngstr\u00f6m, and now and then worse. What is worked out from them, such as the rotational constants, is off by twice the share.'] : []),
      ...(moment === null ? [] : ['The dipole uses one point charge for each atom, fitted by a force field. It is only an estimate: done this way water comes to about 2.5 D, where 1.85 D is measured.']),
      'Hybridisation and VSEPR are models that predict shapes well. They are not things that can be measured, and they serve badly for transition metals.',
      ...(electrons === null ? ['No quantum calculation has been run for it. Ask for its electrons, and this will include one.'] : ['Hartree\u2013Fock gives each electron the average field of the others and so leaves out their correlation. With so small a basis, energies are rough and empty levels come out much too high.']),
    ] },
    { head: 'References', from: 4, source: null, list: true, lines: [REFERENCES.pauling, REFERENCES.vsepr, ...(/MMFF94/.test(`${molecule.shape.note ?? ''}${molecule.shape.name}`) ? [REFERENCES.mmff] : []), ...(electrons === null ? [] : [REFERENCES.sto]), ...linked([molecule.shape, compound === null ? null : { origin: 'database', name: 'PubChem record', url: compound.url }, ...(subject.facts ?? []).map((one) => one.source)]).slice(0, 6)] },
  ];
}

/** Everything that is said of it at this level, in order, with nothing empty. */
export function explain(subject: Subject, level: Level, electrons: Answer | null = null): Section[] {
  // Of something made to do harm, what it is and how to be safe from it, and no more.
  const depth = subject.concern === null ? depthOf(level) : Math.min(2, depthOf(level));
  const { molecule, element } = subject;
  const own = element !== null ? aboutElement(element) : molecule === null || molecule.protein === true || molecule.flat === true && molecule.atoms.length === 0 ? [] : molecule.lattice !== undefined ? aboutCrystal(subject, molecule) : aboutMolecule(subject, molecule, electrons);
  const facts = subject.facts ?? [];
  const said = (what: string) => facts.filter((one) => one.what === what);
  const common = commonOf(subject);
  // Of a chain only a piece is drawn, and what is true of the piece is not said of the whole.
  const piece = chainNamed(subject.title) !== null && molecule !== null;
  // What was written for Victor is in plain words. What a database says seldom is.
  const described = said('Description')[0];
  const plain = described !== undefined && /written for Victor/.test(described.source.name);
  const uses = subject.uses ?? [];
  const alone = own.length === 0 || (common === null && uses.length === 0 && element === null);
  const hazards = said('Hazard');
  const parts: Part[] = [
    ...(piece ? [] : own.filter((one) => OPENING.includes(one.head))),
    ...(described === undefined ? [] : [{ head: plain || own.length === 0 ? 'What it is' : 'As a database puts it', from: plain || alone ? 1 : 2, source: described.source, lines: [described.value] }]),
    ...said('From the web').slice(0, 3).map((one) => ({ head: 'From the web', from: 1, source: one.source, lines: [one.value] })),
    ...(piece ? [{ head: 'What is shown', from: 1, source: molecule.shape, lines: [`${subject.trouble ?? ''}`, `The piece has ${molecule.atoms.length} atoms.`] }] : []),
    ...said('In water').map((one) => ({ head: 'In water', from: 1, source: one.source, lines: [cap(dot(one.value))] })),
    ...(uses.length > 0 ? uses.slice(0, 2).map((one) => ({ head: 'Used for', from: 1, source: one.source, lines: [dot(one.value)] })) : common === null ? [] : [{ head: 'Used for', from: 1, source: GENERAL, lines: [dot(common.uses)] }]),
    ...(common === null ? [] : [{ head: 'In living things', from: 1, source: GENERAL, lines: [dot(common.living)] }]),
    ...own.filter((one) => !OPENING.includes(one.head)),
    ...facts.filter((one) => /^NIST/.test(one.source.name)).slice(0, 1).map((one) => ({ head: 'Measured by others', from: 4, source: one.source, list: true, lines: facts.filter((each) => /^NIST/.test(each.source.name)).map((each) => `${each.what}: ${each.value}.`) })),
    ...said('Being studied for').slice(0, 1).map((one) => ({ head: 'Being studied for', from: 4, source: { origin: 'database' as const, name: 'Europe PMC', url: one.source.url ?? 'https://europepmc.org' }, list: true, lines: said('Being studied for').map((each) => dot(each.value)) })),
    ...said('In the environment').map((one) => ({ head: 'In the environment', from: 3, source: one.source, lines: [one.value.length > 700 ? `${one.value.slice(0, one.value.lastIndexOf('. ', 700) + 1)}` : one.value] })),
    ...(own.length > 0 && !piece && molecule !== null && molecule.lattice === undefined && element === null && molecule.protein !== true && subject.concern === null ? [{ head: 'Worth knowing', from: 4, source: WORKED, lines: [grams(subject, molecule)] }] : []),
    ...(subject.concern === null ? [] : [{ head: 'Kept general', from: 1, source: null, lines: [`This is ${subject.concern}. I will say what it is and how people are kept safe from it, and not go into its chemistry or how it is made.`] }]),
    ...(hazards.length > 0 ? [{ head: 'Safety', from: 1, source: hazards[0]?.source ?? null, list: true, lines: hazards.slice(0, depth === 1 ? 2 : 6).map((one) => dot(one.value)) }] : common === null || common.care === 'Low' ? [] : [{ head: 'Safety', from: 1, source: GENERAL, lines: [safety(common.care)] }]),
  ];
  return parts.filter((one) => one.from <= depth && depth <= (one.to ?? 4) && one.lines.length > 0).map(({ to: _to, ...one }) => one).sort((a, b) => Number(LAST.includes(a.head)) - Number(LAST.includes(b.head)));
}
/** Avogadro's number is only a number until it is held against something. */
function grams(subject: Subject, molecule: Molecule): string {
  const mass = subject.compound?.mass ?? massOf(countAtoms(molecule.atoms.map((atom) => atom.symbol)));
  const many = 6.02214076e23 / mass;
  const power = Math.floor(Math.log10(many));
  return `One gram of it holds about ${(many / 10 ** power).toFixed(1)} \u00d7 10${String(power).replace(/\d/g, (one) => '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079'[Number(one)] as string)} molecules. Shared out, everybody alive could have ${(many / 8.2e9 / 1e9).toFixed(0)} billion of them.`;
}
const OPENING = ['In short', 'What it is'];
const LAST = ['What is assumed', 'References'];

/**
 * For a screen, where only the top is seen until it is scrolled: what a level
 * adds comes straight after the opening. Otherwise the three deeper ones all
 * begin alike, and choosing another looks as though it did nothing.
 */
export function newestFirst(sections: readonly Section[], level: Level): Section[] {
  const depth = depthOf(level);
  const [first, ...rest] = sections;
  if (first === undefined || depth < 3) return [...sections];
  const place = (one: Section) => (LAST.includes(one.head) ? 9 : one.from >= 3 ? 4 - one.from : 5);
  return [first, ...rest.map((one, i) => [one, i] as const).sort(([a, i], [b, j]) => place(a) - place(b) || i - j).map(([one]) => one)];
}

/** A reaction, the same way. */
export function explainReaction(it: Reaction, level: Level): Section[] {
  const depth = depthOf(level);
  if (it.verdict === 'refused') return [{ head: 'Not gone into', lines: [it.why], source: null, from: 1 }];
  const done = it.products.length > 0 && (it.verdict === 'established' || it.verdict === 'given');
  const names = (side: Reaction['reactants']) => list(side.map(({ of }) => of.name));
  const change = it.electrons.map(({ symbol, from, to }) => `${cap(nameOf(symbol))} goes from ${from.map((one) => (one > 0 ? `+${one}` : minus(one))).join(' and ')} to ${to.map((one) => (one > 0 ? `+${one}` : minus(one))).join(' and ')}: ${Math.max(...to) > Math.max(...from) ? (Math.min(...to) < Math.min(...from) ? 'some is oxidised and some reduced' : `${to.some((one) => from.includes(one)) ? 'some of it' : 'it'} loses electrons, and is oxidised`) : `${to.some((one) => from.includes(one)) ? 'some of it' : 'it'} gains electrons, and is reduced`}.`);
  const [before, after] = [massOfSide(it.reactants), massOfSide(it.products)];
  const parts: Part[] = [
    { head: 'In short', from: 1, to: 1, source: it.sources[0] ?? null, lines: [done ? `${cap(names(it.reactants))} turn${it.reactants.length === 1 ? 's' : ''} into ${names(it.products)}. The atoms are the same ones as before. They have only changed partners.` : it.verdict === 'none' ? 'Nothing much happens between these.' : 'I cannot say for certain what these do.', ...(it.heat === null ? [] : [it.heat < 0 ? 'It gives out heat.' : 'It takes in heat as it goes.'])] },
    { head: 'Safety', from: 1, to: 1, source: GENERAL, lines: /violent|toxic|poison|alight|explo|choking|corrosive/i.test(it.conditions) ? [it.conditions] : [] },
    { head: 'Equation', from: 2, source: it.sources[0] ?? null, lines: done ? [writeReaction(it).replace(/\^(\d*[+-])/g, '$1')] : [] },
    { head: 'What happens', from: 2, source: it.sources[0] ?? null, lines: [it.why, ...it.notes] },
    { head: 'Energy', from: 2, source: it.sources[1] ?? null, lines: it.heat === null ? [] : [`It ${it.heat < 0 ? 'gives out' : 'takes in'} ${Math.abs(it.heat)} kJ for the amounts as balanced, so it is ${it.heat < 0 ? 'exothermic' : 'endothermic'}.`] },
    { head: 'What affects it', from: 2, source: GENERAL, lines: it.conditions === '' ? [] : [it.conditions] },
    { head: 'Where the electrons go', from: 3, source: STRUCTURE, list: true, lines: !done ? [] : change.length > 0 ? change : it.electronsWhole ? ['No oxidation number changes, so it is not a redox reaction.'] : [] },
    { head: 'What really changes in water', from: 3, source: STRUCTURE, lines: it.net === null ? [] : [`${writeSide(it.net.reactants).replaceAll('^', '')} \u2192 ${writeSide(it.net.products).replaceAll('^', '')}. The rest (${it.net.watching.map((one) => one.replace('^', '')).join(', ')}) are spectator ions.`] },
    { head: 'The numbers behind it', from: 4, source: WORKED, list: true, lines: !done ? [] : [...(it.heat === null ? [] : [`\u0394H\u00b0 = \u03a3 n\u0394H\u00b0f(products) \u2212 \u03a3 n\u0394H\u00b0f(reactants) = ${minus(it.heat)} kJ at 25 \u00b0C.`]), `Mass is conserved: ${before.toFixed(2)} g before and ${after.toFixed(2)} g after, for the amounts as balanced, in moles.`] },
    { head: 'What is assumed', from: 4, source: null, list: true, lines: ['The products come from general rules for this kind of reaction, and not from a calculation of this one.', ...(it.heat === null ? ['No figure is given for the energy, because there is no measured value for one of these.'] : ['The energy is for everything in its standard state. It says nothing of how fast it goes, which depends on the activation energy.'])] },
    { head: 'References', from: 4, source: null, list: true, lines: [...it.sources.map((one) => (one.url === undefined ? cap(one.name) : `${one.name}: ${one.url}`))] },
  ];
  return parts.filter((one) => one.from <= depth && depth <= (one.to ?? 4) && one.lines.length > 0).map(({ to: _to, ...one }) => one);
}

/** A bond is not to be broken by the end of a line. */
export const unbroken = (text: string): string => text.replace(/([A-Z][a-z]?)([\u2013=\u2261])(?=[A-Z])/g, '$1\u2060$2\u2060');

/** To be read in the chat, or heard, where there are no headings and no patience for lists. */
export function sayExplained(title: string, sections: readonly Section[], aloud: boolean): string {
  if (sections.length === 0) return `I have nothing to explain ${low(title)} with beyond what is on the screen.`;
  if (!aloud) return sections.map((one) => (one.list === true ? `**${one.head}**\n${one.lines.map((line) => `- ${line}`).join('\n')}` : `**${one.head}.** ${one.lines.join(' ')}`)).join('\n\n');
  // Under a heading "Coffee, tea, some medicines" is plain. Heard by itself it is not.
  const lines = sections.filter((one) => !LAST.includes(one.head) && !/numbers|computed properties|Equation|Bond by bond/.test(one.head)).flatMap((one) => (/^(?:Used for|In living things|Safety)$/.test(one.head) ? [`${one.head}: ${low(one.lines[0] ?? '')}`] : one.lines.slice(0, 2)));
  const kept: string[] = [];
  for (const line of lines) { if (kept.join(' ').length + line.length > 620) break; kept.push(line); }
  return `${kept.join(' ')}${kept.length < lines.length ? ' The rest is on the screen.' : ''}`.replace(/\u0394\u03c7 = /g, '').replace(/\u00c5/g, 'angstroms').replace(/\u00b0C/g, 'degrees').replace(/\u2212(?=\d)/g, 'minus ').replace(/g\/mol/g, 'grams per mole').replace(/[\u2080-\u2089]/g, (one) => ` ${one.charCodeAt(0) - 0x2080} `).replace(/ {2,}/g, ' ');
}

