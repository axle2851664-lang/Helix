import { bySymbol } from './elements.js';

/** Where something came from. Said with everything, because these are not worth the same. */
export type Origin =
  /** Measured, by somebody, in a laboratory. */
  | 'experiment'
  /** A record in a database, as that database gives it. */
  | 'database'
  /** Worked out by a program, here or there. */
  | 'computed'
  /** Textbook reasoning. */
  | 'theory';
export interface Source {
  readonly origin: Origin;
  readonly name: string;
  readonly url?: string;
  readonly note?: string;
}

export interface Atom {
  readonly symbol: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Formal. */
  readonly charge: number;
  /** Its size here in angstroms, where that is not its usual one: an ion's, or a metal's. */
  readonly radius?: number;
  /** Computed, and not a thing that can be measured. */
  readonly partial?: number;
  /** In a protein: which residue it is in, its name there, and how the chain is folded. */
  readonly residue?: string;
  readonly name?: string;
  readonly fold?: 'helix' | 'sheet' | 'coil';
}
export interface Bond {
  readonly a: number;
  readonly b: number;
  readonly order: 1 | 2 | 3;
  readonly aromatic?: boolean;
  /** Two ions that hold each other by their charge. No pair is shared, so it is not counted with those. */
  readonly pull?: true;
}
export interface Molecule {
  readonly name: string;
  readonly atoms: readonly Atom[];
  readonly bonds: readonly Bond[];
  /** Where the coordinates are from. */
  readonly shape: Source;
  /** A drawing on paper has angles that mean nothing. */
  readonly flat?: boolean;
  /** A piece of something that goes on for ever, and not a molecule. */
  readonly lattice?: string;
  readonly protein?: boolean;
  /** As it is written, where that is not by the letter: NaCl, and not ClNa. */
  readonly formula?: string;
}

/** Carbon, hydrogen, then the rest by letter. Without carbon, all by letter. */
export function hill(counts: ReadonlyMap<string, number>): string {
  const part = (symbol: string) => `${symbol}${(counts.get(symbol) ?? 0) > 1 ? counts.get(symbol) : ''}`;
  const rest = [...counts.keys()].sort();
  if (!counts.has('C')) return rest.map(part).join('');
  return ['C', ...(counts.has('H') ? ['H'] : []), ...rest.filter((one) => one !== 'C' && one !== 'H')].map(part).join('');
}
export function countAtoms(symbols: Iterable<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const one of symbols) counts.set(one, (counts.get(one) ?? 0) + 1);
  return counts;
}
export const formulaOf = (molecule: Molecule): string => molecule.formula ?? hill(countAtoms(molecule.atoms.map((atom) => atom.symbol)));

/** "Ca(OH)2", "[Cu(NH3)4]2+", "CuSO4.5H2O". Null for what is not one, or names no element. */
export function readFormula(text: string): { counts: Map<string, number>; charge: number } | null {
  let said = text.trim().replace(/[\u2080-\u2089]/g, (digit) => String(digit.charCodeAt(0) - 0x2080)).replace(/[\u00b7*\u2022]/g, '.');
  let charge = 0;
  // "SO4^2-", "Na+", "[Fe(CN)6]4-". Without a caret or brackets only the sign
  // is taken, or "NH4+" would be one nitrogen, one hydrogen and four pluses.
  const end = /(?:\^(\d*)([+-])|(?<=\])(\d*)([+-])|([+-]+))$/.exec(said);
  if (end !== null) {
    const sign = (end[2] ?? end[4] ?? end[5]?.[0]) === '-' ? -1 : 1;
    charge = sign * (Number(end[1] ?? end[3] ?? '') || (end[5]?.length ?? 1));
    said = said.slice(0, end.index);
  }
  const counts = new Map<string, number>();
  for (const piece of said.split('.')) {
    const lead = /^(\d+)(?=[A-Z([])/.exec(piece);
    const times = lead === null ? 1 : Number(lead[1]);
    const stack: Array<Map<string, number>> = [new Map()];
    const tokens = piece.slice(lead?.[0].length ?? 0).match(/[A-Z][a-z]?|\d+|[()[\]]|./g) ?? [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i] ?? '';
      const next = /^\d+$/.test(tokens[i + 1] ?? '') ? Number(tokens[i + 1]) : 1;
      if (token === '(' || token === '[') stack.push(new Map());
      else if (token === ')' || token === ']') {
        const inner = stack.pop();
        const outer = stack.at(-1);
        if (inner === undefined || outer === undefined) return null;
        for (const [symbol, count] of inner) outer.set(symbol, (outer.get(symbol) ?? 0) + count * next);
      } else if (/^[A-Z]/.test(token)) {
        if (bySymbol(token) === undefined || next === 0) return null;
        const top = stack.at(-1) as Map<string, number>;
        top.set(token, (top.get(token) ?? 0) + next);
      } else if (!/^\d+$/.test(token)) return null;
    }
    if (stack.length !== 1) return null;
    for (const [symbol, count] of stack[0] ?? []) counts.set(symbol, (counts.get(symbol) ?? 0) + count * times);
  }
  return counts.size === 0 ? null : { counts, charge };
}
export const massOf = (counts: ReadonlyMap<string, number>): number => [...counts].reduce((sum, [symbol, count]) => sum + (bySymbol(symbol)?.mass ?? 0) * count, 0);

