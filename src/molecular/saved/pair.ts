import type { Moment } from '../aware/moment.js';
import type { Simulation } from '../md/Simulation.js';
import type { Finding } from '../md/watch.js';
import type { Molecule } from '../molecule.js';
import type { Material } from '../outdoors/materials.js';
import { versusOf } from '../outdoors/say.js';
import { report, type KeptYard } from '../outdoors/yard.js';
import { between, inWords, lasting, type Conditions } from '../real/conditions.js';
import type { Estimate } from '../real/estimate.js';
import { CURVE, RealPlay } from '../real/RealPlay.js';

/**
 * Two saved experiments beside each other, by one clock.
 *
 * What is said of them is worked out again from both and not guessed from the
 * pictures: which is quicker, how sure that is, and how much of it each thing
 * that was done otherwise accounts for by itself.
 */
export interface Side {
  readonly id: string;
  /** Theirs or what it is of, and what sets it apart when both are of the same. */
  readonly label: string;
  readonly title: string;
  readonly kind: string;
  /** In its glass, where there are figures for one. */
  readonly real: RealPlay | null;
  readonly finding: Finding | null;
  /** The recording of its atoms, where there is one. */
  readonly run: Simulation | null;
  /** What of it has a strength. */
  readonly material?: Material | null;
  /** How it was left outside, where it was. */
  readonly yard?: KeptYard | null;
  /** What is in it, to be put outside. */
  readonly names?: readonly string[];
  /** To be looked at where it neither moves nor has a glass. */
  readonly molecule: Molecule | null;
  readonly result: string | null;
}
/** Both as atoms by one clock, both in glasses by one clock, or each as what it is and by its own. */
export type Mode = 'atoms' | 'life' | 'own';
export type Shows = 'atoms' | 'glass' | 'molecule' | 'words';
const hasGlass = ({ real }: Pick<Side, 'real'>): boolean => real !== null && real.it.stages.length > 0;
const lastOf = (run: Simulation | null): number => run?.last?.seen.ps ?? 0;
export interface Row { readonly what: string; readonly left: string; readonly right: string; readonly differs: boolean }
/** Before it is known what sets them apart. */
export type Half = Omit<Side, 'label'> & { readonly name: string | null; readonly made: number };

const MIXED = { still: 'left still', stirred: 'stirred', shaken: 'shaken' } as const;
const GRAINED = { fine: 'powder', grains: 'grains', lumps: 'lumps' } as const;
const num = (n: number) => (n >= 9.95 ? Math.round(n) : Math.round(n * 10) / 10).toString();
const SHORT: ReadonlyArray<readonly [keyof Conditions, (it: Conditions) => string]> = [['celsius', (it) => `${num(it.celsius)} \u00b0C`], ['mixing', (it) => MIXED[it.mixing]], ['grain', (it) => GRAINED[it.grain]], ['grams', (it) => `${num(it.grams)} g`], ['ml', (it) => `${num(it.ml)} ml`]];
const close = (a: unknown, b: unknown) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 0.05 : a === b);
/** What was done otherwise, and does make a difference to it. */
const apart = (a: Estimate, b: Estimate) => (a.usesConditions || b.usesConditions ? SHORT.filter(([key]) => !close(a.how[key], b.how[key]) && (a.solid || b.solid || (key !== 'grain' && key !== 'grams'))) : []);
const alike = (a: Estimate, b: Estimate) => a.put === b.put && a.into === b.into && a.kind === b.kind;

/** Done this way and not that, as something that was done to it. */
function doing(key: keyof Conditions, from: Conditions, to: Conditions): string {
  if (key === 'celsius') return `${to.celsius > from.celsius ? 'Warming' : 'Cooling'} it from ${num(from.celsius)} to ${num(to.celsius)} \u00b0C`;
  if (key === 'mixing') return { still: 'Leaving it still', stirred: 'Stirring it', shaken: 'Shaking it' }[to.mixing];
  if (key === 'grain') return { fine: 'Crushing it to a powder', grains: 'Having it as grains', lumps: 'Having it in lumps' }[to.grain];
  return key === 'grams' ? `Putting in ${num(to.grams)} g and not ${num(from.grams)} g` : `Using ${num(to.ml)} ml and not ${num(from.ml)} ml`;
}
const ONLY: Readonly<Record<keyof Conditions, string>> = { celsius: 'how warm it is', mixing: 'how it is mixed', grain: 'how fine it is', grams: 'how much goes in', ml: 'how much it goes into' };
const times = (ratio: number) => (ratio >= 10 ? `${Number(ratio.toPrecision(ratio >= 100 ? 1 : 2)).toLocaleString('en')} times` : ratio >= 1.95 ? `${(Math.round(ratio * 2) / 2).toString()} times` : `${Math.round((ratio - 1) * 100)}%`);

