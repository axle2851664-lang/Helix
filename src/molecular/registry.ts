import { bySymbol, ELEMENTS, type Element } from './elements.js';

/**
 * What each element looks like, for everything that draws one.
 *
 * The periodic table is the authority. It used to be coloured by family in the
 * stylesheet while atoms had a palette of their own in code, so an oxygen in the
 * table and an oxygen in a molecule were two colours and nothing could keep them
 * the same. Both ask here now, and there is nowhere else to ask.
 *
 * A family by itself is not enough. Hydrogen, carbon, nitrogen and oxygen are all
 * nonmetals, and caffeine in one blue is a blue lump. So every element is a shade
 * of its family's colour, and is that shade everywhere.
 */
export type Palette = 'table' | 'classic';
export interface ElementLook {
  readonly element: Element;
  /** The kind it is sorted under in the table. */
  readonly category: string;
  readonly family: string;
  /** Everywhere: the table, every way of drawing an atom, and the panels. */
  readonly colour: string;
  /** Black or white, whichever can be read on it. */
  readonly text: '#000000' | '#ffffff';
}

export const FAMILIES: Readonly<Record<string, string>> = {
  Nonmetal: '#5aaaff', Halogen: '#3cc8aa', 'Noble gas': '#a078ff', Metalloid: '#aab95a', 'Post-transition metal': '#829baf',
  'Alkali metal': '#eb3c50', 'Alkaline earth metal': '#f5873c', 'Transition metal': '#e1b45a', Lanthanide: '#dc6eaa', Actinide: '#b95578',
};
const UNKNOWN = '#9696a0';
/**
 * Those that are met in nearly every molecule are set by hand, to be told apart at
 * a glance: light for hydrogen and dark for carbon, with the rest between.
 */
