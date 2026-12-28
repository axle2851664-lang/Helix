import type { EventBus } from '../core/EventBus.js';
import { askedToChange, swap, whichAtom, type Change } from './change.js';
import { bySymbol, type Element } from './elements.js';
import { combine, elementsOf, type Combination } from './combine.js';
import { compare, comparisonInWords, sayComparison } from './compare.js';
import { changeInWords, combinationInWords, reactionInWords, type Lab, type Subject } from './Lab.js';
import { react, readsAsReaction, sidesOf, writeReaction, type Reaction } from './reactions.js';
import { RULE } from './safety.js';
import { readSpecies, type Species } from './species.js';

/**
 * Chemistry answered without a model.
 *
 * What sodium does in water is a rule and not a matter of opinion, and is worked
 * out here in less than a millisecond. Asking a model takes seconds. So a plain
 * question gets its answer at once, and one that wants explaining goes to the
 * model with the facts already in its hand, which saves it asking for them.
 */
const AND = '(?: and | with | to | in | into | meets | \\+ )';
const TOGETHER = '(?: together| (?:react|combine|mix|meet|touch|bond|are (?:mixed|combined|put together))(?: together)?)?';
const FORMS: readonly RegExp[] = [
  new RegExp(`^(?:what|tell me what|so what)(?:'s| is| does| do| will| would| happens?| can)?.*?(?:when|if) (?:i |you |we |it )?(?:mix|combine|add|put|react|drop|throw|join|bond)(?:s|es|ed)? (.+?)${AND}(.+?)${TOGETHER}$`, 'i'),
  new RegExp(`^what (?:happens|would happen|will happen) (?:when|if) (.+?)(?: (?:reacts?|combines?|mix(?:es)?|bonds?|touch(?:es)?|joins?|burns?))?${AND}(.+?)${TOGETHER}$`, 'i'),
  new RegExp(`^what (?:do|does|would|will|can) (.+?)${AND}(.+?) (?:make|form|produce|become|give|create|do)(?: together| when .*)?$`, 'i'),
  new RegExp(`^(?:show me |explain |work out |simulate |tell me about )?(?:the |a )?(?:reaction|combination|bond) (?:between|of) (.+?)${AND}(.+?)$`, 'i'),
  new RegExp(`^(?:react|combine|mix) (.+?)${AND}(.+?)${TOGETHER}$`, 'i'),
  new RegExp(`^(?:explain |tell me )?(?:how|why) (?:(?:do|does) )?(.+?) (?:reacts?|combines?|bonds?)${AND}(.+?)$`, 'i'),
];
const BURN = /^(?:what (?:happens|would happen) (?:when|if) (?:you |i |we )?burn (.+?)|what (?:happens|would happen) (?:when|if) (.+?) burns)$/i;
const SHOW = /^(?:show|give|get|open|pull up|bring up|display|let me see)(?: me| up)? (?:a |an |the )?(?:(?:3-?d |molecular |atomic |crystal )*(?:structure|model|molecule|atoms?) (?:of|for|in|that make up) (?:a |an |the )?(.+)|(.+?)(?:'s)? (?:molecule|molecular structure|3-?d structure|crystal structure|3-?d model)(?: in 3-?d)?)$/i;
const COMBINE: readonly RegExp[] = [
  /^what (?:compounds?|substances?|molecules?) (?:do|does|can|could|would) (.+?) (?:and|with) (.+?) (?:make|form|produce|give)$/i,
  /^what can (.+?) (?:and|with) (.+?) (?:make|form|produce|give)(?: together)?$/i,
  /^what (?:are|is) (?:the )?(?:known )?compounds? (?:of|between) (.+?) (?:and|with) (.+)$/i,
  /^(?:what|which) compounds? (?:do|does) (.+?) (?:and|with) (.+?) (?:have|share|form)$/i,
  // Guarded by both having to be elements, which keeps "what you and I make" out.
  /^what (?:do |does |can |could |would )?(.+?) (?:and|with) (.+?) (?:make|form|produce|give)(?: together)?$/i,
];
/** The two elements asked about, when both are elements. Null otherwise. */
export function combining(text: string): [string, string] | null {
  const said = tidy(text);
  for (const form of COMBINE) {
    const [, a, b] = form.exec(said) ?? [];
    if (a === undefined || b === undefined) continue;
    const both = elementsOf(`${a} and ${b}`);
    if (both !== null) return [both[0].symbol, both[1].symbol];
  }
  return null;
}
const COMPARE: readonly RegExp[] = [
  /^compare (.+)$/i, /^(?:what(?:'s| is| are) )?(?:the )?(?:main |big )?differences? (?:between|of) (.+)$/i, /^how (?:is|are) (.+?) different (?:from|to|than) (.+)$/i, /^how do(?:es)? (.+?) (?:compare (?:to|with)|differ from) (.+)$/i,
  /^(?:put |show me |show )(.+?) (?:side by side|next to each other)$/i, /^(.+?) (?:vs\.?|versus) (.+)$/i, /^(?:explain|tell me|teach me)(?: me)?(?: about)? (?:how|why) (.+?) (?:is|are) (?:so )?different (?:from|to) (.+)$/i,
];
/** The names in it, or null. Whether they are of anything chemical is another matter. */
export function comparing(text: string): string[] | null {
  const said = tidy(text).replace(/^explain (?=(?:the )?difference)/i, '');
  if (said.length > 160) return null;
  for (const form of COMPARE) {
    const got = form.exec(said)?.slice(1);
    if (got === undefined) continue;
    const names = got.join(' and ').split(/,\s*(?:and\s+)?|\s+(?:and|with|to|vs\.?|versus)\s+/i).map((one) => one.trim().replace(/^(?:the |an? )?(?:(?:structures?|molecules?) of )?(?:the |an? )?/i, '').replace(/ (?:molecules?|structures?)$/i, '')).filter((one) => one !== '');
    return names.length >= 2 && names.length <= 4 ? names : null;
  }
  return null;
}
const DEEP = /\b(?:explain|why|how|detail|everything|in depth|mechanism|step by step|teach)\b/i;

const tidy = (text: string): string => text.trim().replace(/[?.!]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |can you |could you |will you )+/i, '').replace(/,? please$/i, '').replace(/^(?:tell me|explain) (?=what|the)/i, '').trim();
export type Asked = { readonly react: string; readonly left: readonly Species[]; readonly right: readonly Species[]; readonly deep: boolean } | { readonly show: string };
export function asked(text: string): Asked | null {
  const said = tidy(text);
  if (said.length > 200) return null;
  const as = (words: string): Asked | null => {
    const [left, right] = sidesOf(words).map((side) => side.map(readSpecies)) as [Array<Species | null>, Array<Species | null>];
    // One that is not known here makes it something else, or something to look up.
    if (left.length === 0 || [...left, ...right].some((one) => one === null)) return null;
    return { react: words, left: left as Species[], right: right as Species[], // Of what was actually said: "explain" is stripped before matching, and it
    // is the very word that says an explanation is wanted.
    deep: DEEP.test(text) };
  };
  const equation = said.replace(/^(?:balance|solve|check|work out|what is|what's|do)(?: this| the)?(?: equation| reaction)?:? /i, '');
  if (readsAsReaction(equation)) return as(equation);
  const burnt = BURN.exec(said);
  if (burnt !== null) return as(`${burnt[1] ?? burnt[2] ?? ''} + oxygen`);
  for (const form of FORMS) {
    const [, a, b] = form.exec(said) ?? [];
    if (a === undefined || b === undefined) continue;
    const got = as(`${a} + ${b}`);
    if (got !== null) return got;
  }
  const show = SHOW.exec(said);
  const name = (show?.[1] ?? show?.[2])?.trim();
  return name === undefined || name.split(' ').length > 5 || /^(?:it|this|that|my|your)\b/i.test(name) ? null : { show: name };
}

const list = (all: readonly string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const SPOKEN: Readonly<Record<string, string>> = { '\u2080': '', '\u2013': ' to ', '\u21cc': '' };
/** Short, and nothing in it that is not in the reaction. Aloud there are no symbols. */
export function sayReaction(it: Reaction, aloud = false): string {
  const started = list(it.reactants.map(({ of }) => of.name));
  const out = it.verdict === 'established'
    ? [`${capital(started)} ${it.reactants.length === 1 ? 'breaks down into' : `react${it.reversible ? ', partly, to' : ' to'} make`} ${list(it.products.map(({ of }) => `${of.name}${of.state === 'g' && !/gas|vapour/.test(of.name) ? ' gas' : ''}`))}.`, ...(aloud ? [] : [`\n\n**${writeReaction(it).replace(/\^(\d*[+-])/g, '$1')}**\n\n`]), it.why, it.heat === null ? '' : `It ${it.heat < 0 ? 'gives out' : 'takes in'} ${aloud ? 'energy' : `energy: ${Math.abs(it.heat)} kJ for those amounts`}.`, it.conditions]
    : it.verdict === 'given' ? [aloud ? 'It balances.' : `Balanced: **${writeReaction(it)}**\n\n`, it.why]
      : it.verdict === 'none' ? [`${it.kind === 'dissolving' ? `${capital(started)}: no reaction, but one dissolves in the other.` : 'Nothing much happens.'}`, it.why, ...it.notes]
        : it.verdict === 'unknown' ? ['I can\u2019t say for certain.', it.why] : [it.why];
  const text = out.filter((one) => one !== '').join(' ').replace(/ *\n\n */g, '\n\n');
  return aloud ? Object.entries(SPOKEN).reduce((now, [from, to]) => now.replaceAll(from, to), text).replace(/[\u2081-\u2089]/g, (digit) => ` ${digit.charCodeAt(0) - 0x2080} `).replace(/ {2,}/g, ' ') : text;
}

/** "How is it different" is a plain question, and "explain" is not. */
const WHY = /\b(?:explain|why|detail|everything|in depth|teach)\b/i;
/** The list, and what it is: arithmetic until a database says otherwise. */
export function sayCombination(it: Combination): string {
  const [one, two] = it.elements;
  if (it.candidates.length === 0) return `${one.name} and ${two.name}: ${it.why}`;
  const each = it.candidates.map((candidate) => `${candidate.formula}, ${candidate.name}`).join('; ');
  return `${it.why} Balancing their charges gives ${each}. That is arithmetic: it says what would be even, not what exists. I am checking each against PubChem now, and the screen will say which it has.`;
}

/** Short, and never said as though the thing had been made. */
export function sayChange(it: Change): string {
  if (it.to === null) return it.refused ?? '';
  const [first, ...rest] = it.follows;
  return `${first ?? ''} ${rest.slice(0, 2).join(' ')} This is a drawing of the change, not a substance anybody has made here.`.replace(/\s+/g, ' ').trim();
}

/** As much as somebody will wait for before he says that it is on its way. */
const PATIENCE_MS = 2_000;
export class ChemistryDesk {
  readonly #lab: Lab;
  readonly #bus: EventBus;
  constructor(lab: Lab, bus: EventBus) {
    this.#lab = lab;
    this.#bus = bus;
  }
  /** "Show me benzene", where benzene is something Victor knows and not a file. */
  #show(text: string): string | null {
    const name = /^(?:show|open|bring up|pull up|display|let me see)(?: me| up)? (?:a |an |the )?([\w\s-]{2,40})$/i.exec(tidy(text))?.[1]?.trim();
    return name === undefined || this.#lab.here(name) === null ? null : name;
  }
  /** The swap as it would be, worked out now, from what is known here. */
  #changeHere(text: string): Change | null {
    const asked = askedToChange(text);
    if (asked === null) return null;
    const molecule = (asked.molecule === null ? this.#lab.state.subject : this.#lab.here(asked.molecule))?.molecule ?? null;
    if (molecule === null) return null;
    const at = whichAtom(molecule, asked.was);
    return at === null ? null : swap(molecule, at, asked.now);
  }
  /** Only when all of them are known here. "Compare my two files" is for somebody else. */
  #side(text: string): { names: string[]; subjects: Subject[] } | null {
    const names = comparing(text);
    const subjects = names?.map((one) => this.#lab.here(one)) ?? [];
    return names === null || subjects.some((one) => one === null) ? null : { names, subjects: subjects as Subject[] };
  }
  matches(text: string): boolean {
    if (combining(text) !== null) return !WHY.test(text);
    if (this.#show(text) !== null) return true;
    if (askedToChange(text) !== null) return !WHY.test(text);
    if (this.#side(text) !== null) return !WHY.test(text);
    const it = asked(text);
    return it !== null && !('deep' in it && it.deep);
  }
  async answer(text: string, aloud: boolean): Promise<string | null> {
    const pair = combining(text);
    if (pair !== null) {
      this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
      return sayCombination(this.#lab.combineElements(bySymbol(pair[0]) as Element, bySymbol(pair[1]) as Element));
    }
    const show = this.#show(text);
    if (show !== null) return this.answer(`show me the structure of ${show}`, aloud);
    if (askedToChange(text) !== null) {
      this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
      const made = await this.#lab.changeAsked(text);
      if (made === null) return 'Which molecule? Open one first, or say which.';
      if (made.to === null) return made.refused;
      return `${sayChange(made)}${aloud ? '' : ' It is on the screen, with the changed part lit up.'}`;
    }
    const side = this.#side(text);
    if (side !== null) {
      this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
      return sayComparison(await this.#lab.compare(side.names), aloud);
    }
    const it = asked(text);
    if (it === null) return null;
    this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
    if ('react' in it) return sayReaction(await this.#lab.react(it.react), aloud);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((done) => { timer = setTimeout(() => done(null), PATIENCE_MS); });
    const got = await Promise.race([this.#lab.open(it.show).then((subject) => ({ subject }), (error: unknown) => ({ error })), late]).finally(() => clearTimeout(timer));
    if (got === null) return `I\u2019m looking up ${it.show}. It will be on the Molecular screen in a moment.`;
    if ('error' in got) return got.error instanceof Error ? got.error.message : `I could not find ${it.show}.`;
    const { title, molecule, trouble } = got.subject;
    if (molecule === null) return `${title} is on the screen, but there is no model of it. ${trouble ?? ''}`.trim();
    return `Here is ${title.toLowerCase()} in 3D${molecule.lattice === undefined ? '' : ', as a piece of its crystal'}. ${molecule.flat === true ? 'No 3D shape is known for it, so it is a flat drawing.' : 'Click an atom or a bond to see what it is.'}`;
  }
  /** For a model that is to explain it: the facts, and the picture while it writes. */
  facts(text: string): string | null {
    const pair = combining(text);
    if (pair !== null) {
      this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
      const [one, two] = [bySymbol(pair[0]) as Element, bySymbol(pair[1]) as Element];
      this.#lab.combineElements(one, two);
      return `Worked out by Victor's own chemistry, and already on the screen.\n${combinationInWords(combine(one, two))}\n\n${RULE}`;
    }
    const made = this.#changeHere(text);
    if (made !== null) {
      this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
      void this.#lab.changeAsked(text).catch(() => undefined);
      return `Worked out by Victor's own chemistry, and already on the screen.\n${changeInWords(made)}\n\n${RULE}`;
    }
    const side = this.#side(text);
    if (side !== null) {
      this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
      void this.#lab.compare(side.names).catch(() => undefined);
      return `Compared by Victor's own chemistry, and already on the screen. Use it and do not look it up again.\n${comparisonInWords(compare(side.subjects))}\n\n${RULE}`;
    }
    const it = asked(text);
    if (it === null || !('react' in it)) return null;
    this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
    void this.#lab.react(it.react).catch(() => undefined);
    return `Worked out by Victor's own chemistry, and already on the screen. Use it and do not look it up again.\n${reactionInWords(react(it.react, it.left, it.right))}\n\n${RULE}`;
  }
}
