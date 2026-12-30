import { commonOf, degrees } from '../compare.js';
import { groupsIn, rings } from '../groups.js';
import type { Subject } from '../Lab.js';
import { countAtoms, massOf } from '../molecule.js';
import { chainNamed } from '../polymers.js';

/**
 * What there is about a substance that could matter to somebody who wants to use
 * it. Everything is read off its structure or its record. Null is not known,
 * and is not reasoned from.
 */
export interface Traits {
  readonly name: string;
  readonly symbols: ReadonlySet<string>;
  readonly kind: 'element' | 'metal' | 'salt' | 'network' | 'chain' | 'molecule' | 'unknown';
  readonly mass: number | null;
  readonly aromatic: number;
  /** The most aromatic rings that share an edge with one another. */
  readonly fused: number;
  readonly doubles: number;
  readonly gives: number;
  readonly takes: number;
  readonly acids: number;
  readonly amines: number;
  readonly groups: ReadonlySet<string>;
  readonly hydrocarbon: boolean;
  readonly logP: number | null;
  readonly melts: number | null;
  readonly boils: number | null;
  readonly density: number | null;
  readonly water: string | null;
  readonly flammable: boolean;
  readonly toxic: string | null;
  /** From the quantum calculation, where one has been done. */
  readonly gap: number | null;
}
export function traitsOf(subject: Subject, gap: number | null = null): Traits {
  const { molecule, element, compound } = subject;
  const common = commonOf(subject);
  const facts = subject.facts ?? [];
  const said = (what: string) => facts.filter((one) => one.what === what).map((one) => one.value);
  const chain = chainNamed(subject.title);
  const counts = countAtoms(molecule?.atoms.map((one) => one.symbol) ?? []);
  const symbols = new Set(counts.keys());
  const ionic = molecule?.lattice !== undefined && molecule.atoms.some((one) => one.charge !== 0);
  const groups = molecule === null ? [] : groupsIn(molecule);
  const loops = molecule === null || molecule.lattice !== undefined || molecule.protein === true || molecule.atoms.length > 400 ? [] : rings(molecule);
  const flat = loops.filter((ring) => groups.some((one) => one.name === 'aromatic ring' && one.atoms.length === ring.length && ring.every((i) => one.atoms.includes(i))));
  const fused = flat.reduce((most, ring) => { const joined = new Set([ring]); for (let grown = true; grown;) { grown = false; for (const other of flat) if (!joined.has(other) && [...joined].some((had) => had.filter((i) => other.includes(i)).length >= 2)) { joined.add(other); grown = true; } } return Math.max(most, joined.size); }, 0);
  const near = (i: number) => (molecule?.bonds ?? []).flatMap((bond) => (bond.a === i ? [bond.b] : bond.b === i ? [bond.a] : []));
  const hazards = [...said('Hazard'), common?.care ?? ''].join(' ');
  const heat = (value: string | null | undefined) => degrees(value ?? null);
  return {
    name: subject.title, symbols,
    kind: element !== null ? (/metal(?!loid)/i.test(element.kind) && element.kind !== 'Nonmetal' || /Lanthanide|Actinide/.test(element.kind) ? 'metal' : 'element') : chain !== null ? 'chain' : ionic ? 'salt' : molecule?.lattice !== undefined ? 'network' : molecule === null ? 'unknown' : 'molecule',
    mass: compound?.mass ?? (molecule === null || molecule.lattice !== undefined ? element?.mass ?? null : massOf(counts)),
    aromatic: flat.length, fused, doubles: (molecule?.bonds ?? []).filter((one) => one.order === 2).length,
    gives: compound?.donors ?? (molecule?.lattice !== undefined ? 0 : (molecule?.atoms ?? []).filter((one, i) => one.symbol === 'H' && near(i).some((j) => ['O', 'N'].includes(molecule!.atoms[j]!.symbol))).length),
    takes: compound?.acceptors ?? (molecule?.atoms ?? []).filter((one) => ['O', 'N'].includes(one.symbol)).length,
    acids: groups.filter((one) => /carboxylic acid|carboxylate|phosphate|sulfonyl/.test(one.name)).length, amines: groups.filter((one) => one.name === 'amine').length,
    groups: new Set(groups.map((one) => one.name)), hydrocarbon: symbols.size > 0 && [...symbols].every((one) => one === 'C' || one === 'H') && symbols.has('H'),
    logP: compound?.xlogp ?? null,
    melts: element?.melt != null ? element.melt - 273.15 : heat(common?.melts) ?? heat(said('Melting Point')[0]), boils: element?.boil != null ? element.boil - 273.15 : heat(common?.boils) ?? heat(said('Boiling Point')[0]), density: element?.density ?? heat(said('Density')[0]),
    water: common?.water ?? null, flammable: /flammable/i.test(hazards), toxic: /cancer|fatal|toxic|poison|genetic defects|unborn/i.exec(hazards) === null ? null : (hazards.split(/[.;]/).find((one) => /cancer|fatal|toxic|poison|genetic defects|unborn/i.test(one)) ?? '').trim(), gap,
  };
}
