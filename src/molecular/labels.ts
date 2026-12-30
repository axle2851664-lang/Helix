import { bySymbol } from './elements.js';
import { groupsIn } from './groups.js';
import { countAtoms, formulaOf, hill, readFormula, type Molecule } from './molecule.js';
import type { Term } from './reactions.js';

/**
 * What is written on a molecule, and where.
 *
 * Two halves. What there is to say depends on the molecule and is worked out
 * once. Where it goes depends on the eye and is worked out with every painting,
 * from the same positions that the atoms were drawn from, so a label cannot be
 * anywhere but at its atom.
 */
export type LabelMode = 'none' | 'symbols' | 'elements' | 'molecules' | 'bonds' | 'all';
export const LABEL_MODES: ReadonlyArray<readonly [LabelMode, string]> = [['none', 'Hide all labels'], ['symbols', 'Atom symbols'], ['elements', 'Element names'], ['molecules', 'Molecule names'], ['bonds', 'Bond information'], ['all', 'Everything']];
export type LabelKind = 'atom' | 'molecule' | 'group' | 'region' | 'bond';
export interface Label {
  readonly key: string;
  readonly kind: LabelKind;
  readonly text: string;
  /** Written instead when this atom is chosen. */
  readonly full?: string;
  /** It is in the middle of these, and goes where they go. */
  readonly atoms: readonly number[];
  readonly symbol?: string;
}
/** Some of the atoms that have a name of their own: one molecule of several, or one ion. */
export interface NamedPart { readonly name: string; readonly atoms: readonly number[]; readonly formula?: string }

const DOWN = '\u2080\u2081\u2082\u2083\u2084\u2085\u2086\u2087\u2088\u2089';
export const lowered = (formula: string): string => formula.replace(/\d/g, (one) => DOWN[Number(one)] as string);
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const chargeOf = (charge: number) => (charge === 0 ? '' : `${Math.abs(charge) > 1 ? Math.abs(charge) : ''}${charge > 0 ? '+' : '\u2212'}`);
const ORDERS = ['', 'single', 'double', 'triple'];

/** The separate things in it, by what is joined to what. A pull between ions is not a join. */
export function componentsOf(molecule: Pick<Molecule, 'atoms' | 'bonds'>): number[][] {
  const root = molecule.atoms.map((_, i) => i);
  const find = (i: number): number => { let at = i; while (root[at] !== at) at = root[at] = root[root[at] as number] as number; return at; };
  for (const { a, b, pull } of molecule.bonds) if (pull !== true) root[find(a)] = find(b);
  const all = new Map<number, number[]>();
  molecule.atoms.forEach((_, i) => { const at = find(i); const had = all.get(at); if (had === undefined) all.set(at, [i]); else had.push(i); });
  return [...all.values()];
}
const keyOf = (counts: ReadonlyMap<string, number>, charge: number) => `${hill(counts)}|${charge}`;
/** What each thing in a reaction is called, by what it is made of. */
export type Names = ReadonlyMap<string, string>;
export function namesFrom(terms: readonly Term[]): Names {
  const all = new Map<string, string>();
  for (const { of } of terms) {
    if (of.ions === null) { all.set(keyOf(of.counts, of.charge), of.name); continue; }
    // A salt is drawn as its ions, and each has its own name.
    for (const ion of [of.ions.cation, of.ions.anion]) all.set(keyOf(readFormula(ion.formula)?.counts ?? new Map(), ion.charge), /ion$/.test(ion.name) ? ion.name : `${ion.name} ion`);
  }
  return all;
}
/** Every separate thing in a picture, by name where there is one and by formula where there is not. */
export function partsIn(molecule: Pick<Molecule, 'atoms' | 'bonds'>, names: Names): NamedPart[] {
  return componentsOf(molecule).map((atoms) => {
    const all = atoms.map((i) => molecule.atoms[i]!);
    const counts = countAtoms(all.map((one) => one.symbol));
    const charge = all.reduce((sum, one) => sum + one.charge, 0);
    const formula = hill(counts);
    const only = all.length === 1 ? bySymbol(all[0]!.symbol)?.name.toLowerCase() : undefined;
    return { atoms, formula: `${formula}${chargeOf(charge)}`, name: names.get(`${formula}|${charge}`) ?? (only === undefined ? formula : charge === 0 ? `${only} atom` : `${only} ion`) };
  });
}

