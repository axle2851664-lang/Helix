import data from './data/elements.json' with { type: 'json' };
import { ELEMENT_NOTES, type ElementNote } from './elementNotes.js';

/**
 * The elements. Numbers from PubChem's periodic table (iron and lead, which it
 * rounds off, by IUPAC's abridged weights), isotopes from NIST by
 * way of the `chemical-elements` package, covalent radii from Cordero et al.
 * 2008. Null is not measured, and is said to be so and not filled in.
 */
export interface Element {
  readonly z: number;
  readonly symbol: string;
  readonly name: string;
  readonly mass: number;
  readonly config: string;
  /** Pauling. */
  readonly en: number | null;
  /** Picometres. */
  readonly vdw: number | null;
  readonly covalent: number | null;
  /** Electronvolts. */
  readonly ionization: number | null;
  readonly affinity: number | null;
  readonly oxidation: readonly number[];
  readonly state: string;
  /** Kelvin. */
  readonly melt: number | null;
  readonly boil: number | null;
  /** g/cm3, at room conditions. */
  readonly density: number | null;
  readonly kind: string;
  readonly year: string;
  /** Mass number, mass, and share of what is found in nature. */
  readonly isotopes: ReadonlyArray<readonly [number, number, number]>;
}

export const ELEMENTS: readonly Element[] = data as unknown as Element[];
const BY_SYMBOL = new Map(ELEMENTS.map((one) => [one.symbol, one]));
const BY_NAME = new Map([...ELEMENTS.map((one) => [one.name.toLowerCase(), one] as const), ['aluminium', ELEMENTS[12]!], ['caesium', ELEMENTS[54]!], ['sulphur', ELEMENTS[15]!]]);

export const bySymbol = (symbol: string): Element | undefined => BY_SYMBOL.get(symbol);
/** By name, by number, or by a symbol written as symbols are. */
export function findElement(words: string): Element | undefined {
  const said = words.trim();
  return BY_NAME.get(said.toLowerCase()) ?? BY_SYMBOL.get(said) ?? (/^\d+$/.test(said) ? ELEMENTS[Number(said) - 1] : undefined);
}
export const notesOn = (one: Element): ElementNote => ELEMENT_NOTES.get(one.symbol) ?? { behaviour: '', compounds: '', uses: '', hazards: '' };

/** Atom colours in the CPK tradition. Those it never named get Jmol's, which are the usual ones since. */
const COLOURS: Readonly<Record<string, string>> = Object.fromEntries((
  'H ffffff He d9ffff Li cc80ff Be c2ff00 B ffb5b5 C 3b3f46 N 3050f8 O ff2a1a F 90e050 Ne b3e3f5 Na ab5cf2 Mg 8aff00 Al bfa6a6 Si f0c8a0 P ff8000 S ffe030 Cl 1ff01f Ar 80d1e3 ' +
  'K 8f40d4 Ca 3dff00 Sc e6e6e6 Ti bfc2c7 V a6a6ab Cr 8a99c7 Mn 9c7ac7 Fe e06633 Co f090a0 Ni 50d050 Cu c88033 Zn 7d80b0 Ga c28f8f Ge 668f8f As bd80e3 Se ffa100 Br a62929 Kr 5cb8d1 ' +
  'Rb 702eb0 Sr 00ff00 Y 94ffff Zr 94e0e0 Nb 73c2c9 Mo 54b5b5 Tc 3b9e9e Ru 248f8f Rh 0a7d8c Pd 006985 Ag c0c0c0 Cd ffd98f In a67573 Sn 668080 Sb 9e63b5 Te d47a00 I 940094 Xe 429eb0 ' +
  'Cs 57178f Ba 00c900 La 70d4ff Ce ffffc7 Pr d9ffc7 Nd c7ffc7 Pm a3ffc7 Sm 8fffc7 Eu 61ffc7 Gd 45ffc7 Tb 30ffc7 Dy 1fffc7 Ho 00ff9c Er 00e675 Tm 00d452 Yb 00bf38 Lu 00ab24 ' +
  'Hf 4dc2ff Ta 4da6ff W 2194d6 Re 267dab Os 266696 Ir 175487 Pt d0d0e0 Au ffd123 Hg b8b8d0 Tl a6544d Pb 575961 Bi 9e4fb5 Po ab5c00 At 754f45 Rn 428296 ' +
  'Fr 420066 Ra 007d00 Ac 70abfa Th 00baff Pa 00a1ff U 008fff Np 0080ff Pu 006bff Am 545cf2 Cm 785ce3 Bk 8a4fe3 Cf a136d4 Es b31fd4 Fm b31fba Md b30da6 No bd0d87 Lr c70066 ' +
  'Rf cc0059 Db d1004f Sg d90045 Bh e00038 Hs e6002e Mt eb0026').split(' ').reduce<string[][]>((pairs, one, i) => (i % 2 === 0 ? [...pairs, [one]] : (pairs.at(-1)?.push(`#${one}`), pairs)), []));
export const colourOfElement = (symbol: string): string => COLOURS[symbol] ?? '#e0508c';

const ORDER = ['s', 'p', 'd', 'f'];
export interface Subshell {
  readonly n: number;
  readonly l: number;
  readonly electrons: number;
}

