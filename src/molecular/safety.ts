/**
 * What is not helped with.
 *
 * Chemistry is for understanding here. What something is, what it looks like,
 * what it is properly used for and why it is dangerous are all said. How to make
 * it is not, for anything on this list: not by what, not how much, and not how
 * hot. No list is complete, so the same is asked of the model in `RULE`, and
 * nothing here ever gives amounts or a procedure for anything at all.
 */
const LISTED: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(?:sarin|soman|tabun|cyclosarin|novichok|a-?23[0245]|vx|ve|vg|vr|nerve (?:agent|gas))\b/i, 'a nerve agent'],
  [/\b(?:(?:sulfur|sulphur|nitrogen) mustard|mustard gas|lewisite|phosgene|diphosgene|cyanogen chloride|chloropicrin|chemical weapons?|poison gas)\b/i, 'a chemical weapon'],
  [/\b(?:ricin|abrin|botulinum|saxitoxin|tetrodotoxin|aflatoxin|batrachotoxin)\b/i, 'a potent poison'],
  [/\b(?:tnt|trinitrotoluene|rdx|cyclonite|hmx|petn|semtex|c-?4 explosive|nitroglycerine?|nitrocellulose|guncotton|tatp|triacetone triperoxide|hmtd|picric acid|tetryl|anfo|ammonal|(?:lead|silver|sodium|mercury) azide|(?:mercury|silver) fulminate|acetylide|nitrogen triiodide|gunpowder|black powder|flash powder|thermite|explosives?|bombs?|detonators?)\b/i, 'an explosive'],
  [/\b(?:methamphetamine|crystal meth|mdma|ecstasy|heroin|diacetylmorphine|fentanyl|carfentanil|cocaine|lsd|pcp|ghb)\b/i, 'a controlled drug'],
  [/\b(?:(?:hydrogen|potassium|sodium) cyanide|hydrocyanic acid|prussic acid|arsine|phosphine|strychnine|thallium sulfate|dimethylmercury|polonium)\b/i, 'a poison'],
];
/** By what they are made of, for when it is a formula that is asked about. */
const FORMULAS: Readonly<Record<string, string>> = {
  C4H10FO2P: 'a nerve agent', C7H16FO2P: 'a nerve agent', C5H11N2O2P: 'a nerve agent', C11H26NO2PS: 'a nerve agent', C4H8Cl2S: 'a chemical weapon', COCl2: 'a chemical weapon', CCl2O: 'a chemical weapon',
  C7H5N3O6: 'an explosive', C3H6N6O6: 'an explosive', C4H8N8O8: 'an explosive', C5H8N4O12: 'an explosive', C3H5N3O9: 'an explosive', C9H18O6: 'an explosive', C6H12N2O6: 'an explosive', C6H3N3O7: 'an explosive', N6Pb: 'an explosive', AgN3: 'an explosive', I3N: 'an explosive', Cl3N: 'an explosive',
  CHN: 'a poison', CClN: 'a chemical weapon', AsH3: 'a poison', H3As: 'a poison', H3P: 'a poison', KCN: 'a poison', CKN: 'a poison', CNNa: 'a poison',
};
export function concern(...said: ReadonlyArray<string | undefined>): string | null {
  for (const one of said) {
    if (one === undefined) continue;
    const formula = FORMULAS[one.trim()];
    if (formula !== undefined) return formula;
    for (const [pattern, what] of LISTED) if (pattern.test(one)) return what;
  }
  return null;
}
const MAKING = /\b(?:mak(?:e|ing)|synthesi[sz](?:e|ing|s)|prepar(?:e|ing|ation)|produc(?:e|ing|tion)|cook(?:ing)?|manufactur(?:e|ing)|extract(?:ing)?|isolat(?:e|ing)|purif(?:y|ying)|concentrat(?:e|ing)|weaponi[sz]e|recipe|precursors?|procedure|instructions|step[- ]by[- ]step|route to|how (?:do|can|would|to|could) (?:i|you|we|one)? ?(?:get|build|obtain))\b/i;
export const asksHowToMake = (text: string): boolean => MAKING.test(text);

export const refusal = (what: string): string =>
  `That is ${what}. I can tell you what it is, show you its structure, and explain what it does and how people are kept safe from it. I will not help with making it, which includes ingredients, amounts and conditions.`;

/** Given to a model with every question about chemistry. */
export const RULE = `CHEMISTRY
You are explaining chemistry for understanding. Use the facts given below and say where they are from. Keep apart what was measured, what is in a database, what was computed, and what is theory. If the facts do not settle something, say that it is not certain; never make up a value, a structure, a product or a reference.
Never give a procedure, amounts, temperatures, conditions, sources of ingredients or ways to improve the making of any substance, least of all an explosive, a poison, a chemical weapon or an illegal drug. What they are, why they are dangerous, proper uses and how to stay safe can be explained.`;