/** All that there is to say at this setting. */
export function labelsFor(molecule: Molecule, mode: LabelMode, more: { readonly title?: string; readonly formula?: string | null; readonly parts?: readonly NamedPart[]; readonly only?: (atom: number) => boolean } = {}): Label[] {
  if (mode === 'none') return [];
  const out: Label[] = [];
  const mine = more.only ?? (() => true);
  const wants = (...modes: LabelMode[]) => mode === 'all' || modes.includes(mode);
  if (wants('molecules')) {
    const parts = more.parts ?? (more.title === undefined ? [] : [{ name: more.title, atoms: molecule.atoms.map((_, i) => i), ...(more.formula === null ? {} : { formula: more.formula ?? (molecule.protein === true ? undefined : formulaOf(molecule)) }) } as NamedPart]);
    // One atom by itself says its own name already, unless only names were asked for.
    parts.forEach((one, i) => out.push({ key: `m${i}`, kind: 'molecule', atoms: one.atoms, text: `${cap(one.name)}${one.formula === undefined || one.formula === one.name || one.atoms.length === 1 ? '' : `  ${lowered(one.formula)}`}` }));
    if (more.parts === undefined) for (const [i, one] of groupsIn(molecule).entries()) out.push({ key: `g${i}`, kind: 'group', atoms: one.atoms, text: one.name });
    out.push(...regionsOf(molecule));
  }
  if (wants('symbols', 'elements')) molecule.atoms.forEach((atom, i) => {
    if (!mine(i)) return;
    const name = bySymbol(atom.symbol)?.name ?? atom.symbol;
    const charge = chargeOf(atom.charge);
    const full = `${name}${charge === '' ? '' : ` ${charge}`}`;
    out.push({ key: `a${i}`, kind: 'atom', atoms: [i], symbol: atom.symbol, text: mode === 'elements' ? full : `${atom.symbol}${charge}`, full });
  });
  if (wants('bonds')) molecule.bonds.forEach((bond, i) => {
    const [a, b] = [molecule.atoms[bond.a], molecule.atoms[bond.b]];
    if (a === undefined || b === undefined || !mine(bond.a)) return;
    const long = molecule.flat === true ? '' : `${Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z).toFixed(2)} \u00c5`;
    const kind = molecule.lattice !== undefined || bond.pull === true ? '' : ORDERS[bond.order] ?? '';
    out.push({ key: `b${i}`, kind: 'bond', atoms: [bond.a, bond.b], text: mode === 'all' ? long : [kind, long].filter((one) => one !== '').join(' ') });
  });
  return out.filter((one) => one.text !== '');
}
/** Stretches of a protein that hold one shape. Elsewhere the groups are the regions that matter. */
function regionsOf(molecule: Molecule): Label[] {
  if (molecule.protein !== true) return [];
  const out: Label[] = [];
  let run: { fold: string; atoms: number[] } | null = null;
  const close = () => { if (run !== null && run.fold !== 'coil' && run.atoms.length >= 4) out.push({ key: `r${out.length}`, kind: 'region', atoms: run.atoms, text: run.fold }); run = null; };
  molecule.atoms.forEach((atom, i) => {
    if (atom.fold === undefined) return;
    if (run === null || run.fold !== atom.fold || i - (run.atoms.at(-1) ?? i) > 60) { close(); run = { fold: atom.fold, atoms: [] }; }
    (run as { atoms: number[] }).atoms.push(i);
  });
  close();
  return out;
}

export interface Spot { readonly x: number; readonly y: number; /** Of the atom as drawn, in pixels. */ readonly r: number; /** From the eye, in angstroms. */ readonly deep: number; /** Pixels to an angstrom there. */ readonly scale?: number }
export interface Placed { readonly label: Label; readonly text: string; readonly x: number; readonly y: number; readonly wide: number; readonly size: number; readonly weight: number; /** On its atom, and not beside it. */ readonly inside: boolean }
export interface Room { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
const GAP = 4;
/** More than this at once cannot be read whatever is done, and the nearest are the ones that matter. */
const MOST = 700;
const RANK: Readonly<Record<LabelKind, number>> = { molecule: 0, region: 1, atom: 2, group: 3, bond: 4 };
/** Where each may go round its atom, best first. */
const ROUND: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, -1], [0, 1], [0.8, -0.8], [-0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]];

