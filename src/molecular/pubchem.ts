import type { WebTransport } from '../web/types.js';
import type { Record_ } from './real/learn.js';
import { VictorError } from '../core/VictorError.js';
import type { Source } from './molecule.js';

/**
 * PubChem, asked politely. It allows five questions a second and says "busy"
 * to anybody faster, so they are asked one at a time with a rest between, and
 * again after a while when it is busy. What it said is remembered.
 */
const HOME = 'https://pubchem.ncbi.nlm.nih.gov';
const REST_MS = 220;
/** Asked again while it says it is busy, and then left to somebody else. */
const TRIES = 3;
const FIELDS = 'Title,IUPACName,MolecularFormula,MolecularWeight,SMILES,InChI,InChIKey,Charge,XLogP,TPSA,HBondDonorCount,HBondAcceptorCount,RotatableBondCount';

export interface Compound {
  readonly cid: number;
  readonly title: string;
  readonly iupac: string | null;
  readonly formula: string;
  readonly mass: number;
  readonly smiles: string | null;
  readonly inchi: string | null;
  readonly inchikey: string | null;
  readonly charge: number;
  /** Worked out by PubChem's programs. */
  readonly xlogp: number | null;
  readonly tpsa: number | null;
  readonly donors: number | null;
  readonly acceptors: number | null;
  readonly turns: number | null;
  readonly url: string;
}
export interface Fact {
  readonly what: string;
  readonly value: string;
  readonly source: Source;
}

type Json = Record<string, unknown>;
const list = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]) : []);
const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const number = (value: unknown): number | null => (value === undefined || value === null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));

/** One value of a PubChem page as words. */
function words(value: Json | undefined): string | null {
  const strings = list(value?.['StringWithMarkup']).map((one) => text(one['String'])).filter((one) => one !== null);
  if (strings.length > 0) return strings.join('\n');
  const numbers = value?.['Number'];
  return Array.isArray(numbers) ? `${numbers.join(', ')}${text(value?.['Unit']) === null ? '' : ` ${String(value?.['Unit'])}`}` : null;
}

/** What is under the headings asked for, with who said it. */
export function readPage(body: string, headings: readonly string[], most: number, cid: number): Fact[] {
  const record = (JSON.parse(body) as { Record?: Json }).Record;
  const from = new Map(list(record?.['Reference']).map((one) => [one['ReferenceNumber'], one]));
  const found: Fact[] = [];
  const walk = (section: Json) => {
    const heading = String(section['TOCHeading'] ?? '');
    if (headings.includes(heading)) {
      const seen = new Set<string>();
      for (const one of list(section['Information'])) {
        const value = words(one['Value'] as Json | undefined)?.replace(/\s+/g, ' ').trim();
        if (value === undefined || value === '' || value.length > (heading.startsWith('Environmental') ? 2_500 : 400) || seen.size >= most || seen.has(value)) continue;
        seen.add(value);
        const by = from.get(one['ReferenceNumber']);
        const cited = list(one['Reference']).length > 0 ? String((one['Reference'] as unknown[])[0]) : undefined;
        const url = text(by?.['URL']) ?? `${HOME}/compound/${cid}`;
        found.push({ what: heading, value, source: { origin: 'database', name: text(by?.['SourceName']) ?? 'PubChem', url: url.startsWith('https://') ? url : `${HOME}/compound/${cid}`, ...(cited === undefined ? {} : { note: cited.slice(0, 300) }) } });
      }
    }
    for (const inner of list(section['Section'])) walk(inner);
  };
  for (const section of list(record?.['Section'])) walk(section);
  return found;
}

/**
 * How it is labelled as dangerous, by the record that most reports stand behind.
 *
 * The first will not do: a dye is filed under table salt, and came first, so
 * salt was said to damage eyes. How many agree is said as well.
 */
