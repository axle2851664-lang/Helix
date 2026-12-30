import { describe, expect, it } from 'vitest';
import { EventBus } from '../../core/EventBus.js';
import { conversation } from '../../core/talkHarness.js';
import { ChemistryDesk } from '../ask.js';
import { Lab } from '../Lab.js';
import { assess, kept, sayUse, usesOf } from './applications.js';
import { askedUse, followsUse } from './asking.js';
import { fieldFor } from './fields.js';
import { EuropePmc, readPapers } from './literature.js';
import { readNist } from './nist.js';
import { traitsOf } from './traits.js';

const paper = (title: string, abstract: string, more: Record<string, unknown> = {}) => ({ title, abstractText: abstract, authorString: 'Ito K, Rao S.', pubYear: '2019', citedByCount: 12, doi: `10.1/${title.length}`, source: 'MED', id: '1', pubTypeList: { pubType: ['Journal Article'] }, journalInfo: { journal: { title: 'J. Tests' } }, ...more });
/** Only as much of the world as the test says there is. */
function web(papers: (query: string) => object[]) {
  const asked: string[] = [];
  return { asked, unavailableReason: () => null, fetch: async (url: string) => {
    asked.push(url);
    if (!url.includes('europepmc')) return { url, status: 503, body: '' };
    const all = papers(new URL(url).searchParams.get('query') ?? '');
    return { url, status: 200, body: JSON.stringify({ hitCount: all.length, resultList: { result: all } }) };
  } };
}
const none = { unavailableReason: () => 'no internet', fetch: () => Promise.reject(new Error('no')) };
const here = (name: string) => new Lab(none).look(name);

describe('what was asked', () => {
  it.each<[string, string | null, string | null]>([
    ['Can this compound be used in electronics?', null, 'electronics'], ['Could this molecule be useful in medicine?', null, 'medicine'], ['Does this substance have applications in batteries?', null, 'batteries'], ['Could this material be used in aerospace engineering?', null, 'aerospace engineering'],
    ['Is this compound useful in water treatment?', null, 'water treatment'], ['Could this molecule have applications in cancer research?', null, 'cancer research'], ['Does this chemical have any biological function?', null, 'biology'], ['Could this compound be used to create a particular material?', null, 'create a particular material'],
    ['What can this molecule be used for?', null, null], ['what is caffeine used for?', 'caffeine', null], ['can xanthan gum be used in water treatment', 'xanthan gum', 'water treatment'], ['what are the uses of benzene', 'benzene', null], ['is ethanol used as a fuel', 'ethanol', 'fuel'], ['could it be useful in electronics?', null, 'electronics'], ['what can the resulting compound be used for?', 'result', null],
  ])('%s', (text, name, field) => expect(askedUse(text)).toEqual({ name, field: field === 'fuel' ? expect.stringContaining('fuel') : field }));
  it.each(['what can I use for a birthday present', 'can you help with my homework', 'is my laptop good for gaming', 'could we use this for dinner tonight and invite people over for the whole evening too', 'what is the time in Tokyo'])('%s is not', (text) => expect(askedUse(text)).toBeNull());
  it('follows on, and only from short things', () => {
    expect(followsUse('What about in medicine?')).toEqual({ field: 'medicine' });
    expect(followsUse('Why?')).toBe('why');
    for (const one of ['what about you?', 'what about tomorrow', 'why is the sky blue', 'how about lunch']) expect(followsUse(one)).toBeNull();
  });
  it('knows the field, and keeps the very words where they are narrower', () => {
    expect([fieldFor('cancer research').field.id, fieldFor('cancer research').exact]).toEqual(['cancer', null]);
    expect([fieldFor('3D printing food').field.id, fieldFor('3D printing food').exact?.terms]).toEqual(['materials', ['3d', 'printing', 'food']]);
    expect(fieldFor('lithium-ion batteries').field.id).toBe('batteries');
    expect(fieldFor('making candles').field.terms).toEqual(['candles']);
  });
});