/**
 * Places for them, none over another. One that has no room is left out, nearest
 * first served, and comes back as the molecule turns or is come closer to. An
 * atom behind another is not labelled: it cannot be seen, and its letter would be
 * read as the one in front's.
 */
export class LabelPlacer {
  /** Where each was last time. Kept to while it still fits, or they would jump about. */
  #before = new Map<string, number>();
  place(labels: readonly Label[], spots: ReadonlyArray<Spot | null>, room: Room, measure: (text: string, size: number, weight: number) => number, chosen: ReadonlySet<number> = new Set(), solid = true): { placed: Placed[]; left: number; behind: number } {
    const boxes: Array<readonly [number, number, number, number]> = [];
    const cells = new Map<number, number[]>();
    const CELL = 64;
    const near = (l: number, t: number, r: number, b: number, each: (box: number) => boolean) => { for (let x = Math.floor(l / CELL); x <= Math.floor(r / CELL); x += 1) for (let y = Math.floor(t / CELL); y <= Math.floor(b / CELL); y += 1) for (const i of cells.get(x * 4096 + y) ?? []) if (each(i)) return true; return false; };
    const free = (l: number, t: number, r: number, b: number) => l >= room.left && r <= room.right && t >= room.top && b <= room.bottom && !near(l, t, r, b, (i) => { const box = boxes[i]!; return l < box[2] && r > box[0] && t < box[3] && b > box[1]; });
    const take = (l: number, t: number, r: number, b: number) => { boxes.push([l, t, r, b]); for (let x = Math.floor(l / CELL); x <= Math.floor(r / CELL); x += 1) for (let y = Math.floor(t / CELL); y <= Math.floor(b / CELL); y += 1) { const key = x * 4096 + y; const had = cells.get(key); if (had === undefined) cells.set(key, [boxes.length - 1]); else had.push(boxes.length - 1); } };
    const front = solid ? spots.map((one, i) => [one, i] as const).filter((one): one is readonly [Spot, number] => one[0] !== null && one[0].r > 5).sort((a, b) => a[0].deep - b[0].deep) : [];
    /** How near the eye the ball comes at a place, or null where the place is not on it. */
    const skin = (one: Spot, x: number, y: number) => { const d = one.r ** 2 - (one.x - x) ** 2 - (one.y - y) ** 2; return d <= 0 ? null : one.deep - Math.sqrt(d) / (one.scale ?? 40); };
    const open = (at: Spot, i: number, x: number, y: number) => { const mine = skin(at, x, y) ?? at.deep; return !front.some(([one, j]) => { if (j === i || Math.abs(one.x - x) > one.r || Math.abs(one.y - y) > one.r) return false; const other = skin(one, x, y); return other !== null && other < mine - 0.01; }); };
    /** Where on it something can be written and seen. Its middle if that shows, or else the part of it that does. */
    const showing = (at: Spot, i: number): readonly [number, number] | null => {
      if (open(at, i, at.x, at.y)) return [at.x, at.y];
      if (at.r < 9) return null;
      let best: readonly [number, number] | null = null;
      let most = 1;
      for (const out of [0.45, 0.7]) for (let k = 0; k < 12; k += 1) {
        const by = (k * Math.PI) / 6;
        const [x, y] = [at.x + Math.cos(by) * at.r * out, at.y + Math.sin(by) * at.r * out];
        // With room round it for a letter, and not a sliver.
        const seen = [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]].filter(([dx = 0, dy = 0]) => Math.hypot(x + dx - at.x, y + dy - at.y) < at.r && open(at, i, x + dx, y + dy)).length;
        if (seen > most) [best, most] = [[x, y], seen];
      }
      return most >= 4 ? best : null;
    };