export function readHazards(body: string, cid: number): Fact[] {
  const record = (JSON.parse(body) as { Record?: Json }).Record;
  const from = new Map(list(record?.['Reference']).map((one) => [one['ReferenceNumber'], one]));
  const by = new Map<unknown, Json[]>();
  const walk = (section: Json) => {
    if (section['TOCHeading'] === 'GHS Classification') for (const one of list(section['Information'])) by.set(one['ReferenceNumber'], [...(by.get(one['ReferenceNumber']) ?? []), one]);
    for (const inner of list(section['Section'])) walk(inner);
  };
  for (const section of list(record?.['Section'])) walk(section);
  const named = (all: readonly Json[], name: string) => all.find((one) => one['Name'] === name)?.['Value'] as Json | undefined;
  const reports = (all: readonly Json[]) => Number(/(?:provided per|of) (\d+)/.exec(words(named(all, 'ECHA C&L Notifications Summary')) ?? '')?.[1] ?? 0);
  const best = [...by].filter(([, all]) => named(all, 'GHS Hazard Statements') !== undefined).sort((a, b) => reports(b[1]) - reports(a[1]))[0];
  if (best === undefined) return [];
  const [reference, all] = best;
  const many = reports(all);
  const source: Source = { origin: 'database', name: text(from.get(reference)?.['SourceName']) ?? 'PubChem', url: `${HOME}/compound/${cid}#section=GHS-Classification`, note: many > 0 ? `From ${many} reports by companies` : 'As reported to that agency' };
  const none = Number(/criteria for [<>]?\s*([\d.]+)%/.exec(words(named(all, 'Note')) ?? '')?.[1] ?? 0);
  const said = list(named(all, 'GHS Hazard Statements')?.['StringWithMarkup']).map((one) => /^H\d+\S*(?:\s*\(([^)]*%)\))?[^:]*:\s*([^[]+)/.exec(text(one['String']) ?? '')).filter((one) => one !== null)
    .map(([, share, what = '']) => `${what.trim()}${share === undefined ? '' : ` (${share.replace(/\s/g, '')} of reports)`}`);
  const word = words(named(all, 'Signal'));
  return [
    // A word that a few companies use is not the word for it.
    ...(word === null || none >= 50 ? [] : [{ what: 'Signal word', value: word, source }]),
    ...(none >= 50 || said.length === 0 ? [{ what: 'Hazard', value: none > 0 ? `Not classed as hazardous in ${none}% of reports` : 'Not classed as hazardous', source }] : []),
    ...[...new Set(said)].slice(0, 8).map((value) => ({ what: 'Hazard', value, source })),
  ];
}

const rank = ({ source }: Fact): number => (source.name === 'ChEBI' ? 0 : /OEHHA|Hazard|EPA|CDC/.test(source.name) ? 2 : 1);

export class PubChem {
  readonly #transport: WebTransport;
  readonly #wait: (ms: number) => Promise<void>;
  readonly #known = new Map<string, Promise<string | null>>();
  readonly #line: Array<{ readonly soon: boolean; readonly go: () => Promise<void> }> = [];
  #running = false;