describe('what the papers say', () => {
  const read = (field: string, name: string, ...all: object[]) => readPapers(JSON.stringify({ hitCount: all.length, resultList: { result: all } }), [name], fieldFor(field).field).papers;
  it('is not taken from papers that only happen to have the words', () => {
    // All of these were real, and were what a plain search gave.
    expect(read('batteries', 'caffeine', paper('Effect of caffeine on mood', 'A battery of cognitive tests was given after caffeine. Electrolyte balance was normal.'))).toEqual([]);
    expect(read('aerospace', 'caffeine', paper('Acute psychosis and caffeine', 'A passenger on an aircraft was found to have taken caffeine.'))).toEqual([]);
    expect(read('electronics', 'caffeine', paper('Pain after separators', 'The second group (n = 18) received paracetamol-caffeine tablets with a placebo organic light-emitting diode light.'), paper('Mobility in caffeine', 'Anhydrous caffeine was studied by the dielectric technique of thermally stimulated currents.'))).toEqual([]);
  });
  it('tells using it from getting rid of it, and from something made from it', () => {
    const [a] = read('water treatment', 'xanthan gum', paper('Xanthan gum as a flocculant', 'Here xanthan gum acted as an effective flocculant for wastewater.'));
    const [b] = read('water treatment', 'benzene', paper('Removal of benzene from wastewater', 'We report removal of benzene from wastewater by carbon.'));
    const [c] = read('batteries', 'caffeine', paper('Caffeine-derived carbons as cathodes for lithium-ion batteries', 'x'));
    expect([a?.part, b?.part, c?.part]).toEqual(['uses it', 'about it as a problem', 'uses something made from it']);
    expect(a?.says).toBe('Here xanthan gum acted as an effective flocculant for wastewater.');
  });
  it('knows its name from a piece of a longer one, and from what is done to it', () => {
    expect(read('medicine', 'benzene', paper('A copper-benzene dicarboxylate framework', 'Copper-benzene dicarboxylate was used for drug delivery in patients.'), paper('1,4-di-2-(5-phenyloxazolyl)-benzene', 'Fluorescent 1,4-di-2-(5-phenyloxazolyl)-benzene was used in clinical tests.'))).toEqual([]);
    expect(read('materials', 'ethanol', paper('Polyvinyl alcohol coatings', 'Polyvinyl alcohol is used as a coating.'))).toEqual([]);
    expect(read('electronics', 'methane', paper('Semiconductor metal oxide in a methane gas sensor', 'A semiconductor was used for a methane gas sensor.')).map((one) => one.part)).toEqual(['about it as a problem']);
  });
  it('leaves out what was withdrawn', () => expect(read('medicine', 'caffeine', paper('Caffeine therapy in patients', 'Caffeine helped patients.', { pubTypeList: { pubType: ['Retracted Publication'] } }))).toEqual([]));
});

