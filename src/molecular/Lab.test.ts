import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { WebTransport } from '../web/types.js';
import { crystalOf, formOf } from './crystals.js';
import { bondLength } from './geometry.js';
import { inWords, Lab, reactionInWords } from './Lab.js';
import { between } from './scene.js';
import { readFormula } from './molecule.js';
import { Chebi } from './chebi.js';
import { PubChem, readHazards } from './pubchem.js';

const props = JSON.parse(readFileSync(new URL('./fixtures/props.json', import.meta.url), 'utf8')) as { PropertyTable: { Properties: Array<{ CID: number; Title: string }> } };
// One that is not kept here, to stand for all that have to be asked for.
props.PropertyTable.Properties.push({ ...(props.PropertyTable.Properties.find((one) => one.CID === 2519) as { CID: number; Title: string }), Title: 'Penicillin' });
const sdf = (cid: number) => readFileSync(new URL(`./samples/c${cid}.sdf`, import.meta.url), 'utf8');
function web(answer: (url: string) => { status: number; body: string }): WebTransport & { asked: string[] } {
  const asked: string[] = [];
  return { asked, unavailableReason: () => null, fetch: (url) => { asked.push(url); return Promise.resolve({ url, ...answer(url) }); } };
}
const pubchem = (url: string) => {
  const name = /name\/([^/]+)\/property/.exec(url)?.[1];
  const one = props.PropertyTable.Properties.find((each) => each.Title.toLowerCase() === decodeURIComponent(name ?? '').toLowerCase());
  if (name !== undefined) return one === undefined ? { status: 404, body: '' } : { status: 200, body: JSON.stringify({ PropertyTable: { Properties: [one] } }) };
  const cid = /cid\/(\d+)\/record.*3d/.exec(url)?.[1];
  return cid === '2519' || cid === '962' ? { status: 200, body: sdf(Number(cid)) } : { status: 404, body: '' };
};
const now = () => Promise.resolve();
const lab = (transport: WebTransport) => new Lab(transport, { pubchem: new PubChem(transport, now), chebi: new Chebi(transport) });