  constructor(transport: WebTransport, wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); })) {
    this.#transport = transport;
    this.#wait = wait;
  }
  unavailable(): string | null {
    return this.#transport.unavailableReason();
  }

  /** Null for what it does not have. What somebody is waiting to see goes before what fills in the rest. */
  get(path: string, soon = false): Promise<string | null> {
    const known = this.#known.get(path);
    if (known !== undefined) return known;
    const asked = new Promise<string | null>((done, fail) => {
      const one = { soon, go: () => this.#ask(path).then(done, fail) };
      const before = soon ? this.#line.findIndex((each) => !each.soon) : -1;
      if (before === -1) this.#line.push(one);
      else this.#line.splice(before, 0, one);
    });
    void this.#run();
    this.#known.set(path, asked);
    // What failed may not the next time.
    asked.catch(() => this.#known.delete(path));
    if (this.#known.size > 200) this.#known.delete(this.#known.keys().next().value as string);
    return asked;
  }
  async #run(): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    for (let next = this.#line.shift(); next !== undefined; next = this.#line.shift()) {
      await next.go();
      await this.#wait(REST_MS);
    }
    this.#running = false;
  }
  async #ask(path: string): Promise<string | null> {
    const blocked = this.#transport.unavailableReason();
    if (blocked !== null) throw new VictorError('PROVIDER_UNREACHABLE', 'I can only look compounds up from the desktop app.', { technical: blocked });
    for (let time = 1; ; time += 1) {
      const { status, body } = await this.#transport.fetch(`${HOME}/rest/${path}`);
      if (status === 404 || status === 400) return null;
      if (status < 300) return body;
      if (time >= TRIES) throw new VictorError('PROVIDER_UNREACHABLE', 'PubChem is too busy to answer just now. Try again in a minute.', { technical: `PubChem ${status}` });
      await this.#wait(700 * time);
    }
  }

  async find(name: string): Promise<Compound | null> {
    return this.#read(await this.get(`pug/compound/name/${encodeURIComponent(name.trim())}/property/${FIELDS}/JSON`, true));
  }
  /** The first of those made of exactly this, which is its best known. */
  async withFormula(formula: string): Promise<Compound | null> {
    const body = await this.get(`pug/compound/fastformula/${encodeURIComponent(formula)}/cids/JSON?MaxRecords=5`, true);
    const cid = body === null ? undefined : (JSON.parse(body) as { IdentifierList?: { CID?: number[] } }).IdentifierList?.CID?.[0];
    return cid === undefined || cid === 0 ? null : this.#read(await this.get(`pug/compound/cid/${cid}/property/${FIELDS}/JSON`, true));
  }
  #read(body: string | null): Compound | null {
    const one = body === null ? undefined : (JSON.parse(body) as { PropertyTable?: { Properties?: Json[] } }).PropertyTable?.Properties?.[0];
    const [cid, formula, mass] = [number(one?.['CID']), text(one?.['MolecularFormula']), number(one?.['MolecularWeight'])];
    if (one === undefined || cid === null || formula === null || mass === null) return null;
    return {
      cid, formula, mass, title: text(one['Title']) ?? formula, iupac: text(one['IUPACName']), smiles: text(one['SMILES']), inchi: text(one['InChI']), inchikey: text(one['InChIKey']), charge: number(one['Charge']) ?? 0,
      xlogp: number(one['XLogP']), tpsa: number(one['TPSA']), donors: number(one['HBondDonorCount']), acceptors: number(one['HBondAcceptorCount']), turns: number(one['RotatableBondCount']), url: `${HOME}/compound/${cid}`,
    };
  }
  structure(cid: number, deep: boolean): Promise<string | null> {
    return this.get(`pug/compound/cid/${cid}/record/SDF${deep ? '?record_type=3d' : ''}`, true);
  }
  async description(cid: number): Promise<Fact[]> {
    const body = await this.get(`pug/compound/cid/${cid}/description/JSON`);
    const all = body === null ? [] : list((JSON.parse(body) as { InformationList?: { Information?: Json[] } }).InformationList?.Information);
    return all.flatMap((one): Fact[] => {
      const said = text(one['Description']);
      const url = text(one['DescriptionURL']);
      return said === null ? [] : [{ what: 'Description', value: said.replace(/<[^>]+>/g, ''), source: { origin: 'database', name: text(one['DescriptionSourceName']) ?? 'PubChem', url: url?.startsWith('https://') === true ? url : `${HOME}/compound/${cid}` } }];
    })
      // What it is, before that it is on a list of what does harm, which is said below.
      .sort((a, b) => rank(a) - rank(b)).slice(0, 3);
  }
  /** What it is used for, as the records say. */
  async uses(cid: number): Promise<Fact[]> {
    const body = await this.get(`pug_view/data/compound/${cid}/JSON?heading=Uses`);
    return body === null ? [] : readPage(body, ['Uses', 'Drug Indication', 'Therapeutic Uses', 'Industry Uses', 'Consumer Uses'], 6, cid).map((fact) => ({ ...fact, what: 'Used for', source: /Drug|Therap/.test(fact.what) ? { ...fact.source, note: `${fact.what}. ${fact.source.note ?? ''}`.trim() } : fact.source }));
  }
  /** What becomes of it once it is let out, as the records say. */
  async outside(cid: number): Promise<Fact[]> {
    const body = await this.get(`pug_view/data/compound/${cid}/JSON?heading=${encodeURIComponent('Environmental Fate/Exposure Summary')}`);
    return body === null ? [] : readPage(body, ['Environmental Fate/Exposure Summary'], 1, cid).map((fact) => ({ ...fact, what: 'In the environment' }));
  }
  /**
   * How it goes into water, for working out how long it takes. As many figures as
   * there are, since they do not all agree. Null when there is no such compound.
   */
  async asSubstance(name: string): Promise<Record_ | null> {
    const it = await this.find(name);
    if (it === null) return null;
    const [body, hazards, food] = await Promise.all([
      this.get(`pug_view/data/compound/${it.cid}/JSON?heading=Experimental+Properties`, true),
      this.hazards(it.cid).catch(() => null),
      this.get(`pug_view/data/compound/${it.cid}/JSON?heading=${encodeURIComponent('FDA Substances Added to Food')}`, true).then((one) => one !== null).catch(() => false),
    ]);
    return { title: it.title, formula: it.formula, mass: it.mass, hazards, food, facts: body === null ? [] : readPage(body, ['Melting Point', 'Boiling Point', 'Density', 'Solubility', 'Vapor Pressure', 'Flash Point'], 14, it.cid) };
  }
  async measured(cid: number): Promise<Fact[]> {
    const body = await this.get(`pug_view/data/compound/${cid}/JSON?heading=Experimental+Properties`);
    return body === null ? [] : readPage(body, ['Physical Description', 'Color/Form', 'Odor', 'Melting Point', 'Boiling Point', 'Density', 'Solubility', 'pH', 'Dissociation Constants'], 2, cid);
  }
  async hazards(cid: number): Promise<Fact[]> {
    const body = await this.get(`pug_view/data/compound/${cid}/JSON?heading=GHS+Classification`);
    return body === null ? [] : readHazards(body, cid);
  }
}
