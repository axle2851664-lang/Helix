import type { Builder } from './build.js';
import { degrees } from './compare.js';
import type { Subject } from './Lab.js';
import { CannotSimulate, parted, stateOf, type State, type Substance } from './md/plan.js';
import { chainNamed } from './polymers.js';
import { partsOf } from './scene.js';
import { mended } from './spelling.js';
import { inWater, readSpecies } from './species.js';

/**
 * Turning a name into something with atoms in it that can be put in a box.
 *
 * In order: what is known here, then the databases, and last a stand-in. Honey
 * is not a molecule and no database has a structure for it, but it is mostly
 * fructose, and fructose has one. The model is asked only for a name, and the
 * structure always comes from a database, so none is ever made up.
 */
export interface Finding { readonly substance: Substance; readonly spelt: string | null }
export interface Places {
  readonly look: (name: string) => Promise<Subject>;
  readonly here: (name: string) => Subject | null;
  readonly builder: Builder;
  /** The one compound that a mixture is mostly made of, by name. Null when it is not a substance at all. */
  readonly standIn?: (name: string) => Promise<string | null>;
}
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export async function find(asked: string, places: Places): Promise<Finding> {
  const name = asked.trim().replace(/^(?:some |an? |the |pure |liquid |solid )+/i, '').replace(/ (?:gas|liquid|powder|crystals?)$/i, '');
  const right = mended(name) ?? name;
  const spelt = right.toLowerCase() === name.toLowerCase() ? null : right.toLowerCase();
  return { substance: await one(right, places, true), spelt };
}
async function one(name: string, places: Places, mayStand: boolean): Promise<Substance> {
  const chain = chainNamed(name);
  if (chain !== null) {
    const molecule = await places.builder.molecule(chain.smiles, chain.name);
    const pieces = parted(molecule);
    const { state, density } = stateOf(chain.name, pieces, 's');
    return { name: chain.name, pieces, state, density, wet: chain.wet, source: { origin: 'theory', name: 'its known repeating unit' }, notes: [`${chain.name} is ${/molecule|parts/.test(chain.piece) ? 'a mixture' : 'a chain thousands of units long'}, so this uses ${chain.piece}.`] };
  }
  const species = readSpecies(name);
  if (species !== null) {
    const pieces = partsOf(species);
    if (pieces !== null) {
      if (pieces.length === 1 && pieces[0]?.atoms.length === 1 && pieces[0].atoms[0]?.charge === 0 && !/^(?:helium|neon|argon|krypton|xenon)$/.test(species.name)) throw new CannotSimulate(`${capital(species.name)} is a solid of single atoms held by all their electrons at once, and I have no good numbers for how it pushes and pulls on other things.`);
      const told: State | null = species.ions !== null ? 's' : species.state === 'aq' ? 'l' : species.state;
      const { state, density } = stateOf(species.name, pieces, told);
      const hidden = species.ions !== null && inWater(species).state === 's' ? ['By the usual rules this one hardly dissolves in water.'] : [];
      return { name: capital(species.name), pieces, state, density, notes: hidden, source: { origin: 'theory', name: 'its known structure' } };
    }
  }
  const got = places.here(name) ?? (await places.look(name).catch(() => null));
  if (got?.molecule != null && got.molecule.flat !== true && got.molecule.protein !== true && got.molecule.lattice === undefined) {
    const pieces = parted(got.molecule);
    const says = (what: string) => degrees(got.facts?.find((fact) => fact.what === what)?.value);
    const [melts, boils] = [says('Melting Point'), says('Boiling Point')];
    const { state, density, guessed } = stateOf(got.title, pieces, boils != null && boils < 20 ? 'g' : melts != null ? (melts > 25 ? 's' : 'l') : null);
    return { name: capital(got.title.replace(/^D-/, '')), pieces, state, density, source: got.molecule.shape, notes: guessed ? [`I did not find what state ${got.title.toLowerCase()} is in at room temperature, so I took it as a ${state === 's' ? 'solid' : 'liquid'} from its size.`] : [] };
  }
  if (mayStand && places.standIn !== undefined) {
    const other = await places.standIn(name).catch(() => null);
    if (other !== null && other.toLowerCase() !== name.toLowerCase()) {
      // What all of the stand-in does in water is not what the mixture does.
      const { wet: _, ...made } = await one(other, places, false);
      return { ...made, name: capital(name), notes: [`${capital(name)} is a mixture, or has no structure on record. It is stood in for by ${other.toLowerCase()}, which the AI model picked as its main part. The structure itself is a real one, from ${made.source.name}.`, ...made.notes] };
    }
  }
  throw new CannotSimulate(got === null ? `I could not find what "${name}" is made of in PubChem or ChEBI, so there is nothing I can honestly simulate.` : `${got.title} is on record, but not with a shape I can simulate.${got.trouble === undefined ? '' : ` ${got.trouble}`}`);
}