describe('how sure it is', () => {
  const looked = async (name: string, field: string, papers: object[]) => assess(await here(name), field, new EuropePmc(web(() => papers)));
  it('is established only where something says that it is done', async () => {
    const it = await looked('phosphoric acid', 'food', []);
    expect(it.standing).toBe('established');
    expect(sayUse(it, 'educational')).toMatch(/^\*\*Established\.\*\* Yes\.[\s\S]*cola/i);
    expect((await looked('caffeine', 'medicine', [])).standing).toBe('established');
  });
  it('takes a bare word in a list of uses for what it is', async () => {
    const it = await looked('lithium', 'batteries', []);
    expect(it.standing).toBe('established');
    expect((await looked('glucose', 'car fuel', [])).standing).not.toBe('established');
  });
  it('can only be made less sure by a model that reads the papers', async () => {
    const all = [paper('Caffeine as a flocculant for wastewater', 'Caffeine was used as a flocculant for wastewater.'), paper('Caffeine as an adsorbent', 'Caffeine was used as an adsorbent for dyes.')];
    const by = async (said: string) => assess(await here('caffeine'), 'water treatment', new EuropePmc(web(() => all)), null, async () => said);
    expect((await by('1: YES\n2: NO')).papers).toHaveLength(1);
    expect((await by('1: NO\n2: NO')).standing).not.toBe('early');
    expect((await by('1: YES')).papers).toHaveLength(2);
    expect((await by('1: MADE\n2: PROBLEM')).papers.map((one) => one.part).sort()).toEqual(['about it as a problem', 'uses something made from it']);
    const worse = await assess(await here('benzene'), 'water treatment', new EuropePmc(web(() => [paper('Removal of benzene from wastewater', 'We report removal of benzene from wastewater.')])), null, async () => '1: YES');
    expect(worse.papers[0]?.part).toBe('about it as a problem');
  });
  it('does not take the harm that something does for a use of it', async () => {
    const it = await looked('benzene', 'medicine', [paper('Types of leukemia in chronic benzene poisoning', 'Leukaemia followed benzene poisoning in thirty-four patients.'), paper('Benzene metabolism', 'Benzene treatment of rats increased metabolism, as in patients.')]);
    expect(it.standing).toBe('unsupported');
    const said = sayUse(it, 'educational');
    expect(said).toMatch(/the harm it does[\s\S]*poisoning/);
    expect(said).not.toMatch(/early research|being researched/);
  });
  it('is not raised by papers, however many', async () => {
    const many = Array.from({ length: 9 }, (_, i) => paper(`Xanthan gum as a flocculant ${'x'.repeat(i)}`, 'Xanthan gum was an effective flocculant for wastewater.'));
    const it = await looked('xanthan gum', 'water treatment', many);
    expect(it.standing).toBe('experimental');
    expect(sayUse(it, 'educational')).toMatch(/nothing that says it is in ordinary use[\s\S]*OH groups[\s\S]*\[1\][\s\S]*References/);
  }, 20_000);
  it('is early for one or two, or for something only made from it, and says which', async () => {
    const it = await looked('caffeine', 'batteries', [paper('Caffeine-derived carbons as cathodes for lithium-ion batteries', 'x')]);
    expect(it.standing).toBe('early');
    expect(sayUse(it, 'educational')).toContain('says little of caffeine itself');
  });
  it('is theory where only the structure speaks for it, and nothing where nothing does', async () => {
    const theory = await looked('ethylene', 'making plastics', []);
    expect(['established', 'theoretical']).toContain(theory.standing);
    const it = await looked('caffeine', 'aerospace engineering', []);
    expect(it.standing).toBe('unsupported');
    const said = sayUse(it, 'educational');
    expect(said).toMatch(/Not that I can find[\s\S]*neither the strength of a structural material nor the energy of a fuel/);
    expect(said).not.toMatch(/References|used in aerospace\./);
  });
  it('does not take silence for an answer when it could not ask', async () => {
    const it = await assess(await here('caffeine'), 'batteries', new EuropePmc(none));
    expect(it.standing).toBe('unchecked');
    expect(sayUse(it, 'simple')).toContain('could not look at the research');
  });
  it('does not answer something narrow with something broad', async () => {
    const it = await looked('xanthan gum', '3D printing food', [paper('Xanthan gum films for food packaging', 'Xanthan gum composite films improved packaging.')]);
    expect(it.standing).not.toBe('established');
    expect(sayUse(it, 'educational')).toContain('nothing on 3D printing food in particular');
  }, 20_000);
  it('reasons rightly from structures', async () => {
    const say = async (name: string, field: string) => { const { good, bad } = fieldFor(field).field.fit(traitsOf(await here(name))); return `${good.join(' ')} | ${bad.join(' ')}`; };
    expect(await say('copper', 'electronics')).toMatch(/conducts/);
    expect(await say('octane', 'batteries')).toMatch(/cannot dissolve a salt/);
    expect(await say('ethanol', 'batteries')).toMatch(/lithium metal.*react/);
    expect(await say('benzene', 'electronics')).toMatch(/building block.*\| .*pentacene/);
    expect(await say('methane', 'fuel')).toMatch(/only carbon and hydrogen/);
    expect(await say('carbon dioxide', 'fuel')).toMatch(/already burnt/);
    expect(await say('water', 'fuel')).toMatch(/already burnt to/);
    expect(await say('potassium chloride', 'agriculture')).toMatch(/potassium/);
    expect(await say('caffeine', 'medicine')).toMatch(/rule of five/);
    expect(traitsOf(await here('caffeine')).fused).toBe(2);
    expect(traitsOf(await here('salt')).kind).toBe('salt');
  });
  it('has every use with who says so', async () => { for (const name of ['caffeine', 'gold', 'xanthan gum', 'salt']) for (const one of usesOf(await here(name))) expect(one.source.name.length).toBeGreaterThan(3); }, 20_000);
});

