import { PLACES } from './outdoors/places.js';
import { midway } from './md/plan.js';
import type { EventBus } from '../core/EventBus.js';
import { askedToChange, swap, whichAtom, type Change } from './change.js';
import { bySymbol, type Element } from './elements.js';
import { combine, elementsOf, type Combination } from './combine.js';
import { compare, comparisonInWords, sayComparison } from './compare.js';
import { changeInWords, combinationInWords, inWords, reactionInWords, type Lab, type Subject } from './Lab.js';
import { react, readsAsReaction, sidesOf, writeReaction, type Reaction } from './reactions.js';
import { RULE } from './safety.js';
import { answerMoment, askedOfMoment, momentInWords } from './aware/moment.js';
import { cited, dossier, JUDGE, kept, reference, sayOverview, sayUse, sayWhy, STANDINGS, verdictOf, WRITER, type Assessment } from './uses/applications.js';
import { askedUse, followsUse, type UseAsked } from './uses/asking.js';
import { askedReal, type RealAsked } from './real/asking.js';
import type { RealPlay } from './real/RealPlay.js';
import { askedMix } from './mix/asking.js';
import { sayHow, waysIn, type Ways } from './md/ways.js';
import { askedFor, sayMix, verdictOf as madeOf, type Asked as MixAsked } from './mix/Mix.js';
import { partsKept } from './mix/parts.js';
import { sayHang } from './outdoors/hang.js';
import { askedOutside, type OutsideAsked } from './outdoors/asking.js';
import { materialNamed } from './outdoors/materials.js';
import { inAir, sayYard } from './outdoors/yard.js';
import { inWeather, pulledOf, sayLike, sayTips, sayTrial, sayVersus, sunOf, verdictOf as standsUp } from './outdoors/say.js';
import { lasting } from './real/conditions.js';
import { sayReal } from './real/estimate.js';
import { mended } from './spelling.js';
import { sayPair } from './saved/pair.js';
import { askedFiling, askedNaming, askedNote, askedSaved, asksWhich, type SavedAsked } from './saved/asking.js';
import type { Filing } from './saved/Filing.js';
import { calledOf, canBeCompared, comparable, KINDS, type Experiments } from './saved/Experiments.js';
import { sayExplained } from './explain.js';
import { deeper, levelIn, levelRule, LEVEL_NAMES, type Level } from './levels.js';
import { chainNamed } from './polymers.js';
import { readSpecies, type Species } from './species.js';
import type { Simulation } from './md/Simulation.js';
import { cannotSolve, sayElectrons } from './quantum/describe.js';
import type { Electrons } from './quantum/Electrons.js';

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
const MIXED = '(?:put|added|mixed|dropped|poured|dissolved|stirred|placed|dipped|dumped|thrown|combined|sprinkled)';
const MIX = '(?:put|add|mix|drop|pour|dissolve|stir|place|dip|dump|throw|combine|sprinkle|stick)';
const INTO = '(?:into|inside|in|to|with|onto|on|and|\\+)';
/** Something put into something, whatever they are. */
const SIMULATE: readonly RegExp[] = [
  new RegExp(`^(?:simulate|run (?:me )?a simulation of|(?:show|make|give|create|do)(?: me)? a simulation of|simulation of)(?: what happens (?:when|if))?(?: (?:i|you|we))?(?: ${MIX}(?:s|ting|ing|ping)?)? (.+?)(?: (?:is|are|gets?|being)(?: ${MIXED})?| ${MIXED})? ${INTO} (.+?)(?: together)?$`, 'i'),
  new RegExp(`^what (?:happens|would happen|will happen|happened|does it do) (?:when|if|to) (?:(?:i|you|we|someone) ${MIX}s? )?(.+?)(?: (?:is|are|gets?|was|were) ${MIXED}| ${MIXED}| (?:is|goes|gets|mixes|meets|touches)| when (?:it is|they are) ${MIXED})? ${INTO} (.+?)(?: together)?$`, 'i'),
  new RegExp(`^${MIX} (.+?) ${INTO} (.+?)(?: together)?$`, 'i'), /^(.+?) (?:in|into) (.+)$/i,
];
export interface Mixing { readonly put: string; readonly into: string; /** They said the word, so it is certainly meant. */ readonly plainly: boolean }
export function mixing(text: string): Mixing | null {
  // As it comes off a keyboard in a hurry: "what happenes when X is put into... Y (example)".
  const said = tidy(text.replace(/\([^)]*\)/g, ' ').replace(/\u2026|\.{2,}/g, ' ').replace(/\bhapp?en+e([sd])\b|\bhapens\b/gi, (_, end: string | undefined) => `happen${end ?? 's'}`).replace(/\s+/g, ' ').trim());
  if (said.length > 160) return null;
  const plainly = /\bsimulat/i.test(said);
  for (const [i, form] of SIMULATE.entries()) {
    const [, a = '', b = ''] = form.exec(said) ?? [];
    const [put, into] = [a, b].map((one) => one.replace(/^(?:some |an? |the |my |a (?:bit|little|drop|spoon|pinch) of )+/i, '').replace(/,$/, '').trim()) as [string, string];
    if (put === '' || into === '' || [put, into].some((one) => one.split(' ').length > 5 || /^(?:it|this|that|them|me|you|us|here|there|one)$/i.test(one))) continue;
    // "Salt in water" could be about anything, so both have to be known.
    if (i >= 2 && (mended(put) === null || mended(into) === null)) return null;
    return { put, into, plainly };
  }
  return null;
}
/**
 * What to put in the box for something that was typed, and what the rules say of
 * it. Null when it is something else, and when it really reacts, since a
 * reaction has a picture of its own.
 */
export function toSimulate(said: string): (Mixing & { readonly rule: Reaction | null; /** How, where that was said too. */ readonly ways: Ways }) | null {
  const { ways, rest: text } = waysIn(said);
  const plain = asked(text);
  if (plain !== null && 'react' in plain) {
    const [a, b] = plain.left;
    if (plain.right.length > 0 || a === undefined || b === undefined || plain.left.length !== 2) return null;
    const rule = react(plain.react, plain.left, []);
    return rule.verdict === 'none' || rule.verdict === 'unknown' ? { put: a.name, into: b.name, plainly: false, rule, ways } : null;
  }
  const it = mixing(text);
  if (it === null || !(it.plainly || mended(it.put) !== null || mended(it.into) !== null)) return null;
  const [put, into] = [mended(it.put) ?? it.put, mended(it.into) ?? it.into];
  const [left, right] = [readSpecies(put), readSpecies(into)];
  if (left === null || right === null) return { ...it, rule: null, ways };
  const rule = react(`${put} + ${into}`, [left, right], []);
  return rule.verdict === 'none' || rule.verdict === 'unknown' ? { ...it, rule, ways } : null;
}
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

