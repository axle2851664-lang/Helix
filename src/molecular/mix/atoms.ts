import type { Molecule } from '../molecule.js';
import { CannotSimulate, parted, type Substance } from '../md/plan.js';
import { chainNamed } from '../polymers.js';
import { densityOf, solventOf, type Part } from './parts.js';

export interface Shapes { /** From how its atoms are joined. */ readonly smiles: (smiles: string, name: string) => Promise<Molecule>; /** Looked up, by name. */ readonly find: (name: string) => Promise<Substance> }
const weight = (one: Substance) => one.pieces.reduce((sum, piece) => sum + piece.atoms.length, 0);

/**
 * The mix as a box of atoms: the most of its solids, and all of its liquids round
 * it in about the shares that they are in. Its other solids are left out, and
 * that is said.
 */
export async function asAtoms(parts: readonly Part[], { smiles, find }: Shapes): Promise<{ guest: Substance; medium: Substance; left: readonly string[] }> {
  const shaped = async (one: Part): Promise<Substance> => {
    const solvent = solventOf(one.name);
    if (solvent !== null && solvent[2] !== '' && one.name.toLowerCase() !== 'water') return { name: one.name, pieces: [await smiles(solvent[2], one.name)], state: 'l', density: densityOf(one), notes: [], source: { origin: 'theory', name: 'its known structure' } };
    const chain = one.kind === 'solid' ? chainNamed(one.material.chain ?? one.material.name) : null;
    if (chain !== null) return { name: one.name, pieces: parted(await smiles(chain.smiles, chain.name)), state: 's', density: null, wet: chain.wet, source: { origin: 'theory', name: 'its known repeating unit' }, notes: [`${one.name} is a chain thousands of units long, so this uses ${chain.piece}.`] };
    return find(one.name);
  };
  const liquids = parts.filter((one) => one.kind === 'liquid' && one.share > 0.04).slice(0, 3);
  const solids = parts.filter((one) => one.kind === 'solid' || one.kind === 'powder');
  const gases = parts.filter((one) => one.kind === 'gas');
  const ground = liquids.length > 0 ? liquids : gases.slice(0, 1);
  const main = solids[0] ?? (ground.length > 1 ? undefined : gases[1]);
  if (ground.length === 0 && solids.length < 2) throw new CannotSimulate('There is only one thing in it, so there is nothing to watch it meet.');
  const around = await Promise.all((ground.length === 0 ? solids.slice(1, 2) : ground).map(shaped));
  // Two liquids by themselves: a few of the less in the more.
  const lone = main === undefined ? around.pop() : undefined;
  const guest = main === undefined ? lone! : await shaped(main);
  if (around.length === 1) return { guest, medium: around[0]!, left: solids.slice(main === undefined ? 0 : ground.length === 0 ? 2 : 1).map((one) => one.name) };
  // So many molecules of each as there would be, in the smallest whole numbers that come near.
  const mass = (one: Substance) => one.pieces.reduce((sum, piece) => sum + piece.atoms.reduce((all, atom) => all + (({ H: 1, C: 12, N: 14, O: 16, Cl: 35.5, S: 32 } as Record<string, number>)[atom.symbol] ?? 20), 0), 0);
  const moles = around.map((one, i) => ground[i]!.share / mass(one));
  const least = Math.min(...moles);
  const counts = moles.map((one) => Math.max(1, Math.min(4, Math.round(one / least))));
  const pieces = around.flatMap((one, i) => Array.from({ length: counts[i]! }, () => one.pieces).flat()).sort((a, b) => b.atoms.length - a.atoms.length);
  const volume = ground.reduce((sum, one) => sum + one.share / densityOf(one), 0);
  const medium: Substance = { name: around.map((one, i) => (i === 0 ? one.name : one.name.toLowerCase())).join(' and '), pieces, state: 'l', density: ground.reduce((sum, one) => sum + one.share, 0) / volume, notes: [], source: around[0]!.source };
  if (weight(medium) > 250) throw new CannotSimulate('Its liquids are too large to follow together.');
  return { guest, medium, left: solids.slice(1).map((one) => one.name) };
}
