import type { Traits } from './traits.js';

/** What about it speaks for a use, and what against, each with its reason. Nothing here is evidence that anybody uses it. */
export interface Fit { readonly good: readonly string[]; readonly bad: readonly string[] }
export interface Field {
  readonly id: string;
  /** As it is said: "in electronics". */
  readonly name: string;
  readonly as: string;
  /** What people call it when they ask. */
  readonly asked: RegExp;
  /**
   * What to look for in papers. Only words that mean one thing: an "electrolyte" is
   * also in sports drinks and a "battery" is also a set of tests, and both find
   * hundreds of papers on caffeine that have nothing to do with lithium.
   */
  readonly terms: readonly string[];
  /** The same in a sentence, to see that it is really spoken of. */
  readonly told: RegExp;
  readonly fit: (one: Traits) => Fit;
  /** Several words that must all be there, in any order: "3D printing food" is also "printing of 3D foods". */
  readonly loose?: boolean;
}
const fit = (...rules: ReadonlyArray<readonly [boolean, 'good' | 'bad', string]>): Fit => ({ good: rules.filter(([is, way]) => is && way === 'good').map(([, , why]) => why), bad: rules.filter(([is, way]) => is && way === 'bad').map(([, , why]) => why) });
const molecule = (one: Traits) => one.kind === 'molecule';
const poison = (one: Traits) => [one.toxic !== null, 'bad', `It is harmful: ${one.toxic?.toLowerCase() ?? ''}.`] as const;

