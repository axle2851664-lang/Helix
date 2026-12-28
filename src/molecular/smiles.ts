import { readSdf, type Molecule, type Source } from './molecule.js';

/**
 * A shape worked out here, from the letters that say how the atoms are joined.
 *
 * PubChem has no three-dimensional record for a great many things: anything too
 * large, anything that is a piece of a polymer, and most of what other
 * databases know. OpenChemLib puts the atoms where a torsion search and the
 * MMFF94 force field say they go, which is a computed shape and not a measured
 * one. It is said to be so wherever it is shown.
 */
export interface Built { readonly molfile: string; readonly energy: number | null }

/**
 * Whether this is Node, where the tables are read off the disk.
 *
 * Not "is there a window": this runs in a worker, where there is none either,
 * and asking that sent the browser down the Node path and broke every shape it
 * tried to work out. Node is Node by its own name.
 */
export const inNode = (): boolean => typeof process !== 'undefined' && typeof process.versions?.node === 'string' && typeof (globalThis as { importScripts?: unknown }).importScripts === 'undefined';

type Lib = typeof import('openchemlib');
let library: Promise<Lib> | null = null;
/** Loaded once, and only when something actually needs a shape built. */
async function openchemlib(): Promise<Lib> {
  library ??= (async () => {
    const lib = await import('openchemlib');
    // Its tables of torsions and force field parameters are a megabyte, and are
    // fetched from this app's own files rather than from anybody's network.
    if (inNode()) lib.Resources.registerFromNodejs();
    else {
      const url = (await import('../../node_modules/openchemlib/dist/resources.json?url')).default;
      await lib.Resources.registerFromUrl(url);
    }
    return lib;
  })().catch((error: unknown) => {
    library = null;
    throw error;
  });
  return library;
}

export async function fromSmiles(smiles: string): Promise<Built> {
  const { Molecule, ConformerGenerator, ForceFieldMMFF94 } = await openchemlib();
  const flat = Molecule.fromSmiles(smiles);
  if (flat.getAllAtoms() > 160) throw new Error('That molecule is too large for me to work a shape out for.');
  const made = new ConformerGenerator(0x5eed).getOneConformerAsMolecule(flat);
  if (made === null) throw new Error('I could not find a shape for that molecule that does not run into itself.');
  let energy: number | null = null;
  try {
    const field = new ForceFieldMMFF94(made, 'MMFF94');
    field.minimise({ maxIts: 300 });
    energy = Math.round(field.getTotalEnergy());
  } catch {
    // Its parameters do not cover every element. The shape still stands.
    energy = null;
  }
  return { molfile: made.toMolfile(), energy };
}

export const BUILT: Source = {
  origin: 'computed',
  name: 'worked out here from its SMILES (OpenChemLib, MMFF94)',
  note: 'A shape a program found for it, not one anybody has measured. The way the molecule can turn about its single bonds means there are many such shapes; this is one of them.',
};
export const builtMolecule = (molfile: string, name: string, url?: string): Molecule => readSdf(molfile, name, url === undefined ? BUILT : { ...BUILT, url });
