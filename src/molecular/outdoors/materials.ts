import { chainNamed } from '../polymers.js';

/**
 * Things that have a strength, with what has been measured of them.
 *
 * Strength, stretch and stiffness are the usual ranges from handbooks: Gosline's
 * table of silks and the fibres beside them (J. Exp. Biol. 1999), Morton and
 * Hearle for cloth fibres, DuPont's guide for Kevlar, and the CRC Handbook and
 * makers' sheets for plastics and metals. They are of the form each is named in:
 * nylon as it is spun, and not as it is moulded.
 *
 * **How soon the sun halves them is much less sure than the rest.** It depends on
 * the place, the thickness and what was mixed in, and those who measured it
 * disagree. So it is a wide range, of the bare stuff, and is said to be rough.
 */
export type Form = 'fibre' | 'wire' | 'solid' | 'film';
type Span = readonly [low: number, high: number];
export interface Material {
  readonly name: string;
  readonly also: readonly string[];
  readonly form: Form;
  /** Millions of pascals, when it breaks. */
  readonly strength: Span;
  /** How much longer it is by then, in hundredths. */
  readonly stretch: Span;
  /** Billions of pascals. */
  readonly stiff: Span;
  /** Grams in a cubic centimetre. */
  readonly density: number;
  /** Of its strength, when it is soaked through. Nought is that it comes apart. */
  readonly wet: number;
  readonly rain: string;
  /** Celsius: nothing is left of its strength there, and it is soft or stiff enough to matter well before. */
  readonly melts: number;
  readonly heat: string;
  /** Months outside in strong sun until a bare thread has half its strength. Null where the sun does nothing to speak of, and nothing at all where nobody has told me. */
  readonly sun?: Span | null;
  readonly light: string;
  /** Millionths of a metre eaten away in a year outside, from each side. */
  readonly rusts?: Span;
  readonly cost: 'cheap' | 'fair' | 'dear' | 'not sold';
  /** Read from the web just now, and from nothing that is kept here. */
  /** What its chain is, where that goes by another name. */
  readonly chain?: string;
  readonly read?: readonly { readonly title: string; readonly url: string }[];
}
const SUN = { protein: 'Sunlight cuts protein chains and yellows them.', amide: 'Ultraviolet breaks the links between its units.', plain: 'Ultraviolet and oxygen cut its chains, and it goes chalky and brittle. Black or stabilised grades last many times longer.', none: 'Sunlight does next to nothing to it.' };
const DRY = 'Water does nothing to it.';
const GUM = { sun: [3, 24], light: 'Sunlight slowly cuts sugar chains.', melts: 200, heat: 'It chars before it melts.', cost: 'cheap', form: 'film' } as const;

