/**
 * How deep an explanation goes. The four are the user's own.
 */
export type Level = 'simple' | 'educational' | 'advanced' | 'technical';
export const LEVELS: readonly Level[] = ['simple', 'educational', 'advanced', 'technical'];
export const LEVEL_NAMES: Readonly<Record<Level, string>> = { simple: 'Simple', educational: 'Educational', advanced: 'Advanced', technical: 'Technical' };
export const depthOf = (level: Level): number => LEVELS.indexOf(level) + 1;
export const deeper = (level: Level, by: 1 | -1): Level => LEVELS[Math.max(0, Math.min(3, LEVELS.indexOf(level) + by))] as Level;

/** As people ask for them. What is asked for in full is never met with a short definition. */
const WORDS: ReadonlyArray<readonly [Level, string]> = [
  ['technical', '(?:in|with) (?:extreme|full|maximum|complete|technical|total|the most) (?:technical )?detail|(?:very |really )?technically|(?:in|on) technical (?:terms|language)|(?:at |on |in )?(?:the )?technical(?: level| mode)?|(?:in )?full(?:y| depth)|comprehensive(?:ly)?|exhaustive(?:ly)?|with (?:the |all the )?(?:maths?|equations|references)|(?:like|as if) (?:i am|i\'?m) (?:an? )?(?:expert|scientist|professor)|(?:for|to) an? (?:expert|scientist|professor)|(?:at |on )?level (?:4|four)'],
  ['advanced', '(?:in|with) (?:great|a lot of|lots of|more|much|deep) (?:detail|depth)|in[- ]depth|deeply|(?:at |on |in )?(?:an? |the )?advanced(?: level| mode| terms)?|(?:like|as if) (?:i am|i\'?m) (?:an? )?chemist|(?:for|to) an? chemist|(?:at |on )?(?:a )?(?:university|college) level|(?:at |on )?level (?:3|three)'],
  ['educational', '(?:in|with) (?:some |good )?detail|(?:at |on |in )?(?:an? |the )?educational(?: level| mode| terms)?|(?:for|to|like i\'?m) an? (?:high school )?student|for (?:my )?(?:school|class|homework)|(?:at |on )?(?:a )?high[- ]school level|(?:at |on )?level (?:2|two)'],
  ['simple', '(?:very |really |more )?simply|(?:in|with) (?:very |really )?(?:simple|plain|easy|basic|layman\'?s) (?:terms|words|language|english)|(?:in )?plain english|(?:like|as if) (?:i am|i\'?m) (?:an? )?(?:five|5|six|6|seven|7|ten|10|kid|child|beginner|idiot|dumb)(?: years? old)?|eli5|(?:for|to) an? (?:kid|child|beginner|five year old|5 year old)|(?:for|to) (?:kids|beginners|dummies)|(?:at |on |in )?(?:an? |the )?(?:simple|beginner|basic)(?: level| mode)?|(?:at |on )?level (?:1|one)'],
];
const FORMS = WORDS.map(([level, words]) => [level, new RegExp(`(?:^|\\s|,)(?:${words})(?=$|[\\s,.?!])`, 'i')] as const);
/** The level that was asked for, and what is left of the sentence without the asking. */
export function levelIn(text: string): { readonly level: Level | null; readonly rest: string } {
  const said = text.replace(/\u2019/g, "'");
  for (const [level, form] of FORMS) if (form.test(said)) return { level, rest: said.replace(form, ' ').replace(/\s*,\s*$/, '').replace(/\s+/g, ' ').trim() };
  return { level: null, rest: said.trim() };
}

const HOW: Readonly<Record<Level, string>> = {
  simple: 'SIMPLE. Everyday words, for somebody who has never studied chemistry. No formulas or equations, no term without saying at once what it means. A few short sentences, and a comparison with ordinary life where it is a true one.',
  educational: 'EDUCATIONAL. As a good textbook: the proper terms, each explained as it comes, with the reasons and an example.',
  advanced: 'ADVANCED. Reason from atoms and electrons: electronegativity, orbitals and hybridisation, geometry, charges, resonance, forces between molecules, mechanism in general terms.',
  technical: 'TECHNICAL. Full scientific terminology, the mathematical relations with their symbols defined, the numbers with units, what is assumed and where that fails, and the references. Give references only from the facts below; never invent a citation, a value or a link.',
};
/** For a model that is to do the explaining. */
export const levelRule = (level: Level, asked = false): string => `HOW DEEP TO EXPLAIN\nIf this is about chemistry, explain it at the level ${asked ? 'they asked for' : 'they have chosen'}: ${HOW[level]} If they ask for everything, give a full explanation and not a definition.`;