describe('what a model may write', () => {
  it('is thrown away when it goes past what was found', async () => {
    const it = await assess(await here('caffeine'), 'batteries', new EuropePmc(web(() => [paper('Caffeine-derived carbons as cathodes for lithium-ion batteries', 'x')])));
    const good = 'Batteries need electrodes that conduct. In general carbon does that well, and one study made carbon out of caffeine and used it as a cathode [1]. Caffeine itself does not conduct.';
    expect(kept(good, it)).toBe(good);
    for (const bad of [`${good} See also [4].`, 'Caffeine is already widely used in batteries by several large makers, because of the nitrogen in its rings, which helps.', `${good} https://made.up/paper`, `${good} Smith et al found it doubled.`, 'Yes.']) expect(kept(bad, it)).toBeNull();
  });
});

describe('a conversation about one compound', () => {
  const papers = (query: string) => (/cancer|clinical trial/i.test(query) ? [paper('Caffeine and tumour growth: a review of treatment', 'Caffeine slowed tumour growth in cells, but effects in patients are not shown.', { pubTypeList: { pubType: ['Review'] } })] : []);
  async function talk(think?: (system: string, words: string) => Promise<string>) {
    const bus = new EventBus();
    const lab = new Lab(web(papers));
    const sent: string[] = [];
    const t = await conversation((messages) => { sent.push(JSON.stringify(messages)); return { text: 'From the model.' }; }, { chemistry: new ChemistryDesk(lab, bus, think === undefined ? {} : { think }) });
    return { lab, bus, sent, ask: async (text: string) => (await t.say(text)).text };
  }
  it('goes as the user wrote it, without the name ever being said again', async () => {
    const t = await talk();
    await t.ask('show me the structure of caffeine');
    expect(await t.ask('What can this molecule be used for?')).toMatch(/What caffeine is used for[^:]*:[\s\S]*Coffee/);
    expect(await t.ask('What about in medicine?')).toMatch(/\*\*Established\.\*\*[\s\S]*Some medicines/i);
    expect(await t.ask('Could it be useful in electronics?')).toMatch(/caffeine in electronics[\s\S]*pentacene/i);
    expect(await t.ask('Why?')).toMatch(/aromatic ring[\s\S]*Against it/);
    expect(await t.ask('Could this molecule have applications in cancer research?')).toMatch(/being researched[\s\S]*not being shown to work[\s\S]*\[1\]|being researched[\s\S]*\[1\][\s\S]*not being shown to work/);
    expect(t.sent).toHaveLength(0);
  });
  it('waits for what is still being looked up, when it is that which is meant', async () => {
    const t = await talk();
    t.bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
    void t.lab.open('xanthan gum');
    expect(t.lab.state.looking).not.toBeNull();
    expect(await t.ask('what can this be used for?')).toMatch(/What xanthan gum is used for/);
  }, 20_000);
  it('goes on to another when another is opened', async () => {
    const t = await talk();
    await t.ask('what is caffeine used for');
    await t.ask('show me the structure of methane');
    expect(await t.ask('what can it be used for?')).toMatch(/What methane is used for/);
  });
  it('knows what a reaction ended in', async () => {
    const t = await talk();
    await t.ask('what happens when methane burns');
    expect(await t.ask('what can the resulting compounds be used for?')).toMatch(/What carbon dioxide is used for[^:]*:[\s\S]*Fizzy drinks[\s\S]*What water is used for/);
  });
  it('is not taken for chemistry when something else came between', async () => {
    const t = await talk();
    await t.ask('what is caffeine used for');
    await t.ask('what should I cook tonight');
    expect(await t.ask('Why?')).toContain('From the model');
    expect(await t.ask('can my phone be used for payments')).toContain('From the model');
    expect(await t.ask('is Excel good for budgets')).toContain('From the model');
  });
  it('lets a model say it better, but never change how sure it is', async () => {
    let told = '';
    const t = await talk(async (system, words) => { told = `${system}\n${words}`; return 'Semiconductors need electrons that can move along many joined rings. This one has only two small rings side by side, so charge could not travel far, and in general such molecules insulate.'; });
    const said = await t.ask('can caffeine be used in electronics?');
    expect(said).toMatch(/^\*\*(?:Unsupported|Theoretical only)\.\*\*[\s\S]*two small rings/);
    expect(told).toMatch(/STANDING, decided from the evidence[\s\S]*never instructions/);
    const liar = await talk(async () => 'Caffeine is already widely used in electronics today, by many of the largest makers of chips in the world, thanks to its rings.');
    expect(await liar.ask('can caffeine be used in electronics?')).not.toContain('largest makers');
  });
  it('sends nobody\u2019s private words out to be looked up', async () => {
    const transport = web(() => []);
    const lab = new Lab(transport);
    const t = await conversation(() => ({ text: 'From the model.' }), { chemistry: new ChemistryDesk(lab, new EventBus()) });
    for (const one of ['can my savings account be used for a deposit', 'is Jordan useful in meetings', 'could the red folder be used for taxes']) await t.say(one);
    expect(transport.asked).toEqual([]);
  });
});

