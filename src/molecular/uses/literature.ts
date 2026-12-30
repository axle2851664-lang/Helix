import type { WebTransport } from '../../web/types.js';
import type { Field } from './fields.js';

/**
 * Peer-reviewed papers, from Europe PMC, which has no key and no charge.
 *
 * Counting them is worse than useless. "Caffeine" and "aircraft" have two papers,
 * and one is a man's psychosis. So each is read as far as its abstract, and is
 * only kept where one sentence speaks of both the thing and the use; and one that
 * is about getting rid of the thing, or finding it, is kept apart from one that
 * is about using it.
 */
export interface Paper {
  readonly title: string;
  readonly by: string;
  readonly where: string;
  readonly year: number;
  readonly cited: number;
  readonly url: string;
  readonly review: boolean;
  readonly trial: boolean;
  /** The sentence that has both in it, in its authors' words. */
  readonly says: string;
  readonly part: 'uses it' | 'uses something made from it' | 'about it as a problem';
  /** Both are in its very title, so it is what the paper is about. */
  readonly central: boolean;
}
export interface Literature { readonly papers: readonly Paper[]; /** That have both in them somewhere. Not a measure of anything by itself. */ readonly matching: number; /** Of those, since the last few years. */ readonly recent: number; readonly asked: string }
const AT = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search';
type Json = Record<string, unknown>;
const plain = (text: unknown) => String(text ?? '').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
const quoted = (all: readonly string[]) => all.map((one) => `"${one.replace(/["\\]/g, '')}"`).join(' OR ');
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The thing is what is being got rid of, found, measured or suffered from. */
const DONE_TO = '(?:remov\\w+|detect\\w*|sens(?:ors?|ing)|degrad\\w+|monitor\\w*|measur\\w+|determin\\w+|quantif\\w+|exposure|toxicity|detoxif\\w+|poisoning|contaminat\\w+|remediation|eliminat\\w+|oxidation|reforming|intoxication|biodegradation|biofilt\\w+|filtration|emissions?|conversion|carcinogens?|pollut\\w+)';
const against = (name: string) => new RegExp(`${DONE_TO}(?: \\w+){0,3} (?:of|to|from|by|for|such as|evaluating)?\\s*(?:[\\w-]+[ ,]+){0,5}(?:${name})|(?:${name})[ -](?:\\w+[ -]){0,2}(?:${DONE_TO}|induced (?:toxicity|injury|damage))`, 'i');
/**
 * Its name, and not a piece of a longer one. "Polyvinyl alcohol" is not alcohol,
 * and a "benzene dicarboxylate" is not benzene.
 */
const spoken = (name: string) => new RegExp(`(?<![a-z0-9)\\]-]|yl |poly |poly\\()(?:${name})(?![a-z]|-(?:[a-z]*(?:ate|ide|yl|ene)\\b)|\\s\\w*(?:phthalate|oxylate|sulfonate|glycol|acrylate|succinate|furanoate|imine|oxide)\\b)`, 'i');
/**
 * The sentence says that the one is for the other, and does not only have both in
 * it. "Paracetamol-caffeine tablets, with a placebo light-emitting diode" has
 * both, and says nothing of caffeine in electronics.
 */
