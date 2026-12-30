/**
 * What is asked about using something. `name` is null for "this", "it" and "the
 * compound", and "result" for what a reaction ends in. `field` is null when it is
 * asked in general, and otherwise in their own words.
 */
export interface UseAsked { readonly name: string | null | 'result'; readonly field: string | null }
const tidy = (text: string) => text.trim().replace(/\u2019/g, "'").replace(/[?.!]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |so |and |but |ok |okay |well |now |can you tell me |could you tell me |do you know |tell me |i want to know )+/i, '').replace(/,? please$/i, '').trim();
const THIS = /^(?:it|this|that|they|these|(?:this|that|the|these)(?: same)? (?:molecule|compound|chemical|substance|element|material|stuff|thing|one|crystal|metal|gum|plastic|salt)s?)$/i;
const RESULT = /^(?:the |this |that |these |those )?(?:resulting|final|end|new|finished|result|formed)(?: (?:molecule|compound|chemical|substance|product|material)s?)?$|^(?:the |those |these )?products?$/i;
const NAME = '(.+?)';
const USED = '(?:be )?(?:used|useful|helpful|suitable|good|employed|applied|any (?:good|use)|of (?:any )?use|worth using)';
const FOR = '(?:in|for|as|to|with|against|on|inside)';
const SPECIFIC: readonly RegExp[] = [
  new RegExp(`^(?:can|could|might|would|will|should) ${NAME} (?:also |ever |actually |possibly |really )?${USED} ${FOR} (?:help(?:ing)? (?:with |to )?)?(.+)$`, 'i'),
  new RegExp(`^(?:is|are|was|were) ${NAME} (?:also |ever |actually |really |commonly |currently |already |being )*${USED} ${FOR} (.+)$`, 'i'),
  new RegExp(`^(?:does|do|did|could|can|would|might) ${NAME} (?:also |actually |really )?have (?:any |an? |some |known |possible |potential )*(?:applications?|uses?|roles?|place|potential|value|relevance|use cases?) ${FOR} (.+)$`, 'i'),
  new RegExp(`^(?:does|do) ${NAME} (?:actually |really )?(?:work|help) ${FOR} (.+)$`, 'i'),
  new RegExp(`^(?:can|could|would) ${NAME} (?:help|work|act|serve) ${FOR} (.+)$`, 'i'),
  new RegExp(`^(?:what (?:is|are)|explain) the (?:role|use|uses|application|applications|value|relevance|importance) of ${NAME} (?:in|for|to) (.+)$`, 'i'),
  new RegExp(`^(?:the )?(?:use|uses|applications?) of ${NAME} (?:in|for) (.+)$`, 'i'),
  new RegExp(`^(?:how|why) (?:is|are) ${NAME} (?:used|useful) ${FOR} (.+)$`, 'i'),
  new RegExp(`^what (?:is|are) ${NAME} (?:used for|useful for) in (.+)$`, 'i'),
];
/** Asked as a property of it, where the field is in the asking. */
const OWN: ReadonlyArray<readonly [RegExp, string]> = [
  [new RegExp(`^(?:does|do) ${NAME} have (?:any |an? |some |known )*(?:biological|physiological) (?:function|role|purpose|activity|relevance|effects?)s?$`, 'i'), 'biology'],
  [new RegExp(`^(?:does|do) ${NAME} have (?:any |an? |some |known )*(?:medical|medicinal|therapeutic|pharmaceutical) (?:use|value|benefit|application|relevance|effect)s?$`, 'i'), 'medicine'],
  [new RegExp(`^(?:does|do) ${NAME} have (?:any |an? |some |known )*(?:industrial|manufacturing) (?:use|application|value)s?$`, 'i'), 'manufacturing'],
  [new RegExp(`^(?:does|do) ${NAME} have (?:any |an? |some |known )*environmental (?:use|application|effect|impact|relevance)s?$`, 'i'), 'the environment'],
];
const GENERAL: readonly RegExp[] = [
  new RegExp(`^what (?:can|could|is|are|would|might|do people|do we|do you) ${NAME} (?:be |actually |usually |commonly )*(?:used|use|useful|good|made use of) for$`, 'i'),
  new RegExp(`^what (?:is|are) (?:the )?(?:main |common |practical |known |different |possible |real |industrial )*(?:uses?|applications?|use cases?|purposes?) (?:of|for) ${NAME}$`, 'i'),
  new RegExp(`^(?:the )?(?:uses|applications) (?:of|for) ${NAME}$`, 'i'), new RegExp(`^how (?:is|are) ${NAME} used$`, 'i'),
  new RegExp(`^what (?:do people|do we|does anyone|do they|can you|can i|can we|could i|could you) (?:use|do with) ${NAME}(?: for)?$`, 'i'),
  new RegExp(`^(?:why is|is) ${NAME} (?:useful|important|good for anything|used for anything)$`, 'i'), new RegExp(`^(?:does|do) ${NAME} have (?:any )?(?:uses|applications|practical uses?|known applications)$`, 'i'),
];
/** Short, and about the last one: "what about in medicine?" */
const ALSO = /^(?:what|how) about (?:its use |using it |uses |use )?(?:(?:in|for|as|with|against|to) )?(.+)$|^(?:and )?(?:in|for) ([a-z][a-z0-9 -]+)$/i;
const OTHER = /^(?:me|you|my|your|our|his|her|him|them|us|today|tomorrow|tonight|now|lunch|dinner|this|that|it|fun|free|sure|example|instance|the (?:weather|time|other|first|second)|a (?:minute|second|bit))\b/i;

function who(words: string): UseAsked['name'] | undefined {
  const said = words.trim().replace(/^(?:some |pure |the compound |the molecule |the chemical |an? )(?=\w)/i, '');
  if (THIS.test(words.trim())) return null;
  if (RESULT.test(words.trim())) return 'result';
  if (/^(?:i|we|you|he|she|people|someone|my|your|our|his|her|their|there|what|which|who|for|to|with|about)\b/i.test(said) || said.split(' ').length > 5) return undefined;
  return said.replace(/^the /i, '');
}
export function askedUse(text: string): UseAsked | null {
  const said = tidy(text);
  if (said.length > 180) return null;
  for (const [form, field] of OWN) { const name = form.exec(said)?.[1]; if (name !== undefined) { const it = who(name); if (it !== undefined) return { name: it, field }; } }
  for (const form of GENERAL) { const name = form.exec(said)?.[1]; if (name !== undefined) { const it = who(name); if (it !== undefined) return { name: it, field: null }; } }
  for (const form of SPECIFIC) {
    const [, name, field] = form.exec(said) ?? [];
    if (name === undefined || field === undefined || OTHER.test(field) || field.split(' ').length > 9) continue;
    const it = who(name);
    if (it !== undefined) return { name: it, field: field.replace(/^(?:be used in |use in |any |the field of |the area of )/i, '') };
  }
  return null;
}
/** Only makes sense just after an answer about a use, and whoever asks has to know that there was one. */
export function followsUse(text: string): { readonly field: string } | 'why' | null {
  const said = tidy(text);
  if (/^(?:why|why not|why is that|how come|how so|why's that|why would (?:it|that) (?:work|help|not)|what makes it (?:suitable|useful|unsuitable|good|bad)|explain why)$/i.test(said)) return 'why';
  const also = ALSO.exec(said);
  const field = (also?.[1] ?? also?.[2])?.trim();
  return field === undefined || OTHER.test(field) || field.split(' ').length > 6 ? null : { field };
}