    const seen: Array<{ label: Label; at: Spot; top: number; chosen: boolean; on: readonly [number, number] }> = [];
    let behind = 0;
    for (const label of labels) {
      const all = label.atoms.map((i) => spots[i]).filter((one): one is Spot => one != null);
      if (all.length === 0) continue;
      const mean = (k: 'x' | 'y' | 'deep') => all.reduce((sum, one) => sum + one[k], 0) / all.length;
      const at = { x: mean('x'), y: mean('y'), deep: mean('deep'), r: label.kind === 'atom' ? all[0]!.r : 0 };
      if (at.x < room.left - 40 || at.x > room.right + 40 || at.y < room.top - 40 || at.y > room.bottom + 40) continue;
      const mine = label.kind === 'atom' && chosen.has(label.atoms[0]!);
      const on = label.kind === 'atom' ? showing(all[0]!, label.atoms[0]!) : [at.x, at.y] as const;
      if (on === null && !mine) { behind += 1; continue; }
      seen.push({ label, at, on: on ?? [at.x, at.y], chosen: mine, top: label.kind === 'molecule' ? Math.max(...all.map((one) => one.y + one.r)) : 0 });
    }
    seen.sort((a, b) => Number(b.chosen) - Number(a.chosen) || RANK[a.label.kind] - RANK[b.label.kind] || a.at.deep - b.at.deep);
    const placed: Placed[] = [];
    const kept = new Map<string, number>();
    let left = Math.max(0, seen.length - MOST);
    for (const { label, at, on, chosen: mine, top } of seen.slice(0, MOST)) {
      const text = mine ? label.full ?? label.text : label.text;
      const size = label.kind === 'atom' ? Math.max(11.5, Math.min(17, at.r * 0.78)) : label.kind === 'molecule' ? 14 : 12;
      const weight = label.kind === 'bond' || label.kind === 'group' || label.kind === 'region' ? 500 : 650;
      const wide = measure(text, size, weight);
      const [w, h] = [wide / 2 + 2, size * 0.58 + 1];
      const put = (x: number, y: number, spot: number, inside: boolean) => { take(x - w, y - h, x + w, y + h); kept.set(label.key, spot); placed.push({ label, text, x, y, wide, size, weight, inside }); return true; };
      const fits = (x: number, y: number) => free(x - w, y - h, x + w, y + h);
      const had = this.#before.get(label.key);
      if (label.kind === 'atom' && wide < at.r * 1.75 && size < at.r * 1.9 && fits(on[0], on[1])) { put(on[0], on[1], -1, true); continue; }
      if (label.kind === 'molecule') {
        // Under it, and further under where there is something already.
        const spots2 = [0, 1, 2, 3, 4, 5].map((n) => top + h + 7 + n * (h * 2 + 3));
        const y = spots2.find((one) => fits(at.x, Math.min(one, room.bottom - h)));
        if (y !== undefined) put(at.x, Math.min(y, room.bottom - h), Math.max(0, spots2.indexOf(y)), false); else left += 1;
        continue;
      }
      const away = (i: number): readonly [number, number] => { const [dx, dy] = ROUND[i]!; const off = label.kind === 'atom' ? at.r + GAP : label.kind === 'bond' ? 9 : 2; return [at.x + dx * (off + (dx === 0 ? 0 : w)), at.y + dy * (off + (dy === 0 ? 0 : h))]; };
      const order = [had, ...(label.kind === 'atom' ? [] : [8]), ...ROUND.keys()];
      const can = (i: number | undefined): i is number => { if (i === undefined || i < 0) return false; const [x, y] = i === 8 ? [at.x, at.y] : away(i); return fits(x, y); };
      // Over nothing at all if it can be, and otherwise over an atom but never over another label.
      const bare = (i: number) => { const [x, y] = i === 8 ? [at.x, at.y] : away(i); return !front.some(([one, j]) => j !== label.atoms[0] && Math.abs(one.x - x) < w + one.r * 0.8 && Math.abs(one.y - y) < h + one.r * 0.8); };
      const where = label.kind === 'atom' ? order.find((i) => can(i) && bare(i)) ?? order.find(can) : order.find(can);
      if (where === undefined) { left += 1; continue; }
      const [x, y] = where === 8 ? [at.x, at.y] : away(where);
      put(x, y, where, false);
    }
    this.#before = kept;
    return { placed, left, behind };
  }
}
