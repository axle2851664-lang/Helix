import { bySymbol } from '../elements.js';
import { lowered, namesFrom, partsIn } from '../labels.js';
import type { Level } from '../levels.js';
import { depthOf } from '../levels.js';
import type { Simulation } from '../md/Simulation.js';
import { midway } from '../md/plan.js';
import { countAtoms, formulaOf, type Molecule } from '../molecule.js';
import { lasting } from '../real/conditions.js';
import type { ChangeKind, SimEvent } from './events.js';
import { motionOf } from './motion.js';
import type { BondChange, ReactionPlay } from './ReactionPlay.js';

/**
 * What is on the screen at this very moment, as facts and not as a picture.
 *
 * It is taken from the same object that the screen draws from: the frame that is
 * shown, whether that is the newest, one it was paused at, or one gone back to.
 * Everything Victor says of a simulation is said from this. Nothing in it is
 * guessed from how it looks, and nothing that has not happened yet is in it.
 */
export type EvidenceKind = 'computational prediction' | 'known from experience' | 'simplified illustration of established chemistry' | 'simplified illustration' | 'retrieved structure' | 'measured structure';
export interface Moment {
  readonly kind: 'dynamics' | 'reaction' | 'still' | 'glass';
  readonly title: string;
  /** What it is there to show. */
  readonly purpose: string;
  readonly where: { readonly says: string; /** 0 to 1 of what there is so far. */ readonly part: number; readonly state: 'preparing' | 'running' | 'paused' | 'replaying' | 'earlier' | 'finished' | 'still' };
  readonly evidence: { readonly kind: EvidenceKind; readonly says: string };
  readonly molecules: ReadonlyArray<{ readonly name: string; readonly formula: string; readonly count: number; readonly atoms: number }>;
  readonly atoms: { readonly total: number; readonly elements: ReadonlyArray<readonly [string, number]> };
  readonly bonds: { readonly total: number; readonly gone: readonly BondChange[]; readonly made: readonly BondChange[]; /** Still to come, for a picture that has not got there. */ readonly ahead: number };
  /** Each change there is, and of which kind. */
  readonly changes: ReadonlyArray<{ readonly kind: ChangeKind; readonly says: string }>;
  readonly events: readonly SimEvent[];
  /** The numbers at this moment. */
  readonly measures: ReadonlyArray<readonly [string, string]>;
  /** The atoms that have a part in it, in words. */
  readonly involved: string;
  readonly result: { readonly names: readonly string[]; readonly formed: boolean; readonly says: string } | null;
  /** In a sentence or two each, the plainest first. The number is the depth it is for. */
  readonly now: ReadonlyArray<readonly [number, string]>;
  /** Why, where anything is known of why. */
  readonly why: string;
  /** Where it has its own answer to one of the questions. */
  readonly says?: Partial<Record<MomentQuestion, string>>;
}
const list = (all: readonly string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const nameOf = (symbol: string) => bySymbol(symbol)?.name.toLowerCase() ?? symbol;
const plural = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const elementsOf = (symbols: readonly string[]) => [...countAtoms(symbols)].sort((a, b) => b[1] - a[1]);
const LINE = ['', '\u2013', '=', '\u2261'];
export const writtenBond = ({ symbols: [a, b], was, now }: BondChange): string => { const [x, y] = [a, b].sort((p, q) => (p === 'C' ? -1 : q === 'C' ? 1 : p === 'H' ? 1 : q === 'H' ? -1 : p.localeCompare(q))); return `${x}${LINE[Math.max(was, now)] ?? '\u2013'}${y}`; };
/** "4 C–H and 2 O=O". */
export const tally = (all: readonly BondChange[]): string => list([...all.reduce((sum, one) => sum.set(writtenBond(one), (sum.get(writtenBond(one)) ?? 0) + 1), new Map<string, number>())].map(([bond, n]) => `${n} ${bond}`));
const grouped = (parts: ReadonlyArray<{ readonly name: string; readonly formula?: string; readonly atoms: readonly number[] }>) => {
  const all = new Map<string, { name: string; formula: string; count: number; atoms: number }>();
  for (const one of parts) { const had = all.get(one.name); if (had === undefined) all.set(one.name, { name: one.name, formula: one.formula ?? '', count: 1, atoms: one.atoms.length }); else had.count += 1; }
  return [...all.values()];
};

/** Something shown by itself. Turning it about is the only thing that is going on. */
export function momentOfStill(title: string, molecule: Molecule): Moment {
  const elements = elementsOf(molecule.atoms.map((one) => one.symbol));
  const measured = molecule.shape.origin === 'experiment';
  return {
    kind: 'still', title, purpose: `To show the structure of ${title.toLowerCase()}.`,
    where: { says: 'It is a model held still, with no time passing in it.', part: 1, state: 'still' },
    evidence: { kind: measured ? 'measured structure' : 'retrieved structure', says: `${measured ? 'A measured structure' : 'A structure'} from ${molecule.shape.name}.${molecule.shape.note === undefined ? '' : ` ${molecule.shape.note}`}` },
    molecules: [{ name: title, formula: molecule.protein === true ? '' : formulaOf(molecule), count: 1, atoms: molecule.atoms.length }],
    atoms: { total: molecule.atoms.length, elements }, bonds: { total: molecule.bonds.length, gone: [], made: [], ahead: 0 },
    changes: [{ kind: 'visual effect', says: 'If it turns, that is the view turning. The molecule is not doing anything.' }],
    events: [], measures: [], involved: 'No atom is doing anything.', result: null,
    now: [[1, `Nothing is happening to it. This is a model of ${title.toLowerCase()}, held still so that it can be looked at. If it turns, that is only the view.`]],
    why: 'Nothing has changed, so there is nothing to explain. Put it into something, such as "simulate it in water", and there will be.',
  };
}

export function momentOfReaction(play: ReactionPlay): Moment {
  const { reaction, scene, stage, at, changes } = play;
  const [before, after] = [namesFrom(reaction.reactants), namesFrom(reaction.products)];
  const established = reaction.verdict === 'established';
  const products = reaction.products.map(({ of }) => of.name);
  const started = reaction.reactants.map(({ of }) => of.name);
  const evidence: Moment['evidence'] = {
    kind: established ? 'simplified illustration of established chemistry' : 'simplified illustration',
    says: established
      ? 'That these react so is established chemistry, by the usual rules for this kind of reaction. The moving picture is only an illustration: it shows which atoms end up together, and nobody has computed the path they take, how fast it goes, or which atom of several alike goes where.'
      : reaction.verdict === 'given' ? 'The products are the ones that were typed in. The equation balances, which does not show that it happens. The picture only shows which atoms would end up together.' : 'No reaction is shown, because none is known.',
  };
  if (scene === null) return {
    kind: 'reaction', title: started.join(' + '), purpose: 'To say what these do together.', evidence,
    where: { says: 'There is no picture of it, so there is no moment to describe.', part: 0, state: 'still' },
    molecules: [], atoms: { total: 0, elements: [] }, bonds: { total: 0, gone: [], made: [], ahead: 0 }, changes: [], events: [], measures: [], involved: '',
    result: products.length === 0 ? null : { names: products, formed: false, says: `By the rules it makes ${list(products)}.` }, now: [[1, reaction.why]], why: reaction.why,
  };
  const frame = play.frame as Molecule;
  const broken = changes.filter((one) => one.now < one.was);
  const made = changes.filter((one) => one.now > one.was);
  const gone = stage === 'before' ? [] : broken;
  const formed = stage === 'after' ? made : [];
  const parts = stage === 'between' ? [] : partsIn(frame, stage === 'before' ? before : after);
  const symbols = frame.atoms.map((one) => one.symbol);
  const touched = [...new Set(changes.flatMap((one) => [one.a, one.b]))];
  const around = (i: number, molecule: Molecule) => elementsOf(molecule.bonds.filter((bond) => bond.pull !== true && (bond.a === i || bond.b === i)).map((bond) => molecule.atoms[bond.a === i ? bond.b : bond.a]!.symbol)).map(([symbol, n]) => plural(n, nameOf(symbol), nameOf(symbol))).join(' and ') || 'nothing';
  // One of each sort will do: four hydrogens that do the same are one thing to say.
  const sorts = new Map<string, number>();
  for (const i of touched) { const says = `${nameOf(symbols[i]!)}|joined to ${around(i, scene.before)}, and ends joined to ${around(i, scene.after)}`; sorts.set(says, (sorts.get(says) ?? 0) + 1); }
  const says = at <= 0 ? 'At the very start.' : at >= 1 ? 'At the very end.' : `${Math.round(at * 100)}% of the way through the picture.`;
  const state = play.playing ? 'running' : at <= 0 || at >= 1 ? (at >= 1 ? 'finished' : 'paused') : 'paused';
  const now: Array<readonly [number, string]> = stage === 'before'
    ? [[1, `${at <= 0 ? 'Nothing has changed yet' : 'They are drawing together, and nothing has changed yet'}. These are still ${list(grouped(parts).map((one) => `${one.count === 1 ? '' : `${one.count} `}${one.name}`))}, whole.`], [2, `All ${plural(frame.bonds.length, 'bond')} they started with are still there.`]]
    : stage === 'between'
      ? [[1, 'The old partners have let go, and the new ones have not joined yet. That is what is drawn, at least.'], [2, `${broken.length === 0 ? 'No shared pair is broken in this one.' : `The bonds taken away are ${tally(broken)}.`} In truth old bonds go as new ones form, and atoms are not left loose like this between.`]]
      : [[1, `The atoms have changed partners. What was ${list(started)} is now ${list(products)}.`], [2, `${broken.length === 0 ? '' : `Gone: ${tally(broken)}. `}${made.length === 0 ? 'What is new is held by the pull between ions and not by shared pairs.' : `New: ${tally(made)}.`}`]];
  now.push([3, `${reaction.electrons.length === 0 ? (reaction.electronsWhole ? 'No oxidation number changes in this reaction.' : '') : `Over the whole reaction, ${list(reaction.electrons.map(({ symbol, from, to }) => `${nameOf(symbol)} goes from ${from.map((one) => (one > 0 ? `+${one}` : `${one}`.replace('-', '\u2212'))).join(' and ')} to ${to.map((one) => (one > 0 ? `+${one}` : `${one}`.replace('-', '\u2212'))).join(' and ')}`))}.`}`]);
  return {
    kind: 'reaction', title: started.join(' + '), purpose: `To show which atoms change partners when ${list(started)} ${established ? 'react' : 'are written as reacting'}.`, evidence,
    where: { says, part: at, state },
    molecules: grouped(parts),
    atoms: { total: frame.atoms.length, elements: elementsOf(symbols) },
    bonds: { total: frame.bonds.length, gone, made: formed, ahead: stage === 'before' ? changes.length : stage === 'between' ? made.length : 0 },
    changes: [
      ...(stage === 'before' ? [] : [{ kind: 'chemical transformation' as const, says: stage === 'between' ? `The old bonds are gone: ${tally(broken) || 'none that are shared pairs'}. The new ones are not drawn yet.` : `Bonds have changed, so these are different substances: ${list(products)}.` }]),
      { kind: 'visual effect', says: 'The way the atoms glide is drawn in, and is not their real path.' },
    ],
    events: play.events.filter((one) => one.at <= at + 1e-9),
    measures: [['Bonds now', String(frame.bonds.length)], ['Bonds gone', String(gone.length)], ['Bonds made', String(formed.length)]],
    involved: `${plural(touched.length, 'atom')} of ${frame.atoms.length} change partners. ${[...sorts].map(([text, n]) => { const [name = '', rest = ''] = text.split('|'); return n > 1 ? `Each of ${n} ${name} atoms was ${rest}` : `The ${name} was ${rest}`; }).join('. ')}.`,
    result: products.length === 0 ? null : { names: products, formed: stage === 'after', says: `${stage === 'after' ? (products.length === 1 ? `It is ${products[0]}` : `They are ${list(reaction.products.map(({ n, of }) => `${n > 1 ? `${n} ` : ''}${of.name} (${lowered(of.formula)})`))}`) : `Nothing new has formed at this point in the picture. By the end it will be ${list(products)}`}. ${established ? 'That is an established product of this reaction.' : 'That is what was typed in, and I have not confirmed that it happens.'}` },
    now: now.filter(([, text]) => text !== ''),
    why: [reaction.why, reaction.heat === null ? '' : `Over the whole reaction ${Math.abs(reaction.heat)} kJ is ${reaction.heat < 0 ? 'given out, because the new bonds are stronger than the old' : 'taken in, because the old bonds are stronger than the new'}.`].filter((one) => one !== '').join(' '),
  };
}

/** About this long ago is far enough back to see which way things are going. */
const BACK_PS = 2;
export function momentOfSimulation(run: Simulation): Moment {
  const { plan, shown } = run;
  const { world, copies } = plan;
  const [guest, medium] = [midway(plan.guest.name), midway(plan.medium.name)];
  const ions = plan.guest.pieces.length > 1;
  const symbols = world.topology.symbols;
  const edge = world.groups[world.guests - 1]?.[1] ?? 0;
  const base = {
    kind: 'dynamics' as const, title: `${plan.guest.name} in ${medium}`,
    purpose: `To see how ${guest} and ${medium} move, mix and hold on to each other. It is not able to show a reaction.`,
    evidence: { kind: 'computational prediction' as const, says: `A computed prediction, by a classical force field, and not a measurement. The movement is worked out from the forces on each atom. Bonds are fixed in it, so it can never show a reaction, and that it shows none does not prove that there is none. It covers trillionths of a second.${[...plan.guest.notes, ...plan.medium.notes, ...plan.notes].length === 0 ? '' : ` ${[...plan.guest.notes, ...plan.medium.notes, ...plan.notes].join(' ')}`}` },
    molecules: [
      ...(ions ? grouped(partsIn({ atoms: world.atoms.slice(0, edge), bonds: world.bonds.filter((bond) => bond.a < edge) }, new Map())) : [{ name: guest, formula: formulaOf(plan.guest.pieces[0]!), count: copies.guest, atoms: plan.guest.pieces[0]!.atoms.length }]),
      { name: medium, formula: formulaOf(plan.medium.pieces[0]!), count: copies.medium, atoms: plan.medium.pieces[0]!.atoms.length },
    ],
    atoms: { total: symbols.length, elements: elementsOf(symbols) },
    bonds: { total: world.bonds.length, gone: [], made: [], ahead: 0 },
    result: { names: [], formed: false, says: `There is no new molecule. It is still ${guest} and ${medium}: this kind of simulation keeps every bond, so nothing can be made in it.` },
  };
  if (shown === null) return { ...base, where: { says: 'Not started. They are being set down in the box and let settle.', part: run.part, state: 'preparing' }, changes: [], events: [], measures: [], involved: 'None yet.', now: [[1, `Nothing to see yet. I am putting the ${guest} and the ${medium} in a box and letting them find their places.`]], why: 'They have to stop pushing on one another before the time is worth counting.' };
  const { seen, at, box } = shown;
  const first = run.frames[0] ?? shown;
  const last = run.last?.seen.ps ?? seen.ps;
  const state: Moment['where']['state'] = run.phase === 'failed' ? 'finished' : run.replaying ? 'replaying' : run.cursor !== null && seen.ps < last - 1e-6 ? 'earlier' : run.phase === 'running' ? 'running' : run.phase === 'paused' ? 'paused' : 'finished';
  const earlier = run.frames.filter((one) => one.seen.ps <= seen.ps - BACK_PS).at(-1) ?? first;
  const since = seen.ps - earlier.seen.ps;
  const large = world.groups.slice(0, world.guests).filter(([from, to]) => to - from > 2);
  const motions = large.map(([from, to]) => ({ all: motionOf(first.at, at, from, to, box), late: motionOf(earlier.at, at, from, to, box) }));
  const mean = (all: readonly number[]) => all.reduce((a, b) => a + b, 0) / Math.max(1, all.length);
  const middle = (all: readonly number[]) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)] ?? 0;
  const [bend, turned] = [mean(motions.map((one) => one.all.bend)), mean(motions.map((one) => one.late.turned))];
  const drift = middle(world.groups.slice(world.guests).map(([from, to]) => motionOf(earlier.at, at, from, to, box).moved));
  const links = run.watcher.bonds(at, box);
  const gives = links.filter(([d]) => d < edge).length;
  const held = new Set(links.flatMap(([d, , t]) => [d, t]).filter((i) => i < edge));
  const kinds = elementsOf([...held].map((i) => symbols[i]!));
  const all = elementsOf(symbols.slice(0, edge));
  const gas = plan.medium.state === 'g';
  const now: Array<readonly [number, string]> = [];
  if (ions) now.push([1, `The lump of ${guest} is sitting in ${medium}, and ${seen.lone === null || seen.lone === 0 ? 'none of its ions has got away from the others' : `${seen.lone} of its ${world.guests} ions ${seen.lone === 1 ? 'is' : 'are'} off by ${seen.lone === 1 ? 'itself' : 'themselves'}`} at this moment. The ${medium} is jostling round it and pulling at the outside.`]);
  else if (gas) now.push([1, `The ${medium} is flying about and bouncing off the ${guest}. ${plural(seen.touching, 'molecule')} of it ${seen.touching === 1 ? 'is' : 'are'} within reach just now, and ${links.length === 0 ? 'nothing is holding on' : `${links.length} ${links.length === 1 ? 'is' : 'are'} held for a moment`}.`]);
  else now.push([1, `The ${medium} is crowded round the ${guest}${links.length === 0 ? ', brushing past without holding on' : `, and holding on to it in ${plural(links.length, 'place')} just now`}. Each hold lasts a moment, and then lets go for another.`]);
  if (seen.links !== 0 || !gas) now.push([2, links.length === 0 ? `There is no hydrogen bond between the two at this moment.` : `Those are hydrogen bonds: ${gives === 0 ? '' : `in ${gives} the ${guest} gives the hydrogen`}${gives > 0 && gives < links.length ? ', and ' : ''}${links.length - gives === 0 ? '' : `in ${links.length - gives} the ${medium} does`}. They are attractions, and not chemical bonds.`]);
  if (large.length > 0) now.push([2, bend > 0.6 ? `The ${guest} has bent to a different shape than it began in, by ${bend.toFixed(1)} \u00e5ngstr\u00f6ms on average for each atom. Its bonds have turned and none has broken.` : `The ${guest} has kept its shape. What it does is tumble.`]);
  now.push([3, `The pull between them is ${Math.round(-seen.pull)} kJ/mol. In the last ${since.toFixed(1)} ps the ${medium} molecules have moved ${drift.toFixed(1)} \u00c5 each, taking the middle one${large.length > 0 ? `, and the ${guest} has turned ${Math.round(turned)}\u00b0` : ''}.`]);
  const share = seen.ps / Math.max(last, 1e-9);
  return {
    ...base,
    where: { says: `${seen.ps.toFixed(1)} picoseconds in${state === 'earlier' || state === 'replaying' ? `, which is earlier than where it has got to (${last.toFixed(1)})` : state === 'paused' ? ', where it is paused' : state === 'finished' ? ', where it ended' : ', and still running'}.`, part: share, state },
    changes: [
      { kind: 'position', says: `The molecules are being knocked about by heat. The ${medium} has moved ${drift.toFixed(1)} \u00c5 in the last ${since.toFixed(1)} ps.` },
      ...(large.length > 0 && turned > 5 ? [{ kind: 'orientation' as const, says: `The ${guest} has turned ${Math.round(turned)}\u00b0 in that time. Turning changes nothing in it.` }] : []),
      ...(bend > 0.6 ? [{ kind: 'computed structural change' as const, says: `The ${guest} is ${bend.toFixed(1)} \u00c5 from the shape it began in, by bonds turning.` }] : []),
      { kind: 'visual effect', says: `The ${guest} is kept in the middle, and the ${medium} is drawn smaller and fainter than it is.` },
    ],
    events: run.soFar,
    measures: [['Time', `${seen.ps.toFixed(1)} ps`], ['Pull between them', `${Math.round(-seen.pull)} kJ/mol`], ['Hydrogen bonds', String(links.length)], [`${plan.medium.name} touching`, `${seen.touching} of ${copies.medium}`], ...(seen.lone === null ? [] : [[ions ? 'Ions by themselves' : 'By themselves', `${seen.lone} of ${world.guests}`] as const]), ...(large.length === 0 ? [] : [['Change of shape', `${bend.toFixed(2)} \u00c5`] as const])],
    involved: ions ? `All ${world.guests} ions of the ${guest}: ${list(all.map(([symbol, n]) => plural(n, nameOf(symbol), nameOf(symbol))))}. ${plural(seen.touching, `${medium} molecule`)} ${seen.touching === 1 ? 'is' : 'are'} touching them.`
      : held.size === 0 ? `None in particular. The ${guest} has ${list(all.map(([symbol, n]) => plural(n, nameOf(symbol), nameOf(symbol))))}, and the ${medium} is only brushing against them.`
        : `${list(kinds.map(([symbol, n]) => `${n} of the ${all.find(([one]) => one === symbol)?.[1] ?? n} ${nameOf(symbol)} atoms`))} in the ${guest} ${held.size === 1 ? 'is' : 'are'} in hydrogen bonds with ${medium} at this moment. No atom has changed what it is chemically bonded to.`,
    now,
    why: gas ? `${cap(medium)} molecules have too little charge on them for anything to hold on to, and heat keeps them moving.` : ions ? `${cap(medium)} has a slightly negative end and a slightly positive one. The negative ends crowd round the positive ions and the other way about, which weakens the ions' hold on each other.` : `Heat keeps every molecule moving. ${links.length > 0 ? `They stay close because hydrogens on oxygen or nitrogen are drawn to the lone pairs of the other.` : `The ${medium} would sooner hold on to itself, because the ${guest} offers it little to bond to.`}`,
  };
}