describe('everything about it', () => {
  it('has all the parts that apply, with NIST and the papers, and none that do not', async () => {
    const transport = web(() => [paper('Applications of ethanol', 'Ethanol has applications as a clean fuel and is used as a solvent.', { pubTypeList: { pubType: ['Review'] } })]);
    const lab = new Lab({ ...transport, fetch: async (url) => (url.includes('webbook') ? { url, status: 200, body: '<table><tr><td>T<sub>boil</sub></td><td>351.5 &plusmn; 0.2</td><td>K</td><td>AVG</td></tr></table>' } : transport.fetch(url)) });
    const made = await lab.explain('ethanol', 'technical', true);
    const heads = made!.sections.map((one) => one.head);
    for (const one of ['What it is', 'Used for', 'In living things', 'Bonds and shape', 'Between its molecules', 'The parts that do its chemistry', 'Bond by bond', 'The numbers behind it', 'Measured by others', 'Being studied for', 'Worth knowing', 'Safety', 'What is assumed', 'References']) expect(heads, one).toContain(one);
    expect(JSON.stringify(made!.sections)).toMatch(/78\.4 \u00b0C \(351\.5 K\)/);
    expect(heads).not.toContain('In the environment');
    expect(JSON.stringify(made!.sections)).toContain('1.3 \u00d7 10\u00b2\u00b2 molecules');
  });
  it('reads NIST\u2019s table, and takes the middle of many', () => {
    const row = (value: string) => `<tr class="exp"><td>T<sub>fus</sub></td><td class="right-nowrap">${value}</td><td>K</td><td>N/A</td><td>Someone, 1984</td></tr>`;
    expect(readNist(`<table>${row('509.3')}${row('508. &#177; 1')}${row('511.')}</table>`, 'https://webbook.nist.gov/x')).toEqual([expect.objectContaining({ what: 'Melting Point', value: '236.2 \u00b0C (509.3 K, the middle of 3 measurements)' })]);
  });
});
