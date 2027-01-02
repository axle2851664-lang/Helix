import { bySymbol, whyDifferent, valence, shells } from './elements.js';
import { centreOf, kindOfBond, pointGroup, polarity, shapeAt } from './geometry.js';
import { groupsIn } from './groups.js';
import { countAtoms, formulaOf, massOf, readFormula, type Molecule, type Source } from './molecule.js';
import type { Subject } from './Lab.js';
import { SAMPLES } from './samples.js';
import { depthOf, LEVELS, type Level } from './levels.js';
import { laidOver, sharedPart, type Shared } from './shared.js';
import { GENERAL, MEASURED, wellKnown, type WellKnown } from './wellKnown.js';

/** Two or more things side by side: what is so of each, where they differ, and why it matters. */
export interface Cell { readonly text: string; readonly source: Source }
export interface Row { readonly what: string; readonly cells: ReadonlyArray<Cell | null>; readonly differs: boolean }
export interface Comparison {
  readonly subjects: readonly Subject[];
  /** The shapes, turned so that what they share lies the same way. */
  readonly molecules: ReadonlyArray<Molecule | null>;
  /** What each has that the first has not, or for the first, that the second has not. */
  readonly only: ReadonlyArray<ReadonlySet<number>>;
  /** Of two. */
  readonly shared: Shared | null;
  readonly rows: readonly Row[];
  readonly reasons: readonly string[];
  /** Said when some of it is left out on purpose. */
  readonly held: string | null;
}
const RULES: Source = { origin: 'theory', name: 'worked out from the structure' };
const TABLE: Source = { origin: 'database', name: 'PubChem periodic table' };

type Force = 'ionic' | 'metallic' | 'network' | 'hydrogen bonds' | 'dipoles' | 'dispersion';
const ORDER: readonly Force[] = ['dispersion', 'dipoles', 'hydrogen bonds', 'metallic', 'ionic', 'network'];
const FORCES: Readonly<Record<Force, string>> = {
  ionic: 'the pull between opposite ions', metallic: 'metallic bonding', network: 'covalent bonds all the way through', 'hydrogen bonds': 'hydrogen bonds', dipoles: 'the pull between polar molecules', dispersion: 'only the weak pull that all molecules have (dispersion)',
};
/** The strongest thing that holds one to the next. */
export function forceIn(molecule: Molecule): Force | null {
  if (molecule.protein === true) return null;
  const near = molecule.atoms.map((): string[] => []);
  for (const { a, b } of molecule.bonds) { near[a]?.push(molecule.atoms[b]?.symbol ?? ''); near[b]?.push(molecule.atoms[a]?.symbol ?? ''); }
  if (molecule.lattice !== undefined) return molecule.atoms.some((atom) => atom.charge !== 0) ? 'ionic' : /diamond/.test(molecule.lattice) ? 'network' : 'metallic';
  if (molecule.atoms.some((atom) => atom.charge !== 0)) return molecule.atoms.reduce((sum, atom) => sum + atom.charge, 0) === 0 && molecule.flat === true ? 'ionic' : null;
  if (molecule.atoms.some((atom, i) => ['N', 'O', 'F'].includes(atom.symbol) && near[i]?.includes('H') === true)) return 'hydrogen bonds';
  const polar = polarity(molecule);
  return polar === null ? null : polar.polar ? 'dipoles' : 'dispersion';
}
/** A single number of degrees Celsius, where there is one to be read. */
export function degrees(text: string | null | undefined): number | null {
  if (text === null || text === undefined) return null;
  const c = /([-\u2212]?\d+(?:\.\d+)?)\s*(?:\u00b0\s*C|\u00baC|deg C)/i.exec(text);
  const f = /([-\u2212]?\d+(?:\.\d+)?)\s*(?:\u00b0\s*F|deg F)/i.exec(text);
  const bare = /^([-\u2212]?\d+(?:\.\d+)?)(?:\s|$)/.exec(text);
  const number = (one: string | undefined) => Number((one ?? '').replace('\u2212', '-'));
  if (c !== null) return number(c[1]);
  if (f !== null) return Math.round(((number(f[1]) - 32) / 1.8) * 10) / 10;
  return bare === null ? null : number(bare[1]);
}