/* ---- questions about it ---- */
export type MomentQuestion = 'now' | 'why' | 'atoms' | 'result' | 'different' | 'reaction' | 'real' | 'timeline';
const FORMS: ReadonlyArray<readonly [MomentQuestion, RegExp]> = [
  ['reaction', /^(?:so )?(?:is|was|are|were) (?:this|it|that|these|those|they|there|any)(?: a| an| any)?(?: real| actual| genuine)?(?: chemical| chemically)? (?:reaction|reacting|change|bonds? (?:breaking|forming|being (?:broken|made)))\b|\b(?:chemical )?reaction or (?:just|only|simply)?|\bjust (?:molecular )?(?:movement|moving|motion|animation)\b|^(?:is|are) (?:it|they|this|these) (?:really |actually )?reacting/i],
  ['real', /^(?:is|was) (?:this|it|that)(?: simulation| animation| picture)? (?:real|accurate|true|proven|scientific|exact|computed|calculated|an? (?:real |actual )?(?:simulation|animation|illustration))|^how (?:accurate|reliable|sure|certain|real|scientific) |^can i trust (?:this|it|that)|^(?:does|did) (?:this|it) really happen|^where does (?:this|it) come from/i],
  ['why', /^why (?:did|does|do|is|are|has|have|was|were) (?:that|the|this|those|these|it|they|its)\b.*(?:bonds?|break|broke|form|chang|mov|hold|stick|stuck|cling|let go|come|came|happen|bend|bent|turn)|^why(?: is| did)? (?:that|this|it) (?:happen(?:ing|ed)?|doing that)/i],
  ['atoms', /^(?:which|what) atoms? (?:is|are|was|were|has|have|did|take|took|change|changed|move|moved|react)|^who(?:'s| is) involved/i],
  ['result', /^what(?:'s| is| are| was| were)? (?:the |a |an )?(?:resulting|final|end|finished|new|result|outcome|products?)\b(?!.*\b(?:used|use|useful)\b)|^what (?:did|does|do|will|would) (?:it|this|they|these) (?:make|form|become|turn into|produce|create|end up as)|^what (?:has|was|is|got|gets) (?:been )?(?:made|formed|produced|created)|^what(?: molecule| compound| substance) (?:is|was) (?:that|this|it|made|formed)/i],
  ['different', /^why (?:is|does) (?:this|the|it|that)(?: \w+)?(?: look)? (?:so )?different|^how (?:is|does) (?:this|it|that|the)(?: \w+)?(?: look)? (?:different|differ|compare)|^what(?:'s| is| has)? (?:changed|different|the difference)(?! between)/i],
  ['timeline', /^what happened (?:before|first|so far|since|up to|earlier|until)|^(?:show me |give me |what(?:'s| is) )?(?:the |a )?timeline|^(?:walk|take|talk) me through (?:it|this|that|what happened|the (?:simulation|reaction))|^(?:list|what were) the (?:events|steps|stages)/i],
  ['now', /^what(?:'s| is| was)? (?:happening|going on|this showing|it doing|this doing|it showing)|^what (?:just )?happened(?: here| there| just now| now)?$|^what (?:are|were) (?:they|these|those|the (?:molecules|atoms|ions))(?: \w+){0,3} doing|^(?:explain|describe|tell me)(?: to me)? (?:what (?:is|'s|are|these|this|the|they|just|happened)|this (?:moment|frame|state|simulation|animation|step)|the (?:simulation|animation|current))|^what am i (?:looking at|seeing|watching)|^what(?:'s| is) (?:the )?(?:current )?state|^explain (?:this|it|that) (?:moment|frame|state|step)/i],
];
/** What is asked about a simulation, or null. Whether there is one to ask about is for whoever asks. */
export function askedOfMoment(text: string): { readonly what: MomentQuestion; /** It says what it is about, and is not only "this". */ readonly plainly: boolean } | null {
  const said = text.trim().replace(/\u2019/g, "'").replace(/[?.!]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |can you |could you |so |and |but |ok |okay )+/i, '').replace(/,? please$/i, '');
  if (said.length > 140) return null;
  const plainly = /\b(?:simulation|reaction|molecules?|atoms?|bonds?|ions?|compound|reacting|structure|timeline)\b/i.test(said);
  for (const [what, form] of FORMS) if (form.test(said)) return { what, plainly };
  return null;
}
const SHORT: Readonly<Record<EvidenceKind, string>> = { 'known from experience': 'The times are what is usual, and not measured here.', 'computational prediction': 'This is a computed prediction, and not a measurement.', 'simplified illustration of established chemistry': 'The reaction is established. The moving picture of it is only an illustration.', 'simplified illustration': 'This is an illustration, and does not show that it happens.', 'retrieved structure': 'This is a structure from a database.', 'measured structure': 'This is a measured structure.' };
/** An answer about this moment and no other. */
export function answerMoment(what: MomentQuestion, it: Moment, level: Level, aloud = false): string {
  const depth = depthOf(level);
  const at = it.kind === 'still' ? '' : aloud || it.where.state === 'running' ? '' : `${it.where.says} `;
  const chemical = it.changes.find((one) => one.kind === 'chemical transformation');
  const parts: string[] = [];
  const own = it.says?.[what];
  if (own !== undefined) parts.push(own);
  else if (what === 'now') parts.push(at, ...it.now.filter(([deep]) => deep <= Math.max(depth, 1)).map(([, text]) => text), it.kind === 'still' ? '' : SHORT[it.evidence.kind]);
  else if (what === 'reaction') parts.push(it.kind === 'dynamics' ? `It is movement, and not a chemical reaction. ${it.changes.filter((one) => one.kind !== 'visual effect').map((one) => one.says).join(' ')} Every one of the ${it.bonds.total} chemical bonds is as it was. This kind of simulation cannot break or make one, so it could not show a reaction if there were one.` : it.kind === 'still' ? 'Neither. It is one molecule held still, and only the view turns.' : chemical === undefined ? `It stands for a chemical reaction, but at this point in it no bond has changed yet, so what you see is only them coming together.` : `It stands for a real chemical change, because bonds change: ${it.bonds.gone.length === 0 ? '' : `${tally(it.bonds.gone)} gone`}${it.bonds.gone.length > 0 && it.bonds.made.length > 0 ? ', and ' : ''}${it.bonds.made.length === 0 ? (it.bonds.gone.length === 0 ? 'electrons go from one to the other and ions form' : '') : `${tally(it.bonds.made)} made`}. The gliding about is only how it is drawn.`, it.kind === 'reaction' ? SHORT[it.evidence.kind] : '');
  else if (what === 'why') parts.push(it.kind === 'dynamics' ? `No chemical bond has changed. ${it.why}` : it.kind === 'reaction' && chemical === undefined ? `At this point none has changed yet. When they do, this is why: ${it.why}` : it.why);
  else if (what === 'atoms') parts.push(it.involved);
  else if (what === 'result') parts.push(it.result?.says ?? (it.kind === 'still' ? `Nothing has been made. This is ${it.title.toLowerCase()} as it is.` : 'No product is known for these, so there is none to name.'));
  else if (what === 'different') parts.push(it.kind === 'reaction' ? (chemical === undefined ? 'It is not different yet. Every bond it started with is still there.' : `${chemical.says} ${it.involved}`) : it.kind === 'still' ? it.now[0]![1] : `${it.changes.some((one) => one.kind === 'computed structural change') ? it.changes.find((one) => one.kind === 'computed structural change')!.says : 'Its shape is nearly the one it began with.'} It is the same substance, with the same bonds.`);
  else if (what === 'real') parts.push(it.evidence.says);
  else parts.push(it.events.length === 0 ? 'Nothing has happened in it yet.' : aloud ? it.events.slice(-3).map((one) => one.what).join(' ') : `Up to ${it.kind === 'dynamics' || it.kind === 'glass' ? it.where.says.split(',')[0]!.replace(/\.$/, '') : 'this point'}:\n${it.events.map((one) => `- **${it.kind === 'glass' ? lasting(one.at) : it.kind === 'dynamics' ? `${one.at.toFixed(1)} ps` : `${Math.round(one.at * 100)}%`}** ${one.what}`).join('\n')}`);
  const text = parts.filter((one) => one !== '').join(' ').replace(/ {2,}/g, ' ').trim();
  return aloud ? text.replace(/\*\*/g, '').replace(/\bps\b/g, 'picoseconds').replace(/\u00c5/g, 'angstroms').replace(/kJ\/mol/g, 'kilojoules per mole').replace(/([A-Z][a-z]?)[\u2013=\u2261]([A-Z][a-z]?)/g, '$1 to $2') : text;
}

/** For the model: the state as it is, and what may not be made of it. */
export function momentInWords(it: Moment): string {
  return [
    `WHAT IS ON THE MOLECULAR SCREEN AT THIS MOMENT, from the simulation itself. Answer about this moment only.`,
    `- Shown: ${it.title}. ${it.purpose}`,
    `- When: ${it.where.says} State: ${it.where.state}.`,
    `- What kind of evidence it is: ${it.evidence.kind}. ${it.evidence.says}`,
    `- Molecules: ${it.molecules.map((one) => `${one.count} ${one.name}${one.formula === '' ? '' : ` (${one.formula})`}`).join('; ') || 'none whole at this point'}.`,
    `- Atoms: ${it.atoms.total}, of which ${it.atoms.elements.map(([symbol, n]) => `${n} ${symbol}`).join(', ')}.`,
    `- Chemical bonds: ${it.bonds.total} now; gone: ${tally(it.bonds.gone) || 'none'}; made: ${tally(it.bonds.made) || 'none'}${it.bonds.ahead > 0 ? `; ${it.bonds.ahead} changes still to come later in the picture` : ''}.`,
    ...it.changes.map((one) => `- Change (${one.kind}): ${one.says}`),
    ...it.measures.map(([name, value]) => `- ${name}: ${value}`),
    `- Atoms with a part in it: ${it.involved}`,
    ...(it.result === null ? [] : [`- Result: ${it.result.says}`]),
    ...(it.events.length === 0 ? [] : [`- So far: ${it.events.map((one) => `[${it.kind === 'glass' ? lasting(one.at) : it.kind === 'dynamics' ? `${one.at.toFixed(1)} ps` : `${Math.round(one.at * 100)}%`}] ${one.what}`).join(' ')}`]),
    `- Known reason: ${it.why}`,
    'Never call moving, turning or bending a chemical reaction. Never say that a picture proves a reaction happens. Never describe anything after this moment as though it had happened.',
  ].join('\n');
}
