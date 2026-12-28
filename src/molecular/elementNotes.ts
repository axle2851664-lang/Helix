/**
 * What an element is known for: how it behaves, compounds that matter, what it
 * is used for, and what to be careful of. General reference knowledge, written
 * out for each and not measured; the numbers are in `data/elements.json`.
 *
 * symbol | behaviour | compounds | uses | hazards
 */
const NOTES = `
H|Shares or gives up its one electron; burns readily|H2O, CH4, NH3, HCl|Ammonia and fuel production, fuel cells, refining|Extremely flammable; forms explosive mixtures with air
He|Full first shell; forms no ordinary compounds|none that are stable|Cooling superconducting magnets, balloons, leak detection|Displaces oxygen in closed spaces
Li|Gives up one electron easily; reacts steadily with water|Li2CO3, LiOH, LiCoO2|Batteries, light alloys, a medicine for bipolar disorder|Reacts with water; lithium fires need special extinguishers
Be|Small and strongly polarising, so its bonds are partly covalent|BeO, BeCl2|Aerospace alloys, X-ray windows|Dust is highly toxic and carcinogenic
B|Three valence electrons leave it short of an octet, so it accepts pairs|B2O3, H3BO3, B4C, NaBH4|Heat-proof glass, detergents, neutron shielding|Low for the element; boranes are toxic and flammable
C|Four bonds, including to itself in chains and rings, which is the basis of organic chemistry|CO2, CH4, CaCO3, all organic compounds|Fuels, steel, plastics, graphite, diamond|Carbon monoxide is a silent poison; fine dust is harmful
N|The triple bond in N2 makes the element very unreactive|NH3, HNO3, NO2, amino acids|Fertilisers, inert atmospheres, refrigeration|Displaces oxygen; liquid nitrogen causes cold burns
O|Strongly pulls electrons; combines with nearly every element|H2O, CO2, SiO2, metal oxides|Breathing support, steelmaking, water treatment|Makes other things burn fiercely
F|The strongest pull on electrons of all; reacts with almost everything|HF, NaF, CaF2, PTFE|Fluoropolymers, toothpaste, refrigerants|Gas is violently reactive and very toxic; HF burns are dangerous
Ne|Full outer shell; no known stable compounds|none|Signs, lasers, cryogenics|Displaces oxygen in closed spaces
Na|One loosely held 3s electron, given up readily; reacts vigorously with water|NaCl, NaOH, NaHCO3, Na2CO3|Salt, soaps, street lamps, coolant in some reactors|Metal reacts violently with water and must be kept from it
Mg|Gives up two electrons; burns with a brilliant white light|MgO, MgCl2, MgSO4, chlorophyll|Light alloys, flares, medicine|Burning metal cannot be put out with water
Al|Protected by a thin, hard oxide skin despite being a reactive metal|Al2O3, AlCl3, alum|Aircraft, cans, foil, wiring|Fine powder is flammable
Si|Four bonds, and prefers oxygen to itself|SiO2, silicates, SiC, silicones|Computer chips, solar cells, glass, concrete|Breathing crystalline silica dust causes silicosis
P|Makes three or five bonds; the white form ignites in air|H3PO4, Ca3(PO4)2, DNA, ATP|Fertilisers, detergents, matches|White phosphorus is highly toxic and self-igniting
S|Takes two electrons or shares up to six|H2SO4, H2S, SO2, metal sulfides|Sulfuric acid, vulcanised rubber, fertilisers|Burns to choking SO2; H2S is very toxic
Cl|One electron short of a full shell; a strong oxidiser|NaCl, HCl, HClO, PVC|Water disinfection, PVC, bleaches|Gas is toxic and corrosive to the lungs
Ar|Full outer shell; effectively inert|HArF, only at very low temperature|Welding shields, light bulbs, double glazing|Displaces oxygen in closed spaces
K|Gives up its electron even more readily than sodium|KCl, KOH, KNO3|Fertilisers, soaps; needed by nerves|Metal ignites on contact with water
Ca|Gives up two electrons; reacts steadily with water|CaCO3, CaO, CaSO4, Ca3(PO4)2|Cement, plaster; bones and teeth|Metal reacts with water giving hydrogen
Sc|Nearly always 3+, like aluminium|Sc2O3|Strong light aluminium alloys, stadium lamps|Low; dust is an irritant
Ti|Strong, light, and covered by a very stable oxide|TiO2, TiCl4|Aircraft, implants, white pigment|Fine powder is flammable
V|Many oxidation states, each a different colour|V2O5, VOSO4|Tough steels, catalysts, flow batteries|Its oxides are toxic
Cr|Its oxide film makes steel stainless; 3+ and 6+ behave very differently|Cr2O3, K2Cr2O7|Stainless steel, plating, pigments|Chromium(VI) is toxic and carcinogenic
Mn|From 2+ to 7+; high states are strong oxidisers|MnO2, KMnO4|Steel, batteries|Long exposure to dust harms the nervous system
Fe|Moves between 2+ and 3+, which is how blood carries oxygen and why it rusts|Fe2O3, FeSO4, haemoglobin|Steel, magnets, machinery|Low; iron tablets in overdose are dangerous to children
Co|2+ and 3+; magnetic to high temperature|CoCl2, LiCoO2, vitamin B12|Batteries, magnets, hard alloys, blue glass|Dust and salts are toxic and possibly carcinogenic
Ni|Corrosion resistant and a good catalyst|NiSO4, NiO|Stainless steel, coins, batteries|A common skin allergen; compounds are carcinogenic when breathed
Cu|Conducts very well; 1+ and 2+|CuSO4, Cu2O, CuCO3|Wiring, pipes, bronze and brass|Salts are harmful if swallowed and toxic to water life
Zn|Always 2+; corrodes in place of the iron it covers|ZnO, ZnS, ZnSO4|Galvanising, brass, batteries; an essential nutrient|Fumes from welding cause metal fume fever
Ga|Melts in the hand; 3+|GaAs, GaN|LEDs, fast electronics, solar cells|Low; attacks aluminium
Ge|A semiconductor between silicon and tin|GeO2, GeH4|Infrared optics, fibre optics|Germane gas is toxic
As|A metalloid of 3 and 5 bonds that resembles phosphorus to living things|As2O3, GaAs|Semiconductors, some medicines|Highly poisonous and carcinogenic
Se|Like sulfur; conducts better in light|H2Se, SeO2, selenocysteine|Glass, solar cells; needed in traces|Toxic in more than trace amounts
Br|The only liquid non-metal at room temperature; a milder oxidiser than chlorine|NaBr, HBr, AgBr|Flame retardants, water treatment|Vapour is toxic; liquid burns skin
Kr|Nearly inert; KrF2 can be made|KrF2|Lighting, lasers|Displaces oxygen in closed spaces
Rb|Ignites in air; very loosely held outer electron|RbCl, RbOH|Atomic clocks, research|Reacts explosively with water
Sr|Like calcium; its flame is crimson|SrCO3, SrTiO3|Fireworks and flares, magnets|Metal reacts with water; strontium-90 is radioactive
Y|Nearly always 3+|Y2O3, YBa2Cu3O7|LED phosphors, lasers, superconductors|Compounds can harm the lungs
Zr|Extremely resistant to corrosion|ZrO2, ZrSiO4|Nuclear fuel cladding, ceramics|Fine powder is flammable
Nb|A superconductor when cold; 5+|Nb2O5, NbTi|Superconducting magnets, strong steels|Low
Mo|High melting point and many oxidation states|MoS2, Na2MoO4|Tough steels, lubricant; needed by enzymes|Dust is an irritant
Tc|Has no stable isotope|TcO4 ion|Medical imaging, as technetium-99m|Radioactive
Ru|A hard platinum metal and versatile catalyst|RuO2, RuCl3|Electrical contacts, catalysts|RuO4 is very toxic
Rh|Very unreactive and a fine catalyst|RhCl3, Rh2O3|Catalytic converters|Low; some salts are irritants
Pd|Absorbs hundreds of times its volume of hydrogen|PdCl2, PdO|Catalytic converters, electronics, catalysis|Low; some people are allergic
Ag|The best electrical conductor; 1+|AgNO3, AgCl, AgBr|Contacts, jewellery, solar cells, photography|Silver nitrate burns skin
Cd|Like zinc but poisonous; 2+|CdS, CdTe|Batteries, solar cells, pigments|Toxic and carcinogenic; builds up in the body
In|Soft; 3+|In2O3, InP|Transparent conductors in touchscreens|Compounds harm the lungs
Sn|2+ and 4+; resists corrosion|SnO2, SnCl2|Solder, tin plate, bronze|Low for the metal; organotins are toxic
Sb|A brittle metalloid; 3 and 5|Sb2O3, SbH3|Flame retardants, lead alloys|Compounds are toxic
Te|Like selenium; more metallic|CdTe, Bi2Te3|Solar cells, thermoelectrics|Toxic; gives a lasting garlic breath
I|The mildest common halogen oxidiser; sublimes to violet vapour|KI, HI, thyroid hormones|Disinfectant, medical imaging; needed by the thyroid|Vapour irritates; iodine-131 is radioactive
Xe|Large enough for oxygen and fluorine to take its electrons|XeF2, XeF4, XeO3|Lamps, anaesthesia, spacecraft engines|Its oxides are explosive
Cs|The most readily given electron of any stable element|CsCl, CsOH|Atomic clocks, drilling fluids|Explodes on contact with water; caesium-137 is radioactive
Ba|Like calcium but more reactive; green flame|BaSO4, BaCl2, BaTiO3|X-ray contrast, as insoluble BaSO4; ceramics|Soluble salts are poisonous
La|The first of the lanthanides; 3+|La2O3, LaB6|Camera lenses, batteries, catalysts|Low to moderate
Ce|Can be 4+ as well as 3+, unlike most of its neighbours|CeO2|Catalytic converters, glass polishing, lighter flints|Metal sparks and can ignite
Pr|3+; green salts|Pr6O11|Magnets, welding goggles|Low to moderate
Nd|3+; strongly magnetic in alloys|Nd2Fe14B, Nd2O3|The strongest common magnets, lasers|Dust irritates; strong magnets injure
Pm|No stable isotope|Pm2O3|Luminous paint, nuclear batteries|Radioactive
Sm|3+ and 2+|SmCo5, SmI2|Magnets that work when hot, cancer treatment|Low to moderate
Eu|The most reactive lanthanide; glows red or blue|Eu2O3|Red phosphors, banknote security|Metal ignites in air
Gd|Seven unpaired electrons make it strongly magnetic|Gd2O3, Gd-DTPA|MRI contrast, neutron capture|Free ions are toxic; bound ones are used in medicine
Tb|3+; glows green|Tb4O7|Green phosphors, magnets|Low to moderate
Dy|3+; keeps magnets strong when hot|Dy2O3|Motors, data storage|Powder is flammable
Ho|The highest magnetic moment of any element|Ho2O3|Magnet pole pieces, medical lasers|Low
Er|3+; pink salts|Er2O3|Optical fibre amplifiers, lasers|Low
Tm|3+; rare|Tm2O3|Portable X-ray sources, lasers|Low
Yb|Can be 2+ as well as 3+|Yb2O3|Atomic clocks, fibre lasers|Powder is flammable
Lu|The hardest and densest lanthanide|Lu2O3|PET scanners, catalysts|Low
Hf|Almost a twin of zirconium|HfO2, HfC|Reactor control rods, transistor insulation|Powder is flammable
Ta|Resists nearly every acid|Ta2O5, TaC|Capacitors, implants|Low
W|The highest melting point of any metal|WC, WO3|Cutting tools, X-ray targets, filaments|Low
Re|Very high melting; many oxidation states|Re2O7|Jet engine alloys, petrol catalysts|Low
Os|The densest element|OsO4|Hard tips and contacts, electron microscopy|OsO4 vapour is very toxic
Ir|The most corrosion resistant metal|IrO2, IrCl3|Spark plugs, crucibles|Low
Pt|Hardly corrodes and is an outstanding catalyst|PtCl2, cisplatin|Catalytic converters, jewellery, cancer drugs|Low for the metal; some salts cause allergy
Au|Its outer electrons are held tightly, so it does not tarnish|AuCl3, HAuCl4|Jewellery, electronics, money|Low for the metal
Hg|Liquid at room temperature, because its electrons are held so tightly|HgS, HgCl2, HgO|Some switches, lamps and instruments|Vapour and compounds are very toxic
Tl|1+ and 3+; the 1+ ion is mistaken by the body for potassium|TlBr, Tl2SO4|Infrared optics|Extremely poisonous
Pb|2+ and 4+; soft and dense|PbO2, PbSO4, PbS|Car batteries, radiation shielding|Poisonous; harms children's development
Bi|Heavy but of low toxicity; 3+|Bi2O3, bismuth subsalicylate|Stomach medicines, low-melting alloys|Low
Po|Intensely radioactive|PoO2|Removing static, heat sources|Extremely radiotoxic
At|The rarest natural element; a radioactive halogen|HAt|Research into cancer treatment|Radioactive
Rn|A radioactive noble gas from the decay of radium|RnF2|Some radiotherapy, earthquake research|Gathers in basements; causes lung cancer
Fr|The heaviest alkali metal studied; lasts minutes|FrCl|Research only|Radioactive
Ra|Like barium, but radioactive|RaCl2|Once in luminous paint; some cancer treatment|Radioactive; gathers in bone
Ac|3+; glows blue in the dark|Ac2O3|Cancer research, neutron sources|Radioactive
Th|4+; weakly radioactive|ThO2|Possible nuclear fuel|Radioactive; toxic dust
Pa|Rare; mostly 5+|Pa2O5|Research, dating sediments|Radioactive and toxic
U|3+ to 6+; heavy and weakly radioactive|UO2, UF6, UO2(NO3)2|Nuclear power, dense metal parts|Toxic to kidneys and radioactive
Np|3+ to 7+; made in reactors|NpO2|Neutron detection|Radioactive
Pu|Four oxidation states can exist in water together|PuO2, PuF6|Nuclear fuel, spacecraft power|Radiotoxic; dangerous if breathed
Am|Mostly 3+|AmO2|Smoke detectors|Radioactive
Cm|3+; makes its own heat|Cm2O3|X-ray instruments on Mars rovers|Radioactive
Bk|3+ and 4+; made in tiny amounts|BkO2|Making heavier elements|Radioactive
Cf|3+; some isotopes give off neutrons|Cf2O3|Starting reactors, detecting metals|Radioactive; strong neutron source
Es|3+; first found in fallout|Es2O3|Research only|Radioactive
Fm|3+ and 2+|known only in solution|Research only|Radioactive
Md|2+ and 3+|known only in solution|Research only|Radioactive
No|Prefers 2+, unlike most actinides|known only in solution|Research only|Radioactive
Lr|3+|known only a few atoms at a time|Research only|Radioactive
Rf|Behaves like hafnium in the few experiments done|RfCl4|Research only|Radioactive
Db|Behaves like niobium and tantalum|DbCl5|Research only|Radioactive
Sg|Behaves like tungsten in the few experiments done|SgO2Cl2|Research only|Radioactive
Bh|Behaves like rhenium|BhO3Cl|Research only|Radioactive
Hs|Forms a volatile tetroxide like osmium|HsO4|Research only|Radioactive
Mt|No chemistry has been measured|none known|Research only|Radioactive
Ds|No chemistry has been measured|none known|Research only|Radioactive
Rg|No chemistry has been measured|none known|Research only|Radioactive
Cn|Volatile; experiments suggest it resembles mercury or a noble gas|none stable|Research only|Radioactive
Nh|Very little has been measured|none known|Research only|Radioactive
Fl|Volatile and rather unreactive in the few experiments done|none known|Research only|Radioactive
Mc|Very little has been measured|none known|Research only|Radioactive
Lv|No chemistry has been measured|none known|Research only|Radioactive
Ts|No chemistry has been measured; predicted to be less like a halogen than its neighbours|none known|Research only|Radioactive
Og|Only a few atoms have ever been made; predicted to be reactive for its group|none known|Research only|Radioactive`;

export interface ElementNote {
  readonly behaviour: string;
  readonly compounds: string;
  readonly uses: string;
  readonly hazards: string;
}
export const ELEMENT_NOTES: ReadonlyMap<string, ElementNote> = new Map(
  NOTES.trim().split('\n').map((line) => {
    const [symbol = '', behaviour = '', compounds = '', uses = '', hazards = ''] = line.split('|');
    return [symbol, { behaviour, compounds, uses, hazards }] as const;
  }),
);