/** Of the substance itself, and not of another made of as many of the same atoms. */
export function commonOf(subject: Subject): WellKnown | null {
  const { molecule, compound, element } = subject;
  if (element !== null || molecule === null) return null;
  if (molecule.lattice !== undefined) return wellKnown(formulaOf(molecule));
  const kept = SAMPLES.find((one) => one.cid === compound?.cid || one.name === subject.title);
  return kept === undefined ? null : wellKnown(kept.formula);
}
const cell = (text: string | number | null | undefined, source: Source): Cell | null => (text === null || text === undefined || text === '' ? null : { text: String(text), source });
/** Carbon, hydrogen and then by letter, as formulas go. */
const rank = (symbol: string) => (symbol === 'C' ? 0 : symbol === 'H' ? 1 : 2);
const degree = (text: string | null | undefined) => (text === null || text === undefined ? null : text.replace(/^([-\d.]+)/, (all) => `${all.replace('-', '\u2212')} \u00b0C`));
const celsius = (kelvin: number | null) => (kelvin === null ? null : `${(kelvin - 273.15).toFixed(kelvin < 1000 ? 1 : 0).replace('-', '\u2212')} \u00b0C`);
const bondsIn = (molecule: Molecule): string => {
  const all = new Set(molecule.bonds.map(({ a, b }) => kindOfBond(molecule.atoms[a]?.symbol ?? '', molecule.atoms[b]?.symbol ?? '').kind));
  return [...all].sort().join(', ') || 'none: separate atoms';
};
const orders = (molecule: Molecule) => ['single', 'double', 'triple'].flatMap((name, i) => { const n = molecule.bonds.filter((bond) => bond.order === i + 1).length; return n === 0 ? [] : [`${n} ${name}`]; }).join(', ');

const gives = (molecule: Molecule): number => { const on = (i: number) => ['N', 'O', 'F'].includes(molecule.atoms[i]?.symbol ?? ''); return molecule.bonds.filter(({ a, b }) => (molecule.atoms[a]?.symbol === 'H' && on(b)) || (molecule.atoms[b]?.symbol === 'H' && on(a))).length; };
/** How many rings, and bonds beyond the first, it has between them. Only where the rule for it holds: a neutral molecule of these. */
function unsaturation(molecule: Molecule): number | null {
  const n = countAtoms(molecule.atoms.map((atom) => atom.symbol));
  const of = (...all: string[]) => all.reduce((sum, one) => sum + (n.get(one) ?? 0), 0);
  if (of('C') === 0 || of('C', 'H', 'N', 'O', 'S', 'F', 'Cl', 'Br', 'I') !== molecule.atoms.length || molecule.atoms.some((atom) => atom.charge !== 0)) return null;
  const all = of('C') + 1 + (of('N') - of('H', 'F', 'Cl', 'Br', 'I')) / 2;
  return Number.isInteger(all) && all >= 0 ? all : null;
}

