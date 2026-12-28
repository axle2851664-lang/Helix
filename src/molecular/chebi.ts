import { VictorError } from '../core/VictorError.js';
import type { WebTransport } from '../web/types.js';
import type { Fact } from './pubchem.js';
import type { Source } from './molecule.js';

/**
 * ChEBI, at the European Bioinformatics Institute.
 *
 * It knows a great many things PubChem's compound records do not, because it
 * is willing to have an entry for something that is not one molecule: xanthan
 * gum, carrageenan, pectin. It also says what a thing is *for*, as roles, and
 * marks which of those are applications.
 */
const HOME = 'https://www.ebi.ac.uk';
export interface ChebiEntry {
  readonly id: number;
  readonly accession: string;
  readonly name: string;
  readonly definition: string | null;
  readonly formula: string | null;
  readonly mass: number | null;
  readonly smiles: string | null;
  readonly inchi: string | null;
  readonly also: readonly string[];
  /** What it is used as: "food thickening agent", "non-steroidal anti-inflammatory drug". */
  readonly uses: readonly string[];
  /** What it does in a living thing. */
  readonly roles: readonly string[];
  readonly url: string;
}
type Json = Record<string, unknown>;
const list = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]) : []);
/** Its names and definitions are written for a web page, with italics in them. */
const text = (value: unknown): string | null => {
  const said = typeof value === 'string' ? value.replace(/<[^>]+>/g, '').trim() : '';
  return said === '' ? null : said;
};

export class Chebi {
  readonly #transport: WebTransport;
  readonly #known = new Map<string, Promise<ChebiEntry | null>>();
  constructor(transport: WebTransport) {
    this.#transport = transport;
  }
  unavailable(): string | null {
    return this.#transport.unavailableReason();
  }
  async #get(path: string): Promise<string | null> {
    const blocked = this.#transport.unavailableReason();
    if (blocked !== null) throw new VictorError('PROVIDER_UNREACHABLE', 'I can only look things up from the desktop app.', { technical: blocked });
    const { status, body } = await this.#transport.fetch(`${HOME}/chebi/backend/api/public/${path}`);
    return status === 404 ? null : status >= 300 ? null : body;
  }

  /** The best match for a name, with everything ChEBI holds about it. */
  find(name: string): Promise<ChebiEntry | null> {
    const words = name.trim().toLowerCase();
    const known = this.#known.get(words);
    if (known !== undefined) return known;
    const asked = this.#look(words);
    this.#known.set(words, asked);
    asked.catch(() => this.#known.delete(words));
    return asked;
  }
  async #look(name: string): Promise<ChebiEntry | null> {
    const found = await this.#get(`es_search/?term=${encodeURIComponent(name)}&size=5`);
    if (found === null) return null;
    const hits = list((JSON.parse(found) as { results?: Json[] }).results);
    /*
      Its own name, and not something that merely mentions it.

      Not by the letter, though: ChEBI files copper sulfate under "copper(2+)
      sulfate", and a name that begins differently is still the same substance.
      Every word of what was asked has to be in the name, and the fewer other
      words the better.
    */
    const words = (said: string) => said.toLowerCase().split(/[^a-z0-9]+/i).filter((one) => one !== '');
    const asked = words(name);
    const score = (one: Json) => {
      const source = (one['_source'] ?? {}) as Json;
      const said = (text(source['name']) ?? '').toLowerCase();
      const mine = words(said);
      if (said === name) return 1_000;
      const all = asked.every((word) => mine.includes(word));
      return (all ? 200 - Math.min(90, (mine.length - asked.length) * 20) : 0) + Number(source['stars'] ?? 0);
    };
    const best = hits.map((one) => ({ one, score: score(one) })).sort((a, b) => b.score - a.score)[0];
    if (best === undefined || best.score < 100) return null;
    const id = Number(best.one['_id']);
    const body = await this.#get(`compound/${id}/`);
    if (body === null) return null;
    const record = JSON.parse(body) as Json;
    const data = (record['chemical_data'] ?? {}) as Json;
    const structure = (record['default_structure'] ?? {}) as Json;
    const roles = list(record['roles_classification']);
    const named = (one: Json) => text(one['name']);
    return {
      id, accession: text(record['chebi_accession']) ?? `CHEBI:${id}`, name: text(record['name']) ?? name, definition: text(record['definition']),
      formula: text(data['formula']), mass: Number.isFinite(Number(data['mass'])) ? Number(data['mass']) : null, smiles: text(structure['smiles']), inchi: text(structure['standard_inchi']),
      also: list((record['names'] as Json | undefined)?.['SYNONYM']).map(named).filter((one) => one !== null).slice(0, 6),
      uses: roles.filter((one) => one['application'] === true).map(named).filter((one) => one !== null).slice(0, 8),
      roles: roles.filter((one) => one['application'] !== true).map(named).filter((one) => one !== null).slice(0, 8),
      url: `${HOME}/chebi/searchId.do?chebiId=CHEBI:${id}`,
    };
  }
}

export const chebiSource = (entry: ChebiEntry): Source => ({ origin: 'database', name: 'ChEBI', url: entry.url });
export function chebiFacts(entry: ChebiEntry): Fact[] {
  const source = chebiSource(entry);
  return [
    ...(entry.definition === null ? [] : [{ what: 'Description', value: entry.definition.replace(/<[^>]+>/g, ''), source }]),
    ...(entry.uses.length === 0 ? [] : [{ what: 'Used for', value: entry.uses.join(', '), source }]),
    ...(entry.roles.length === 0 ? [] : [{ what: 'Its part in living things', value: entry.roles.join(', '), source }]),
  ];
}