function inLife(left: Side, right: Side, a: RealPlay, b: RealPlay): string[] {
  const [x, y] = [a.it, b.it];
  if (x.takes === null || y.takes === null) return [`${left.label}: ${x.headline}`, `${right.label}: ${y.headline}`];
  const ratio = Math.max(x.takes.likely, y.takes.likely) / Math.min(x.takes.likely, y.takes.likely);
  const [quick, q, s] = x.takes.likely <= y.takes.likely ? [left, x.takes, y.takes] as const : [right, y.takes, x.takes] as const;
  const same = alike(x, y);
  const said: string[] = [];
  if (ratio < 1.15) said.push(`They take as good as the same time: about ${lasting(q.likely)}.`);
  else {
    said.push(`${quick.label} is about ${times(ratio)} quicker: ${lasting(q.likely)}, against ${lasting(s.likely)}.`);
    const overlap = q.high >= s.low;
    if (!overlap) said.push('Even with all that is uncertain about them, their ranges do not meet, so which is quicker is as good as sure.');
    else if (same && x.how.mixing === y.how.mixing && a.tuned === b.tuned) said.push('Either time could be out by a good deal, but both by about as much, so which is quicker is far surer than the times are.');
    else said.push('What is uncertain about them overlaps, so it could be the other way about.');
  }
  if (a.tuned !== b.tuned) said.push(`${a.tuned ? left.label : right.label} goes by your own timing and the other by my sum, so some of the difference may be no more than that.`);
  if (!same) { if (x.put !== y.put || x.into !== y.into) said.push('They are not the same two things, so it is not only how they were done that differs.'); return said; }
  const differs = apart(x, y);
  if (differs.length === 0) { said.push('They were done in the same way.'); return said; }
  // What would push along something dangerous is not taken apart here, any more than it is offered as a tip.
  if (x.noTips !== null || y.noTips !== null || a.tuned !== b.tuned) return said;
  if (differs.length === 1) { said.push(ratio < 1.15 ? `Only ${ONLY[differs[0]![0]]} differs, and here that hardly matters.` : `Only ${ONLY[differs[0]![0]]} differs, so that is what did it.`); return said; }
  const alone = differs.flatMap(([key]) => { const it = RealPlay.of(a.names[0], a.names[1], { ...x.how, [key]: y.how[key] })?.it; return it?.takes == null ? [] : [{ key, then: it.takes.likely, by: Math.abs(Math.log(it.takes.likely / x.takes!.likely)) }]; }).sort((p, q_) => q_.by - p.by);
  for (const { key, then, by } of alone) said.push(by < 0.1 ? `${doing(key, x.how, y.how)} makes hardly any difference by itself.` : `${doing(key, x.how, y.how)} by itself takes ${left.label} from ${lasting(x.takes.likely)} to ${lasting(then)}.`);
  return said;
}

/** How hard what is round it holds on to each of its atoms, hydrogen aside. */
function heldBy({ run, finding }: Pick<Side, 'run' | 'finding'>): number | null {
  if (run === null || finding === null) return null;
  const { world } = run.plan;
  const heavy = world.topology.symbols.slice(0, world.groups[world.guests - 1]?.[1]).filter((one) => one !== 'H').length;
  return heavy === 0 ? null : -finding.figures.pull / heavy;
}
function asAtoms(left: Side, right: Side): string[] {
  const [a, b] = [left.finding, right.finding];
  if (a === null || b === null) return [];
  const said: string[] = [];
  const [x, y] = [heldBy(left), heldBy(right)];
  if (x !== null && y !== null && x > 0.05 && y > 0.05) {
    const ratio = Math.max(x, y) / Math.min(x, y);
    const [hard, h, l] = x >= y ? [left, x, y] as const : [right, y, x] as const;
    said.push(ratio < 1.2 ? `What is round them holds on to both about as hard: ${num(x)} and ${num(y)} kJ/mol for each atom.` : `${hard.label} is held about ${times(ratio)} harder by what is round it: ${num(h)}, against ${num(l)} kJ/mol for each atom.`);
  }
  said.push(`${left.label}: ${lead(a.headline)}`, `${right.label}: ${lead(b.headline)}`, 'This is how they get on with what is round them, and not how strong either is. No two runs go quite alike, so a small difference means nothing.');
  return said;
}

