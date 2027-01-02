import type { EventBus } from '../core/EventBus.js';
import { num } from '../molecular/outdoors/say.js';
import { Told } from '../molecular/outdoors/Trial.js';
import type { Shelf } from '../projects/Shelf.js';
import type { ToComputer } from '../projects/keepMade.js';
import { measure, type Measured } from './measure.js';
import { KINDS, kindOf, openSolid } from './open.js';
import { build, FINE, HOW, readRecipe, type Recipe } from './recipe.js';
import { kept } from './ready.js';
import { relief, type Lights, type ReliefHow } from './relief.js';
import { asGlb, asStl } from './save.js';
import { surfaceNamed } from './surface.js';
import { CannotOpen, type Skin, type Solid } from './solid.js';

export interface Stuff extends Skin { readonly id: string; /** Grams in a cubic centimetre. */ readonly heavy: number; readonly says: string }
const stuff = (id: string, name: string, heavy: number, hex: string, metal: number, rough: number, through = 0, says = ''): Stuff => ({ id, name, heavy, tint: [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2) as [number, number, number], metal, rough, through, says: says === '' ? name.replace(/^[A-Z](?=[a-z])/, (one) => one.toLowerCase()) : says, ...lookOf(id) });
/** With the pattern that belongs to it, in its own colour. */
function lookOf(id: string): { kind: number; soft: number } { const it = surfaceNamed({ pla: 'plastic', abs: 'plastic', petg: 'plastic', resin: 'plastic', oak: 'wood', pine: 'wood', titanium: 'aluminium' }[id] ?? id); return { kind: it?.kind ?? 0, soft: it?.soft ?? 0 }; }
/** What it could be made of. How heavy each is, is what is usually measured. */
export const STUFFS: readonly Stuff[] = [
  stuff('pla', 'PLA plastic', 1.24, '#d9d4d0', 0, 0.38), stuff('abs', 'ABS plastic', 1.04, '#26262a', 0, 0.34), stuff('petg', 'PETG plastic', 1.27, '#9fc4d8', 0, 0.16, 0.35), stuff('resin', 'Printing resin', 1.18, '#8d8f96', 0, 0.28), stuff('rubber', 'Rubber', 1.15, '#1c1b1c', 0, 0.82), stuff('oak', 'Oak', 0.72, '#a3713f', 0, 0.66), stuff('pine', 'Pine', 0.5, '#d9b27c', 0, 0.68),
  stuff('steel', 'Steel', 7.85, '#c9ccd1', 1, 0.3), stuff('aluminium', 'Aluminium', 2.7, '#dfe2e6', 1, 0.36), stuff('titanium', 'Titanium', 4.51, '#b3aca6', 1, 0.34), stuff('brass', 'Brass', 8.5, '#e0b75c', 1, 0.22), stuff('copper', 'Copper', 8.96, '#e49a74', 1, 0.24), stuff('silver', 'Silver', 10.49, '#f3f1ec', 1, 0.14), stuff('gold', 'Gold', 19.3, '#ffcf62', 1, 0.16),
  stuff('glass', 'Glass', 2.5, '#dff3ee', 0, 0.03, 0.82), stuff('stone', 'Granite', 2.7, '#8a8683', 0, 0.72), stuff('concrete', 'Concrete', 2.4, '#a9a6a1', 0, 0.9), stuff('wax', 'Wax', 0.93, '#efe3c0', 0, 0.45),
];
export const stuffNamed = (words: string): Stuff | null => { const said = words.toLowerCase().replace(/^(?:an? |some |the |real |solid |pure )+/, '').replace(/aluminum/, 'aluminium').trim(); return STUFFS.find((one) => one.id === said || one.name.toLowerCase() === said || one.name.toLowerCase().split(' ')[0] === said || (said === 'wood' && one.id === 'oak') || (said === 'plastic' && one.id === 'pla') || (said === 'metal' && one.id === 'steel') || (said === 'iron' && one.id === 'steel')) ?? null; };
export const UNITS: ReadonlyArray<readonly [name: string, mm: number]> = [['millimetres', 1], ['centimetres', 10], ['inches', 25.4], ['metres', 1_000]];
export type Style = 'real' | 'clay' | 'wire' | 'glass';
export interface Cut { readonly axis: 0 | 1 | 2; /** How far along, 0 to 1. What is past it is not there. */ readonly at: number }

