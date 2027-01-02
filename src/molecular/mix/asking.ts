import { waysIn } from '../md/ways.js';
import { likely, materialNamed } from '../outdoors/materials.js';
import { NO_WANTS, type Form, type Meets, type Wants } from './blend.js';
import { askedFor, MOST_INGREDIENTS, type Asked } from './Mix.js';

const MUCH = 1e9;
const tidy = (text: string) => text.trim().replace(/\u2019/g, "'").replace(/[?.!]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |can you |could you |will you |let me |let's |i want to |i'd like to |help me |now |and |so |ok |okay )+/i, '').replace(/\s+/g, ' ').trim();
const FORM = '(liquid|solid|gas|hard|firm|runny|fluid)';
const formOf = (word: string): Form => (/liquid|runny|fluid/i.test(word) ? 'liquid' : /gas/i.test(word) ? 'gas' : 'solid');
const MET: ReadonlyArray<readonly [RegExp, Meets]> = [[/\b(?:air|oxygen|dries|drying|dry|exposed$|out of the (?:bottle|tube|nozzle))\b/i, 'air'], [/\b(?:water|wet|rain|damp|sea)\b/i, 'water'], [/\b(?:sun(?:light|shine)?|light|uv|ultraviolet)\b/i, 'light'], [/\b(?:cold|cools?|cooled|freez\w*|fridge|ice)\b/i, 'cold'], [/\b(?:heat(?:ed)?|hot|warm\w*|fire|oven)\b/i, 'heat']];
/** What it is to be like, as it was said. */
export function wantsIn(text: string): Partial<Wants> {
  const wants: { -readonly [K in keyof Wants]?: Wants[K] } = {};
  const turns = new RegExp(`\\b(?:turn(?:s|ing)?|become(?:s)?|change(?:s)?|go(?:es)?|switch(?:es)?)(?: (?:in)?to| form(?: (?:in)?to)?| back (?:in)?to)?(?: an?)? ${FORM}\\b(.{0,60})`, 'i').exec(text);
  const sets = /\b(?:hardens?|sets?|solidif(?:y|ies)|dries|cures?|stiffens?)\b(.{0,60})/i.exec(text);
  const melts = /\b(?:melts?|liquefies|dissolves)\b(.{0,60})/i.exec(text);
  const change = turns !== null ? [formOf(turns[1]!), turns[2]!] as const : sets !== null ? ['solid', `${/dries/i.test(sets[0]) ? 'dries ' : ''}${sets[1]}`] as const : melts !== null ? ['liquid', melts[1]!] as const : null;
  if (change !== null) { wants.becomes = change[0]; wants.when = MET.find(([form]) => form.test(change[1]))?.[1] ?? (change[0] === 'solid' ? 'air' : 'heat'); }
  const begins = new RegExp(`\\b(?:start(?:s|ing)?(?: (?:off|out))?(?: as| being)?(?: an?)?|(?:is|be|it's)(?: an?)?|an?|something|as a) ${FORM}\\b`, 'i').exec(turns === null ? text : text.replace(turns[0], ' '));
  if (begins !== null) wants.start = formOf(begins[1]!);
  const like = /\b(?:as )?strong(?:er)? (?:as|like|than) (?:actual |real |an? |the )?([a-z -]{3,24}?)(?=$|,| and | that | but | when )/i.exec(text)?.[1];
  const pascals = /(\d+(?:\.\d+)?) ?(mpa|gpa)\b/i.exec(text);
  const material = like === undefined ? null : materialNamed(like);
  if (pascals !== null) wants.strength = Number(pascals[1]) * (/^g/i.test(pascals[2]!) ? 1_000 : 1); else if (material !== null) wants.strength = Math.round(material.strength[0]); else if (/\b(?:very|super|really|extremely) strong\b/i.test(text)) wants.strength = 500; else if (/\b(?:strong|tough|sturdy)\b/i.test(text)) wants.strength = 15;
  const percent = /(\d+) ?(?:%|percent)(?: of)? ?(?:stretch|elongation|longer)|stretch\w*(?: by| to| of)? (\d+) ?(?:%|percent)/i.exec(text);
  if (percent !== null) wants.stretch = [Number(percent[1] ?? percent[2]), MUCH]; else if (/\b(?:very|super|really|extremely) (?:stretchy|elastic|flexible)\b/i.test(text)) wants.stretch = [400, MUCH]; else if (/\b(?:stretch(?:y|es|able)|elastic|rubbery|flexible)\b/i.test(text)) wants.stretch = [material !== null && likely(material.stretch) < 100 ? Math.round(material.stretch[0]) : 100, MUCH]; else if (/\b(?:stiff|rigid|does(?:n't| not) stretch)\b/i.test(text)) wants.stretch = [0, 5];
  const thick = /(\d+(?:\.\d+)?) ?mm\b/i.exec(text);
  if (thick !== null) wants.thick = Number(thick[1]);
  return wants;
}
const AND = /\s*(?:,|\+|&|\band\b|\bwith\b|\bplus\b)\s*(?:some |a bit of |a little |the |my )?/i;
/** Put together by name, or only by what it is to be like. Null when it is for somebody else, such as two that react. */
export function askedMix(text: string): Asked | null {
  const { ways: how, rest } = waysIn(text);
  const said = tidy(rest);
  if (said.length > 400) return null;
  if (/^(?:open |show |give me |bring up )?(?:the |an? )?(?:mix(?:ing|ture)?|blend(?:ing)?|recipe) ?(?:form|screen|button|option|tab)$|^(?:mix|blend|combine) (?:multiple |several |some |my |different |more )*(?:ingredients|things|chemicals|materials|substances)(?: together)?$|^make (?:a|my own|a new) (?:mix(?:ture)?|blend|recipe|material|substance)$/i.test(said)) return askedFor([]);
  const wants = wantsIn(said);
  const many = Object.keys(wants).length;
  const named = /^(?:mix|blend|combine|stir|put|make a (?:mix(?:ture)?|blend) of|a (?:mix(?:ture)?|blend) of|simulate a (?:mix(?:ture)?|blend) of)(?: together)? (.+)$/i.exec(said)?.[1];
  if (named !== undefined) {
    const only = named.replace(/,? ?\b(?:together|so that|so it|to make|to get|into something|and make it|that (?:turns|becomes|is|hardens|dries|sets)|which|i want|it should|until|in a bowl)\b.*$/i, '');
    const grams: Array<readonly [string, number | null]> = only.split(AND).map((one) => one.trim()).filter((one) => one !== '').map((one) => { const hit = /^(\d+(?:\.\d+)?) ?(g|grams?|ml|kg|l|parts?|%)?(?: of)? (.+)$/i.exec(one); return hit === null ? [one, null] : [hit[3]!, Number(hit[1]) * (/^(?:kg|l)$/i.test(hit[2] ?? '') ? 1_000 : 1)]; });
    const weighed = grams.some(([, much]) => much !== null);
    if (/\b(?:it|them|these|those|this|that|up|on|off|down|in|away)\b/i.test(grams.map(([one]) => one).join(' ')) || grams.some(([one]) => one.split(' ').length > 4)) return null;
    // Two by themselves are a reaction, or a glass of something, and have answers of their own.
    if (grams.length < 2 || grams.length > MOST_INGREDIENTS || (grams.length === 2 && many === 0 && !weighed)) return null;
    const asked = askedFor(grams.map(([one]) => one), wants);
    return { ...asked, ...(Object.keys(how).length === 0 ? {} : { how }), ingredients: asked.ingredients.map((one, i) => ({ ...one, amount: grams[i]![1] ?? one.amount })) };
  }
  const made = /^(?:make|create|invent|design|build|come up with|find|develop|i need|i want|give me|simulate)(?: me)? (?:an? |some |something|anything|the )/i.test(said) && /\b(?:something|material|substance|liquid|fluid|solution|mix(?:ture)?|blend|web(?:bing)?|glue|goo|stuff|chemical|thread|fibre|fiber)\b/i.test(said);
  return made && wants.becomes !== undefined ? askedFor([], wants) : null;
}
export { NO_WANTS };
