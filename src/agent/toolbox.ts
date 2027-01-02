import type { ActionDefinition } from '../actions/action.js';
import { describeTools, type ToolSchema } from './tools.js';

/**
 * Which of the things he can do go along with a question.
 *
 * All hundred of them used to, with every "hello": fifty-five thousand letters that the
 * model reads before its first word, a quarter of them about molecules. Now the everyday
 * ones always go, the rest stand in drawers, and a drawer is opened by the words of the
 * conversation, by what is on the screen, or by the model itself, which is told what is in
 * each and can have any of them at once. Nothing he can do is out of reach. It is only not
 * read out every time.
 */
export interface Drawer { readonly name: string; /** The part of an action's id before the dot. */ readonly groups: readonly string[]; readonly holds: string; readonly when: RegExp }
export const DRAWERS: readonly Drawer[] = [
  { name: 'computer', groups: ['desktop', 'computer', 'chrome', 'screen', 'camera'], holds: 'their screen, windows, applications and Chrome: look at it, open, close, click, type, scroll, the clipboard, the camera', when: /\b(?:open|close|shut|launch|start|run|quit|windows?|apps?|applications?|programs?|chrome|browsers?|tabs?|screens?|click|press|type|scroll|drag|mouse|cursor|keyboard|clipboard|copy|paste|minimi[sz]e|maximi[sz]e|full ?screen|lock|desktop|monitor|display|play|pause|skip|next|mute|volume|youtube|netflix|spotify|discord|steam|twitch|whatsapp|word|excel|notepad|website|site|page|link|url|log ?in|sign ?in|download|camera|webcam|look at|see (?:this|that|my)|this (?:error|page|window|video|game)|do (?:it|that) for me|go to|switch|bring up|pull up|show me|fill|form|button|book|order|buy)\b/i },
  { name: 'molecular', groups: ['chemistry'], holds: 'the Molecular screen: molecules, atoms, mixing, simulations, strength, real-life tests, saved experiments', when: /\b(?:molecul\w*|atoms?|atomic|elements?|periodic|chemi\w+|compounds?|substances?|reactions?|reacts?|bonds?|acids?|bases?|ph|polymers?|plastics?|resins?|glue|simulat\w*|experiments?|formulas?|formulae|mix\w*|ingredients?|tensile|strength|stretch\w*|elastic\w*|weights?|hold|gum|silk|hydrogen|oxygen|nitrogen|carbon|helium|water|salt|sugar|alcohol|ethanol|caffeine|protein|dissolve\w*|melt\w*|boil\w*|freez\w*|solid|liquid|gas|electrons?|orbitals?|real (?:world|life)|test(?:s|ed|ing)?|wind|air resistance|[A-Z][a-z]?\d)\b/i },
  { name: 'spatial', groups: ['spatial'], holds: 'the Spatial stage: put things on it, move, size, turn, layer, duplicate, clear', when: /\b(?:spatial|stage|spheres?|balls?|cubes?|objects?|shapes?|layers?|front|back|behind|bigger|larger|smaller|size|scale|rotate|turn|spin|duplicate|move|grab|put)\b/i },
  { name: 'mail', groups: ['mail'], holds: 'their Gmail: search, read, draft, archive, star, mark, bin', when: /\b(?:e-?mails?|g?mail|inbox|unread|messages?|send|sent|reply|replied|respond|draft|archive|star|newsletters?|spam|wrote (?:to )?me|heard from|from .+ about)\b/i },
  { name: 'pictures', groups: ['picture', 'photos', 'solid'], holds: 'make and change pictures, build things in 3D, find what photos show and when they were taken', when: /\b(?:pictures?|photos?|images?|draw\w*|paint\w*|logos?|icons?|illustrat\w*|svg|3d|models?|design\w*|render\w*|edit|crop|brighter|darker|sketch\w*|posters?|wallpapers?|taken|make (?:me )?an?|build|create|skull|heart|statue)\b/i },
  { name: 'earth', groups: ['earth'], holds: 'the globe and its maps: places, streets, distances, the weather, the time somewhere, earthquakes', when: /\b(?:maps?|earth|globe|world|countr(?:y|ies)|cit(?:y|ies)|towns?|villages?|where|weather|temperature|forecast|rain\w*|snow\w*|sunny|hot|cold|distance|far|miles|kilomet(?:er|re)s?|earthquakes?|streets?|travel|trips?|holiday|fly|flight|places?|capital|located|time (?:in|is it)|north|south|east|west)\b/i },
  { name: 'library', groups: ['library'], holds: 'the Files screen and its projects: put things in, arrange, rename, copy to the computer', when: /\b(?:files?|folders?|projects?|librar(?:y|ies)|documents?|pdfs?|move|rename|organi[sz]e|sort|collections?|save|import|export|copy|put)\b/i },
  { name: 'victor', groups: ['self', 'settings', 'phone', 'credentials'], holds: 'Victor himself: his settings, voice, look, keys, pairing a phone, and pressing anything on his own screens', when: /\b(?:settings?|voice|speak|accent|george|themes?|colou?rs?|bright\w*|dark mode|light mode|phone|pair|keys?|api|passwords?|credentials?|buttons?|press|fill|turn (?:it |that |this )?(?:on|off|up|down)|switch|change|enable|disable|set|make (?:your|it|the)|your(?:self)?|victor|sidebar|sphere|home town|microphone|model|faster|slower|louder|quieter)\b/i },
];
/** What the model calls to have a drawer opened. */
export const MORE = 'tools.more';