export type SolidAsked =
  | { readonly do: 'open' } | { readonly do: 'show'; readonly name: string } | { readonly do: 'make'; readonly what: string; /** A "simulation" of it was asked for. Of a substance, that is for the chemistry. */ readonly moving?: true } | { readonly do: 'change'; readonly what: string } | { readonly do: 'size'; readonly mm: number; readonly axis: 0 | 1 | 2 | null } | { readonly do: 'big' }
  | { readonly do: 'weigh'; readonly stuff: string | null } | { readonly do: 'stuff'; readonly stuff: string } | { readonly do: 'style'; readonly style: Style } | { readonly do: 'cut'; readonly on: boolean } | { readonly do: 'spin'; readonly on: boolean } | { readonly do: 'save'; readonly kind: 'stl' | 'glb' } | { readonly do: 'print' };
const tidy = (text: string) => text.trim().replace(/\u2019/g, "'").replace(/[?.!]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |can you |could you |will you |would you |now |and |so |ok |okay |i want you to |i want to |i'd like (?:you )?to |let's )+/i, '').replace(/,? (?:please|for me|now)$/i, '').replace(/\s+/g, ' ').trim();
const FILE = new RegExp(`([^"\u201c\u201d\\\\/:*?<>|]+\\.(?:${KINDS.join('|')}))`, 'i');
const LONG: Readonly<Record<string, number>> = { mm: 1, millimetre: 1, millimeter: 1, cm: 10, centimetre: 10, centimeter: 10, m: 1_000, metre: 1_000, meter: 1_000, in: 25.4, inch: 25.4, inche: 25.4, '"': 25.4, ft: 304.8, foot: 304.8, feet: 304.8 };
const IT = '(?:it|this|that|the (?:model|thing|object|part|print))';
/** What was asked about a thing in 3D. `open` is whether one is on the screen. */
export function askedSolid(text: string, open: boolean): SolidAsked | null {
  const said = tidy(text);
  // "Give me a 3D simulation of a skull" is a thing to be looked at from all sides. Of a molecule, or of one thing put into another, it is chemistry.
  const seen = new RegExp("^(?:(?:make|create|design|build|generate|model|give|draw|sculpt|show|get|run|render|do|want|need|i (?:want|need)|let me see)(?: me| us)? )?(?:to see )?(?:an? |some |the )?(?:(?:realistic|new|simple|detailed|good|nice|full|proper|moving|rotating|spinning|live) )*(?:3-?d|three[- ]dimensional)(?: (?:realistic|moving|rotating|spinning|live|detailed))* (simulation|sim|image|picture|photo|render(?:ing)?|visuali[sz]ation|hologram|animation|graphic|scan)s? (?:of|for|showing) (.+)$", 'i').exec(said);
  if (seen !== null && said.length < 600 && !/\b(?:molecul|atoms?\b|chemical|galaxy|reaction|crystal|(?:the )?(?:earth|globe)$)/i.test(seen[2]!) && !(/^(?:sim|anim)/i.test(seen[1]!) && /\b(?:in|into|with|plus|and|meets?|meeting|dissolving|reacting|mixed|when|burning|melting|freezing)\b|\+/i.test(seen[2]!))) return { do: 'make', what: seen[2]!, ...(/^(?:sim|anim|holo)/i.test(seen[1]!) ? { moving: true as const } : {}) };
  if (said.length > 600 || /\b(?:molecul|atom|chemical|simulat|galaxy)/i.test(said)) return null;
  const is = (form: string) => new RegExp(`^${form}$`, 'i').exec(said);
  if (is('(?:open|show(?: me)?|go to|bring up|launch|start) (?:the |my |victor )?3-?d(?: (?:viewer|screen|models?|view|page|workspace))?') !== null) return { do: 'open' };
  const file = FILE.exec(said);
  if (file !== null && /^(?:open|show|view|look at|load|bring up|let me see|see|display)\b/i.test(said)) return { do: 'show', name: file[1]!.replace(/^(?:open|show|view|look at|load|bring up|let me see|see|display)(?: me)?(?: (?:the|my|a|file|model))* /i, '').trim() };
  const thing = is("(?:make|create|design|build|generate|model|give|draw|sculpt)(?: me| us)? (?:an? |some |the )?(?:(?:new |simple |small |big |printable |3-?d[- ]?print(?:able|ed)? )*)3-?d(?:[- ]?print(?:able|ed)?)?(?: (?:model|object|shape|design|version|thing|print))?(?: (?:of|for|that is|like|showing))? (.+)") ?? is("(?:make|create|design|build|generate|model|sculpt)(?: me)? (.+?) (?:in 3-?d|as a 3-?d (?:model|print)|(?:for me |so (?:that )?i can |to |that i can |i can )(?:to )?3-?d[- ]?print|for (?:my|a|the) 3-?d printer)") ?? is('3-?d(?:[- ]?print| model) (?:me )?(.+)');
  if (thing !== null && !/^(?:it|this|that)$/i.test(thing[1]!)) return { do: 'make', what: thing[1]! };
  if (!open) return null;
  const size = is(`(?:make|scale|resize|set|change) ${IT}(?: to(?: be)?)? (\\d+(?:\\.\\d+)?) ?(mm|cm|m|in|ft|"|millimet(?:re|er)s?|centimet(?:re|er)s?|met(?:re|er)s?|inch(?:es)?|feet|foot)(?: (tall|high|wide|across|deep|long|big))?`);
  if (size !== null) return { do: 'size', mm: Number(size[1]) * (LONG[size[2]!.toLowerCase().replace(/s$/, '')] ?? 1), axis: /tall|high/i.test(size[3] ?? '') ? 1 : /wide|across/i.test(size[3] ?? '') ? 0 : /deep/i.test(size[3] ?? '') ? 2 : null };
  if (is(`(?:how (?:big|large|tall|wide|long) is ${IT}|what(?:'s| is| are) (?:its|the) (?:size|dimensions|measurements)|measure ${IT})(?: in real life)?`) !== null) return { do: 'big' };
  const weigh = is(`(?:how (?:much|heavy)(?: would| does| will| is)?(?: ${IT})?(?: weigh| be)?|what(?:'s| is| would| does)?(?: ${IT}| its| the)?(?: weigh(?:t)?)?(?: be)?|weigh ${IT})(?: (?:if it (?:was|were) )?(?:in|of|made (?:of|from|out of)) (.+))?`);
  if (weigh !== null && /weigh|heavy/i.test(said)) return { do: 'weigh', stuff: weigh[1] ?? null };
  const of = is(`(?:make|show|turn|put|paint|see) ${IT} (?:in|into|from|out of|of|look like|as) (.+)`);
  if (of !== null && stuffNamed(of[1]!) !== null) return { do: 'stuff', stuff: of[1]! };
  const style = ([['(?:show (?:me )?|turn on |use )?(?:the |it (?:in |as ))?(?:wire ?frame|wires?|mesh|triangles)', 'wire'], ['(?:show (?:me )?|turn on |use )?(?:the |it (?:in |as ))?(?:x-?ray|see[- ]through|transparent)', 'glass'], ['(?:show (?:me )?|turn on |use )?(?:the |it (?:in |as ))?(?:clay|plain)', 'clay'], ['(?:show (?:me )?|use )?(?:the |its |it in )?(?:real|normal|own) (?:colou?rs?|look|materials?)', 'real']] as const).find(([form]) => is(`${form}(?: (?:mode|view))?`) !== null);
  if (style !== undefined) return { do: 'style', style: style[1] };
  if (is(`(?:cut|slice|split|open) ${IT}(?: (?:in half|open|through|down the middle|in two))?|show (?:me )?(?:the )?(?:inside|cross[- ]section)(?: of ${IT})?|(?:let me )?(?:see|look) inside(?: ${IT})?`) !== null) return { do: 'cut', on: true };
  if (is('(?:un-?cut|put) it(?: back)?(?: together)?|(?:make it |show it )whole(?: again)?|stop cutting') !== null) return { do: 'cut', on: false };
  if (is(`(?:spin|rotate|turn) ${IT}(?: round| around)?`) !== null) return { do: 'spin', on: true };
  if (is(`(?:stop|stop (?:spinning|turning)|hold ${IT} still)(?: ${IT})?`) !== null) return { do: 'spin', on: false };
  const save = is(`(?:save|export|download|keep) ${IT}?(?: ?(?:as|to|in) (?:an? )?(stl|glb|3-?d print(?:ing)? file|files|my (?:computer|pc)|3-?d file))?(?: file)?`);
  if (save !== null) return { do: 'save', kind: /glb|3-?d file/i.test(save[1] ?? '') ? 'glb' : 'stl' };
  if (is(`(?:can (?:i|you|we) (?:3-?d[- ]?)?print ${IT}|is ${IT} (?:ready to (?:3-?d[- ]?)?print|printable|watertight|solid)|check ${IT}(?: for (?:3-?d[- ]?)?print(?:ing)?)?)`) !== null) return { do: 'print' };
  const change = new RegExp(`^(?:make ${IT} .+|(?:add|remove|put|give ${IT}|take (?:off|away)|change|move|round|thicken|widen|lengthen|shorten|hollow|drill|cut (?:a|an|the|two|three|four|\\d)) .+|(?:make|turn) the .+)$`, 'i').exec(said);
  return change === null ? null : { do: 'change', what: said };
}