function rowsOf(subjects: readonly Subject[], held: boolean): Row[] {
  const facts = subjects.map((one) => { const common = commonOf(one); return { ...one, common }; });
  type One = (typeof facts)[number];
  const reported = (one: One, what: string): Cell | null => { const fact = one.facts?.find((each) => each.what === what); return fact === undefined ? null : { text: fact.value.slice(0, 160), source: fact.source }; };
  const chemical = (one: One) => (one.molecule !== null && one.molecule.protein !== true && one.molecule.lattice === undefined && one.element === null ? one.molecule : null);
  /** Asked of a thing that has no molecules, this is no question. */
  const crystal = (one: One) => (one.molecule?.lattice === undefined || one.element !== null ? null : 'not a molecule');
  const make = (what: string, of: (one: One) => Cell | null): Row => {
    const cells = facts.map(of);
    const texts = cells.flatMap((one) => (one === null ? [] : [one.text.toLowerCase()]));
    return { what, cells, differs: texts.length > 1 && new Set(texts).size > 1 };
  };
  const all: Row[] = [
    make('Formula', (one) => cell(one.element !== null ? one.element.symbol : one.molecule?.formula ?? one.compound?.formula ?? (one.molecule === null ? null : formulaOf(one.molecule)), RULES)),
    make('Molar mass', (one) => (one.element !== null ? cell(`${Number(one.element.mass.toPrecision(6))} g/mol`, TABLE) : one.compound !== null ? cell(`${one.compound.mass} g/mol`, { origin: 'database', name: 'PubChem', url: one.compound.url }) : chemical(one) === null ? cell(one.molecule?.formula === undefined ? null : `${massOf(readFormula(one.molecule.formula)?.counts ?? new Map()).toFixed(2)} g/mol`, RULES) : cell(`${massOf(countAtoms((chemical(one) as Molecule).atoms.map((atom) => atom.symbol))).toFixed(2)} g/mol`, RULES))),
    make('Made of', (one) => { const it = chemical(one); return it === null ? cell(one.molecule?.lattice === undefined ? (one.element?.kind === 'Noble gas' ? 'separate atoms' : one.molecule === null ? null : 'pairs of atoms') : `a crystal, ${one.molecule.lattice.split(',')[0]}`, one.molecule?.shape ?? RULES) : cell([...countAtoms(it.atoms.map((atom) => atom.symbol))].sort(([p], [q]) => rank(p) - rank(q) || p.localeCompare(q)).map(([symbol, n]) => `${n} ${bySymbol(symbol)?.name.toLowerCase()}`).join(', '), RULES); }),
    make('Kind', (one) => cell(one.element?.kind, TABLE)), make('Shells', (one) => cell(one.element === null ? null : shells(one.element).join(', '), TABLE)), make('Valence electrons', (one) => cell(one.element === null ? null : valence(one.element) ?? 'varies', TABLE)),
    make('Electronegativity', (one) => cell(one.element?.en, TABLE)), make('To take an electron', (one) => cell(one.element?.ionization === null || one.element === null ? null : `${one.element.ionization} eV`, TABLE)),
    make('Bonding', (one) => cell(one.molecule === null || one.molecule.protein === true ? null : bondsIn(one.molecule), { origin: 'theory', name: 'electronegativity rule of thumb' })),
    make('Bonds', (one) => { const it = chemical(one); return cell(it === null ? crystal(one) : orders(it), RULES); }),
    make('Shape', (one) => { const it = chemical(one); const at = it === null || it.atoms.length > 12 ? null : centreOf(it); return cell(it === null || at === null ? null : shapeAt(it, at)?.shape, { origin: 'theory', name: 'VSEPR' }); }),
    make('Symmetry', (one) => { const it = chemical(one); return cell(it === null ? crystal(one) : pointGroup(it), RULES); }),
    make('Polar', (one) => { const it = chemical(one); const got = it === null ? null : polarity(it); return cell(got === null ? crystal(one) : got.polar ? 'yes' : 'no', RULES); }),
    make('Groups', (one) => { const it = chemical(one); return cell(it === null ? null : [...countAtoms(groupsIn(it).map((group) => group.name))].map(([name, n]) => (n === 1 ? name : `${n} ${name}s`)).join(', ') || 'none', RULES); }),
    make('Held together by', (one) => { const force = one.molecule === null || one.molecule.protein === true || one.element?.kind === 'Noble gas' ? (one.element?.kind === 'Noble gas' ? 'dispersion' : null) : forceIn(one.molecule); return cell(force === null ? null : FORCES[force], RULES); }),
  ];
  all.push(
    make('Electrons', (one) => { const it = chemical(one); return cell(it === null ? null : it.atoms.reduce((sum, atom) => sum + (bySymbol(atom.symbol)?.z ?? Number.NaN) - atom.charge, 0) || null, RULES); }),
    make('Hydrogen bonds it can give', (one) => { const it = chemical(one); return cell(it === null ? null : gives(it), { origin: 'theory', name: 'hydrogens on N, O or F' }); }),
    make('Hydrogen bonds it can take', (one) => { const it = chemical(one); return cell(it === null ? null : it.atoms.filter((atom) => ['N', 'O', 'F'].includes(atom.symbol) && atom.charge <= 0).length, { origin: 'theory', name: 'N, O and F, counted as Lipinski did' }); }),
    make('Rings and multiple bonds', (one) => { const it = chemical(one); return cell(it === null ? null : unsaturation(it), { origin: 'theory', name: 'degree of unsaturation, from the formula' }); }),
  );
  if (!held) all.push(
    make('Melts', (one) => (one.element !== null ? cell(celsius(one.element.melt), TABLE) : cell(degree(one.common?.melts), MEASURED) ?? reported(one, 'Melting Point'))),
    make('Boils', (one) => (one.element !== null ? cell(celsius(one.element.boil), TABLE) : cell(degree(one.common?.boils), MEASURED) ?? reported(one, 'Boiling Point'))),
    make('Dissolves in water', (one) => cell(one.common?.water, MEASURED) ?? reported(one, 'Solubility')),
    make('Oil over water', (one) => (one.compound === null || one.compound.xlogp === null ? null : cell(`${one.compound.xlogp} (XLogP)`, { origin: 'computed', name: 'PubChem', url: one.compound.url }))),
    make('Used for', (one) => cell(one.common?.uses, GENERAL)), make('In living things', (one) => cell(one.common?.living, GENERAL)),
  );
  all.push(
    make('What it is', (one) => { const got = one.common === null ? reported(one, 'Description') : null; return got; }),
    make('Take care', (one) => { const said = (one.facts ?? []).filter((fact) => fact.what === 'Hazard'); return cell(one.common?.care, GENERAL) ?? (said[0] === undefined ? null : { text: said.slice(0, 3).map((fact) => fact.value).join('; '), source: said[0].source }); }),
  );
  return all.filter((row) => row.cells.some((one) => one !== null));
}