describe('the lab', () => {
  it('finds a molecule, and says where its shape is from', async () => {
    const got = await lab(web(pubchem)).look('the structure of caffeine');
    expect(got.molecule?.atoms).toHaveLength(24);
    expect(got.molecule?.shape.origin).toBe('computed');
    const said = inWords(await lab(web(pubchem)).facts(got));
    expect(said).toContain('C8H10N4O2');
    expect(said).toContain('not measured');
  });
  it('asks nobody before showing what it knows already', async () => {
    const transport = web(pubchem);
    const one = lab(transport);
    for (const name of ['table salt', 'magnesium oxide', 'glucose', 'iron']) await one.look(name);
    expect(transport.asked).toEqual([]);
  });
  it('makes nothing up when there is nothing', async () => {
    await expect(lab(web(pubchem)).look('unobtainium')).rejects.toThrow(/has anything called/);
  });
  it('shows salt as the crystal it is, and not a pair of atoms', async () => {
    const got = await lab(web(pubchem)).look('sodium chloride');
    expect(got.molecule?.lattice).toContain('rock salt');
    expect(got.molecule?.atoms).toHaveLength(125);
  });
  it('asks again when it is told to wait, and one at a time', async () => {
    let busy = 2;
    const said: string[] = [];
    const transport = web((url) => { said.push(url); return busy-- > 0 ? { status: 503, body: '' } : pubchem(url); });
    expect((await lab(transport).look('penicillin')).title).toBe('Penicillin');
    expect(said.slice(0, 3).every((url) => url.includes('penicillin'))).toBe(true);
  });
  it('asks for what is wanted before the rest about the last thing', async () => {
    const transport = web(pubchem);
    const one = new PubChem(transport, now);
    await Promise.all([one.get('a'), one.get('b'), one.get('c'), one.get('wanted', true)]);
    expect(transport.asked.map((url) => url.split('/').at(-1))).toEqual(['a', 'wanted', 'b', 'c']);
  });
  it('says what a thing is before what list it is on', async () => {
    const all = [['OEHHA list', 'can cause'], ['ChEBI', 'is an acid']].map(([DescriptionSourceName, Description]) => ({ DescriptionSourceName, Description }));
    const facts = await new PubChem(web(() => ({ status: 200, body: JSON.stringify({ InformationList: { Information: all } }) })), now).description(1);
    expect(facts.map((one) => one.value)).toEqual(['is an acid', 'can cause']);
  });
  it('has a few without the internet, and is honest about the rest', async () => {
    const off: WebTransport = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
    expect((await lab(off).look('H2O')).molecule?.atoms).toHaveLength(3);
    expect((await lab(off).look('NaCl')).molecule?.lattice).toBeDefined();
    await expect(lab(off).look('penicillin')).rejects.toThrow(/cannot reach/);
  });
  it('shows what was asked for last, whichever comes first', async () => {
    let free = () => {};
    const slow = new Promise<void>((done) => { free = done; });
    const transport = web(pubchem);
    const held: WebTransport = { ...transport, fetch: async (url) => { if (url.includes('Penicillin')) await slow; return transport.fetch(url); } };
    const one = lab(held);
    const first = one.open('Penicillin');
    const second = one.open('sodium');
    free();
    await Promise.all([first, second]);
    expect(one.state.subject?.title).toBe('Sodium');
    expect(one.state.looking).toBeNull();
  });
  it('says what is dangerous, by most of the reports and not the first', () => {
    const read = (name: string, cid: number) => readHazards(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'), cid).map((one) => one.value);
    expect(read('caf-ghs.json', 2519)[0]).toBe('Warning');
    expect(read('caf-ghs.json', 2519)[1]).toMatch(/^Harmful if swallowed \(/);
    // A dye is filed under salt in PubChem, and damages eyes.
    expect(read('salt-ghs.json', 5234)).toEqual(['Not classed as hazardous in 89.2% of reports', 'Causes serious eye irritation (10.8% of reports)']);
  });
});

describe('reactions on the bench', () => {
  const off: WebTransport = { unavailableReason: () => 'no', fetch: () => Promise.reject(new Error('no')) };
  it('are there at once, with no internet, and with the same atoms before and after', async () => {
    const one = lab(off);
    for (const words of ['methane + oxygen', 'sodium + water', 'octane + oxygen', 'vinegar + baking soda', 'silver nitrate + sodium chloride', 'H2SO4 + KOH', 'nitrogen + hydrogen', 'iron + copper sulfate']) {
      const from = performance.now();
      await one.react(words);
      expect(performance.now() - from, words).toBeLessThan(200);
      const scene = one.state.reaction?.scene;
      expect(scene, words).not.toBeNull();
      expect(scene?.before.atoms.map((atom) => atom.symbol)).toEqual(scene?.after.atoms.map((atom) => atom.symbol));
      expect(scene === undefined || scene === null ? 0 : between(scene, 0.5).atoms.length).toBe(scene?.before.atoms.length);
    }
  });
  it('put a solid together, and leave what is dissolved apart', async () => {
    const one = lab(off);
    await one.react('silver nitrate + sodium chloride');
    const { before, after } = one.state.reaction?.scene ?? {};
    const gap = (it: typeof before, one = 'Ag') => { const at = (symbol: string) => it?.atoms.find((atom) => atom.symbol === symbol); const [a, b] = [at(one), at('Cl')]; return Math.hypot((a?.x ?? 0) - (b?.x ?? 0), (a?.y ?? 0) - (b?.y ?? 0)); };
    expect(gap(after)).toBeLessThan(3);
    expect(gap(before)).toBeGreaterThan(3.5);
    expect(gap(after, 'Na')).toBeGreaterThan(gap(after) * 1.5);
    // Held by charge, which is not a bond that is shared.
    expect(one.state.reaction?.scene?.made).toEqual([]);
  });
  it('count the bonds that change', async () => {
    const one = lab(off);
    await one.react('methane + oxygen');
    expect(one.state.reaction?.scene).toMatchObject({ broken: [['C–H', 4], ['O=O', 2]], made: [['C=O', 2], ['O–H', 4]] });
  });
  it('tell a model not to fill in what is not known', async () => {
    expect(reactionInWords(await lab(off).react('copper + nitric acid'))).toContain('do not supply products');
  });
  it('do not keep anybody waiting for PubChem', async () => {
    const slow: WebTransport = { unavailableReason: () => null, fetch: () => new Promise(() => {}) };
    const one = lab(slow);
    const got = await one.soon(await one.look('water'), 30);
    expect(got.trouble).toContain('not arrived in time');
  });
});

describe('crystals and gases', () => {
  const near = (formula: string) => { const it = crystalOf(readFormula(formula)?.counts ?? new Map(), formula); return it === null || it.bonds[0] === undefined ? null : bondLength(it, it.bonds[0]); };
  it('have neighbours as far apart as they are', () => {
    expect(near('NaCl')).toBeCloseTo(2.82, 2);
    expect(near('C')).toBeCloseTo(1.545, 2);
    expect(near('Fe')).toBeCloseTo(2.482, 2);
    expect(near('Cu')).toBeCloseTo(2.556, 2);
    expect(near('CaF2')).toBeCloseTo(2.366, 2);
    expect(near('CO2')).toBeNull();
  });
  it('and as many: six in salt, eight in iron, twelve in copper, four in diamond', () => {
    const most = (formula: string) => { const it = crystalOf(readFormula(formula)?.counts ?? new Map(), ''); const count = new Map<number, number>(); for (const { a, b } of it?.bonds ?? []) for (const i of [a, b]) count.set(i, (count.get(i) ?? 0) + 1); return Math.max(...count.values()); };
    expect(['NaCl', 'CsCl', 'Fe', 'Cu', 'C'].map(most)).toEqual([6, 8, 8, 12, 4]);
  });
  it('have ions the size of ions, and are written as they are', () => {
    const salt = crystalOf(readFormula('ClNa')?.counts ?? new Map(), 'salt');
    const size = (symbol: string) => salt?.atoms.find((atom) => atom.symbol === symbol)?.radius ?? 0;
    expect(salt?.formula).toBe('NaCl');
    expect(crystalOf(readFormula('F2Ca')?.counts ?? new Map(), '')?.formula).toBe('CaF2');
    expect(size('Cl')).toBeGreaterThan(size('Na') * 1.5);
    expect(size('Cl') + size('Na')).toBeCloseTo(2.82, 1);
  });
  it('are not made up for what nobody measured', () => {
    expect(formOf('Og')).toBeNull();
    expect(formOf('O')?.atoms).toHaveLength(2);
  });
});

describe('when PubChem is busy or has nothing', () => {
  const answer = (url: string): { status: number; body: string } => {
    if (url.includes('pubchem')) return { status: 503, body: '' };
    if (url.includes('es_search')) return { status: 200, body: JSON.stringify({ results: [{ _id: '753740', _source: { name: 'locust bean gum', stars: 2 } }] }) };
    if (url.includes('/compound/753740/')) return { status: 200, body: JSON.stringify({ id: 753740, chebi_accession: 'CHEBI:753740', name: 'locust bean gum', definition: 'A polysaccharide.', chemical_data: null, default_structure: null, roles_classification: [{ name: 'food thickening agent', application: true }], names: { SYNONYM: [{ name: 'E-415' }] } }) };
    return { status: 404, body: '' };
  };
  it('asks ChEBI, and says what it is for', async () => {
    const got = await lab(web(answer)).look('locust bean gum');
    expect(got.title).toBe('Locust bean gum');
    expect(got.chebi?.uses).toEqual(['food thickening agent']);
    expect(got.molecule).toBeNull();
    expect(got.trouble).toContain('no one molecule to draw');
    expect(inWords(got)).toContain('ChEBI CHEBI:753740');
  });
  it('builds a shape from ChEBI\u2019s letters where it has them', async () => {
    const withSmiles = (url: string): { status: number; body: string } => {
      if (url.includes('es_search')) return { status: 200, body: JSON.stringify({ results: [{ _id: '16236', _source: { name: 'ethyl hydroxide', stars: 3 } }] }) };
      if (url.includes('/compound/16236/')) return { status: 200, body: JSON.stringify({ id: 16236, chebi_accession: 'CHEBI:16236', name: 'ethyl hydroxide', default_structure: { smiles: 'CCO' }, chemical_data: { formula: 'C2H6O' }, roles_classification: [] }) };
      return answer(url);
    };
    const got = await lab(web(withSmiles)).look('ethyl hydroxide');
    expect(got.molecule?.atoms).toHaveLength(9);
    expect(got.molecule?.shape.origin).toBe('computed');
    expect(got.molecule?.shape.name).toContain('OpenChemLib');
  }, 30_000);
  it('says plainly when nobody has it', async () => {
    await expect(lab(web(() => ({ status: 404, body: '' }))).look('moon dust')).rejects.toThrow(/Neither PubChem nor ChEBI/);
    await expect(lab(web((url) => (url.includes('pubchem') ? { status: 503, body: '' } : { status: 404, body: '' }))).look('moon dust')).rejects.toThrow(/too busy/);
  });
});

describe('the open web, when no chemical database has it', () => {
  const research = { search: async () => ({ results: [{ title: 'Moon dust - Encyclopedia', url: 'https://example.org/moon', snippet: 'Lunar regolith is a mixture of glass and mineral fragments.', provider: 'Wikipedia' }], failures: [], answered: ['Wikipedia'], pages: [], searched: true }) };
  it('is read for what a thing is, marked as somebody else\u2019s writing, and never for a structure', async () => {
    const transport = web(() => ({ status: 404, body: '' }));
    const got = await new Lab(transport, { pubchem: new PubChem(transport, now), chebi: new Chebi(transport), research: research as never }).look('moon dust');
    expect(got.molecule).toBeNull();
    expect(got.trouble).toContain('somebody else');
    expect(got.facts?.[0]?.value).toContain('Lunar regolith');
    expect(got.facts?.[0]?.source.url).toBe('https://example.org/moon');
    expect(inWords(got)).toContain('Wikipedia');
  });
});

describe('a database entry that is only a name', () => {
  it('is filled in from the web, with both said apart', async () => {
    const transport = web((url) => {
      if (url.includes('es_search')) return { status: 200, body: JSON.stringify({ results: [{ _id: '1', _source: { name: 'locust bean gum', stars: 2 } }] }) };
      if (url.includes('/compound/1/')) return { status: 200, body: JSON.stringify({ id: 1, chebi_accession: 'CHEBI:1', name: 'locust bean gum', definition: '', chemical_data: null, default_structure: null, roles_classification: [], names: {} }) };
      return { status: 503, body: '' };
    });
    const research = { search: async () => ({ results: [{ title: 'Locust bean gum', url: 'https://example.org/x', snippet: 'A thickener made by fermenting sugar, used in sauces and gluten-free baking.', provider: 'Wikipedia' }], failures: [], answered: [], pages: [], searched: true }) };
    const got = await new Lab(transport, { pubchem: new PubChem(transport, now), chebi: new Chebi(transport), research: research as never }).look('locust bean gum');
    expect(got.chebi?.accession).toBe('CHEBI:1');
    expect(got.facts?.map((one) => one.source.name)).toEqual(['Wikipedia']);
    expect(got.facts?.[0]?.value).toContain('thickener');
    expect(got.molecule).toBeNull();
  });
});