const groupOf = (tool: ToolSchema): string => tool.function.name.split('__')[0]!;
export class Toolbox {
  readonly #all: readonly ToolSchema[];
  readonly #open: Set<string>;
  constructor(actions: readonly ActionDefinition[], open: Iterable<string> = []) { this.#all = describeTools(actions); this.#open = new Set(open); }
  /** Those that words or what is on the screen call for. */
  static wanted(words: string, here: { readonly chemistry?: boolean; readonly stage?: boolean } = {}): string[] { return DRAWERS.filter(({ name, when }) => when.test(words) || (name === 'molecular' && here.chemistry === true) || (name === 'spatial' && here.stage === true)).map(({ name }) => name); }
  /** The drawer that something he did came out of. */
  static of(actionId: string): string | null { const group = actionId.split('.')[0]!; return DRAWERS.find((one) => one.groups.includes(group))?.name ?? null; }
  /** Those that are still shut, and have something in them here. */
  get shut(): readonly Drawer[] { const here = new Set(this.#all.map(groupOf)); return DRAWERS.filter((one) => !this.#open.has(one.name) && one.groups.some((group) => here.has(group))); }
  get opened(): readonly string[] { return [...this.#open]; }
  /** Opens one. Gives the names of what is in it. */
  open(name: string): readonly string[] { const drawer = DRAWERS.find((one) => one.name === name.trim().toLowerCase()); if (drawer === undefined) return []; this.#open.add(drawer.name); return this.#all.filter((tool) => drawer.groups.includes(groupOf(tool))).map((tool) => tool.function.name); }
  openAll(): void { for (const one of DRAWERS) this.#open.add(one.name); }
  /**
   * What goes along: the everyday ones first and always in the same order, and then the
   * drawers in the order they were opened, so that what was read for the last question need
   * not be read again for this one. What belongs to no drawer is always there.
   */
  get tools(): readonly ToolSchema[] {
    const shut = this.shut;
    const kept = new Map(DRAWERS.flatMap((one) => one.groups.map((group) => [group, one.name] as const)));
    const everyday = this.#all.filter((tool) => !kept.has(groupOf(tool)));
    const more: ToolSchema[] = shut.length === 0 ? [] : [{ type: 'function', function: {
      name: MORE.replace('.', '__'),
      description: `You can do much more than is listed here. The rest is in drawers, and this opens one, at once and as often as you like: ${DRAWERS.filter((one) => shut.includes(one)).map((one) => `"${one.name}" (${one.holds})`).join('; ')}. When what they ask for needs one of these, open it before anything else, and never say that you cannot do something that is in one.`,
      parameters: { type: 'object', properties: { drawer: { type: 'string', description: 'Which one.', enum: shut.map((one) => one.name) } }, required: ['drawer'], additionalProperties: false },
    } }];
    return [...everyday, ...[...this.#open].flatMap((name) => { const drawer = DRAWERS.find((one) => one.name === name)!; return this.#all.filter((tool) => drawer.groups.includes(groupOf(tool))); }), ...more];
  }
}
/** He says that he cannot, and there are drawers that he has not looked into. */
export const saysHeCannot = (text: string): boolean => /\b(?:I(?:'m| am)? (?:can(?:'|\u2019)?t|cannot|can not|unable to|not able to|don(?:'|\u2019)?t have (?:access|a (?:tool|way)|the (?:tools?|ability|means)|any (?:tool|way))|do not have (?:access|a (?:tool|way)|the (?:tools?|ability|means)|any (?:tool|way))|have no (?:tool|way|access|means))|there(?:'s| is) no (?:tool|way) (?:for me )?to)\b/i.test(text.replace(/\u2019/g, "'"));
/** How it may begin when it will be that. */
export const mayBeCannot = (begun: string): boolean => /^.{0,46}\b(?:can(?:'|\u2019)?t|cannot|can not|unable|not able|don(?:'|\u2019)?t have|do not have|have no|no way|no tool|unfortunately|sorry|afraid)\b/is.test(begun);