const low = (subject: Subject) => (/^(?:[A-Z][a-z]|D-)/.test(subject.title) ? subject.title.replace(/^D-/, '').toLowerCase() : subject.title);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Only what the figures bear out. A reason that points the wrong way is not given. */
function reasonsFor([one, two]: readonly [Subject, Subject], shared: Shared | null, rows: readonly Row[], held: boolean): string[] {
  if (one.element !== null && two.element !== null) return whyDifferent(one.element, two.element).split('\n\n');
  const out: string[] = [];
  const [a, b] = [one.molecule, two.molecule];
  const at = (what: string, i: 0 | 1) => rows.find((row) => row.what === what)?.cells[i]?.text ?? null;
  const [p, q] = [low(one), low(two)];
  if (a !== null && b !== null && shared !== null) {
    const [mine, theirs] = shared.heavy;
    const n = shared.pairs.size;
    const same = formulaOf(a) === formulaOf(b);
    const extra = (subject: Subject, set: ReadonlySet<number>) => { const counts = [...countAtoms([...set].map((i) => subject.molecule?.atoms[i]?.symbol ?? ''))]; return counts.map(([symbol, many]) => plural(many, `${bySymbol(symbol)?.name.toLowerCase()} atom`)).join(' and '); };
    const about = shared.certain ? '' : ' That is the largest shared part I found, and there may be a larger one.';
    if (n === mine && n === theirs && same) out.push(`They have the same atoms, joined in the same order. If they are different things, it is in how the atoms are arranged in space.`);
    else if (same) out.push(`They have the same formula, but the atoms are joined differently. Such pairs are called isomers.${about}`);
    else if (n >= 2 || n === Math.min(mine, theirs)) {
      const parts = [[two, shared.only[1]], [one, shared.only[0]]].flatMap(([subject, set]) => { const text = extra(subject as Subject, set as ReadonlySet<number>); return text === '' ? [] : [`${low(subject as Subject)} has ${text} that ${subject === two ? p : q} does not`]; });
      // A short difference is said in full. A long one is better seen than listed.
      const few = Math.max(mine, theirs) - n <= 4;
      out.push(`${n === 1 ? 'One atom matches' : `${n} atoms are joined the same way in both`}, leaving hydrogens out. ${few ? `${capital(parts.join(', and '))}. Those are lit up.` : 'The rest differs, and is lit up.'}${about}`);
    } else out.push('They have hardly any structure in common.');
    const [mineToo, theirsToo] = [a, b].map((it) => new Map(groupsIn(it).map((group) => [group.name, group.what])));
    for (const [subject, has, other] of [[p, mineToo, theirsToo], [q, theirsToo, mineToo]] as const) for (const [name, what] of has ?? []) if (other?.has(name) !== true) out.push(`Only ${subject} has ${/^[aeiou]/.test(name) ? 'an' : 'a'} ${name}. ${what}`);
  }
  if (held || a === null || b === null) return out;
  const [fa, fb] = [forceIn(a), forceIn(b)];
  // By boiling, or where one does not, by melting.
  const pair = (what: string) => [degrees(at(what, 0)), degrees(at(what, 1))] as const;
  const boils = pair('Boils').every((each) => each !== null);
  const [ba, bb] = pair(boils ? 'Boils' : 'Melts');
  if (ba !== null && bb !== null && Math.abs(ba - bb) >= 3 && fa !== null && fb !== null) {
    const [high, lower, up, down, fh, fl] = ba > bb ? [p, q, a, b, fa, fb] : [q, p, b, a, fb, fa];
    const gap = Math.round(Math.abs(ba - bb));
    const heavier = up.atoms.length > down.atoms.length;
    const said = `${capital(high)} ${boils ? 'boils' : 'melts'} ${gap} \u00b0C higher than ${lower}.`;
    if (ORDER.indexOf(fh) > ORDER.indexOf(fl)) out.push(`${said} What holds it together is ${FORCES[fh]}. That is stronger than what holds ${lower}, which is ${FORCES[fl]}.`);
    else if (fh === fl && heavier && up.lattice === undefined) out.push(`${said} Both are held together by ${FORCES[fh].replace(/^only /, '')}, but ${high} is larger, so its molecules touch over more of themselves and cling harder.`);
    else if (boils) out.push(`${said} The usual simple reasons do not explain that by themselves, so I will not offer one.`);
  }
  const [wa, wb] = [at('Dissolves in water', 0), at('Dissolves in water', 1)];
  const [ga, gb] = [wa, wb].map((text) => (text === null ? null : /^(?:in any|very well|well)/.test(text) ? true : /^hardly/.test(text) ? false : null));
  if (ga !== null && gb !== null && ga !== gb && ga !== undefined) {
    const [yes, no, fy, fn] = ga ? [p, q, fa, fb] : [q, p, fb, fa];
    if ((fy === 'hydrogen bonds' || fy === 'dipoles' || fy === 'ionic') && fn === 'dispersion') out.push(`${capital(yes)} dissolves in water and ${no} hardly does. Water is polar, and takes up what it can pull on: ${yes} gives it something to hold, and ${no} does not.`);
  }
  return out;
}