const SET: Readonly<Record<string, string>> = { H: '#dcebff', C: '#3a5f96', N: '#6f66ff', O: '#5aaaff', P: '#1f5be0', S: '#5fdcf5', Se: '#93b4cc', F: '#b4f5e1', Cl: '#3cc8aa', Br: '#1f8f78', I: '#8af0a8', Na: '#ff6f80', K: '#eb3c50' };
/** The other choice: what chemists' models have used since the 1950s (CPK), and Jmol's for those it never named. */
const CLASSIC: Readonly<Record<string, string>> = Object.fromEntries((
  'H ffffff He d9ffff Li cc80ff Be c2ff00 B ffb5b5 C 3b3f46 N 3050f8 O ff2a1a F 90e050 Ne b3e3f5 Na ab5cf2 Mg 8aff00 Al bfa6a6 Si f0c8a0 P ff8000 S ffe030 Cl 1ff01f Ar 80d1e3 ' +
  'K 8f40d4 Ca 3dff00 Sc e6e6e6 Ti bfc2c7 V a6a6ab Cr 8a99c7 Mn 9c7ac7 Fe e06633 Co f090a0 Ni 50d050 Cu c88033 Zn 7d80b0 Ga c28f8f Ge 668f8f As bd80e3 Se ffa100 Br a62929 Kr 5cb8d1 ' +
  'Rb 702eb0 Sr 00ff00 Y 94ffff Zr 94e0e0 Nb 73c2c9 Mo 54b5b5 Tc 3b9e9e Ru 248f8f Rh 0a7d8c Pd 006985 Ag c0c0c0 Cd ffd98f In a67573 Sn 668080 Sb 9e63b5 Te d47a00 I 940094 Xe 429eb0 ' +
  'Cs 57178f Ba 00c900 La 70d4ff Ce ffffc7 Pr d9ffc7 Nd c7ffc7 Pm a3ffc7 Sm 8fffc7 Eu 61ffc7 Gd 45ffc7 Tb 30ffc7 Dy 1fffc7 Ho 00ff9c Er 00e675 Tm 00d452 Yb 00bf38 Lu 00ab24 ' +
  'Hf 4dc2ff Ta 4da6ff W 2194d6 Re 267dab Os 266696 Ir 175487 Pt d0d0e0 Au ffd123 Hg b8b8d0 Tl a6544d Pb 575961 Bi 9e4fb5 Po ab5c00 At 754f45 Rn 428296 ' +
  'Fr 420066 Ra 007d00 Ac 70abfa Th 00baff Pa 00a1ff U 008fff Np 0080ff Pu 006bff Am 545cf2 Cm 785ce3 Bk 8a4fe3 Cf a136d4 Es b31fd4 Fm b31fba Md b30da6 No bd0d87 Lr c70066 ' +
  'Rf cc0059 Db d1004f Sg d90045 Bh e00038 Hs e6002e Mt eb0026').split(' ').reduce<string[][]>((pairs, one, i) => (i % 2 === 0 ? [...pairs, [one]] : (pairs.at(-1)?.push(`#${one}`), pairs)), []));

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
export function toHsl(hex: string): [number, number, number] {
  const [r, g, b] = rgb(hex);
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)];
  const [light, d] = [(most + least) / 2, most - least];
  if (d === 0) return [0, 0, light];
  const hue = most === r ? ((g - b) / d + 6) % 6 : most === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue * 60, d / (1 - Math.abs(2 * light - 1)), light];
}
const fromHsl = (h: number, s: number, l: number) => {
  const f = (n: number) => { const k = (n + (((h % 360) + 360) % 360) / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
};
/** Spread so that neighbours in the table are far apart in shade: 0, a half, a quarter, three quarters\u2026 */
const scattered = (i: number) => { let [out, by] = [0, 0.5]; for (let n = i; n > 0; n = Math.floor(n / 2), by /= 2) if (n % 2 === 1) out += by; return out; };
const SHADES: ReadonlyMap<string, string> = new Map(Object.keys(FAMILIES).flatMap((kind) => {
  const [h, s] = toHsl(FAMILIES[kind] as string);
  const all = ELEMENTS.filter((one) => one.kind === kind && SET[one.symbol] === undefined);
  return all.map((one, i) => [one.symbol, fromHsl(h + (((i * 7) % 5) - 2) * 4, s, 0.4 + 0.4 * scattered(i + 1))] as const);
}));
/** Relative luminance, by the web's rules for contrast. */
const luminance = (hex: string) => rgb(hex).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * ([0.2126, 0.7152, 0.0722][i] as number), 0);

export class ElementRegistry {
  #palette: Palette = 'table';
  readonly #own = new Map<string, string>();
  readonly #heard = new Set<() => void>();
  /** Goes up with every change, so whoever has drawn from it knows to draw again. */
  version = 0;
  readonly subscribe = (hear: () => void): (() => void) => { this.#heard.add(hear); return () => { this.#heard.delete(hear); }; };
  #changed(): void { this.version += 1; for (const hear of this.#heard) hear(); }
  get palette(): Palette { return this.#palette; }
  use(palette: Palette): void { if (palette === this.#palette) return; this.#palette = palette; this.#changed(); }
  /** One element given a colour of its own, or null to put it back. */
  set(symbol: string, colour: string | null): void {
    if (colour !== null && !/^#[0-9a-f]{6}$/i.test(colour)) throw new Error('A colour is written as # and six digits.');
    if (colour === null) this.#own.delete(symbol); else this.#own.set(symbol, colour.toLowerCase());
    this.#changed();
  }
  colour(symbol: string): string {
    return this.#own.get(symbol) ?? (this.#palette === 'classic' ? CLASSIC[symbol] : SET[symbol] ?? SHADES.get(symbol)) ?? UNKNOWN;
  }
  look(symbol: string): ElementLook | null {
    const element = bySymbol(symbol);
    if (element === undefined) return null;
    const colour = this.colour(symbol);
    return { element, category: element.kind, family: FAMILIES[element.kind] ?? UNKNOWN, colour, text: luminance(colour) > 0.179 ? '#000000' : '#ffffff' };
  }
}
/** The same colour made light enough to be read on black, for writing beside an atom. The atom itself keeps its own. */
export function readable(colour: string): string {
  let now = rgb(colour);
  const hex = () => `#${now.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
  while (luminance(hex()) < 0.4) now = now.map((v) => v + (1 - v) * 0.12) as [number, number, number];
  return hex();
}
export const elementRegistry = new ElementRegistry();
export const colourOfElement = (symbol: string): string => elementRegistry.colour(symbol);