const long = (mm: number) => (mm >= 1_000 ? `${num(mm / 1_000)} m` : mm >= 100 ? `${num(mm / 10)} cm` : `${mm >= 10 ? Math.round(mm * 10) / 10 : Number(mm.toPrecision(2))} mm`);
const weight = (g: number) => (g >= 1e6 ? `${num(g / 1e6)} tonnes` : g >= 1_000 ? `${num(g / 1_000)} kg` : `${num(g)} g`);
export interface SolidOptions { /** Somewhere else than where the window is drawn, which takes a second or two. */ readonly build?: (recipe: Recipe, fine?: number) => Promise<Solid>; /** Whether it is a substance, which has a molecule to be simulated and no shape. */ readonly substance?: (name: string) => boolean; readonly bus: EventBus; readonly shelf: Shelf; readonly toComputer: ToComputer; /** One question to the model that is in use. */ readonly think: (system: string, words: string) => Promise<string>; /** On this computer, by its name. */ readonly find?: (name: string) => Promise<{ readonly name: string; readonly bytes: Uint8Array; readonly beside: ReadonlyMap<string, Uint8Array> } | null> }
/** One thing in 3D: what it is, how large, of what, and how it is looked at. */
export class SolidDesk extends Told {
  solid: Solid | null = null;
  size: Measured | null = null;
  recipe: Recipe | null = null;
  /** It was a design that is kept here, and not one that a model has just made. */
  ready = false;
  /** Millimetres in one of its own units, as somebody chose. */
  mm: number | null = null;
  style: Style = 'real';
  stuff: Stuff | null = null;
  cut: Cut | null = null;
  spinning = false;
  motion = 0;
  playing = true;
  busy: string | null = null;
  trouble: string | null = null;
  /** Places that were pressed, to be measured between. In its own units. */
  marks: ReadonlyArray<readonly [number, number, number]> = [];
  measuring = false;
  /** Goes up whenever another thing is to be looked at from the beginning. */
  turn = 0;
  showing = false;
  readonly #options: SolidOptions;
  constructor(options: SolidOptions) { super(); this.#options = options; }
  get unit(): number { return this.mm ?? this.solid?.mm ?? 1; }
  /** Whether its size is known, and not only its shape. */
  get sized(): boolean { return this.mm !== null || this.solid?.mm != null; }
  nudge(): void { this.tell(); }
  put(solid: Solid, recipe: Recipe | null = null): void { this.solid = solid; this.size = measure(solid); this.recipe = recipe; this.mm = null; this.cut = null; this.marks = []; this.measuring = false; this.motion = 0; this.playing = true; this.trouble = null; this.turn += 1; this.tell(); }
  async openFiles(files: ReadonlyArray<{ readonly name: string; readonly bytes: Uint8Array }>): Promise<Solid> {
    const main = files.find((one) => /\.(?:glb|gltf)$/i.test(one.name)) ?? files.find((one) => kindOf(one.name) !== null);
    if (main === undefined) throw new CannotOpen('I open GLB, glTF, OBJ, STL and PLY. Most programs can save as one of those.');
    const solid = openSolid(main.name, main.bytes, new Map(files.filter((one) => one !== main).map((one) => [one.name, one.bytes])));
    this.put(solid);
    return solid;
  }
  #open(): void { this.#options.bus.emit('WORKSPACE_REQUESTED', { workspace: 'solid' }); }
  async #busy<T>(what: string, work: () => Promise<T>): Promise<T> { this.busy = what; this.trouble = null; this.tell(); try { return await work(); } finally { this.busy = null; this.tell(); } }
  /** Designed by the model, out of simple shapes. What it wrote is checked, and asked for once more where it made no sense. */
  async make(what: string, from: Recipe | null = null): Promise<Solid> {
    return this.#busy(from === null ? `Designing ${what}` : 'Changing it', async () => {
      const ask = from === null ? `Design this: ${what}` : `Here is an object:\n${JSON.stringify(from)}\nChange it like this, and give the whole object back: ${what}`;
      const ready = from === null ? kept(what) : null;
      // What went wrong is said in their words, and not by the names of each model that was tried.
      const think = async (words: string) => { try { return await this.#options.think(HOW, words); } catch (error) { const why = error instanceof Error ? error.message : String(error); throw new CannotOpen(/thought for the whole length|no text in it/.test(why) ? 'Mistral thought about it until it had no room left to answer, more than once. Try it again, or ask for something simpler first and then change it.' : `I could not design that just now. ${why.replace(/^No inference provider could answer\. /, '')}`); } };
      let made: Recipe | string = ready ?? readRecipe(await think(ask));
      this.ready = ready !== null;
      if (typeof made === 'string') made = readRecipe(await think(`${ask}\n\nYour last answer could not be used. ${made} Answer with the JSON object only.`));
      if (typeof made === 'string') throw new CannotOpen(`I could not make that. ${made}`);
      // The screen is let draw once that it is busy, since building takes a moment.
      await new Promise((done) => { setTimeout(done, 30); });
      const recipe = made;
      const solid = await (this.#options.build ?? build)(recipe);
      this.put(solid, recipe);
      this.finished = this.#finer(recipe, solid);
      return solid;
    });
  }
  relief(name: string, lights: Lights, how?: ReliefHow): Solid { const it = relief(name, lights, how); this.put(it); return it; }
  /** So large, from one side to the other. Its shape stays. */
  resize(mm: number, axis: 0 | 1 | 2 | null): void { const { size } = this; if (size === null) return; const sides = [0, 1, 2].map((k) => size.high[k]! - size.low[k]!); const now = axis === null ? Math.max(...sides) : sides[axis]!; if (now > 0) this.mm = mm / now; this.tell(); }
  get sides(): readonly [number, number, number] | null { const { size, unit } = this; return size === null ? null : [0, 1, 2].map((k) => (size.high[k]! - size.low[k]!) * unit) as [number, number, number]; }
  /** Cubic centimetres. Null where it has a hole in it, and holds nothing. */
  get cc(): number | null { return this.size?.holds == null ? null : (this.size.holds * this.unit ** 3) / 1_000; }
  sayBig(): string { const s = this.sides; if (s === null) return 'There is nothing open.'; return `**${this.solid!.name}** is ${long(s[0])} wide, ${long(s[1])} tall and ${long(s[2])} deep${this.sized ? '' : ', if its units are millimetres. The file does not say'}.${this.cc === null ? '' : ` There is ${num(this.cc)} cm\u00b3 of it.`}`; }
  sayWeight(of: Stuff): string { const { cc } = this; return cc === null ? 'I can\u2019t say what it weighs: it has holes in its skin, so there is no telling what is inside it and what is not.' : `Solid all through, in ${of.says} it would weigh about **${weight(cc * of.heavy)}**.${['pla', 'abs', 'petg'].includes(of.id) ? ` Printed with the usual fifth of its inside filled, about ${weight(cc * of.heavy * 0.38)}, give or take a third.` : ''}`; }
  sayPrint(): string {
    const { size, sides } = this;
    if (size === null || sides === null) return 'There is nothing open.';
    const said = [size.open > 0 ? `It has a gap in its skin: ${size.open} edges that only one face has. A printer needs it closed, and most slicing programs will offer to mend it.` : 'Its skin is closed, as a printer needs it.'];
    if (size.joined > 0) said.push(`Along ${size.joined} edges more than two faces meet, which some programs stumble over.`);
    const most = Math.max(...sides);
    said.push(most > 250 ? `At ${long(most)} it is larger than most printers at home can take, which is about 22 to 25 cm.` : most < 3 ? `At ${long(most)} it is very small. Are its units right?` : `At ${long(most)} it fits on most printers at home.`);
    return `${said.join(' ')} I have not looked for thin walls, or for parts that would hang in the air.`;
  }
  file(kind: 'stl' | 'glb'): Blob { const { solid, unit } = this; if (solid === null) throw new CannotOpen('There is nothing open.'); return new Blob([kind === 'stl' ? asStl(solid, unit) : asGlb(solid, unit)], { type: kind === 'stl' ? 'model/stl' : 'model/gltf-binary' }); }
  async save(kind: 'stl' | 'glb', where: 'files' | 'computer' = 'files'): Promise<string> {
    const { solid } = this;
    if (solid === null) throw new CannotOpen('There is nothing open.');
    const name = `${solid.name}.${kind}`;
    const data = this.file(kind);
    if (where === 'computer') return `Saved to ${await this.#options.toComputer(name, data)}.`;
    const { asset, project } = await this.#options.shelf.keep({ project: '3D models', name, data, type: data.type, metadata: this.recipe === null ? {} : { recipe: this.recipe } });
    return `Kept as ${asset.fileName}, in ${project.name} in Victor\u2019s Files.`;
  }

  /** When what is looked at is as fine as it will be. */
  finished: Promise<void> = Promise.resolve();
  /** The same again, twice as fine, in its place once it is done. It is looked at meanwhile, and neither moves nor is measured afresh. */
  async #finer(recipe: Recipe, was: Solid): Promise<void> {
    if (this.#options.build === undefined) return;
    try {
      const solid = await this.#options.build(recipe, FINE);
      if (this.solid !== was) return;
      this.solid = solid;
      this.finer += 1;
      this.tell();
    } catch { /* What is there is good enough, and stays. */ }
  }
  /** Goes up when the same thing is there in a finer form. */
  finer = 0;
  /** One that is kept, by its name, without going to look at it. False where there is none. */
  async fetch(name: string): Promise<boolean> {
    const here = await this.#options.shelf.find(name);
    const one = here.find(({ asset }) => kindOf(asset.fileName) !== null);
    if (one !== undefined) { const beside = await Promise.all((await this.#options.shelf.files(one.project)).filter(({ asset }) => asset.id !== one.asset.id && /\.(?:mtl|bin|png|jpe?g)$/i.test(asset.fileName)).slice(0, 12).map(async (each) => ({ name: each.asset.fileName, bytes: await this.#options.shelf.data(each) }))); await this.openFiles([{ name: one.asset.fileName, bytes: await this.#options.shelf.data(one) }, ...beside]); const kept = one.asset.metadata?.['recipe']; if (kept !== undefined) { const recipe = readRecipe(JSON.stringify(kept)); if (typeof recipe !== 'string') this.recipe = recipe; } }
    else { const found = await this.#options.find?.(name) ?? null; if (found === null) return false; await this.openFiles([found, ...[...found.beside].map(([name, bytes]) => ({ name, bytes }))]); }
    return true;
  }
  #asked(text: string): SolidAsked | null { const it = askedSolid(text, this.showing && this.solid !== null); return it?.do === 'make' && it.moving === true && this.#options.substance?.(it.what) === true ? null : it; }
  /** What is to be designed, where that is what was asked. */
  wanted(text: string): { readonly what: string; readonly moving: boolean } | null { const it = this.#asked(text); return it?.do === 'make' ? { what: it.what, moving: it.moving === true } : null; }
  matches(text: string): boolean { return this.#asked(text) !== null; }
  async answer(text: string, aloud = false): Promise<string | null> { const it = this.#asked(text); if (it === null) return null; const said = await this.does(it); return said === null || !aloud ? said : said.replace(/\*\*/g, '').replace(/cm\u00b3/g, 'cubic centimetres').replace(/(\d) mm\b/g, '$1 millimetres').replace(/(\d) cm\b/g, '$1 centimetres').replace(/(\d) kg\b/g, '$1 kilos').replace(/(\d) g\b/g, '$1 grams'); }
  async does(it: SolidAsked): Promise<string | null> {
    try {
      if (it.do === 'open') { this.#open(); return 'The 3D screen is open. Drop a GLB, OBJ, STL or PLY file on it, or tell me what to make.'; }
      if (it.do === 'make') {
        this.#open();
        const solid = await this.make(it.what);
        if (it.moving === true) { this.spinning = true; this.tell(); }
        return `Here is **${solid.name}**. ${this.sayBig().replace(/^\*\*.*?\*\* is/, 'It is')} ${this.ready ? 'This is a design that I keep, built from simple shapes: right in its proportions, and no scan of a real one.' : `I built it from ${this.recipe?.parts.length ?? 0} simple shapes, so it is plain.`} Tell me what to change, such as \u201cmake the walls thicker\u201d or \u201c12 cm tall\u201d, or say \u201csave it as an STL\u201d to print it. Nothing has tested how strong it is.`;
      }
      if (it.do === 'show') {
        if (!(await this.fetch(it.name))) return `I found no ${it.name} in Victor\u2019s Files or in the folders you have given me.`;
        this.#open();
        return [this.sayBig(), ...this.solid!.notes].join(' ');
      }
      if (this.solid === null) return 'There is nothing open in 3D.';
      if (it.do === 'change') {
        if (this.recipe === null) return `I can change what I designed myself. ${this.solid.name} came from a file, so I can only show it, measure it, resize it and save it.`;
        await this.make(it.what, this.recipe);
        return `Done. ${this.sayBig()}`;
      }
      if (it.do === 'size') { this.resize(it.mm, it.axis); return this.sayBig(); }
      if (it.do === 'big') return this.sayBig();
      if (it.do === 'weigh') { const of = it.stuff === null ? this.stuff ?? STUFFS[0]! : stuffNamed(it.stuff); return of === null ? `I do not know how heavy ${it.stuff} is. Try steel, oak or PLA plastic.` : this.sayWeight(of); }
      if (it.do === 'stuff') { this.stuff = stuffNamed(it.stuff); this.style = 'real'; this.tell(); return this.stuff === null ? null : `It is ${this.stuff.says} now. ${this.sayWeight(this.stuff)}`; }
      if (it.do === 'style') { this.style = it.style; if (it.style === 'real') this.stuff = null; this.tell(); return { real: 'In its own colours.', clay: 'In plain clay.', wire: 'Here are its triangles.', glass: 'You can see through it now.' }[it.style]; }
      if (it.do === 'cut') { this.cut = it.on ? { axis: 2, at: 0.5 } : null; this.tell(); return it.on ? 'It is cut down the middle. Move the slider to cut it somewhere else.' : 'It is whole again.'; }
      if (it.do === 'spin') { this.spinning = it.on; this.tell(); return it.on ? 'It is turning.' : 'It is still.'; }
      if (it.do === 'print') return this.sayPrint();
      return await this.save(it.kind);
    } catch (error) { const said = error instanceof Error ? error.message : 'That did not work.'; this.trouble = said; this.tell(); return said; }
  }
}