/** A V2000 mol block, as PubChem gives them, with its MMFF94 charges if they are there. */
export function readSdf(text: string, name: string, shape: Source): Molecule {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((line) => /V2000\s*$/.test(line));
  if (at === -1) throw new Error('That is not a structure I can read.');
  const counts = lines[at] ?? '';
  const [many, bonds] = [Number(counts.slice(0, 3)), Number(counts.slice(3, 6))];
  const partial = new Map<number, number>();
  const charges = lines.findIndex((line) => line.includes('PUBCHEM_MMFF94_PARTIAL_CHARGES'));
  if (charges !== -1) for (const line of lines.slice(charges + 2, charges + 2 + Number(lines[charges + 1]))) {
    const [index, value] = line.trim().split(/\s+/).map(Number);
    if (index !== undefined && value !== undefined) partial.set(index - 1, value);
  }
  const formal = new Map<number, number>();
  for (const line of lines.slice(at)) {
    if (!line.startsWith('M  CHG')) continue;
    const pairs = line.slice(9).trim().split(/\s+/).map(Number);
    for (let i = 0; i + 1 < pairs.length; i += 2) formal.set((pairs[i] ?? 0) - 1, pairs[i + 1] ?? 0);
  }
  const atoms = lines.slice(at + 1, at + 1 + many).map((line, i): Atom => ({
    x: Number(line.slice(0, 10)), y: Number(line.slice(10, 20)), z: Number(line.slice(20, 30)), symbol: line.slice(31, 34).trim(), charge: formal.get(i) ?? 0,
    // Those it leaves out are zero. With none at all, none were worked out.
    ...(partial.size === 0 ? {} : { partial: partial.get(i) ?? 0 }),
  }));
  if (atoms.length !== many || atoms.some((atom) => bySymbol(atom.symbol) === undefined || !Number.isFinite(atom.x))) throw new Error('That structure is damaged.');
  return {
    name, atoms, shape,
    bonds: lines.slice(at + 1 + many, at + 1 + many + bonds).map((line) => {
      const order = Number(line.slice(6, 9));
      return { a: Number(line.slice(0, 3)) - 1, b: Number(line.slice(3, 6)) - 1, order: (order === 2 || order === 3 ? order : 1) as 1 | 2 | 3 };
    }),
    ...(atoms.length > 1 && atoms.every((atom) => atom.z === 0) && /\d2D\s*$/m.test(lines.slice(0, 3).join('\n')) ? { flat: true } : {}),
  };
}

/** The first model of a PDB file. Bonds are not in it, and are drawn where atoms are near enough. */
export function readPdb(text: string, name: string, shape: Source): Molecule {
  const folded = new Map<string, 'helix' | 'sheet'>();
  const atoms: Atom[] = [];
  const mark = (chain: string, from: number, to: number, fold: 'helix' | 'sheet') => {
    for (let i = from; i <= to; i += 1) folded.set(`${chain}${i}`, fold);
  };
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('HELIX')) mark(line[19] ?? '', Number(line.slice(21, 25)), Number(line.slice(33, 37)), 'helix');
    else if (line.startsWith('SHEET')) mark(line[21] ?? '', Number(line.slice(22, 26)), Number(line.slice(33, 37)), 'sheet');
    else if (line.startsWith('ENDMDL')) break;
    else if (/^(?:ATOM  |HETATM)/.test(line)) {
      // One of two places an atom was seen in is enough, and water is a crowd.
      if (!/[ A1]/.test(line[16] ?? ' ') || line.slice(17, 20) === 'HOH') continue;
      const raw = line.slice(76, 78).trim() || line.slice(12, 14).trim().replace(/\d/g, '');
      const symbol = raw.charAt(0) + raw.slice(1).toLowerCase();
      if (bySymbol(symbol) === undefined) continue;
      const residue = `${line[21] ?? ''}${Number(line.slice(22, 26))}`;
      atoms.push({ symbol, x: Number(line.slice(30, 38)), y: Number(line.slice(38, 46)), z: Number(line.slice(46, 54)), charge: 0, residue: `${line.slice(17, 20).trim()} ${residue}`, name: line.slice(12, 16).trim(), fold: folded.get(residue) ?? 'coil' });
    }
  }
  if (atoms.length === 0) throw new Error('There are no atoms in that.');
  return { name, atoms, bonds: nearBonds(atoms), shape, protein: true };
}

/** Atoms no further apart than their two radii and a little are bonded. */
export function nearBonds(atoms: readonly Atom[], slack = 0.4): Bond[] {
  const cell = 2.6;
  const grid = new Map<string, number[]>();
  const key = (x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  const bonds: Bond[] = [];
  atoms.forEach((atom, i) => {
    const mine = (bySymbol(atom.symbol)?.covalent ?? 150) / 100;
    for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) for (let dz = -1; dz <= 1; dz += 1) {
      for (const j of grid.get(key(atom.x + dx * cell, atom.y + dy * cell, atom.z + dz * cell)) ?? []) {
        const other = atoms[j] as Atom;
        const away = Math.hypot(atom.x - other.x, atom.y - other.y, atom.z - other.z);
        if (away > 0.4 && away < mine + (bySymbol(other.symbol)?.covalent ?? 150) / 100 + slack) bonds.push({ a: j, b: i, order: 1 });
      }
    }
    const here = key(atom.x, atom.y, atom.z);
    const list = grid.get(here);
    if (list === undefined) grid.set(here, [i]);
    else list.push(i);
  });
  return bonds;
}
export function neighbours(molecule: Pick<Molecule, 'atoms' | 'bonds'>): number[][] {
  const near: number[][] = molecule.atoms.map(() => []);
  for (const { a, b } of molecule.bonds) {
    near[a]?.push(b);
    near[b]?.push(a);
  }
  return near;
}