export const MATERIALS: readonly Material[] = [
  /* silks, and what people spin */
  { name: 'Spider silk', also: ['dragline silk', 'spidersilk', 'spider web', 'spiderweb', 'spider webs', 'web silk'], form: 'fibre', strength: [900, 1_400], stretch: [20, 35], stiff: [7, 14], density: 1.3, wet: 0.8, rain: 'Wet, it shrinks by up to half and goes rubbery.', melts: 250, heat: 'It chars before it melts.', sun: [0.5, 3], light: 'A few hours of sun can toughen it. After a couple of days it starts to get weaker.', cost: 'not sold' },
  { name: 'Silk', also: ['silkworm silk', 'bombyx silk', 'mulberry silk', 'fibroin'], form: 'fibre', strength: [400, 650], stretch: [15, 25], stiff: [6, 10], density: 1.34, wet: 0.85, rain: 'It is a little weaker wet, and recovers.', melts: 250, heat: 'It chars before it melts.', sun: [0.5, 2], light: `${SUN.protein} Silk is among the worst of all fibres for this.`, cost: 'dear' },
  { name: 'Nylon', also: ['nylon 6', 'nylon-6', 'nylon 66', 'nylon 6,6', 'nylon 6.6', 'polyamide', 'fishing line', 'paracord'], form: 'fibre', strength: [500, 950], stretch: [15, 28], stiff: [2.5, 5.5], density: 1.14, wet: 0.88, rain: 'It takes up water, goes a little longer and softer, and recovers when dry.', melts: 220, heat: 'It is noticeably weaker from about 100 \u00b0C.', sun: [4, 12], light: SUN.amide, cost: 'cheap' },
  { name: 'PET', also: ['polyester', 'polyethylene terephthalate', 'dacron', 'terylene', 'polyester rope'], form: 'fibre', strength: [550, 1_000], stretch: [8, 18], stiff: [9, 15], density: 1.38, wet: 1, rain: DRY, melts: 255, heat: 'It keeps most of its strength to about 120 \u00b0C.', sun: [10, 30], light: 'It stands the sun better than most, since its rings take up the light without coming apart so easily.', cost: 'cheap' },
  { name: 'Polypropylene', also: ['polypropene', 'pp', 'pp rope', 'polypropylene rope'], form: 'fibre', strength: [350, 650], stretch: [14, 25], stiff: [3, 8], density: 0.91, wet: 1, rain: `${DRY} It floats.`, melts: 162, heat: 'It softens from about 90 \u00b0C.', sun: [1.5, 6], light: SUN.plain, cost: 'cheap' },
  { name: 'Dyneema', also: ['uhmwpe', 'spectra', 'hmpe', 'ultra high molecular weight polyethylene', 'dyneema rope'], form: 'fibre', strength: [2_700, 3_900], stretch: [3, 4], stiff: [90, 130], density: 0.97, wet: 1, rain: `${DRY} It floats.`, melts: 147, heat: 'It is not to be used above about 70 \u00b0C, and under a steady pull it slowly creeps longer.', sun: [12, 40], light: 'It stands the sun fairly well, for a plastic.', cost: 'dear' },
  { name: 'Kevlar', also: ['aramid', 'para-aramid', 'twaron', 'kevlar 49', 'kevlar 29'], form: 'fibre', strength: [2_900, 3_600], stretch: [2.4, 3.6], stiff: [70, 125], density: 1.44, wet: 0.95, rain: 'It is hardly weaker wet, but long soaking does it harm.', melts: 450, heat: 'It does not melt. It is about a fifth weaker at 180 \u00b0C.', sun: [1.5, 8], light: 'Ultraviolet breaks the links between its rings. It is always covered where it is used outside.', cost: 'dear' },
  { name: 'Acrylic fibre', also: ['acrylic', 'pan fibre', 'polyacrylonitrile', 'acrylic yarn'], form: 'fibre', strength: [230, 420], stretch: [25, 45], stiff: [3, 7], density: 1.17, wet: 0.87, rain: 'It is a little weaker wet.', melts: 235, heat: 'It softens from about 90 \u00b0C.', sun: [40, 120], light: 'It is one of the best of all cloth fibres in the sun, which is why awnings are made of it.', cost: 'cheap' },
  { name: 'Spandex', also: ['elastane', 'lycra'], form: 'fibre', strength: [60, 150], stretch: [400, 700], stiff: [0.005, 0.03], density: 1.2, wet: 0.9, rain: 'Water hardly matters to it. Chlorine does.', melts: 230, heat: 'It loses its spring from about 150 \u00b0C.', sun: [4, 18], light: 'It yellows and loses its spring.', cost: 'fair' },
  { name: 'Cellulose', also: ['cotton', 'cotton thread', 'cotton string', 'cotton rope', 'string'], form: 'fibre', strength: [300, 700], stretch: [5, 9], stiff: [5, 12], density: 1.52, wet: 1.1, rain: 'It is a little stronger wet. Left damp, it rots within months.', melts: 250, heat: 'It scorches from about 150 \u00b0C.', sun: [3, 9], light: 'Sunlight cuts its sugar chains, faster when it is damp.', cost: 'cheap' },
  { name: 'Hemp', also: ['hemp rope', 'flax', 'linen', 'jute'], form: 'fibre', strength: [300, 900], stretch: [1.5, 4], stiff: [25, 70], density: 1.48, wet: 1.05, rain: 'It is as strong wet. Left damp, it rots within months.', melts: 250, heat: 'It scorches from about 150 \u00b0C.', sun: [3, 10], light: 'Sunlight cuts its sugar chains, faster when it is damp.', cost: 'cheap' },
  { name: 'Wool', also: ['sheep wool', 'keratin', 'hair', 'human hair', 'yarn'], form: 'fibre', strength: [130, 220], stretch: [28, 45], stiff: [2.3, 4.5], density: 1.31, wet: 0.78, rain: 'It is about a fifth weaker wet, and stretches more.', melts: 230, heat: 'It chars before it melts.', sun: [4, 11], light: SUN.protein, cost: 'fair' },
  { name: 'PLA', also: ['polylactic acid', 'polylactide', 'pla filament'], form: 'solid', strength: [45, 70], stretch: [2, 8], stiff: [2.7, 4], density: 1.24, wet: 0.95, rain: 'Rain does little to it. Warm and wet for months, it falls apart.', melts: 62, heat: 'It goes soft at about 55 to 60 \u00b0C, which a parked car reaches.', sun: [6, 24], light: 'It goes brittle slowly.', cost: 'cheap' },
  { name: 'PVA fibre', also: ['vinylon', 'kuralon', 'polyvinyl alcohol fibre'], form: 'fibre', strength: [800, 1_600], stretch: [6, 12], stiff: [20, 42], density: 1.3, wet: 0.8, rain: 'The kind that is treated stands water. The plain kind dissolves.', melts: 220, heat: 'It is weaker from about 120 \u00b0C, and sooner when wet.', sun: [12, 36], light: 'It stands the sun fairly well.', cost: 'fair' },
  { name: 'Polyvinyl alcohol', also: ['pva film', 'pvoh', 'polyvinyl alcohol film'], form: 'film', strength: [30, 90], stretch: [80, 300], stiff: [0.3, 2.5], density: 1.27, wet: 0, rain: 'It dissolves. Rain would take it away.', melts: 200, heat: 'It softens from about 80 \u00b0C.', sun: [12, 36], light: 'It stands the sun fairly well.', cost: 'cheap' },
  /* plastics as they are moulded */
  { name: 'Polyethylene', also: ['polythene', 'plastic bag', 'hdpe', 'ldpe', 'pe plastic'], form: 'solid', strength: [18, 33], stretch: [100, 900], stiff: [0.3, 1.1], density: 0.95, wet: 1, rain: DRY, melts: 128, heat: 'It is soft from about 80 \u00b0C.', sun: [3, 14], light: SUN.plain, cost: 'cheap' },
  { name: 'PVC', also: ['polyvinyl chloride', 'vinyl'], form: 'solid', strength: [40, 55], stretch: [20, 100], stiff: [2.4, 3.6], density: 1.38, wet: 1, rain: DRY, melts: 85, heat: 'The stiff kind goes soft at about 70 to 80 \u00b0C.', sun: [24, 84], light: 'As it is sold, with stabilisers in it, it lasts for years and fades.', cost: 'cheap' },
  { name: 'Polystyrene', also: ['solid polystyrene', 'ps plastic'], form: 'solid', strength: [35, 52], stretch: [1.5, 3.5], stiff: [3, 3.5], density: 1.05, wet: 1, rain: DRY, melts: 100, heat: 'It goes soft at about 90 \u00b0C.', sun: [3, 18], light: 'Its rings take up ultraviolet. It yellows and crazes.', cost: 'cheap' },
  { name: 'PTFE', also: ['teflon', 'polytetrafluoroethylene'], form: 'solid', strength: [20, 35], stretch: [200, 400], stiff: [0.4, 0.75], density: 2.17, wet: 1, rain: 'Water rolls off it.', melts: 327, heat: 'It can be used to about 260 \u00b0C.', sun: null, light: 'Sunlight does nothing to it: its bonds to fluorine are too strong for the light to break.', cost: 'dear' },
  { name: 'Polycarbonate', also: ['lexan', 'makrolon'], form: 'solid', strength: [55, 72], stretch: [70, 120], stiff: [2.1, 2.5], density: 1.2, wet: 1, rain: DRY, melts: 147, heat: 'It keeps its shape to about 120 \u00b0C.', sun: [24, 80], light: 'It yellows, and goes brittle at the surface.', cost: 'fair' },
  { name: 'Rubber', also: ['natural rubber', 'latex', 'polyisoprene', 'rubber band'], form: 'solid', strength: [15, 30], stretch: [500, 850], stiff: [0.001, 0.005], density: 0.94, wet: 1, rain: DRY, melts: 200, heat: 'It hardens and cracks with long heat above about 80 \u00b0C.', sun: [3, 18], light: 'Sun and the ozone in the air crack it, most of all where it is stretched.', cost: 'cheap' },
  { name: 'Silicone', also: ['silicone rubber', 'pdms', 'polydimethylsiloxane'], form: 'solid', strength: [5, 11], stretch: [200, 700], stiff: [0.001, 0.05], density: 1.15, wet: 1, rain: 'Water beads on it.', melts: 320, heat: 'It can be used from about \u221255 to 200 \u00b0C.', sun: null, light: 'Sunlight does next to nothing to it. That is why windows are sealed with it.', cost: 'fair' },
  /* what glues, cements and resins dry to */
  { name: 'Raw rubber', also: ['uncured rubber', 'unvulcanised rubber', 'dried rubber cement', 'crepe rubber'], form: 'solid', strength: [0.5, 3], stretch: [400, 1_200], stiff: [0.0005, 0.002], density: 0.92, wet: 1, rain: DRY, melts: 120, heat: 'It is not cured, so it goes soft and sticky from about 50 \u00b0C.', sun: [1, 8], light: 'Sun and ozone make it sticky first, and then brittle.', cost: 'cheap', chain: 'Rubber' },
  { name: 'Neoprene', also: ['polychloroprene', 'dried contact cement', 'wetsuit'], form: 'solid', strength: [3, 20], stretch: [300, 900], stiff: [0.001, 0.006], density: 1.23, wet: 1, rain: DRY, melts: 140, heat: 'It softens from about 90 \u00b0C.', sun: [12, 60], light: 'It stands the sun far better than ordinary rubber.', cost: 'fair' },
  { name: 'Polyvinyl acetate', also: ['dried glue', 'dried white glue', 'pvac'], form: 'film', strength: [5, 35], stretch: [10, 250], stiff: [0.05, 1.5], density: 1.18, wet: 0.2, rain: 'It goes white and soft, and comes off.', melts: 75, heat: 'It is soft from about 35 \u00b0C.', sun: [12, 48], light: 'It stands the sun fairly well.', cost: 'cheap' },
  { name: 'Superglue', also: ['super glue', 'krazy glue', 'cyanoacrylate'], form: 'solid', strength: [12, 35], stretch: [1, 5], stiff: [1, 2.5], density: 1.1, wet: 0.6, rain: 'Weeks of damp weaken it.', melts: 120, heat: 'It lets go from about 80 \u00b0C.', sun: [6, 24], light: 'It goes brittle.', cost: 'fair' },
  { name: 'Hot glue', also: ['glue stick', 'hot melt', 'eva', 'dried hot glue'], form: 'solid', strength: [2, 10], stretch: [100, 700], stiff: [0.01, 0.08], density: 0.95, wet: 1, rain: DRY, melts: 85, heat: 'It is soft from about 60 \u00b0C.', sun: [6, 30], light: SUN.plain, cost: 'cheap' },
  { name: 'UV resin', also: ['cured uv resin', 'printer resin', 'resin print'], form: 'solid', strength: [20, 65], stretch: [2, 20], stiff: [0.8, 2.8], density: 1.18, wet: 0.9, rain: 'It takes up a little water.', melts: 110, heat: 'It softens from about 60 \u00b0C.', sun: [3, 18], light: 'The light that sets it goes on working, and it yellows and goes brittle.', cost: 'fair' },
  { name: 'Paint film', also: ['dried paint', 'dried acrylic paint'], form: 'film', strength: [3, 15], stretch: [30, 300], stiff: [0.02, 0.5], density: 1.4, wet: 0.5, rain: 'It softens a little and recovers.', melts: 150, heat: 'It is sticky from about 50 \u00b0C.', sun: [60, 180], light: 'It is made to stand the sun.', cost: 'cheap' },
  { name: 'Polyurethane', also: ['pu rubber', 'urethane', 'dried gorilla glue', 'pu foam'], form: 'solid', strength: [15, 50], stretch: [100, 600], stiff: [0.01, 0.3], density: 1.15, wet: 0.9, rain: 'The usual kind stands water for years.', melts: 180, heat: 'It is weaker from about 80 \u00b0C.', sun: [6, 30], light: 'It yellows, and its surface cracks.', cost: 'fair' },
  /* wires and stiff fibres */
  { name: 'Steel', also: ['mild steel', 'iron', 'steel bar', 'steel rod'], form: 'wire', strength: [370, 550], stretch: [18, 30], stiff: [200, 210], density: 7.85, wet: 1, rain: 'Water does not weaken it at once, but it rusts.', melts: 1_000, heat: 'It keeps its strength to about 400 \u00b0C.', sun: null, light: SUN.none, rusts: [20, 80], cost: 'cheap' },
  { name: 'Steel wire', also: ['high-tensile steel', 'high tensile steel', 'piano wire', 'steel cable', 'spring steel', 'wire rope'], form: 'wire', strength: [1_400, 2_200], stretch: [0.8, 3], stiff: [195, 210], density: 7.85, wet: 1, rain: 'Water does not weaken it at once, but it rusts.', melts: 1_000, heat: 'It starts to lose its temper from about 250 \u00b0C.', sun: null, light: SUN.none, rusts: [20, 80], cost: 'cheap' },
  { name: 'Aluminium', also: ['aluminum', 'aluminium alloy', 'aluminum alloy', 'aluminium wire'], form: 'wire', strength: [90, 310], stretch: [10, 35], stiff: [68, 71], density: 2.7, wet: 1, rain: 'Its skin of oxide keeps water off.', melts: 500, heat: 'It is much weaker from about 200 \u00b0C.', sun: null, light: SUN.none, cost: 'cheap' },
  { name: 'Copper', also: ['copper wire'], form: 'wire', strength: [210, 390], stretch: [5, 45], stiff: [117, 130], density: 8.96, wet: 1, rain: 'It goes green at the surface, which protects it.', melts: 900, heat: 'It softens from about 200 \u00b0C.', sun: null, light: SUN.none, cost: 'fair' },
  { name: 'Carbon fibre', also: ['carbon fiber', 'graphite fibre'], form: 'fibre', strength: [3_500, 4_900], stretch: [1.3, 2], stiff: [230, 300], density: 1.78, wet: 1, rain: DRY, melts: 700, heat: 'Bare, it stands heat until it burns. The resin round it gives way long before.', sun: null, light: 'Nothing happens to the fibre. The resin round it chalks unless it is painted.', cost: 'dear' },
  { name: 'Glass fibre', also: ['fibreglass', 'fiberglass', 'glass fiber', 'e-glass'], form: 'fibre', strength: [2_000, 3_450], stretch: [2.5, 4.8], stiff: [70, 76], density: 2.56, wet: 0.75, rain: 'Water creeps into its smallest cracks and weakens it.', melts: 800, heat: 'It keeps its strength to about 300 \u00b0C.', sun: null, light: SUN.none, cost: 'cheap' },
  /* what things are built of */
  { name: 'Wood', also: ['pine', 'oak', 'timber', 'plank', 'a stick', 'stick', 'birch', 'bamboo cane'], form: 'solid', strength: [40, 130], stretch: [0.7, 1.6], stiff: [8, 14], density: 0.55, wet: 0.7, rain: 'Wet through it is about a third weaker, and left damp it rots.', melts: 300, heat: 'It dries and weakens from about 100 \u00b0C, and chars from about 250 \u00b0C.', sun: [120, 400], light: 'Sunlight greys the outside of it by a fraction of a millimetre a year.', cost: 'cheap' },
  { name: 'Bamboo', also: ['bamboo pole', 'bamboo stick'], form: 'solid', strength: [120, 300], stretch: [1, 2.2], stiff: [10, 20], density: 0.7, wet: 0.75, rain: 'Wet it is weaker, and left damp it rots.', melts: 300, heat: 'It chars from about 250 \u00b0C.', sun: [60, 240], light: 'Sunlight greys and splits the outside.', cost: 'cheap' },
  { name: 'Paper', also: ['a4 paper', 'printer paper', 'newspaper', 'paper sheet'], form: 'film', strength: [20, 60], stretch: [1, 4], stiff: [2, 7], density: 0.8, wet: 0.04, rain: 'Its fibres are only held by each other, and water lets them go.', melts: 250, heat: 'It browns from about 150 \u00b0C and catches fire at about 230 \u00b0C.', sun: [3, 24], light: 'It yellows, and cheap paper goes brittle.', cost: 'cheap' },
  { name: 'Cardboard', also: ['carton', 'cardboard box', 'corrugated cardboard'], form: 'film', strength: [3, 15], stretch: [1, 4], stiff: [0.3, 2], density: 0.3, wet: 0.08, rain: 'It goes to a pulp.', melts: 250, heat: 'It browns from about 150 \u00b0C and catches fire at about 230 \u00b0C.', sun: [6, 36], light: 'It yellows and goes brittle.', cost: 'cheap' },
  { name: 'Leather', also: ['cowhide', 'rawhide', 'suede'], form: 'solid', strength: [10, 35], stretch: [30, 80], stiff: [0.03, 0.3], density: 0.95, wet: 0.9, rain: 'It softens, and dries stiff.', melts: 200, heat: 'Wet, it shrinks at about 70 \u00b0C. Dry, it chars.', sun: [12, 60], light: 'It fades, dries out and cracks.', cost: 'fair' },
  { name: 'Bone', also: ['bones', 'antler', 'ivory'], form: 'solid', strength: [90, 160], stretch: [1, 2.6], stiff: [12, 21], density: 1.9, wet: 1, rain: 'Rain does little to it in a year.', melts: 400, heat: 'What binds it burns away from about 250 \u00b0C.', sun: [24, 120], light: 'It bleaches, and cracks over years.', cost: 'fair' },
  { name: 'Concrete', also: ['mortar', 'set cement', 'concrete slab'], form: 'solid', strength: [2, 5], stretch: [0.008, 0.02], stiff: [20, 40], density: 2.35, wet: 0.95, rain: 'Rain does it no harm. Water that freezes in it cracks it.', melts: 900, heat: 'It is much weaker from about 400 \u00b0C.', sun: null, light: 'Sunlight does nothing to it.', cost: 'cheap' },
  { name: 'Brick', also: ['bricks', 'terracotta', 'clay brick'], form: 'solid', strength: [1, 5], stretch: [0.006, 0.03], stiff: [5, 20], density: 1.9, wet: 0.9, rain: 'It takes up water and is hardly the weaker. Frost splits it.', melts: 1_100, heat: 'It was made at about 1,000 \u00b0C and does not mind heat.', sun: null, light: 'Sunlight does nothing to it.', cost: 'cheap' },
  { name: 'Glass', also: ['window glass', 'glass rod', 'soda lime glass'], form: 'solid', strength: [30, 90], stretch: [0.04, 0.13], stiff: [68, 74], density: 2.5, wet: 0.8, rain: 'Rain runs off. Water creeping into a scratch weakens it slowly.', melts: 600, heat: 'It softens at about 550 \u00b0C. Heated unevenly it cracks long before.', sun: null, light: 'Light goes through it.', cost: 'cheap' },
  { name: 'Ceramic', also: ['porcelain', 'pottery', 'china', 'tile', 'stoneware'], form: 'solid', strength: [20, 70], stretch: [0.02, 0.09], stiff: [50, 90], density: 2.4, wet: 1, rain: 'Glazed, water does nothing to it.', melts: 1_200, heat: 'It was fired hotter than any weather. A sudden change cracks it.', sun: null, light: 'Sunlight does nothing to it.', cost: 'cheap' },
  { name: 'Stone', also: ['rock', 'granite', 'marble', 'limestone', 'slate', 'pebble'], form: 'solid', strength: [3, 20], stretch: [0.008, 0.03], stiff: [30, 70], density: 2.65, wet: 0.95, rain: 'Rain wears marble and limestone by hundredths of a millimetre a year, and granite by less.', melts: 1_000, heat: 'It cracks in a fire.', sun: null, light: 'Sunlight does nothing to it.', cost: 'cheap' },
  { name: 'Acrylic glass', also: ['plexiglass', 'perspex', 'pmma', 'acrylic sheet'], form: 'solid', strength: [50, 77], stretch: [2, 6], stiff: [2.4, 3.3], density: 1.18, wet: 1, rain: DRY, melts: 105, heat: 'It goes soft at about 100 \u00b0C.', sun: [120, 360], light: 'It is one of the best of all plastics in the sun, and stays clear for a decade.', cost: 'fair' },
  { name: 'ABS', also: ['abs plastic', 'lego', 'lego plastic'], form: 'solid', strength: [30, 50], stretch: [5, 40], stiff: [1.8, 2.6], density: 1.05, wet: 1, rain: DRY, melts: 105, heat: 'It goes soft at about 95 \u00b0C.', sun: [6, 24], light: 'It yellows and goes brittle.', cost: 'cheap' },
  { name: 'Epoxy', also: ['epoxy resin', 'resin', 'epoxy glue'], form: 'solid', strength: [35, 90], stretch: [1.5, 7], stiff: [2.2, 3.8], density: 1.2, wet: 0.9, rain: 'It takes up a little water over months.', melts: 120, heat: 'The usual kind goes soft at about 60 to 80 \u00b0C.', sun: [6, 30], light: 'It yellows and chalks.', cost: 'fair' },
  { name: 'Wax', also: ['candle wax', 'candle', 'paraffin wax', 'beeswax'], form: 'solid', strength: [0.8, 3], stretch: [1, 6], stiff: [0.05, 0.3], density: 0.9, wet: 1, rain: 'Water runs off it.', melts: 56, heat: 'It is soft from about 35 \u00b0C, and melts at about 55 to 65 \u00b0C.', sun: [24, 120], light: 'The sun does more by warming it than by its light.', cost: 'cheap' },
  { name: 'Ice', also: ['ice cube', 'icicle', 'frozen water'], form: 'solid', strength: [0.7, 3.1], stretch: [0.01, 0.04], stiff: [8, 10], density: 0.917, wet: 1, rain: 'Rain melts it.', melts: 0, heat: 'It melts at 0 \u00b0C.', sun: null, light: 'Sunlight melts it, and does nothing else to it.', cost: 'cheap' },
  /* the other metals, and the strongest things there are */
  { name: 'Stainless steel', also: ['inox', 'stainless'], form: 'wire', strength: [500, 800], stretch: [35, 60], stiff: [190, 200], density: 7.95, wet: 1, rain: 'Its skin of oxide keeps it from rusting.', melts: 1_050, heat: 'It keeps most of its strength to about 500 \u00b0C.', sun: null, light: SUN.none, cost: 'fair' },
  { name: 'Cast iron', also: ['pig iron'], form: 'wire', strength: [140, 350], stretch: [0.3, 1], stiff: [80, 150], density: 7.2, wet: 1, rain: 'It rusts.', melts: 900, heat: 'It keeps its strength to about 400 \u00b0C.', sun: null, light: SUN.none, rusts: [20, 80], cost: 'cheap' },
  { name: 'Brass', also: ['brass wire'], form: 'wire', strength: [300, 580], stretch: [10, 55], stiff: [97, 115], density: 8.5, wet: 1, rain: 'It dulls.', melts: 850, heat: 'It is weaker from about 200 \u00b0C.', sun: null, light: SUN.none, cost: 'fair' },
  { name: 'Bronze', also: ['phosphor bronze'], form: 'wire', strength: [280, 620], stretch: [8, 55], stiff: [95, 120], density: 8.8, wet: 1, rain: 'It goes brown and then green, which protects it.', melts: 850, heat: 'It is weaker from about 250 \u00b0C.', sun: null, light: SUN.none, cost: 'fair' },
  { name: 'Titanium', also: ['titanium wire', 'titanium alloy'], form: 'wire', strength: [240, 1_000], stretch: [10, 30], stiff: [103, 116], density: 4.5, wet: 1, rain: 'Nothing in the weather touches it.', melts: 1_200, heat: 'It keeps most of its strength to about 400 \u00b0C.', sun: null, light: SUN.none, cost: 'dear' },
  { name: 'Gold', also: ['gold wire', 'pure gold'], form: 'wire', strength: [110, 220], stretch: [4, 45], stiff: [77, 80], density: 19.3, wet: 1, rain: 'Nothing in the weather touches it.', melts: 900, heat: 'It softens from about 200 \u00b0C.', sun: null, light: SUN.none, cost: 'dear' },
  { name: 'Silver', also: ['silver wire'], form: 'wire', strength: [130, 330], stretch: [5, 50], stiff: [72, 83], density: 10.5, wet: 1, rain: 'It tarnishes black from sulfur in the air.', melts: 850, heat: 'It softens from about 200 \u00b0C.', sun: null, light: SUN.none, cost: 'dear' },
  { name: 'Lead', also: ['lead wire'], form: 'wire', strength: [12, 20], stretch: [30, 60], stiff: [14, 18], density: 11.3, wet: 1, rain: 'It dulls, and a little of it goes into the water, which is poisonous.', melts: 327, heat: 'It sags under its own weight even at room temperature.', sun: null, light: SUN.none, cost: 'cheap' },
  { name: 'Tin', also: ['tin wire', 'pewter'], form: 'wire', strength: [11, 25], stretch: [30, 70], stiff: [41, 50], density: 7.3, wet: 1, rain: 'It keeps its shine.', melts: 232, heat: 'It is soft from about 100 \u00b0C.', sun: null, light: SUN.none, cost: 'fair' },
  { name: 'Zinc', also: ['zinc sheet'], form: 'wire', strength: [100, 200], stretch: [30, 65], stiff: [90, 108], density: 7.1, wet: 1, rain: 'It greys over, and loses about a thousandth of a millimetre a year.', melts: 419, heat: 'It is weaker from about 100 \u00b0C.', sun: null, light: SUN.none, cost: 'cheap' },
  { name: 'Nickel', also: ['nickel wire'], form: 'wire', strength: [320, 530], stretch: [25, 50], stiff: [200, 210], density: 8.9, wet: 1, rain: 'It dulls slowly.', melts: 1_200, heat: 'It keeps most of its strength to about 400 \u00b0C.', sun: null, light: SUN.none, cost: 'fair' },
  { name: 'Magnesium', also: ['magnesium alloy'], form: 'wire', strength: [90, 270], stretch: [3, 15], stiff: [42, 46], density: 1.74, wet: 1, rain: 'It goes dull and pits, faster near the sea.', melts: 500, heat: 'It is weaker from about 120 \u00b0C. As ribbon or dust it burns fiercely once it is lit.', sun: null, light: SUN.none, cost: 'fair' },
  { name: 'Platinum', also: ['platinum wire'], form: 'wire', strength: [125, 240], stretch: [25, 45], stiff: [165, 172], density: 21.5, wet: 1, rain: 'Nothing in the weather touches it.', melts: 1_500, heat: 'It keeps its shine to any heat of a fire.', sun: null, light: SUN.none, cost: 'dear' },
  { name: 'Tungsten', also: ['tungsten wire', 'wolfram'], form: 'wire', strength: [900, 3_000], stretch: [0.5, 3], stiff: [340, 411], density: 19.3, wet: 1, rain: 'It dulls slowly.', melts: 2_500, heat: 'It keeps its strength hotter than any other metal, where no air gets to it.', sun: null, light: SUN.none, cost: 'dear' },
  { name: 'Diamond', also: ['diamonds'], form: 'solid', strength: [400, 2_800], stretch: [0.04, 0.25], stiff: [1_000, 1_150], density: 3.51, wet: 1, rain: 'Nothing in the weather touches it.', melts: 800, heat: 'It burns in air from about 800 \u00b0C.', sun: null, light: 'Sunlight does nothing to it.', cost: 'dear' },
  { name: 'Graphene', also: ['graphene sheet'], form: 'film', strength: [90_000, 130_000], stretch: [12, 25], stiff: [900, 1_050], density: 2.27, wet: 1, rain: 'Nothing in the weather touches it.', melts: 600, heat: 'It burns in air from about 500 \u00b0C.', sun: null, light: 'Sunlight does next to nothing to it.', cost: 'not sold' },
  /* what the kitchen can make a film of */
  { name: 'Gelatin', also: ['gelatine', 'collagen', 'jello', 'jelly'], strength: [30, 110], stretch: [2, 30], stiff: [0.7, 3.5], density: 1.35, wet: 0.03, rain: 'It swells to a jelly, and warm water takes it away.', ...GUM, light: SUN.protein },
  { name: 'Starch', also: ['amylose', 'corn starch', 'cornstarch', 'cornflour', 'potato starch'], strength: [5, 40], stretch: [2, 40], stiff: [0.1, 2], density: 1.5, wet: 0.05, rain: 'It goes soft and falls apart.', ...GUM },
  { name: 'Pectin', also: ['e440'], strength: [15, 60], stretch: [2, 15], stiff: [0.8, 3], density: 1.5, wet: 0, rain: 'It dissolves.', ...GUM },
  { name: 'Xanthan gum', also: ['xanthan', 'e415'], strength: [10, 50], stretch: [3, 30], stiff: [0.3, 2.5], density: 1.5, wet: 0, rain: 'It turns to slime.', ...GUM },
  { name: 'Guar gum', also: ['guar', 'e412', 'guaran'], strength: [15, 60], stretch: [3, 30], stiff: [0.3, 2.5], density: 1.49, wet: 0, rain: 'It turns to slime.', ...GUM },
];
const flat = (name: string) => name.trim().toLowerCase().replace(/^(?:an? |the |some |plain |bare )/, '').replace(/\bfiber\b/g, 'fibre').replace(/\s+/g, ' ');
const LEARNT = new Map<string, Material>();
export function materialNamed(name: string): Material | null {
  const said = flat(name);
  const tries = [said, said.replace(/ (?:fibres?|threads?|ropes?|cords?|strings?|lines?|wires?|cables?|yarns?|films?|plastic|strands?)$/, '')];
  for (const one of tries) {
    const found = MATERIALS.find((each) => flat(each.name) === one || each.also.some((other) => flat(other) === one)) ?? LEARNT.get(one);
    if (found !== undefined) return found;
  }
  const chain = chainNamed(said);
  return chain === null ? null : MATERIALS.find((each) => each.name === chain.name) ?? null;
}
export const learnMaterial = (name: string, it: Material): void => { LEARNT.set(flat(name), it); };
export const learntMaterials = (): Array<[string, Material]> => [...LEARNT];
export const forgetMaterials = (): void => LEARNT.clear();
/** In the middle, as sizes go that are so many times larger or smaller. */
export const likely = ([low, high]: Span): number => Math.sqrt(low * high);