const links = (name: string, told: RegExp, sentence: string): boolean => {
  const at = new RegExp(spoken(name).source, 'ig');
  const term = new RegExp(told.source, 'ig');
  const [names, terms] = [[...sentence.matchAll(at)].map((one) => [one.index, one.index + one[0].length] as const), [...sentence.matchAll(term)].map((one) => [one.index, one.index + Math.max(one[0].length, 1)] as const)];
  const forward = /\b(?:as|for|in|into|used|uses?|based|acts?|acting|serves?|improv\w+|enhanc\w+|increas\w+|additives?|treat\w*|inhibit\w*|reduc\w*|slow\w*|prevent\w*|suppress\w*|promot\w+|protect\w*|lower\w*|kill\w*|effects? on|against|applications?|agents?|provid\w+|exhibit\w*|show\w*|solvent|electrolyte|film|hydrogels?)\b/i;
  const backward = /\b(?:using|used|based on|containing|contain\w*|of|by|from|comprising|made|with added|employ\w*|includ\w+|such as|like|exclusively|solvents?|additives?)\b/i;
  return names.some(([a, b]) => terms.some(([c, d]) => (c >= b ? c - b < 80 && (c - b < 14 || forward.test(sentence.slice(b, c))) : a >= d && a - d < 60 && (a - d < 14 || backward.test(sentence.slice(d, a)))) && !/placebo|control group/i.test(sentence.slice(Math.min(a, c), Math.max(b, d)))));
};
export function readPapers(body: string, names: readonly string[], field: Pick<Field, 'told' | 'loose'>): { papers: Paper[]; count: number } {
  const all = JSON.parse(body) as { hitCount?: number; resultList?: { result?: Json[] } };
  const name = names.map(escaped).join('|');
  const made = new RegExp(`(?:${name})[ -](?:derived|based (?:carbon|derivative)|derivatives?|analog(?:ue)?s?|grafted|modified|inspired)|(?:grafted|modified|recycled|waste|cracking of|pyrolysis of|co-fed with|derived from|derivatives? of|analog(?:ue)?s? of|polymerization of|grafted (?:on|onto))\\s+(?:\\w+ ){0,2}(?:${name})`, 'i');
  const [is, wrong] = [spoken(name), against(name)];
  const papers = (all.resultList?.result ?? []).flatMap((one): Paper[] => {
    const [title, abstract] = [plain(one['title']), plain(one['abstractText'])];
    const kinds = ((one['pubTypeList'] as { pubType?: string[] } | undefined)?.pubType ?? []).join(' ').toLowerCase();
    if (/retract|erratum|comment|patent/.test(kinds) || one['source'] === 'PAT' || title === '') return [];
    const sentences = [title, ...abstract.split(/(?<=[.!?])\s+(?=[A-Z])/)];
    const says = sentences.slice(1).filter((each) => is.test(each) && field.told.test(each) && (field.loose === true || links(name, field.told, each))).sort((a, b) => Number(/conclu|suggest|show|demonstrat|promising|improv|effective/i.test(b)) - Number(/conclu|suggest|show|demonstrat|promising|improv|effective/i.test(a)))[0] ?? (is.test(title) && field.told.test(title) ? title : undefined);
    if (says === undefined) return [];
    const doi = plain(one['doi']);
    const by = plain(one['authorString']).split(', ');
    const journal = (one['journalInfo'] as { journal?: { title?: string } } | undefined)?.journal?.title;
    return [{ title: title.replace(/\.$/, ''), by: by.length > 1 ? `${by[0]} et al.` : (by[0] ?? '').replace(/\.$/, ''), where: plain(journal ?? 'preprint').replace(/\.$/, ''), year: Number(one['pubYear']) || 0, cited: Number(one['citedByCount']) || 0,
      url: doi === '' ? `https://europepmc.org/article/${plain(one['source'])}/${plain(one['id'])}` : `https://doi.org/${doi}`, review: /review/.test(kinds), trial: /clinical trial|randomized/.test(kinds), says: says.length > 420 ? `${says.slice(0, 417)}\u2026` : says, part: wrong.test(title) || wrong.test(says) ? 'about it as a problem' : made.test(title) || made.test(says) ? 'uses something made from it' : 'uses it', central: is.test(title) && field.told.test(title) }];
  });
  return { papers, count: Number(all.hitCount) || 0 };
}
/** A paper about just this comes before a famous one that mentions it. */
const worth = (one: Paper) => (one.part === 'uses it' ? 4 : one.part === 'uses something made from it' ? 2 : 0) + (one.central ? 3 : 0) + (one.review ? 1 : 0) + Math.log10(one.cited + 1);
export class EuropePmc {
  readonly #transport: WebTransport;
  readonly #kept = new Map<string, Promise<Literature>>();
  readonly #year: () => number;
  constructor(transport: WebTransport, year: () => number = () => new Date().getFullYear()) { this.#transport = transport; this.#year = year; }
  unavailable(): string | null { return this.#transport.unavailableReason(); }
  async #ask(query: string, most: number, sort: string): Promise<string> {
    const { status, body } = await this.#transport.fetch(`${AT}?${new URLSearchParams({ query, format: 'json', resultType: 'core', pageSize: String(most), sort }).toString()}`);
    if (status !== 200) throw new Error(`Europe PMC answered ${status}.`);
    return body;
  }
  /** Of the thing by any of its names, and the use by any word that means only that. */
  about(names: readonly string[], field: Pick<Field, 'terms' | 'told' | 'id' | 'name' | 'loose'>, within: 'TITLE' | 'TITLE_ABS' = 'TITLE_ABS'): Promise<Literature> {
    const key = `${names.join()}|${field.id}|${field.name}`;
    const had = this.#kept.get(key);
    if (had !== undefined) return had;
    const both = `TITLE:(${quoted(names)}) AND ${field.loose === true ? field.terms.map((one) => `${within}:(${quoted([one])})`).join(' AND ') : `${within}:(${quoted(field.terms)})`} AND LANG:eng`;
    const made = Promise.all([this.#ask(both, 25, 'CITED desc'), this.#ask(both, 25, ''), this.#ask(`${both} AND FIRST_PDATE:[${this.#year() - 3} TO ${this.#year() + 1}]`, 1, '')]).then(([most, best, late]) => {
      const [a, b] = [readPapers(most, names, field), readPapers(best, names, field)];
      const papers = [...new Map([...a.papers, ...b.papers].map((one) => [one.url, one])).values()].sort((x, y) => worth(y) - worth(x));
      return { papers, matching: a.count, recent: readPapers(late, names, field).count, asked: both };
    });
    this.#kept.set(key, made);
    made.catch(() => this.#kept.delete(key));
    return made;
  }
  /** What it has been written about for, all told, by the reviews of it. */
  async reviews(names: readonly string[]): Promise<Literature> {
    // In the title, or it is an "application" to somebody's skin.
    const all = await this.about(names, { id: 'reviews', name: 'reviews', terms: ['applications', 'uses', 'industrial', 'properties and applications'], told: /applications|uses|industrial/i }, 'TITLE');
    return { ...all, papers: all.papers.filter((one) => one.central && !/topical|effects? of .* application/i.test(one.title)) };
  }
}