const GRAVE = /nerve agent|chemical weapon|explosive/;
export function compare(subjects: readonly Subject[]): Comparison {
  const grave = subjects.some((one) => one.concern !== null && GRAVE.test(one.concern));
  const rows = rowsOf(subjects, grave);
  const [first, second] = subjects;
  const base = first?.molecule ?? null;
  const parts = subjects.map((one, i) => (i === 0 || base === null || one.molecule === null || first?.element !== null || one.element !== null ? null : sharedPart(base, one.molecule)));
  const shared = parts[1] ?? null;
  const reasons = subjects.length === 2 && first !== undefined && second !== undefined ? reasonsFor([first, second], shared, rows, grave)
    : subjects.slice(1).flatMap((one, i) => { const part = parts[i + 1]; return part === null || part === undefined ? [] : [`${capital(low(one))} shares ${part.pairs.size} of its ${plural(part.heavy[1], 'atom')} with ${low(first as Subject)}, leaving hydrogens out.${part.certain ? '' : ' There may be more.'}`]; });
  return {
    subjects, rows, reasons, shared,
    molecules: subjects.map((one, i) => { const part = parts[i]; return one.molecule === null ? null : part === null || part === undefined || base === null ? one.molecule : laidOver(base, one.molecule, part.pairs); }),
    // With nothing shared all of it differs, and lighting all of it says nothing.
    only: subjects.map((_, i) => ((parts[i === 0 ? 1 : i]?.pairs.size ?? 0) === 0 ? new Set<number>() : i === 0 ? subjects.length === 2 ? shared?.only[0] ?? new Set<number>() : new Set<number>() : parts[i]?.only[1] ?? new Set<number>())),
    held: grave ? 'One of these is dangerous enough that only what it is and how to be careful of it are compared.' : null,
  };
}