/** Written out from the core, with nothing behind a noble gas. */
export function subshells(one: Element): Subshell[] {
  const text = one.config.replace(/\(.*$/, '').trim();
  const core = /^\[(\w+)\]/.exec(text)?.[1];
  const own = [...text.matchAll(/(\d)([spdf])(\d+)/g)].map(([, n, l, count]) => ({ n: Number(n), l: ORDER.indexOf(l ?? 's'), electrons: Number(count) }));
  return [...(core === undefined ? [] : subshells(BY_SYMBOL.get(core) as Element)), ...own];
}
const written = (all: readonly Subshell[]) => [...all].sort((a, b) => a.n - b.n || a.l - b.l).map(({ n, l, electrons }) => `${n}${ORDER[l]}${electrons}`).join(' ');

/** Of an ion as well. The outermost go first, which for a transition metal is s before d. */
export function configurationOf(one: Element, charge = 0): string {
  const all = subshells(one).map((shell) => ({ ...shell }));
  for (let left = charge; left > 0; left -= 1) {
    const last = all.filter((shell) => shell.electrons > 0).sort((a, b) => b.n - a.n || b.l - a.l)[0];
    if (last === undefined) break;
    last.electrons -= 1;
  }
  for (let more = -charge; more > 0; more -= 1) {
    const open = all.filter((shell) => shell.electrons < 4 * shell.l + 2).sort((a, b) => a.n + a.l - b.n - b.l || a.n - b.n)[0];
    if (open !== undefined) open.electrons += 1;
    else {
      // Into the next one up, which has to be opened for it.
      const n = Math.max(...all.map((shell) => shell.n));
      const p = all.some((shell) => shell.n === n && shell.l === 1);
      all.push(p || n === 1 ? { n: n + 1, l: 0, electrons: 1 } : { n, l: 1, electrons: 1 });
    }
  }
  return written(all.filter((shell) => shell.electrons > 0));
}
/** Electrons in each shell, from the nucleus out. */
export function shells(one: Element): number[] {
  const all = subshells(one);
  return Array.from({ length: Math.max(...all.map((shell) => shell.n)) }, (_, i) => all.filter((shell) => shell.n === i + 1).reduce((sum, shell) => sum + shell.electrons, 0));
}

/** Null for the transition metals and those below, where how many take part varies. */
export function valence(one: Element): number | null {
  if (/^(?:Transition metal|Lanthanide|Actinide)$/.test(one.kind)) return null;
  const all = subshells(one);
  const n = Math.max(...all.map((shell) => shell.n));
  return all.filter((shell) => shell.n === n).reduce((sum, shell) => sum + shell.electrons, 0);
}

export const neutrons = (one: Element, massNumber: number): number => massNumber - one.z;
export const electrons = (one: Element, charge = 0): number => one.z - charge;

/** Where it stands in the table. The lanthanides and actinides have no group. */
export function placeOf({ z }: Element): { period: number; group: number | null } {
  const nobles = [0, 2, 10, 18, 36, 54, 86, 118];
  const period = nobles.findIndex((last) => z <= last);
  const into = z - (nobles[period - 1] ?? 0);
  if (period === 1) return { period, group: z === 1 ? 1 : 18 };
  if (period <= 3) return { period, group: into <= 2 ? into : into + 10 };
  if (period <= 5) return { period, group: into };
  return { period, group: into <= 2 ? into : into <= 17 ? null : into - 14 };
}

/** Why it behaves as it does, from where its electrons are. */
export function whyItBehaves(one: Element): string {
  const outer = valence(one);
  const out = shells(one);
  const numbers = [one.ionization === null ? null : `It takes ${one.ionization} eV to remove its outermost electron`, one.en === null ? null : `its electronegativity is ${one.en} on Pauling's scale`].filter((part) => part !== null).join(', and ');
  const said = `${one.name} has ${one.z} electrons, in shells of ${out.join(', ')} (${one.config}).`;
  const because = one.kind === 'Noble gas' ? 'Its outer shell is full, so there is nothing to gain by giving, taking or sharing electrons. That is why it hardly reacts.'
    : outer === null ? 'Its outer s electrons and some of the d or f electrons just inside them are close in energy, so it can use different numbers of them. That is why it has several oxidation states, and often coloured compounds.'
      : outer <= 3 && /metal/i.test(one.kind) ? `It has ${outer} electron${outer === 1 ? '' : 's'} outside a full shell. Losing ${outer === 1 ? 'it leaves' : 'them leaves'} the arrangement of a noble gas, so it reacts by giving ${outer === 1 ? 'it' : 'them'} away and becoming ${one.symbol}${outer === 1 ? '' : outer}+.`
        : outer === 7 ? 'It is one electron short of a full shell, so it pulls hard on the electrons of others, taking one to become a 1- ion or sharing a pair.'
          : one.symbol === 'H' ? 'It has one electron and room for one more. It can share it, lose it to become a bare proton, or gain one, which is why it fits nowhere neatly in the table.'
            : `It has ${outer} valence electrons, so it is ${8 - outer} short of eight and usually shares electrons until it has them.`;
  return [said, because, numbers === '' ? '' : `${numbers}.`].filter((part) => part !== '').join(' ');
}

export function whyDifferent(a: Element, b: Element): string {
  const [va, vb] = [valence(a), valence(b)];
  const first = `${whyItBehaves(a)}\n\n${whyItBehaves(b)}`;
  const pull = a.en !== null && b.en !== null && Math.abs(a.en - b.en) > 0.3 ? ` ${(a.en > b.en ? a : b).name} pulls on shared electrons harder.` : '';
  const loss = a.ionization !== null && b.ionization !== null ? ` Taking an electron from ${(a.ionization > b.ionization ? a : b).name} costs ${(Math.max(a.ionization, b.ionization) / Math.min(a.ionization, b.ionization)).toFixed(1)} times as much energy.` : '';
  const same = va !== null && va === vb && a.kind === b.kind ? ' Both have the same number of valence electrons, so their chemistry is alike; the larger one holds its outer electrons less tightly.' : '';
  return `${first}\n\nThe difference comes down to that outer shell.${loss}${pull}${same}`;
}