export const FIELDS: readonly Field[] = [
  {
    id: 'electronics', name: 'electronics', as: 'in electronics', asked: /electronic|semiconductor|transistor|\bchips?\b|microchip|circuit|solar (?:cell|panel)|photovoltaic|\bled\b|oled|display|sensor/i,
    terms: ['semiconductor', 'transistor', 'organic electronics', 'optoelectronic', 'solar cells', 'organic light-emitting', 'photovoltaic', 'microelectronics', 'flexible electronics', 'gate dielectric'], told: /semiconduct|transistor|electronics\b|electronic devices?|optoelectronic|solar cells?|organic light-emitting|OLED|photovoltaic|gate dielectric|circuit board/i,
    fit: (t) => fit(
      [t.kind === 'metal', 'good', 'It is a metal, so its outer electrons are free to move and it conducts.'],
      [t.symbols.size === 1 && (t.symbols.has('Si') || t.symbols.has('Ge')), 'good', 'It is a semiconductor: a little energy frees its electrons, so how well it conducts can be controlled.'],
      [t.fused >= 4, 'good', `It has ${t.fused} aromatic rings joined edge to edge. Electrons spread over all of them, which is how organic semiconductors carry charge.`],
      [t.aromatic > 0 && t.fused < 4, 'good', `It has ${t.aromatic === 1 ? 'an aromatic ring' : `${t.aromatic} aromatic rings`}, where electrons are shared all round. That is the building block of organic semiconductors.`],
      [t.aromatic > 0 && t.fused < 4 && molecule(t), 'bad', 'By itself the system of shared electrons is small. Organic semiconductors such as pentacene need many rings or long chains of them, so that charge can hop from one molecule to the next.'],
      [(t.kind === 'chain' || molecule(t)) && t.aromatic === 0, 'bad', 'All its electrons are held in particular bonds, with no long shared system for charge to move through. That makes it an insulator and not a semiconductor.'],
      [t.kind === 'chain' && t.hydrocarbon, 'good', 'As an insulator it has a place, round wires and between layers.'],
      [t.kind === 'salt', 'bad', 'As a solid its ions are fixed and its electrons are held tight, so it does not conduct.'],
      [t.boils !== null && t.boils < 120 && molecule(t), 'bad', 'It evaporates easily, so it would not stay in a device.'],
      [t.gap !== null, t.gap !== null && t.gap < 9 ? 'good' : 'bad', `The gap between its highest filled and lowest empty orbital came to ${t.gap?.toFixed(1)} eV here, by a method that makes gaps much too wide. Compared the same way, small gaps are what semiconductors have.`]),
  },
  {
    id: 'batteries', name: 'batteries', as: 'in batteries', asked: /batter(?:y|ies)|energy storage|electrolyte|supercapacitor/i,
    terms: ['lithium-ion', 'lithium ion batteries', 'sodium-ion', 'rechargeable batteries', 'lead-acid', 'supercapacitor', 'redox flow', 'electrochemical energy storage'], told: /lithium[- ]ion|(?:lithium|sodium|rechargeable|metal|flow|solid-state|lead[- ]acid|zinc|aqueous|\bLi|\bNa)[- ](?:\w+ )?batter|batter(?:y|ies) (?:electrolyte|electrode|material|cathode|anode)|car batteries|supercapacitor|energy storage/i,
    fit: (t) => fit(
      [t.symbols.has('Li'), 'good', 'It has lithium, the lightest metal, whose small ion carries charge through a battery and slips in and out of its electrodes.'],
      [t.symbols.has('Na') && t.kind === 'salt', 'good', 'It has sodium ions, which do the same work as lithium\u2019s in sodium batteries, and are heavier and larger.'],
      [['Mn', 'Co', 'Ni', 'Fe', 'V', 'Zn', 'Pb'].some((one) => t.symbols.has(one)), 'good', 'It has a metal that can change its charge back and forth, which is what an electrode does as it charges and discharges.'],
      [molecule(t) && t.gives === 0 && t.takes >= 2, 'good', 'It has oxygens or nitrogens that can surround a lithium ion, and no hydrogen that lithium would react with. That is what an electrolyte\u2019s solvent needs.'],
      [molecule(t) && t.gives > 0, 'bad', `It has ${t.gives === 1 ? 'a hydrogen' : `${t.gives} hydrogens`} on oxygen or nitrogen, which lithium metal and charged graphite react with. That rules it out as a solvent in a lithium battery.`],
      [t.hydrocarbon && molecule(t), 'bad', 'It is a hydrocarbon, so it cannot dissolve a salt, and an electrolyte has to.'],
      [t.flammable, 'bad', 'It is flammable, which matters in something that can overheat.']),
  },
  {
    id: 'cancer', name: 'cancer research', as: 'against cancer', asked: /cancer|tumou?r|oncolog|chemotherap|leuk/i,
    terms: ['cancer', 'tumor', 'tumour', 'antitumor', 'chemotherapy', 'carcinoma', 'anticancer'], told: /cancer|tumou?r|carcinoma|leuk[a]?emia|chemotherap|metasta/i,
    fit: (t) => MEDICINE(t),
  },
  {
    id: 'medicine', name: 'medicine', as: 'in medicine', asked: /medic(?:ine|al|ation)|pharma|\bdrugs?\b|therap|treat(?:ing|ment|s)? (?!water|waste|sewage|wood|metal)|disease|health|pain|infection|clinical|antibiotic|vaccine|headache|migraine|asthma|diabetes/i,
    terms: ['treatment', 'therapeutic', 'patients', 'clinical trial', 'drug delivery', 'pharmaceutical'], told: /therap|patients?|clinical|treatment of|pharmaceutical|medicin|drug delivery|antisep|disinfect|anti-?inflammat|analges|medical/i,
    fit: (t) => MEDICINE(t),
  },
  {
    id: 'aerospace', name: 'aerospace engineering', as: 'in aerospace', asked: /aerospace|aircraft|airplane|aeroplane|space ?craft|rocket|satellite|aviation/i,
    terms: ['aerospace', 'spacecraft', 'rocket propellant', 'aircraft structures', 'jet fuel', 'aviation fuel', 'heat shield'], told: /aerospace|space ?craft|rocket|propellant|aircraft (?:structur|component|part|engine|frame)|jet (?:fuel|engine)|aviation fuel|heat shield|airframe/i,
    fit: (t) => fit(
      [t.kind === 'metal' && (t.density ?? 99) < 5, 'good', `It is a light metal, ${t.density} g/cm\u00b3 against steel\u2019s 7.8, and every gram saved is fuel saved.`],
      [t.kind === 'metal' && (t.density ?? 0) >= 5, 'bad', `It is heavy, at ${t.density} g/cm\u00b3, which counts against it in anything that flies unless it does something no lighter metal can.`],
      [(t.melts ?? -300) > 1500, 'good', `It melts only at ${Math.round(t.melts ?? 0)} \u00b0C, so it can take the heat of engines and re-entry.`],
      [t.hydrocarbon && molecule(t), 'good', 'It is a hydrocarbon, and jet fuel is a mixture of hydrocarbons, mostly of nine to sixteen carbons.'],
      [t.kind === 'chain', 'bad', 'As a plastic or gum by itself it softens at temperatures that aircraft parts have to stand. Such things are used there mostly as the glue in a composite.'],
      [(molecule(t) && !t.hydrocarbon) || (t.kind === 'salt' && (t.melts ?? 0) < 1500), 'bad', 'It has neither the strength of a structural material nor the energy of a fuel.']),
  },
  {
    id: 'water', name: 'water treatment', as: 'in water treatment', asked: /water (?:treatment|purif|clean|filt)|(?:purify|clean|treat|filter)(?:ing)? (?:the )?(?:drinking |waste ?)?water|waste ?water|sewage|desalinat|water softening/i,
    terms: ['water treatment', 'wastewater treatment', 'flocculant', 'coagulant', 'water purification', 'adsorbent', 'water disinfection'], told: /water (?:treatment|purification|disinfection|softening)|waste ?water|flocculant|coagulant|adsorbent|removal of|sewage/i,
    fit: (t) => fit(
      [t.kind === 'chain' && (t.gives > 4 || t.acids > 0), 'good', `It is a long chain with many ${t.acids > 0 ? 'acid and ' : ''}OH groups, which can hold on to metal ions and dyes and pull fine dirt together into clumps that settle.`],
      [t.kind === 'salt' && (t.symbols.has('Al') || t.symbols.has('Fe')), 'good', 'Its highly charged metal ion cancels the charge that keeps fine dirt afloat, so it clumps and sinks.'],
      [t.symbols.has('Cl') && t.symbols.size === 1, 'good', 'It is a strong oxidiser, and kills microbes.'],
      [[...t.symbols].sort().join('') === 'HO' && t.takes === 2, 'good', 'It is an oxidiser that breaks down to water and oxygen, so it kills microbes and leaves nothing behind.'],
      [t.kind === 'salt' && t.symbols.has('Ca') && t.symbols.has('O'), 'good', 'It makes water alkaline, which brings dissolved metals and hardness out as solids.'],
      [t.hydrocarbon, 'bad', 'It has no charge and nothing for a metal ion or a dye to hold on to, and hardly dissolves. In water it is more often the thing to be taken out.'],
      poison(t)),
  },
  {
    id: 'agriculture', name: 'agriculture', as: 'in agriculture', asked: /agricultur|farm|fertili[sz]er|crops?\b|pesticide|herbicide|soil|plants? growth|livestock/i,
    terms: ['fertilizer', 'fertiliser', 'crop yield', 'pesticide', 'herbicide', 'plant growth', 'soil amendment'], told: /fertili[sz]er|crop|pesticid|herbicid|insecticid|plant growth|soil|agricultur|livestock|animal feed/i,
    fit: (t) => fit(
      [['N', 'P', 'K'].some((one) => t.symbols.has(one)) && (t.kind === 'salt' || (t.mass ?? 999) < 120), 'good', `It has ${['N', 'P', 'K'].filter((one) => t.symbols.has(one)).map((one) => ({ N: 'nitrogen', P: 'phosphorus', K: 'potassium' })[one]).join(' and ')}, which plants need more of than anything else in soil.`],
      [t.kind === 'chain' && t.gives > 4, 'good', 'Its many OH groups hold water, which can keep soil moist or carry other things.'], poison(t)),
  },
  {
    id: 'food', name: 'food', as: 'in food', asked: /\bfoods?\b|cook|bak(?:e|ing)|sauce|drinks?\b|beverage|flavou?r|sweeten|preservative|edible|eat/i,
    terms: ['food additive', 'food industry', 'food products', 'beverages', 'sweetener', 'food preservative', 'thickener'], told: /food|beverage|bak(?:ing|ery)|sweeten|preservati|thicken|sauce|dairy|flavou?r|\btea\b|coffee|cola/i,
    fit: (t) => fit([t.kind === 'chain' && t.gives > 4, 'good', 'It is a long chain covered in OH groups. A little of it tangles up a great deal of water, which thickens it.'], [t.acids > 0 && molecule(t), 'good', 'It is a weak acid, which tastes sour and slows microbes.'], poison(t)),
  },
  {
    id: 'energy', name: 'fuel and energy', as: 'as a fuel', asked: /\bfuels?\b|\benergy\b|\bburn|combusti|power (?:plant|station|generation)|biofuel/i,
    terms: ['biofuel', 'fuel additive', 'combustion engine', 'fuel cell', 'as a fuel', 'hydrogen storage', 'renewable energy'], told: /fuel|combustion|energy (?:carrier|source|production)|hydrogen storage|natural gas|heating/i,
    fit: (t) => fit(
      [t.hydrocarbon && molecule(t), 'good', 'It is only carbon and hydrogen, which give out a lot of heat when they go to carbon dioxide and water.'],
      [molecule(t) && t.symbols.has('C') && t.symbols.has('O') && t.groups.has('alcohol') && (t.mass ?? 999) < 100, 'good', 'It burns cleanly, with some oxygen in it already, which also means it gives less heat for its weight than a hydrocarbon.'],
      [[...t.symbols].join('') === 'H', 'good', 'It gives more heat for its weight than any other fuel, and leaves only water.'],
      [[...t.symbols].join('') === 'H', 'bad', 'It is so light a gas that storing enough of it is hard.'],
      [[...t.symbols].sort().join('') === 'CO' && t.doubles === 2, 'bad', 'It is what is left when carbon has already burnt, so there is no energy left to get from it.'],
      [t.kind === 'salt', 'bad', 'It is a salt, already in a low state of energy, and does not burn.'], [[...t.symbols].sort().join('') === 'HO' && t.takes === 1, 'bad', 'It is what hydrogen has already burnt to, so there is no energy left to get from it.']),
  },
  {
    id: 'materials', name: 'materials and manufacturing', as: 'in making materials', asked: /material|plastic|polymer|manufactur|industr|textile|fabric|clothing|paint|adhesive|glue|coating|packaging|rubber|glass|ceramic|3-?d print|composite|resin|nylon/i,
    terms: ['polymerization', 'polymer synthesis', 'composite material', 'coating', 'adhesive', 'packaging films', 'textile', 'monomer'], told: /polymer|plastic|composite|coating|adhesive|packaging|textile|fib(?:er|re)|resin|monomer|rubber|paint|glass|ceramic|alloy|steel|cement/i,
    fit: (t) => fit(
      [t.groups.has('alkene') && molecule(t), 'good', 'Its C=C can open and link to the next, over and over, which is how long-chain plastics are built up.'],
      [t.groups.has('carboxylic acid') && (t.groups.has('alcohol') || t.groups.has('amine')) && molecule(t), 'good', 'It has two ends that can join to one another, which is how polyesters and nylons are linked.'],
      [t.kind === 'chain', 'good', 'It is made of long chains, which tangle and hold. That is what makes something a plastic, a fibre or a gel.'],
      [t.kind === 'metal', 'good', 'It is a metal, whose layers slide over one another without coming apart, so it can be shaped.'],
      [t.kind === 'salt' && (t.melts ?? 0) > 1500, 'good', `It melts only at ${Math.round(t.melts ?? 0)} \u00b0C, which suits linings and ceramics.`]),
  },
  {
    id: 'construction', name: 'building', as: 'in building', asked: /construction|concrete|cement|building|bridge|mortar|plaster/i, terms: ['concrete', 'cement', 'construction material', 'mortar'], told: /concrete|cement|construction|mortar|building material|plaster/i,
    fit: (t) => fit([t.symbols.has('Ca') && t.symbols.has('O'), 'good', 'It has calcium and oxygen, which cement is built on.'], [t.kind === 'metal' && (t.melts ?? 0) > 900, 'good', 'It is a metal with a high melting point, and can carry load.'], [t.kind === 'chain' && t.gives > 4, 'good', 'It thickens water, which keeps wet mortar or concrete from separating.']),
  },
  {
    id: 'cleaning', name: 'cleaning', as: 'for cleaning', asked: /clean(?!.*water)|detergent|soap|stain|degreas|descal|disinfect/i, terms: ['detergent', 'cleaning agent', 'surfactant', 'disinfectant', 'solvent for cleaning'], told: /detergent|cleaning|surfactant|disinfect|degreas|soap|bleach/i,
    fit: (t) => fit([t.acids > 0 && molecule(t), 'good', 'It is an acid, which dissolves limescale.'], [molecule(t) && (t.logP ?? 9) < 1.5 && t.groups.has('alcohol'), 'good', 'It mixes with both water and grease, so it carries one away in the other.'], [t.symbols.size === 2 && t.symbols.has('O') && t.symbols.has('H') && t.takes === 2, 'good', 'It is an oxidiser, which bleaches stains and kills microbes.'], poison(t)),
  },
  {
    id: 'cosmetics', name: 'cosmetics', as: 'in cosmetics', asked: /cosmetic|skin ?care|make-?up|shampoo|perfume|lotion|sunscreen/i, terms: ['cosmetic', 'skin care', 'dermatological', 'fragrance', 'sunscreen'], told: /cosmetic|skin|lotion|shampoo|fragrance|perfume|sunscreen|toothpaste/i,
    fit: (t) => fit([t.gives >= 3, 'good', `It has ${t.gives} hydrogens on oxygen or nitrogen, which hold water, so it keeps things moist.`], [t.kind === 'chain' && t.gives > 4, 'good', 'It thickens water into a smooth gel.'], [t.groups.has('ester') && (t.mass ?? 999) < 250, 'good', 'Small esters evaporate and often smell pleasant.'], poison(t)),
  },
  {
    id: 'environment', name: 'the environment', as: 'in the environment', asked: /environment|climate|pollut|greenhouse|carbon capture|ecolog/i, terms: ['environmental remediation', 'greenhouse gas', 'pollutant', 'carbon capture', 'biodegradation'], told: /remediation|greenhouse|pollut|carbon capture|biodegrad|atmospher|emission|climate/i,
    fit: (t) => fit([['CO', 'CH'].includes([...t.symbols].sort().join('')) && t.mass !== null && t.mass < 45 && (t.doubles === 2 || t.hydrocarbon), 'bad', 'It takes up infrared, so in the air it holds heat in.'], [t.kind === 'chain' && t.gives > 4, 'good', 'It comes from living things, which can also break it down again.'], [t.kind === 'chain' && t.hydrocarbon, 'bad', 'Hardly anything living can break its carbon chain, so it stays where it is left.']),
  },
  {
    id: 'biology', name: 'living things', as: 'in living things', asked: /biolog|living things|in the body|human body|metaboli|enzyme|cells?\b|dna|physiolog/i, terms: ['metabolism', 'physiological role', 'biosynthesis', 'enzyme', 'signaling'], told: /metabol|physiolog|enzym|biosynth|receptor|cells?\b|signal|protein|brain|blood/i, fit: () => ({ good: [], bad: [] }),
  },
  {
    id: 'laboratory', name: 'the laboratory', as: 'in the laboratory', asked: /laborator|\blab\b|scientific research|\bresearch\b|solvent|reagent|catalyst|chemistry experiments/i, terms: ['solvent', 'reagent', 'catalyst', 'chromatography', 'standard'], told: /solvent|reagent|catalys|chromatograph|buffer|laborator|standard/i,
    fit: (t) => fit([molecule(t) && t.boils !== null && t.melts !== null && t.melts < 15 && t.boils < 200, 'good', `It is a liquid that boils at ${Math.round(t.boils ?? 0)} \u00b0C, so it can dissolve things and then be driven off.`], poison(t)),
  },
];
function MEDICINE(t: Traits): Fit {
  const small = molecule(t) && t.mass !== null;
  const passes = small && (t.mass ?? 0) <= 500 && t.gives <= 5 && t.takes <= 10 && (t.logP ?? 0) <= 5;
  return fit(
    [passes && !/cancer|fatal/i.test(t.toxic ?? ''), 'good', `It is of a size and kind that the body can take up when swallowed (${t.mass?.toFixed(0)} g/mol, ${t.gives} hydrogen bond donors, ${t.takes} acceptors${t.logP === null ? '' : `, logP ${t.logP}`}: Lipinski\u2019s rule of five). That only says it could get there, and nothing of whether it does any good.`],
    [small && !passes, 'bad', 'It is outside the rule of thumb for what is absorbed when swallowed (Lipinski\u2019s rule of five).'],
    [t.kind === 'chain' && t.gives > 4, 'good', 'It swells into a gel, which can hold a drug and let it out slowly, or cover a wound.'], poison(t));
}
/** Words that name a whole field and nothing narrower. */
const BROAD = /^(?:the )?(?:electronics?|batter(?:y|ies)|medicine|medical (?:use|uses|field)|medically|healthcare|cancer(?: research| treatment)?|aerospace(?: engineering)?|water treatment|agriculture|farming|foods?|cooking|energy|fuels?|materials?(?: science)?|manufacturing|industry|construction|building|cleaning|cosmetics|the environment|environment|biology|living things|the body|the laborator(?:y|ies)|a lab|labs?|research|scientific research|biological function|industrial(?:ly)?)$/i;
/** What was asked about: the field it falls in, and the very words where they are narrower than the field. */
export function fieldFor(words: string): { readonly field: Field; readonly exact: Field | null } {
  const said = words.toLowerCase().replace(/[?.!]+$/, '').trim();
  const core = said.replace(/^(?:(?:a|an|the|to|for|in|as|making|make|create|creating|build|building|produce|producing|some|particular|any|treat|treating) )+/g, '').trim();
  // As they wrote it: "3D", and not "3d".
  const spelt = words.slice(Math.max(0, words.toLowerCase().indexOf(core)), Math.max(0, words.toLowerCase().indexOf(core)) + core.length);
  // The one named first is the one that was meant: "cancer research" is not about the laboratory.
  const found = FIELDS.map((one) => ({ one, at: one.asked.exec(said)?.index ?? Infinity })).filter(({ at }) => at < Infinity).sort((a, b) => a.at - b.at || FIELDS.indexOf(a.one) - FIELDS.indexOf(b.one))[0]?.one ?? null;
  const stems = core.split(/\s+/).map((one) => one.replace(/[^a-z0-9-]/g, '').replace(/(?:ing|ers?|es|s|ed)$/, '')).filter((one) => one.length > 1);
  const exact: Field | null = core === '' || stems.length === 0 || (found !== null && BROAD.test(core)) ? null
    : { id: 'exact', name: spelt, as: `for ${spelt}`, asked: /$^/, terms: stems.length > 1 ? core.split(/\s+/).map((one) => one.replace(/["\\,]/g, '')).filter((one) => !/^(?:a|an|the|of|for|in|to|and|with)$/.test(one)) : [core.replace(/["\\]/g, '')], ...(stems.length > 1 ? { loose: true } : {}), told: new RegExp(stems.map((one) => `(?=.*\\b${one.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`).join(''), 'i'), fit: found?.fit ?? (() => ({ good: [], bad: [] })) };
  return { field: found ?? exact ?? FIELDS.find((one) => one.id === 'materials')!, exact: found === null ? null : exact };
}