/** The two, one clock for both, and what there is to say about them. */
export class Pair {
  readonly left: Side;
  readonly right: Side;
  readonly title: string;
  readonly says: readonly string[];
  readonly rows: readonly Row[];
  readonly safety: readonly string[];
  /** The ways in which there is something to be seen of both, the best first. */
  readonly modes: readonly Mode[];
  mode: Mode;
  /** Trillionths of a second for atoms, seconds for glasses, and how much of it is over where each has its own. */
  at = 0;
  playing = false;
  version = 0;
  readonly #heard = new Set<() => void>();
  #timer: ReturnType<typeof setInterval> | undefined;

  constructor(one: Half, two: Half) {
    const [a, b] = [one.real, two.real];
    const differs = a === null || b === null || !alike(a.it, b.it) ? [] : apart(a.it, b.it);
    const mine = ({ real }: Half) => (real === null ? '' : differs.map(([, say]) => say(real.it.how)).join(', '));
    const [m, n] = [mine(one), mine(two)];
    const order = one.made <= two.made ? ['the earlier', 'the later'] : ['the later', 'the earlier'];
    const label = (it: Half, other: Half, way: string, nth: string) => it.name ?? (it.title !== other.title ? it.title : way !== '' ? `${it.title}, ${way}` : `${it.title}, ${nth}`);
    const side = ({ name: _, made: __, ...it }: Half, said: string): Side => ({ ...it, label: said });
    this.left = side(one, label(one, two, m, order[0]!));
    this.right = side(two, label(two, one, n, order[1]!));
    this.title = one.name === null && two.name === null && one.title === two.title ? (m === '' ? `${one.title}, twice` : `${one.title}: ${m} or ${n}`) : `${this.left.label} beside ${this.right.label}`;
    const life = a === null || b === null ? [] : inLife(this.left, this.right, a, b);
    const atoms = asAtoms(this.left, this.right);
    // Two that never come to an end in a glass have nothing to say there that is worth saying first.
    const said = a?.it.takes == null || b?.it.takes == null ? [...atoms, ...(atoms.length > 0 ? [] : life)] : [...life, ...atoms];
    const [p, q] = [this.left.material ?? null, this.right.material ?? null];
    // How strong each is comes first, unless they were timed: a thread is made to be pulled.
    if (p !== null && q !== null && p !== q) { const { says } = versusOf(p, q); if (a?.it.takes == null || b?.it.takes == null) said.unshift(...says); else said.push(...says); }
    if (said.length === 0) for (const it of [this.left, this.right]) if (it.result !== null) said.push(`${it.label}: ${it.result}`);
    this.says = said.length === 0 ? ['I have nothing that could be measured of the one against the other.'] : said;
    this.rows = rowsOf(this.left, this.right);
    this.safety = [...new Set([...(a?.it.safety ?? []), ...(b?.it.safety ?? [])])];
    const both = [this.left, this.right];
    const modes: Mode[] = [];
    if (both.every((it) => it.run !== null)) modes.push('atoms');
    if (both.every(hasGlass)) modes.push('life');
    this.modes = modes.length === 0 ? ['own'] : modes;
    // How long it takes is best seen in glasses, where both do come to an end.
    this.mode = modes.includes('life') && a?.it.takes != null && b?.it.takes != null ? 'life' : this.modes[0]!;
    this.#place();
  }
  /** How far it goes in the way it is being looked at. Nought where neither moves. */
  get ends(): number {
    const both = [this.left, this.right];
    if (this.mode === 'atoms') return Math.max(...both.map((it) => lastOf(it.run)));
    if (this.mode === 'life') return Math.max(...both.map((it) => (hasGlass(it) ? it.real!.it.ends : 0)));
    return both.some((it) => it.run !== null || hasGlass(it)) ? 1 : 0;
  }
  shows(side: Side): Shows {
    if (this.mode === 'atoms') return 'atoms';
    if (this.mode === 'life') return 'glass';
    return side.run !== null ? 'atoms' : hasGlass(side) ? 'glass' : side.molecule !== null ? 'molecule' : 'words';
  }
  /** Where that one is by its own clock: picoseconds for atoms, and seconds in a glass. */
  atOf(side: Side): number {
    if (this.mode !== 'own') return this.at;
    return this.at * (side.run !== null ? lastOf(side.run) : side.real?.it.ends ?? 0);
  }
  look(mode: Mode): void { if (!this.modes.includes(mode) || mode === this.mode) return; this.pause(); this.mode = mode; this.at = 0; this.#tell(); }
  /** The recordings are put at the moment that the clock says. */
  #place(): void { if (this.mode === 'life') return; for (const side of [this.left, this.right]) side.run?.seekTime(this.atOf(side)); }
  /** What happens in a glass happens mostly at first. */
  get #curve(): number { return this.mode === 'life' ? CURVE : 1; }
  readonly subscribe = (hear: () => void): (() => void) => { this.#heard.add(hear); return () => { this.#heard.delete(hear); }; };
  #tell(): void { this.#place(); this.version += 1; for (const hear of this.#heard) hear(); }
  get place(): number { return this.ends === 0 ? 0 : (this.at / this.ends) ** this.#curve; }
  seekPlace(place: number): void { this.seek(this.ends * Math.max(0, Math.min(1, place)) ** (1 / this.#curve)); }
  seek(seconds: number): void { this.pause(); this.at = Math.max(0, Math.min(this.ends, seconds)); this.#tell(); }
  play(): void {
    if (this.ends === 0) return;
    this.pause();
    if (this.at >= this.ends) this.at = 0;
    this.playing = true;
    const [from, start] = [this.place, performance.now()];
    this.#timer = setInterval(() => {
      this.at = Math.min(1, from + (performance.now() - start) / FILM_MS) ** (1 / this.#curve) * this.ends;
      if (this.at >= this.ends) this.pause(); else this.#tell();
    }, 40);
    this.#tell();
  }
  pause(): void { clearInterval(this.#timer); if (!this.playing) return; this.playing = false; this.#tell(); }
  end(): void { clearInterval(this.#timer); this.playing = false; for (const side of [this.left, this.right]) side.run?.end(); }
}
const FILM_MS = 14_000;
const lead = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
/** Where the one is while the other is still going, and once it is over. */
export function stageOf(it: Estimate, at: number): { readonly says: string; readonly over: boolean } {
  const over = it.takes !== null && at >= it.takes.likely;
  return { over, says: it.stages.filter((one) => one.from <= at + 1e-9).at(-1)?.says ?? it.headline };
}

function rowsOf(left: Side, right: Side): Row[] {
  const rows: Row[] = [];
  const row = (what: string, one: string | null | undefined, two: string | null | undefined) => { if (one != null || two != null) rows.push({ what, left: one ?? '\u2013', right: two ?? '\u2013', differs: one !== two }); };
  const [a, b] = [left.real?.it, right.real?.it];
  if (left.title !== right.title) row('What it is', left.title, right.title);
  if (left.kind !== right.kind) row('Saved as', left.kind, right.kind);
  const of = (it: Estimate | undefined, say: (how: Conditions) => string, solid = false) => (it === undefined || !it.usesConditions || (solid && !it.solid) ? null : say(it.how));
  row('How much goes in', of(a, (it) => `${num(it.grams)} g`, true), of(b, (it) => `${num(it.grams)} g`, true));
  row('Into', of(a, (it) => `${num(it.ml)} ml of ${a?.into}`), of(b, (it) => `${num(it.ml)} ml of ${b?.into}`));
  row('How warm', of(a, (it) => `${num(it.celsius)} \u00b0C`), of(b, (it) => `${num(it.celsius)} \u00b0C`));
  row('Mixing', of(a, (it) => MIXED[it.mixing]), of(b, (it) => MIXED[it.mixing]));
  row('As', of(a, (it) => GRAINED[it.grain], true), of(b, (it) => GRAINED[it.grain], true));
  const range = (it: Estimate | undefined) => (it === undefined ? null : it.takes === null ? 'no end to time' : between(it.takes.low, it.takes.high));
  row('Takes', range(a), range(b));
  row('How sure', a?.trust, b?.trust);
  const figure = (it: Finding | null, say: (figures: Finding['figures']) => string) => (it === null ? null : say(it.figures));
  row('Held, for each atom', heldBy(left) === null ? null : `${num(heldBy(left)!)} kJ/mol`, heldBy(right) === null ? null : `${num(heldBy(right)!)} kJ/mol`);
  row('Pull between them', figure(left.finding, (it) => `${Math.round(-it.pull)} kJ/mol`), figure(right.finding, (it) => `${Math.round(-it.pull)} kJ/mol`));
  row('Hydrogen bonds', figure(left.finding, (it) => num(it.links)), figure(right.finding, (it) => num(it.links)));
  row('Touching', figure(left.finding, (it) => num(it.touching)), figure(right.finding, (it) => num(it.touching)));
  row('Atoms watched for', figure(left.finding, (it) => `${num(it.ps)} ps`), figure(right.finding, (it) => `${num(it.ps)} ps`));
  if (a === undefined && b === undefined && left.finding === null && right.finding === null) row('What came of it', left.result, right.result);
  if (left.material != null && right.material != null && left.material !== right.material) for (const [what, one, two] of versusOf(left.material, right.material).rows) row(what, one, two);
  if (left.yard != null || right.yard != null) {
    const [p, q] = [left.yard, right.yard].map((it) => new Map(it == null ? [] : report(it.profile, it.how).figures));
    for (const what of new Set([...p!.keys(), ...q!.keys()])) row(what, p!.get(what), q!.get(what));
  }
  return rows;
}

/** In words. What they wrote about them is on the screen, and is left out of the chat. */
export function sayPair(it: Pair, aloud = false): string {
  if (aloud) return [it.says[0], it.says[1] ?? '', it.safety[0] ?? ''].join(' ').replace(/\u00b0C/g, 'degrees').replace(/(\d) g\b/g, '$1 grams').replace(/\bml\b/g, 'millilitres').trim();
  const differs = it.rows.filter((one) => one.differs && !/^(?:What it is|Saved as|How sure)$/.test(one.what));
  return [`**${it.title}**`, it.says.join(' '), ...(differs.length === 0 ? [] : [`**What differs**\n${differs.map((one) => `- ${one.what}: ${one.left}, against ${one.right}`).join('\n')}`]), ...(it.safety.length === 0 ? [] : [`**Stay safe.** ${it.safety.join(' ')}`])].join('\n\n');
}
export function momentOfPair(it: Pair): Moment {
  const now = [it.left, it.right].map((side) => {
    const shows = it.shows(side);
    if (shows === 'atoms') return `${side.label}, ${num(Math.min(it.atOf(side), lastOf(side.run)))} picoseconds in: ${side.run?.soFar.at(-1)?.what ?? side.result ?? ''}`;
    const real = side.real?.it;
    if (shows !== 'glass' || real === undefined) return side.result === null ? '' : `${side.label}: ${side.result}`;
    const { over, says } = stageOf(real, it.atOf(side));
    return `${side.label}${over ? ' is over' : ''}: ${says}`;
  }).filter((one) => one !== '').join(' ');
  const verdict = it.says.join(' ');
  const time = it.ends === 0 ? 'Beside each other.' : it.at <= 0 ? 'At the start.' : it.mode === 'atoms' ? `${num(it.at)} picoseconds in.` : it.mode === 'own' ? `${Math.round(it.at * 100)}% of the way through each.` : `${lasting(it.at).charAt(0).toUpperCase()}${lasting(it.at).slice(1)} in.`;
  const plain = 'It is two saved experiments beside each other, on one clock. Open one of them to ask about it by itself.';
  return {
    kind: 'glass', title: it.title, purpose: 'To see what differs between two saved experiments.',
    where: { says: time, part: it.ends === 0 ? 1 : it.at / it.ends, state: it.playing ? 'running' : it.at >= it.ends ? 'finished' : 'paused' },
    evidence: { kind: 'computational prediction', says: 'Both are worked out, or go by usual times, and neither was measured here.' },
    molecules: [], atoms: { total: 0, elements: [] }, bonds: { total: 0, gone: [], made: [], ahead: 0 },
    changes: [{ kind: 'visual effect', says: 'Glasses are drawings, and are not to scale.' }],
    events: [], measures: it.rows.map((one) => [one.what, `${one.left} | ${one.right}`] as const), involved: plain, result: null,
    now: [[1, now], ...it.safety.slice(0, 1).map((one) => [1, one] as const)], why: verdict,
    says: { reaction: plain, result: verdict, why: verdict, different: verdict, atoms: plain, real: `The times are estimates. ${verdict}` },
  };
}
export const conditionsOf = ({ real }: Side): string => (real === null || !real.it.usesConditions ? '' : inWords(real.it.how, real.it.solid, real.it.into));