/** Its electrons, as a cloud or as orbitals: "the electrons in water", "homo of ethene". Null name is whatever is open. */
const CLOUD = "(?:electrons?(?: (?:cloud|density|map|orbitals?|clouds))?|(?:molecular |frontier )?orbitals?|charge (?:map|distribution|cloud)|electrostatic (?:map|potential)|(?:the )?homo|(?:the )?lumo|(?:highest|lowest) (?:filled|occupied|empty|unoccupied)(?: molecular)? orbital)";
const ELECTRONS: readonly RegExp[] = [
  new RegExp(`^(?:show|give|draw|display|let me see|bring up|calculate|compute|work out|solve)(?: me)? (?:where )?(?:the |an? )?(${CLOUD}) (?:of|in|for|on|around|round|inside) (?:an? |the )?(.+)$`, 'i'),
  new RegExp(`^(?:what do|what does|what are|where are|where is|how are) (?:the )?(${CLOUD}) (?:of|in|for|on|around|inside) (?:an? |the )?(.+?)(?: look like| arranged| spread(?: out)?| go)?$`, 'i'),
  new RegExp(`^(${CLOUD}) (?:of|in|for|around) (?:an? |the )?(.+)$`, 'i'),
];
const ITS = new RegExp(`^(?:show|draw|display|let me see|work out)(?: me)? (?:its|the|it's|this molecule's)(?: own)? (${CLOUD})$`, 'i');
export function electronsOf(text: string): { readonly name: string | null; readonly which: 'charge' | 'highest' | 'lowest' } | null {
  const said = tidy(text);
  const kind = (words: string) => (/homo|highest/i.test(words) ? 'highest' : /lumo|lowest/i.test(words) ? 'lowest' : /orbital/i.test(words) ? 'highest' : 'charge');
  const its = ITS.exec(said)?.[1];
  if (its !== undefined) return { name: null, which: kind(its) };
  for (const form of ELECTRONS) {
    const [, words = '', name = ''] = form.exec(said) ?? [];
    if (name === '' || name.split(' ').length > 5) continue;
    return { name: /^(?:it|this|that|this molecule|this one)$/i.test(name) ? null : name, which: kind(words) };
  }
  return null;
}
/** What it came to, for when it is over. */
export function saySimulation(run: Simulation, aloud = false): string {
  const { finding, plan } = run;
  if (finding === null) return run.why === null ? 'That simulation was stopped before it could show anything.' : `The simulation broke off: ${run.why}`;
  const [held, , ...more] = finding.reasons;
  const text = [finding.headline, held, ...more].join(' ');
  return aloud ? text.replace(/kJ\/mol/g, 'kilojoules') : `**${plan.guest.name} in ${midway(plan.medium.name)}, simulated.** ${text}\n\n_${Math.round(finding.figures.ps)} trillionths of a second of ${plan.world.topology.symbols.length} atoms moving, by a force field. It shows how they mix and stick. It cannot show bonds breaking._`;
}

/** "Explain caffeine simply", "explain everything about this molecule". Null name is whatever is open. */
const EXPLAIN = /^(?:(?:please )?(?:explain|describe|teach me about|teach me|break down|tell me about|tell me|give me an? (?:\w+ )?(?:explanation|breakdown|overview) of|walk me through)(?: to me)?) (?:(all|everything)(?: there is(?: to know)?)?(?: about)? )?(.+)$/i;
const THIS = /^(?:it|this|that|this one|(?:this|that|the) (?:molecule|compound|chemical|element|reaction|crystal|substance|thing))$/i;
const CALLED = /^(?:the |an? )?(?:(?:molecule|compound|chemical|element|substance|atom) (?:called |named |of )?(.+)|(.+?) (?:molecule|compound|atom|element))$/i;
/** A planet, a verb, and what a dog is on. */
const TWO_MEANINGS = /^(?:mercury|lead|tin|gold|silver|iron|in|as|i|no|he|be|at|am|salt|soap|rubber|copper)$/i;
export interface Explaining { readonly name: string | null; readonly level: Level | null; /** Said in words that leave no doubt it is chemistry. */ readonly plainly: boolean }
export function explaining(text: string): Explaining | null {
  const { level, rest } = levelIn(text.trim().replace(/[?.!]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |can you |could you |will you )+/i, '').replace(/,? please$/i, ''));
  const [, all, words = ''] = EXPLAIN.exec(rest) ?? [];
  if (words === '') return null;
  const deep = level ?? (all === undefined ? null : 'technical');
  const said = words.replace(/^about /i, '').trim();
  if (THIS.test(said)) return { name: null, level: deep, plainly: /molecul|compound|chemical|element|reaction|crystal/i.test(said) };
  const called = CALLED.exec(said);
  const name = (called?.[1] ?? called?.[2] ?? said).replace(/^(?:the|an?) /i, '').trim();
  if (name === '' || name.split(' ').length > 4 || /^(?:why|how|what|when|where|who|if|my|your|our|me)\b/i.test(name)) return null;
  return { name, level: deep, plainly: called !== null };
}
/** "Simpler", "go deeper", about what was only just explained. */
const DOWN = /^(?:(?:can you |could you |please )*(?:make|say|explain|put|do|give me)?(?: (?:it|that|this))? ?(?:again )?(?:even |a bit |much )?(?:simpler|more simply|easier|(?:in )?simpler (?:terms|words)|less technical(?:ly)?)|dumb (?:it|that) down|i don'?t (?:get|understand) (?:it|that)|too (?:complicated|technical|hard))$/i;
const UP = /^(?:(?:can you |could you |please )*(?:go|make it|make that|explain it|explain that|give me|tell me|be)? ?(?:even |a bit |much )?(?:deeper|more technical|more advanced|(?:into |in )?more (?:detail|depth|detailed)|more in[- ]depth)|(?:tell me )?more about (?:it|that|this))$/i;
const AGAIN = /^(?:(?:explain|say|do|give me) )?(?:it|that|this)?(?: again)?$/i;
export function another(text: string, now: Level): Level | null {
  const said = text.trim().replace(/[?.!]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/\u2019/g, "'");
  if (DOWN.test(said)) return deeper(now, -1);
  if (UP.test(said)) return deeper(now, 1);
  const { level, rest } = levelIn(said);
  return level !== null && AGAIN.test(rest) ? level : null;
}
/** "Always explain chemistry simply", "set chemistry to technical". */
export function levelSet(text: string): Level | null {
  const said = text.trim().replace(/[?.!]+$/, '');
  if (!/\b(?:chemistry|chemicals|molecul\w+|explanations?|explanation level)\b/i.test(said) || !/^(?:(?:hey )?victor[, ]+)?(?:please )?(?:always|from now on|set|change|switch|use|make|keep)\b/i.test(said)) return null;
  return levelIn(said).level ?? ((/\b(simple|educational|advanced|technical)\b/i.exec(said)?.[1]?.toLowerCase() as Level | undefined) ?? null);
}
/** Words that make a question one about chemistry, whoever is to answer it. */
const CHEMISTRY = /\b(?:molecul\w*|atoms?|atomic|ions?|ionic|chemical\w*|chemistry|covalent|electrons?|protons?|neutrons?|isotopes?|acids?|polar\w*|periodic table|catalysts?|oxidation|proteins?|enzymes?|polymers?|hydrogen bonds?|boiling point|melting point|dissolv\w+|soluble|reacts?|reaction)\b/i;
/** The substances named in a question that are known here. At most two. */
function named(text: string, lab: Lab): Subject[] {
  const all = text.replace(/[?.!,]/g, ' ').split(/\s+/).filter((one) => one !== '');
  const found: Subject[] = [];
  for (let i = 0; i < all.length && found.length < 2; i += 1) for (const long of [3, 2, 1]) {
    const name = all.slice(i, i + long).join(' ');
    if (i + long > all.length || name.length < 3 || /^(?:molecule|atom|acid|ion|the|and|why|how|what)$/i.test(name)) continue;
    const subject = lab.here(name);
    if (subject === null) continue;
    if (!found.some((one) => one.title === subject.title)) found.push(subject);
    i += long - 1;
    break;
  }
  return found;
}

/** Pause, go on, go back. Null when it is none of them. */
export type Playback = { readonly do: 'pause' | 'resume' | 'replay' | 'start' | 'end' } | { readonly do: 'back' | 'forward'; readonly ps: number | null } | { readonly do: 'to'; readonly ps: number };
export function playbackAsked(text: string): (Playback & { readonly plainly: boolean }) | null {
  const said = text.trim().toLowerCase().replace(/[?.!]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/, '').replace(/^(?:please |can you |could you |now )+/, '').replace(/,? please$/, '');
  const plainly = /\b(?:simulation|reaction|animation|picoseconds?|ps)\b/.test(said);
  const it = ' ?(?:it|this|that|there|(?:the |this |that )?(?:simulation|reaction|animation))?';
  const ps = (words: string | undefined) => (words === undefined ? null : Number(words));
  if (new RegExp(`^(?:pause|freeze|hold)${it}$`).test(said)) return { do: 'pause', plainly };
  if (new RegExp(`^(?:resume|unpause|continue|carry on|keep going|go on)(?: with)?${it}$`).test(said)) return { do: 'resume', plainly };
  if (new RegExp(`^(?:replay|play)${it}(?: again| back| from the (?:start|beginning))?$`).test(said) || /^(?:watch|show me) (?:it|that) again$/.test(said)) return { do: 'replay', plainly };
  if (new RegExp(`^(?:rewind|go back|take me back|back)${it}(?: to)?(?: the)?(?: very)? (?:start|beginning)$`).test(said)) return { do: 'start', plainly };
  if (/^(?:skip|go|jump|fast forward)(?: it)? to the end$/.test(said)) return { do: 'end', plainly };
  const to = /^(?:go|rewind|jump|skip|take me)(?: it)?(?: back)? to (\d+(?:\.\d+)?) ?(?:picoseconds?|ps)$/.exec(said);
  if (to !== null) return { do: 'to', ps: Number(to[1]), plainly };
  const back = new RegExp(`^(?:rewind|go back|back up)${it}(?: a (?:bit|little|moment))?(?: (?:by )?(\\d+(?:\\.\\d+)?) ?(?:picoseconds?|ps))?$`).exec(said);
  if (back !== null) return { do: 'back', ps: ps(back[1]), plainly };
  const on = /^(?:fast forward|go forward|skip (?:ahead|forward))(?: a (?:bit|little))?(?: (?:by )?(\d+(?:\.\d+)?) ?(?:picoseconds?|ps))?$/.exec(said);
  return on === null ? null : { do: 'forward', ps: ps(on[1]), plainly };
}

export function sayCloud(title: string, run: Electrons, aloud = false): string {
  if (run.answer === null) return `I could not work out its electrons. ${run.why ?? 'It was stopped.'}`;
  const said = sayElectrons(run.molecule, run.answer).join(' ');
  return aloud ? said.replace(/ \([^)]*\)/g, '') : `**${title}\u2019s electrons.** ${said}\n\n_A real quantum calculation, of the simplest kind (Hartree\u2013Fock, STO-3G). Shapes can be trusted, and energies are rough._`;
}