/**
 * How it pulls back as it is stretched, in millions of pascals. Stiff at first
 * and then giving, so that it ends at its strength where it ends at its stretch.
 */
export function pullsBack(strength: number, stretch: number, stiff: number): (strain: number) => number {
  const [e, end] = [stiff * 1_000, stretch / 100];
  const bend = (e * end) / strength - 1;
  return bend <= 0 ? (strain) => (strength * strain) / end : (strain) => (e * strain) / (1 + (bend / end) * strain);
}
/** The other way about: how much longer it is, in percent, when it is pulled so hard. */
export function stretchedBy(strength: number, stretch: number, stiff: number): (stress: number) => number {
  const [e, end] = [stiff * 1_000, stretch / 100];
  const bend = (e * end) / strength - 1;
  return bend <= 0 ? (stress) => (100 * stress * end) / strength : (stress) => (100 * stress) / (e - (stress * bend) / end);
}
/** Joules that a cubic centimetre takes up before it breaks. */
export function toughness(it: Material): number {
  const back = pullsBack(likely(it.strength), likely(it.stretch), likely(it.stiff));
  const end = likely(it.stretch) / 100;
  let sum = 0;
  for (let i = 0; i < 400; i += 1) sum += back(((i + 0.5) / 400) * end) * (end / 400);
  return sum;
}
/** How near one comes to another, in strength, stretch and toughness, and weight for weight. Nought is the same. */
export function unlike(a: Material, b: Material): number {
  const of = (it: Material) => [likely(it.strength) / it.density, likely(it.stretch), toughness(it) / it.density].map(Math.log);
  const [x, y] = [of(a), of(b)];
  return Math.sqrt(x.reduce((sum, one, i) => sum + (one - (y[i] as number)) ** 2, 0) / x.length);
}
/** The nearest to it that can be bought, nearest first. */
export const nearest = (to: Material): Material[] => MATERIALS.filter((one) => one !== to && one.cost !== 'not sold').sort((a, b) => unlike(a, to) - unlike(b, to));