/** The first level at which each is worth being told. What is not here is for all of them. */
const FROM: Readonly<Record<string, Level>> = {
  'Molar mass': 'educational', Kind: 'educational', Shells: 'educational', 'Valence electrons': 'educational', Electronegativity: 'educational', Bonding: 'educational', Bonds: 'educational', Shape: 'educational', Polar: 'educational', Groups: 'educational',
  'To take an electron': 'advanced', Symmetry: 'advanced', 'Oil over water': 'advanced', 'Hydrogen bonds it can give': 'advanced', 'Hydrogen bonds it can take': 'advanced',
  Electrons: 'technical', 'Rings and multiple bonds': 'technical',
};
/** Said more plainly to whoever asked for that. */
const PLAINLY: Readonly<Record<string, string>> = { Melts: 'Turns to liquid', Boils: 'Turns to gas', 'Held together by': 'What holds it together' };
/** Of the reasons, those about how it is built, which need some chemistry to be of any use. */
const BUILT = /\bshares? \d|leaving hydrogens out|formula|electronegativ|symmetr|isomer|in common/i;
export interface Levelled { readonly rows: readonly Row[]; readonly reasons: readonly string[]; /** How many more there are further up, and where they begin. */ readonly more: { readonly lines: number; readonly at: Level } | null }
/**
 * As much of it as the level calls for. What is so does not change with the level, only how
 * much is told, and how much is not told is said. Being careful of it is told at all of them.
 */
export function atLevel(it: Comparison, level: Level): Levelled {
  const depth = depthOf(level);
  const from = (row: Row) => depthOf(FROM[row.what] ?? 'simple');
  const rows = it.rows.filter((row) => from(row) <= depth).map((row) => (depth > 1 || PLAINLY[row.what] === undefined ? row : { ...row, what: PLAINLY[row.what] as string }));
  const plain = it.reasons.filter((one) => !BUILT.test(one));
  const reasons = depth > 1 ? it.reasons : (plain.length > 0 ? plain : it.reasons).slice(0, 2);
  const left = it.rows.filter((row) => from(row) > depth);
  const next = left.length === 0 ? null : LEVELS[Math.min(...left.map(from)) - 1] ?? null;
  return { rows, reasons, more: next === null ? null : { lines: left.filter((row) => from(row) === depthOf(next)).length, at: next } };
}

export function comparisonInWords({ subjects, rows, reasons, held }: Comparison): string {
  return [
    `Compared: ${subjects.map((one) => one.title).join(' | ')}`,
    ...rows.map((row) => `- ${row.what}${row.differs ? '' : ' (alike, or not known for all)'}: ${row.cells.map((one) => (one === null ? 'not known' : `${one.text} [${one.source.origin}: ${one.source.name}]`)).join(' | ')}`),
    ...reasons.map((reason) => `- ${reason} [theory]`), ...(held === null ? [] : [held]),
  ].join('\n');
}
/** A few sentences. The table on the screen has the rest. */
export function sayComparison(whole: Comparison, aloud = false, level: Level = 'educational'): string {
  const depth = depthOf(level);
  const it = { ...whole, reasons: atLevel(whole, level).reasons };
  const names = it.subjects.map(low);
  const differ = (what: string) => { const row = it.rows.find((one) => one.what === what); return row?.differs === true && row.cells.every((one) => one !== null) ? row.cells.map((one, i) => `${names[i]} ${what === 'Boils' ? 'boils at' : what === 'Polar' ? 'is' : 'weighs'} ${what === 'Polar' ? (one?.text === 'yes' ? 'polar' : 'not polar') : one?.text}`).join(', ') : null; };
  const lines = [...it.reasons.slice(0, it.subjects.length === 2 ? 2 + Math.min(depth, 3) - 1 : 4), ...(it.reasons.some((one) => / boils /.test(one)) ? [] : [differ('Boils')]), ...(depth > 1 ? [differ('Polar')] : [])].flatMap((one) => (one === null ? [] : [/[.?!]$/.test(one) ? capital(one) : `${capital(one)}.`]));
  const text = `${lines.length === 0 ? `${capital(names.join(' and '))} are side by side on the screen.` : lines.join(aloud ? ' ' : '\n\n')}${it.held === null ? '' : ` ${it.held}`}`;
  return aloud ? text.replace(/\u2212/g, 'minus ').replace(/\s*\u00b0C/g, ' degrees').replace(/ g\/mol/g, '').replace(/Those are lit up\. ?/g, '').replace(/\u2013/g, ' to ') : text;
}