/** As much as somebody will wait for before he says that it is on its way. */
const PATIENCE_MS = 2_000;
const LINGERS_MS = 3 * 60_000;
const WRITES_MS = 15_000;
const JUDGES_MS = 8_000;
const soonOr = async (it: Promise<string>, most: number): Promise<string> => { let timer: ReturnType<typeof setTimeout> | undefined; return Promise.race([it, new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new Error('too slow')), most); })]).finally(() => clearTimeout(timer)); };
export class ChemistryDesk {
  readonly #lab: Lab;
  readonly #bus: EventBus;
  /** Whether it is what is being looked at. "What's happening?" is about the screen, whichever that is. */
  #open = false;
  /** Gone from it to the chat, which is where most people go to ask about what they were just looking at. */
  #leftAt = -Infinity;
  /** A model to put an answer better, held to what was found. Without one, what was found is said as it is. */
  readonly #think: ((system: string, words: string) => Promise<string>) | undefined;
  readonly #saved: Experiments | undefined;
  readonly #filing: Filing | undefined;
  readonly #formFirst: () => boolean;
  constructor(lab: Lab, bus: EventBus, options: { think?: (system: string, words: string) => Promise<string>; experiments?: Experiments; filing?: Filing; /** Whether they want the form before a simulation. */ formFirst?: () => boolean } = {}) {
    this.#formFirst = options.formFirst ?? (() => false);
    this.#saved = options.experiments;
    this.#filing = options.filing;
    this.#think = options.think;
    this.#lab = lab;
    this.#bus = bus;
    bus.on('WORKSPACE_CHANGED', ({ workspace, previous }) => { this.#open = workspace === 'molecular'; this.#leftAt = workspace === 'home' && previous === 'molecular' ? Date.now() : -Infinity; });
    bus.on('WORKSPACE_REQUESTED', ({ workspace }) => { this.#open = workspace === 'molecular'; });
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
  /**
   * What is left when nothing reacts, or nobody can say: put it in a box and
   * watch. A real reaction has gone to its own picture before it gets here.
   */
  async #simulated({ put, into, plainly, rule, ways }: NonNullable<ReturnType<typeof toSimulate>>, aloud: boolean, later?: (text: string) => void): Promise<string | null> {
    if (!aloud && this.#formFirst() && (partsKept(put) !== null || plainly)) { this.#form(askedFor([put, into], {}, ways)); return `Fill in the short form on the Molecular screen and press Start: how much of each, what it should be, and whether something should change it. I have put ${midway(put)} and ${midway(into)} in already, and you can add more.`; }
    let started: Awaited<ReturnType<Lab['simulate']>>;
    try {
      started = await this.#lab.simulate(put, into, rule === null ? null : rule.why, null, ways);
    } catch (error) {
      // "What happens if I drop my phone in water" is a question, and not one for this.
      if (!plainly && (mended(put) === null || mended(into) === null) && !(error instanceof Error && /too large|simulate mixing|gives? its hydrogen/.test(error.message))) return null;
      const why = error instanceof Error ? error.message : 'I could not simulate that.';
      if (rule === null) return why;
      // The rules still have something to say, and it goes on the screen instead.
      this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
      return `${sayReaction(await this.#lab.react(`${put} + ${into}`), aloud)}${aloud ? '' : `\n\nI can\u2019t simulate it: ${why}`}`;
    }
    this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
    const { run, spelt } = started;
    void run.finished().then((finding) => { if (finding !== null || run.why !== null) later?.(`${saySimulation(run)}${this.#lab.state.simulation?.run === run ? this.#life(false) : ''}`); });
    const { guest, medium, copies } = run.plan;
    const how = sayHow(run.plan.how);
    const what = `I\u2019m simulating ${midway(guest.name)} in ${midway(medium.name)} now, atom by atom${how === '' ? '' : `, at ${how}`}.`;
    return [spelt.length === 0 ? '' : `I took that as ${list(spelt)}.`, rule === null ? '' : `${rule.kind === 'dissolving' || rule.verdict === 'none' ? 'No reaction by the usual rules.' : 'The usual rules do not say what these do.'} ${rule.verdict === 'none' ? rule.why : ''}`.trim(), what, aloud ? `Watch the screen. It takes ${run.plan.how.seconds > 100 ? 'about three minutes' : run.plan.how.seconds < 40 ? 'under a minute' : 'about a minute'}.` : `It is moving on the Molecular screen, ${copies.medium} of the one round ${copies.guest === 1 ? 'a piece' : copies.guest} of the other, and I\u2019ll write what it came to here in about a minute.`].filter((one) => one !== '').join(' ');
  }
  /** Meant as chemistry: what is open, or a name that is known. "Electrons in a wire" is for the model. */
  #cloud(text: string): ReturnType<typeof electronsOf> {
    const it = electronsOf(text);
    if (it === null || WHY.test(text)) return null;
    if (it.name === null) return this.#lab.state.subject?.molecule == null ? null : it;
    const here = this.#lab.here(mended(it.name) ?? it.name);
    // Asked of a lump of iron, it is about iron's shells, which are not this.
    if (here?.element != null && (here.molecule === null || cannotSolve(here.molecule) !== null)) return null;
    return here !== null || /^(?:show|draw|display|calculate|compute|solve)/i.test(tidy(text)) ? it : null;
  }
  async #electrons({ name, which }: NonNullable<ReturnType<typeof electronsOf>>, aloud: boolean, later?: (text: string) => void): Promise<string> {
    this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
    let made: Awaited<ReturnType<Lab['electrons']>>;
    try { made = await this.#lab.electrons(name, which); } catch (error) { return error instanceof Error ? error.message : 'I could not work that out.'; }
    const { run, title } = made;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = await Promise.race([run.settled().then(() => true), new Promise<false>((late) => { timer = setTimeout(() => late(false), PATIENCE_MS); })]).finally(() => clearTimeout(timer));
    if (done) return sayCloud(title, run, aloud);
    // Put away before it was finished is not something to report.
    void run.settled().then((answer) => { if (answer !== null || run.why !== null) later?.(sayCloud(title, run)); });
    return `I\u2019m solving for ${title.toLowerCase()}\u2019s electrons now. ${aloud ? 'Watch the screen.' : 'They will be on the Molecular screen in a moment, and I\u2019ll write what they show here.'}`;
  }
  /** What was explained last, as it was said, to know whether "simpler" is about that. */
  #last: string | null = null;
  #explains(text: string): Explaining | null {
    const it = explaining(text);
    if (it === null) return null;
    if (it.name === null) { const { subject, reaction } = this.#lab.state; return subject === null && reaction === null || !it.plainly && it.level === null ? null : it; }
    if (it.plainly) return this.#knows(it.name) || !/ /.test(it.name) ? it : null;
    return TWO_MEANINGS.test(it.name) && it.level !== 'technical' && it.level !== 'advanced' ? null : this.#knows(it.name) ? it : null;
  }
  #knows(name: string): boolean {
    return this.#lab.here(name) !== null || chainNamed(name) !== null || this.#lab.here(mended(name) ?? name) !== null;
  }
  async #explained({ name, level, plainly }: Explaining, aloud: boolean): Promise<string | null> {
    const right = name === null ? null : this.#lab.here(name) === null ? mended(name) ?? name : name;
    let made: Awaited<ReturnType<Lab['explain']>>;
    try { made = await this.#lab.explain(right, level, level === 'technical'); } catch (error) { return plainly && error instanceof Error ? error.message : null; }
    if (made === null || made.sections.length === 0) return null;
    this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
    this.#last = sayExplained(made.title, made.sections, aloud);
    this.#told = null;
    if (this.#lab.state.subject !== null) this.#topic = { subject: this.#lab.state.subject, screen: this.#screen };
    return this.#last;
  }
  /** Whether what he said last was the explanation, and not something about the weather since. */
  async #still(said?: () => Promise<string | null>): Promise<boolean> {
    return this.#follows(this.#last, said);
  }
  /** Something with a course to it: a simulation, or the picture of a reaction. */
  get #course(): boolean {
    const { simulation, reaction, real, pair, trial, yard, scale, mix } = this.#lab.state;
    return mix !== null || simulation !== null || reaction !== null || real !== null || pair !== null || ((trial !== null || yard !== null) && scale === 'world');
  }
  get #looking(): boolean {
    return this.#open || Date.now() - this.#leftAt < LINGERS_MS;
  }
  #ofMoment(text: string): NonNullable<ReturnType<typeof askedOfMoment>>['what'] | null {
    const it = askedOfMoment(text);
    if (it === null) return null;
    if (this.#course) return this.#looking || it.plainly ? it.what : null;
    // Of one that is only being looked at, no more than whether it is doing anything.
    return this.#open && this.#lab.moment() !== null && (it.what === 'now' && /happening|going on|doing/i.test(text) || it.what === 'reaction' || it.what === 'real') ? it.what : null;
  }
  #playback(text: string): Playback | null {
    const it = playbackAsked(text);
    return it !== null && this.#course && (this.#looking || it.plainly) ? it : null;
  }
  /** Does it, and says where that has got to, from where it really is. */
  #played(it: Playback, aloud: boolean): string {
    const { simulation, reaction, real, scale, pair, trial, yard, mix } = this.#lab.state;
    if (pair !== null) {
      if (pair.ends === 0) return 'There is nothing to play in these two.';
      if (it.do === 'resume' || it.do === 'replay') { if (it.do === 'replay') pair.seek(0); pair.play(); return 'Playing both.'; }
      if (it.do === 'pause') pair.pause(); else if (it.do === 'start') pair.seek(0); else if (it.do === 'end') pair.seek(pair.ends); else pair.seekPlace(pair.place + (it.do === 'back' ? -0.2 : 0.2));
    } else if (mix !== null && scale === 'mix') {
      if (it.do === 'pause') mix.pause();
      else if (it.do === 'resume' || it.do === 'replay') { if (it.do === 'replay') mix.seek(0); mix.play(); return mix.playing ? 'Playing it.' : madeOf(mix); }
      else mix.seek(it.do === 'start' ? 0 : it.do === 'end' ? 1 : mix.part + (it.do === 'back' ? -0.2 : 0.2));
    } else if (yard !== null && scale === 'world') {
      if (it.do === 'pause') yard.pause();
      else if (it.do === 'resume' || it.do === 'replay') { if (it.do === 'replay') yard.seek(0); yard.play(); return yard.playing ? 'Playing it.' : yard.report.verdict; }
      else yard.seek(it.do === 'start' ? 0 : it.do === 'end' ? 1 : yard.part + (it.do === 'back' ? -0.2 : 0.2));
    } else if (trial !== null && scale === 'world') {
      if (it.do === 'pause') trial.pause();
      else if (it.do === 'resume' || it.do === 'replay') { if (it.do === 'replay') trial.change({ months: 0 }); trial.play(); return trial.playing ? 'Letting the months go by.' : standsUp(trial.material, trial.how, trial.out); }
      else trial.change({ months: it.do === 'start' ? 0 : it.do === 'end' ? 120 : Math.max(0, trial.how.months + (it.do === 'back' ? -6 : 6)) });
    } else if (real !== null && scale === 'life') {
      if (it.do === 'pause') real.pause();
      else if (it.do === 'resume' || it.do === 'replay') { if (it.do === 'replay') real.seek(0); real.play(); return 'Playing it.'; }
      else if (it.do === 'start') real.seek(0);
      else if (it.do === 'end') real.seek(real.it.ends);
      else real.seekPlace(real.place + (it.do === 'back' ? -0.2 : 0.2));
    } else if (simulation !== null) {
      const { run } = simulation;
      if (run.shown === null) return run.why ?? 'It has not started yet. I am still letting them settle.';
      const now = run.shown.seen.ps;
      if (it.do === 'pause') run.pause();
      else if (it.do === 'resume') { if (run.phase === 'done') { run.replay(); return 'It has finished, so I am playing it again from here.'; } run.resume(); return 'Going on.'; }
      else if (it.do === 'replay') { run.replay(); return 'Playing it back.'; }
      else if (it.do === 'start') run.seek(0);
      else if (it.do === 'end') run.seek(run.frames.length - 1);
      else if (it.do === 'back' || it.do === 'forward') run.seekTime(now + (it.do === 'back' ? -1 : 1) * (it.ps ?? Math.max(2, (run.last?.seen.ps ?? 0) * 0.15)));
      else if (it.do === 'to') run.seekTime(it.ps);
    } else if (reaction !== null) {
      const { play } = reaction;
      if (play.scene === null) return 'There is no picture of this one to move through.';
      if (it.do === 'pause') play.pause();
      else if (it.do === 'resume' || it.do === 'replay') { if (it.do === 'replay') play.seek(0); play.play(); return 'Playing it.'; }
      else if (it.do === 'start') play.seek(0);
      else if (it.do === 'end') play.seek(1);
      else play.seek(play.at + (it.do === 'back' ? -0.3 : 0.3));
    }
    const moment = this.#lab.moment();
    return moment === null ? '' : `${it.do === 'pause' ? 'Paused. ' : ''}${answerMoment('now', moment, this.#lab.level, aloud)}`;
  }
  /** What is being talked about: the last thing asked about or opened, whichever came later. */
  #topic: { readonly subject: Subject; readonly screen: string | null } | null = null;
  /** The last use that was looked into, for "why?". */
  #use: Assessment | null = null;
  /** What he said last about uses, to know whether "what about in medicine?" follows from it. */
  #told: string | null = null;
  /** By name and not by the object, which is made anew when its facts come in. */
  get #screen(): string | null {
    const { subject, reaction, simulation, change } = this.#lab.state;
    return simulation !== null ? `simulation ${simulation.run.plan.guest.name} ${simulation.run.plan.medium.name}` : reaction !== null ? `reaction ${reaction.of.asked}` : change?.to != null ? `change ${change.to.name}` : subject?.title ?? null;
  }
  #products(): string[] {
    return this.#lab.state.reaction?.of.products.map(({ of }) => of.name) ?? [];
  }
  /** The use that is asked about, when it is of something that is or could be a substance. */
  #asksUse(text: string): (UseAsked & { readonly follows?: true }) | null {
    const it = askedUse(text);
    if (it !== null) {
      if (it.name === 'result') return this.#products().length > 0 ? it : null;
      if (it.name === null) return this.#topic !== null && (this.#told !== null || this.#looking) || this.#looking && (this.#screen !== null || this.#lab.state.looking !== null) ? it : null;
      if (this.#knows(it.name)) return TWO_MEANINGS.test(it.name) && it.field !== null && !/^(?:salt|soap|rubber|gold|silver|iron|copper|tin|mercury|lead)$/i.test(it.name) ? null : it;
      // Not known here. Its name is only sent out to be looked up when this is plainly about chemistry.
      return (CHEMISTRY.test(text) || this.#looking) && it.name.split(' ').length <= 3 ? it : null;
    }
    if (this.#told === null || this.#topic === null) return null;
    const next = followsUse(text);
    return next === null ? null : next === 'why' ? { name: null, field: 'why', follows: true } : { name: null, field: next.field, follows: true };
  }
  async #subjects(name: UseAsked['name']): Promise<Subject[]> {
    if (name === 'result') return Promise.all(this.#products().slice(0, 2).map((one) => this.#lab.look(one)));
    if (name !== null) return [await this.#lab.look(this.#lab.here(name) === null ? mended(name) ?? name : name)];
    // Asked while it was still being found: it is that which is meant, so it is waited for.
    if (this.#lab.state.looking !== null) await this.#lab.found(12_000);
    // Something else has been put on the screen since, and it is that which is "this".
    if (this.#topic !== null && (this.#screen === this.#topic.screen || !this.#looking)) return [this.#topic.subject];
    const { subject, simulation, reaction } = this.#lab.state;
    if (simulation !== null) return [await this.#lab.look(simulation.run.plan.guest.name)];
    if (reaction !== null) return this.#subjects('result');
    return subject === null ? [] : [subject];
  }
  async #applied(it: UseAsked & { readonly follows?: true }, text: string, aloud: boolean, said?: () => Promise<string | null>): Promise<string | null> {
    if (it.follows === true && !(await this.#follows(this.#told, said))) return null;
    const { level } = this.#lab;
    if (it.field === 'why') {
      if (this.#use === null) return null;
      return this.#tell(sayWhy(this.#use, level, aloud));
    }
    let subjects: Subject[];
    try { subjects = await this.#subjects(it.name); } catch { return null; }
    if (subjects.length === 0) return null;
    this.#topic = { subject: subjects[0] as Subject, screen: this.#screen };
    if (it.field === null) {
      this.#use = null;
      return this.#tell((await Promise.all(subjects.map((one) => this.#lab.uses(one)))).map((one) => sayOverview(one, level, aloud)).join('\n\n'));
    }
    const found = await Promise.all(subjects.map((one) => this.#lab.assess(one, it.field as string, this.#think === undefined ? undefined : (words) => soonOr(this.#think!(JUDGE, words), JUDGES_MS))));
    this.#use = found[0] as Assessment;
    return this.#tell((await Promise.all(found.map((one) => this.#written(one, text, aloud)))).join('\n\n'));
  }
  #tell(text: string): string {
    this.#told = text;
    this.#last = null;
    return text;
  }
  /** Better put by a model, where there is one, and only if it kept to what was found. */
  async #written(it: Assessment, question: string, aloud: boolean): Promise<string> {
    const plain = sayUse(it, this.#lab.level, aloud);
    if (this.#think === undefined) return plain;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((done) => { timer = setTimeout(() => done(null), WRITES_MS); });
    const got = await Promise.race([this.#think(`${WRITER}\n\n${levelRule(this.#lab.level)}\n\n${RULE}`, dossier(it, question)).catch(() => null), late]).finally(() => clearTimeout(timer));
    const better = got === null ? null : kept(got, it);
    if (better === null) return plain;
    // The standing and the references are never left to it.
    if (aloud) return `${verdictOf(it)} ${better.replace(/ ?\[\d+(?:\s*,\s*\d+)*\]/g, '')}`;
    const refs = cited(it);
    return [`**${STANDINGS[it.standing]}.** ${verdictOf(it)}`, better, ...(it.uses.length === 0 ? [] : [`**On record.** ${it.uses.slice(0, 3).map((one) => `${one.text} (${one.source.name})`).join('; ')}.`]), ...(it.field.id === 'medicine' || it.field.id === 'cancer' ? ['_Being studied is not being shown to work, and nothing here is a reason to take it. That is a question for a doctor._'] : []), ...(refs.length === 0 ? [] : [`**References**\n${refs.map((one, i) => reference(one, i + 1)).join('\n')}`])].join('\n\n');
  }
  async #follows(what: string | null, said?: () => Promise<string | null>): Promise<boolean> {
    // He is told to say sir or boss, and it is put in after this has been written.
    const letters = (words: string) => words.toLowerCase().replace(/\b(?:sir|boss)\b/g, '').replace(/[^a-z]/g, '');
    return what !== null && letters((await said?.()) ?? '').includes(letters(what).slice(0, 60));
  }
  /** Of real life, when it is of two things that are known, or of what is on the screen. */
  #asksReal(text: string): RealAsked | null {
    const it = askedReal(text);
    if (it === null) return null;
    if (it.what === 'pair') return it;
    // In the wind and not in a glass, so it is not the glass that is asked about.
    if (this.#lab.state.scale === 'world' && it.does !== 'atoms' && !(it.does === 'life' && this.#lab.state.real !== null)) return null;
    // "How can I improve it?" is about the essay, unless this is what is being looked at.
    return this.#course && (this.#looking || it.plainly) ? it : null;
  }
  async #lived(it: RealAsked, aloud: boolean): Promise<string | null> {
    const show = () => { this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' }); };
    if (it.what === 'pair') {
      const names: [string, string] = [it.put, it.into];
      let read = '';
      for (const i of [0, 1] as const) {
        const spelt = it.spelt?.[i];
        if (spelt === undefined || spelt.toLowerCase() === names[i].toLowerCase()) continue;
        if (await this.#lab.isReal(spelt)) names[i] = spelt; else read += `I took \u201c${spelt}\u201d to be ${names[i]}. `;
      }
      const play = await this.#lab.liveSoon(names[0], names[1], it.given);
      if (play === null) return null;
      show();
      if (it.at !== null) { play.seek(it.at); return this.#atThatTime(aloud); }
      play.play();
      return `${read}${sayReal(play.it, aloud)}`;
    }
    const { real, pair } = this.#lab.state;
    if (pair !== null) return it.does === 'long' || it.does === 'life' || it.does === 'improve' ? sayPair(pair, aloud) : 'There are two beside each other here. Open the one you mean first, and then I can change it.';
    if (it.does === 'atoms' && real !== null && !real.it.atoms && this.#lab.state.simulation === null) return `There is no one set of atoms to show: ${real.it.put} in ${real.it.into} is many substances at once. Name one of them, such as caffeine in water, and I will show you that.`;
    if (it.does === 'atoms') { await this.#lab.lookAt('atoms'); return this.#lab.state.scale === 'atoms' ? 'Here are the atoms.' : this.#lab.state.error ?? 'I can\u2019t show the atoms of this one.'; }
    if (real === null) return 'I have no honest figures for how this one goes in real life. I have solubilities, sinking and usual times for everyday things, and this is not one that they cover.';
    if (it.does === 'timed') {
      const was = real.it.takes?.likely ?? 0;
      const said = real.timed(it.at ?? 0);
      if (said === null) return 'There is no time in this one to set right.';
      if (!said.believable) return `I had about ${lasting(was)}, and ${lasting(it.at ?? 0)} is too far off to be the same thing done the same way. Was it stirred, and how much was there? Tell me and I will work it out for that.`;
      return `Thank you. I had about ${lasting(was)}, so I was ${said.off > 1.25 ? `${said.off.toFixed(1)} times too fast` : said.off < 0.8 ? `${(1 / said.off).toFixed(1)} times too slow` : 'close'}. From now on I\u2019ll go by yours for ${real.it.put} in ${real.it.into} done this way, and what I say of other temperatures and amounts goes by it too.`;
    }
    await this.#lab.lookAt('life');
    show();
    if (it.does === 'at') { real.change(it.given); real.seek(it.at ?? 0); return this.#atThatTime(aloud); }
    if (it.does === 'change') {
      const was = real.it.takes?.likely ?? null;
      real.change(it.given);
      const now = real.it.takes?.likely ?? null;
      real.seek(0);
      real.play();
      if (!real.it.usesConditions) return 'That makes no difference that I can put a figure on for this one.';
      return `${was === null || now === null ? '' : now < was * 0.9 ? `That makes it quicker: from about ${lasting(was)} to about ${lasting(now)}. ` : now > was * 1.1 ? `That makes it slower: from about ${lasting(was)} to about ${lasting(now)}. ` : 'That makes hardly any difference. '}${real.it.headline}`;
    }
    if (it.does === 'improve') {
      const { tips, noTips, takes } = real.it;
      if (tips.length === 0) return [noTips ?? 'There is nothing I know of that would better it.', ...real.it.safety].join(' ');
      if (aloud) return `${tips.slice(0, 2).map((one) => `${one.what}${one.then === null || takes === null ? '' : `, which brings ${lasting(takes.likely)} down to ${lasting(one.then)}`}`).join('. ')}.`.replace(/\u00b0C/g, 'degrees');
      return `**What you could do to improve it**\n${tips.slice(0, 7).map((one) => `- **${one.what}${one.then === null || takes === null ? '' : `: ${lasting(takes.likely)} becomes ${lasting(one.then)}`}.** ${one.why}`).join('\n')}\n\n${real.it.usesConditions ? 'Say one, such as \u201cwhat if I use hot water\u201d, and I will run it that way. To make my figures better, tell me how much you use, or time it and tell me.' : ''}`.trim();
    }
    real.seek(0);
    real.play();
    return sayReal(real.it, aloud, it.does !== 'long');
  }
  /** Of how strong it is, or the weather. */
  #form(asked: MixAsked): void { this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' }); this.#lab.ask(asked); }
  #asksOutside(text: string): OutsideAsked | null {
    const { trial, yard, scale } = this.#lab.state;
    const here = (trial !== null || yard !== null) && this.#looking;
    const it = askedOutside(text, here, here && scale === 'world');
    if (it !== null || !here || scale !== 'world') return it;
    const real = askedReal(text);
    return real?.what === 'this' && real.does === 'improve' ? { do: 'improve', name: null } : null;
  }
  async #stood(it: OutsideAsked, aloud: boolean, later?: (text: string) => void): Promise<string | null> {
    const show = () => { this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' }); };
    if (it.do === 'versus') { const [a, b] = [materialNamed(it.one), materialNamed(it.two)]; return a === null || b === null ? null : a === b ? `Those are the same thing: ${a.name.toLowerCase()}.` : sayVersus(a, b, aloud); }
    if (it.do === 'open') { show(); return 'It is on the Molecular screen: press **Real world test** at the left, and type a material. Or just say it here, such as \u201ctest nylon in a storm\u201d.'; }
    if (it.do === 'like') { const to = materialNamed(it.name); return to === null ? null : sayLike(to, aloud); }
    if (it.do === 'saved') {
      const saved = this.#saved;
      if (saved === undefined) return null;
      await saved.ready;
      const one = it.name === '' ? saved.state.list[0] : saved.find(it.name)[0];
      if (one === undefined) return `I did not find a saved experiment called \u201c${it.name}\u201d. Press Saved on the Molecular screen, and Test beside the one you mean.`;
      const done = await saved.test(one.id);
      show();
      const { trial, yard } = this.#lab.state;
      const more = this.#lab.testables.length > 1 && !aloud ? `\n\nIt can be tested as: ${this.#lab.testables.join(', ')}.` : '';
      return trial !== null ? `${sayTrial(trial, aloud)}${more}` : yard !== null ? `${sayYard(yard, aloud)}${more}` : done ? 'Nothing in that one can be put outside.' : saved.state.trouble ?? 'I could not open it.';
    }
    if (it.do === 'test') {
      const why = await this.#lab.test(it.words);
      if (why !== null) return why;
      show();
      const { trial, yard } = this.#lab.state;
      if (trial !== null && it.place !== undefined) trial.move(it.place);
      const stays = it.place === undefined || it.place === 'sea' ? '' : `I can take a thread, a line or a weight ${PLACES[it.place].where}, and not this. So here it is on Earth.\n\n`;
      return trial !== null ? sayTrial(trial, aloud) : yard !== null ? `${stays}${sayYard(yard, aloud)}` : null;
    }
    const { yard, mix, trial: before } = this.#lab.state;
    // "What about 200 g?", with weights hanging from it already.
    const weighs = it.do === 'tell' && (it.weighs !== undefined || (it.name === null && before?.view === 'hang' && it.given.load !== undefined && it.given.wind === undefined));
    if (weighs && yard !== null && it.name === null) {
      if (mix?.blend.dry == null || yard.profile.name !== mix.blend.spill?.name) return yard.profile.kind === 'thing' ? `I have no figures for how much ${yard.profile.name.toLowerCase()} would carry. I can hang weights from a material, such as nylon or rubber.` : `${yard.profile.name} is not solid, so nothing can be hung from it. Test something that is, such as nylon.`;
      await this.#lab.testMix('hang');
    }
    if (yard !== null && !weighs && 'name' in it && it.name === null) {
      if (it.do === 'pull') return `${yard.profile.name} is not something that can be pulled on.`;
      if (it.do === 'tell') {
        const { wind, celsius, wet, load, place } = it.given;
        if (place !== undefined && place !== 'sea' && place !== 'earth') return `I can take a thread, a line or a weight ${PLACES[place].where}, and not ${yard.profile.name.toLowerCase()}.`;
        const how = { ...(wind === undefined ? {} : { wind }), ...(celsius === undefined ? {} : { celsius }), ...(wet === undefined ? {} : { wet }), ...(load === undefined || yard.profile.kind === 'thing' ? {} : { amount: load * 1_000 }) };
        if (Object.keys(how).length > 0) yard.change(how);
      }
      await this.#lab.lookAt('world');
      show();
      return sayYard(yard, aloud);
    }
    let { name } = it;
    if (it.do === 'find') { const found = await this.#lab.strengthOf(it.name); if (found === null) return null; name = it.name; }
    const { load, ...given } = 'given' in it ? it.given : {};
    const trial = this.#lab.outside(name, weighs || load === undefined ? given : { ...given, load });
    if (trial === null) return null;
    show();
    if (!weighs && trial.view === 'hang' && it.do === 'tell' && given.place !== undefined) return sayHang(trial, aloud);
    if (weighs) { trial.pause(); trial.look('hang'); if (load !== undefined) { if (it.do === 'tell' && it.weighs === 'add') trial.add(load); else trial.hang(load); } return sayHang(trial, aloud); }
    if (it.do === 'improve') return sayTips(trial, aloud);
    if (it.do !== 'pull') { trial.look('outside'); return sayTrial(trial, aloud); }
    if (trial.chain === null) return `${trial.material.name} is not made of chains, so there is no one chain to pull apart. ${sayTrial(trial, aloud)}`;
    trial.look('pull');
    const pull = trial.pull?.phase === 'done' ? this.#lab.pull(true) : trial.pull;
    if (pull === null) return pulledOf(trial);
    void pull.finished().then(() => { const said = pulledOf(trial); if (said !== null) later?.(said); });
    return `I\u2019m pulling a piece of ${midway(trial.chain.name)}\u2019s chain by its two ends until it snaps, atom by atom. ${aloud ? 'Watch the screen.' : 'It takes under a minute, and I\u2019ll write what it came to here.'}`;
  }
  #atThatTime(aloud: boolean): string {
    const moment = this.#lab.moment();
    return moment === null ? '' : answerMoment('now', moment, this.#lab.level, aloud);
  }
  /** The same in ordinary time, to go with what the atoms did. */
  #life(aloud: boolean): string {
    const { real, trial, yard } = this.#lab.state;
    const outside = aloud || (trial === null && yard === null) ? '' : trial === null ? `\n\n**Outside:** ${yard!.report.verdict} That is ${inAir(yard!.profile, yard!.how)}. Press **Real world test** to watch it, or say another wind, warmth or rain.` : `\n\n**Outside:** ${standsUp(trial.material, trial.how, trial.out)} That is ${inWeather(trial.material, trial.how)}. ${sunOf(trial.material, trial.how, trial.out)}${pulledOf(trial) === null ? '' : `\n\n**Its strength:** ${pulledOf(trial)}`} Ask \u201chow strong is it\u201d for all of it, or say a wind, a weight or a time.`;
    return `${this.#glassy(real, aloud)}${outside}`;
  }
  #glassy(real: RealPlay | null, aloud: boolean): string {
    return real === null || real.it.kind === 'nothing' && aloud ? '' : aloud ? ` In real life: ${sayReal(real.it, true, false)}` : `\n\n**In real life:** ${real.it.headline}${real.it.safety[0] === undefined ? '' : ` ${real.it.safety[0]}`} Ask \u201cshow it in real life\u201d to watch it${real.it.tips.length > 0 ? ', or \u201chow can I improve it\u201d' : ''}.`;
  }
  #asksSaved(text: string): SavedAsked | { readonly do: 'which' } | null { return this.#saved === undefined ? null : this.#lab.state.pair !== null && this.#looking && asksWhich(text) ? { do: 'which' } : askedNote(text, this.#open && this.#saved.state.current !== null) ?? askedSaved(text, this.#looking); }
  async #kept(it: SavedAsked | { readonly do: 'which' }, aloud: boolean): Promise<string | null> {
    const saved = this.#saved;
    if (saved === undefined) return null;
    await saved.ready;
    const { list, current } = saved.state;
    const show = () => { this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' }); };
    if (it.do === 'new') { await saved.startNew(); show(); return `The bench is clear.${current === null ? '' : ' What you had is saved.'} What shall we try?`; }
    // There is a tool for it, which asks first.
    if (it.do === 'delete') return list.length === 0 ? 'There are no saved experiments to delete.' : null;
    if (list.length === 0) return 'There are no saved experiments yet. Every one you do from here on is saved by itself.';
    if (it.do === 'which') return this.#lab.state.pair === null ? null : sayPair(this.#lab.state.pair, aloud);
    if (it.do === 'compare') {
      const open = list.find(({ id }) => id === current);
      let [one, two] = [open, undefined as (typeof list)[number] | undefined];
      if (it.both !== undefined) {
        const those = it.both === '' ? list : saved.find(it.both);
        // The latest, and the latest before it that there is anything to compare with. The older is put first.
        two = those.find((each) => those.some((other) => comparable(each, other)));
        one = those.find((each) => two !== undefined && comparable(each, two));
      } else {
        if (it.one !== null) one = saved.find(it.one).find(canBeCompared);
        const from = it.two === null ? list : saved.find(it.two);
        two = one === undefined ? undefined : from.find((each) => comparable(one!, each)) ?? from.find(({ id }) => id !== one!.id);
      }
      if (one === undefined || two === undefined) return it.one === null && it.both === undefined && open === undefined ? 'There is no experiment open to compare. Say both, such as \u201ccompare the salt experiment with the sugar experiment\u201d.' : 'I did not find two saved experiments for that. Press Saved and then Compare two on the Molecular screen, and pick them there.';
      const done = await saved.compare(one.id, two.id);
      show();
      if (!done) return saved.state.trouble ?? 'I could not compare those two.';
      const { pair, comparison } = this.#lab.state;
      if (pair !== null) { pair.play(); return sayPair(pair, aloud); }
      return comparison === null ? 'They are side by side.' : sayComparison(comparison, aloud, this.#lab.level);
    }
    if (it.do === 'jot' || it.do === 'notes') {
      const one = it.which === null ? list.find(({ id }) => id === current) : saved.find(it.which)[0];
      if (one === undefined) return it.which === null ? 'There is no experiment open. Open one first, or say which: \u201cadd a note to the salt experiment: \u2026\u201d.' : null;
      if (it.do === 'notes') return one.notes === undefined || one.notes.trim() === '' ? `You have written nothing about ${calledOf(one)} yet.` : aloud ? `On ${calledOf(one)}, you wrote: ${one.notes}` : `**Your notes on ${calledOf(one)}**\n\n${one.notes}`;
      if (it.line === '') return `What should I write about ${calledOf(one)}? Say \u201cnote that \u2026\u201d, or press Add notes at the top left.`;
      return (await saved.jot(one.id, it.line)) ? `Written in your notes on ${calledOf(one)}: \u201c${it.line}\u201d` : saved.state.trouble ?? `There is no more room in the notes on ${calledOf(one)}.`;
    }
    if (it.do === 'rename') {
      const one = it.which === null ? list.find(({ id }) => id === current) : saved.find(it.which)[0];
      if (one === undefined) return it.which === null ? 'There is no experiment open to rename. Open it first, or say which: \u201crename the salt experiment to \u2026\u201d.' : null;
      const was = calledOf(one);
      const done = await saved.rename(one.id, it.to);
      const now = saved.state.list.find(({ id }) => id === one.id);
      return done && now !== undefined ? `${was} is now called ${calledOf(now)}.` : saved.state.trouble ?? 'I could not save that name.';
    }
    if (it.do === 'list') return `You have ${list.length} saved experiment${list.length === 1 ? '' : 's'}. ${aloud ? `The latest ${list.length === 1 ? 'is' : 'are'} ${list.slice(0, 3).map(calledOf).join(', ')}.` : `${list.length > 10 ? 'The latest ten:' : ''}\n${list.slice(0, 10).map((one) => `- **${calledOf(one)}**, ${one.name === undefined ? '' : `${one.title}, `}${KINDS[one.recipe.kind].toLowerCase()}, ${new Date(one.seen).toLocaleDateString('en', { day: 'numeric', month: 'long' })}`).join('\n')}\n\nSay \u201copen the ${calledOf(list[0]!)} experiment\u201d, or press Saved on the Molecular screen.`}`;
    const wanted = it.do === 'open' ? saved.find(it.name)[0] : list.find((one) => one.id !== current) ?? list[0];
    // It may be a file or a project of another kind that they mean.
    if (wanted === undefined) return null;
    // Before the screen is shown, or it would bring back the last one by itself.
    const opened = await saved.open(wanted.id);
    show();
    return opened ? `Here is ${calledOf(wanted)} again, as you left it.${wanted.result === null || aloud ? '' : ` ${wanted.result}`}` : saved.state.trouble ?? `I could not open ${calledOf(wanted)}.`;
  }
  #asksFiling(text: string) { return this.#filing === undefined || this.#saved === undefined ? null : (this.#filing.state.rows !== null && this.#looking ? askedNaming(text) : null) ?? askedFiling(text, this.#looking); }
  /** The names are theirs to give, so what this does is ask for them. */
  async #filed(it: NonNullable<ReturnType<typeof askedFiling> | ReturnType<typeof askedNaming>>, aloud: boolean): Promise<string | null> {
    const [filing, saved] = [this.#filing, this.#saved];
    if (filing === undefined || saved === undefined) return null;
    const show = () => { this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' }); };
    if (!('do' in it)) {
      await saved.ready;
      const { list, current } = saved.state;
      if (list.length === 0) return 'There are no saved experiments to add yet. Every one you do is saved by itself, and then I can put it into Files.';
      const which = it.which !== null ? saved.find(it.which) : it.here ? list.filter(({ id }, i) => (current === null ? i === 0 : id === current)) : undefined;
      if (which !== undefined && which.length === 0) return `No saved experiment goes by \u201c${it.which ?? 'that'}\u201d.`;
      const many = await filing.open(which);
      show();
      const first = filing.state.rows?.[0]?.name ?? '';
      return aloud ? `I have ${many === 1 ? 'it' : `all ${many}`} ready on the Molecular screen, each with a name. Say save them to keep those names, or call the first one something else.` : `${many === 1 ? `\u201c${first}\u201d is` : `All ${many} are`} listed on the Molecular screen, each with a box for its name. Type the names you want and press **Add to Files**. You can do it from here too: \u201ccall the first one \u2026\u201d, and \u201csave them\u201d when they are right.`;
    }
    const { rows } = filing.state;
    if (rows === null) return null;
    if (it.do === 'cancel') { filing.close(); return 'Nothing was added.'; }
    if (it.do === 'into') { filing.into(it.project); return `They will go into the project ${it.project}. Say \u201csave them\u201d when the names are right.`; }
    if (it.do !== 'name') { const done = await filing.save(); const { trouble } = filing.state; return [done, trouble].filter((one) => one !== null).join(' ') || null; }
    const row = it.nth === null ? rows.find((one) => one.name.toLowerCase().includes(it.words.toLowerCase())) : rows.at(it.nth);
    if (row === undefined) return it.nth === null ? `None of them goes by \u201c${it.words}\u201d.` : `There are ${rows.length} of them.`;
    filing.name(row.id, it.to);
    const next = rows[rows.indexOf(row) + 1];
    return `\u201c${row.name}\u201d will be called \u201c${it.to}\u201d.${next === undefined ? ' Say \u201csave them\u201d when they are right.' : ` Next is \u201c${next.name}\u201d.`}`;
  }
  /** "It" is something here already, so nobody has to be asked what it stands for. */
  knowsIt(text: string): boolean {
    return this.#asksFiling(text) !== null || this.#asksSaved(text) !== null || this.#asksOutside(text) !== null || this.#asksReal(text)?.what === 'this' || this.#ofMoment(text) !== null || this.#playback(text) !== null || this.#asksUse(text)?.name === null;
  }
  matches(text: string): boolean {
    if (this.#asksFiling(text) !== null) return true;
    if (this.#asksSaved(text) !== null) return true;
    if (askedMix(text) !== null) return true;
    if (this.#asksOutside(text) !== null) return true;
    if (this.#asksReal(text) !== null) return true;
    if (this.#asksUse(text) !== null) return true;
    if (this.#ofMoment(text) !== null || this.#playback(text) !== null) return true;
    if (levelSet(text) !== null || this.#explains(text) !== null || (this.#last !== null && another(text, this.#lab.level) !== null)) return true;
    if (this.#cloud(text) !== null) return true;
    const mix = toSimulate(text);
    if (combining(text) !== null) return !WHY.test(text);
    if (this.#show(text) !== null) return true;
    if (mix !== null) return mix.plainly || !WHY.test(text);
    const really = mixing(text);
    if (really !== null && readSpecies(mended(really.put) ?? '') !== null && readSpecies(mended(really.into) ?? '') !== null) return !WHY.test(text);
    if (askedToChange(text) !== null) return !WHY.test(text);
    if (this.#side(text) !== null) return !WHY.test(text);
    const it = asked(text);
    return it !== null && !('deep' in it && it.deep);
  }
  async answer(text: string, aloud: boolean, later?: (text: string) => void, said?: () => Promise<string | null>): Promise<string | null> {
    const set = levelSet(text);
    if (set !== null) {
      this.#lab.setLevel(set);
      return `From now on I\u2019ll explain chemistry at the ${LEVEL_NAMES[set].toLowerCase()} level.`;
    }
    const filed = this.#asksFiling(text);
    if (filed !== null) return this.#filed(filed, aloud);
    const keep = this.#asksSaved(text);
    if (keep !== null) return this.#kept(keep, aloud);
    const wanted = askedMix(text);
    if (wanted !== null) {
      // On a call there is nobody to fill a form in.
      if (aloud && wanted.ingredients.length > 1) { const why = await this.#lab.start(wanted); this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' }); const { mix } = this.#lab.state; return why ?? (mix === null ? null : sayMix(mix, true)); }
      this.#form(wanted);
      const names = wanted.ingredients.map((one) => one.name);
      return `The form is open on the Molecular screen${names.length === 0 ? '. Put in what you want to mix, or press Start from one of these and change it' : ` with ${list(names)} in it`}. Check what it should be and what should change it, and press Start.`;
    }
    const outside = this.#asksOutside(text);
    if (outside !== null) { const stood = await this.#stood(outside, aloud, later); if (stood !== null) return stood; if (outside.do === 'find') return null; }
    const life = this.#asksReal(text);
    if (life !== null) { const lived = await this.#lived(life, aloud); if (lived !== null) return lived; if (life.what === 'pair') return null; }
    const use = this.#asksUse(text);
    if (use !== null) { const answered = await this.#applied(use, text, aloud, said); if (answered !== null || use.follows !== true) return answered; }
    const playback = this.#playback(text);
    if (playback !== null) return this.#played(playback, aloud);
    const question = this.#ofMoment(text);
    const moment = question === null ? null : this.#lab.moment();
    if (question !== null && moment !== null) return answerMoment(question, moment, levelIn(text).level ?? this.#lab.level, aloud);
    const next = this.#last === null ? null : another(text, this.#lab.level);
    if (next !== null) {
      if (!(await this.#still(said))) return null;
      if (next === this.#lab.level) return next === 'simple' ? 'That is the simplest I have it. Tell me which part is unclear, and I\u2019ll put it another way.' : next === 'technical' ? 'That is everything I have on it.' : this.#explained({ name: null, level: next, plainly: true }, aloud);
      return this.#explained({ name: null, level: next, plainly: true }, aloud);
    }
    const it2 = this.#explains(text);
    if (it2 !== null) return this.#explained(it2, aloud);
    const cloud = this.#cloud(text);
    if (cloud !== null) return this.#electrons(cloud, aloud, later);
    const mix = combining(text) === null && this.#show(text) === null ? toSimulate(text) : null;
    if (mix !== null && !(WHY.test(text) && !mix.plainly)) return this.#simulated(mix, aloud, later);
    // "Drop sodium into water", which reacts, however it was put.
    const really = asked(text) === null ? mixing(text) : null;
    const names = really === null ? [] : [mended(really.put), mended(really.into)];
    if (names.length === 2 && names.every((one) => one !== null && readSpecies(one) !== null)) {
      this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
      return `${sayReaction(await this.#lab.react(names.join(' + ')), aloud)}${this.#life(aloud)}`;
    }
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
      return sayComparison(await this.#lab.compare(side.names), aloud, this.#lab.level);
    }
    const it = asked(text);
    if (it === null) return null;
    this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'molecular' });
    if ('react' in it) return `${sayReaction(await this.#lab.react(it.react), aloud)}${this.#life(aloud)}`;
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
    const { level } = levelIn(text);
    const given = this.#facts(text);
    const asks = CHEMISTRY.test(text);
    // Anything else that is asked while one is on the screen is asked by somebody looking at it.
    const life = askedReal(text);
    if (life?.what === 'pair') return [given, `THEY ASK ABOUT REAL LIFE\nVictor has no worked figures for this pair. Say what would be seen and roughly how long it takes, in seconds, minutes, hours or years, from general knowledge, and say that it is a rough estimate and what it depends on. If it is dangerous, lead with that, and give no way to make it go faster or further.`, RULE, levelRule(level ?? this.#lab.level, level !== null)].filter((one) => one !== null).join('\n\n');
    const seen = this.#course && (this.#looking && (asks || /\b(?:this|that|these|those|it|they|them|here|now)\b/i.test(text)) || /\bsimulation\b/i.test(text)) ? this.#lab.moment() : null;
    if (seen !== null) return [momentInWords(seen), given, RULE, levelRule(level ?? this.#lab.level, level !== null)].filter((one) => one !== null).join('\n\n');
    if (given === null && !asks) return level !== null && EXPLAIN.test(text.trim()) ? levelRule(level, true) : null;
    // The picture is not opened for these. It was a question, and not a wish to see.
    const names = given !== null ? [] : named(text, this.#lab);
    // "Is it soluble?" is about the one that was being talked about.
    const known = names.length === 0 && given === null && this.#topic !== null && /\b(?:it|its|this|that|they|the (?:compound|molecule|substance|chemical))\b/i.test(text) ? [this.#topic.subject] : names;
    return [given, ...known.map(inWords), known.length === 0 ? null : RULE, levelRule(level ?? this.#lab.level, level !== null)].filter((one) => one !== null).join('\n\n');
  }
  #facts(text: string): string | null {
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
