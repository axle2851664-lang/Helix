import type { Logger } from '../../core/Logger.js';
import type { KeyValueStore } from '../../storage/KeyValueStore.js';
import type { Change } from '../change.js';
import { bySymbol } from '../elements.js';
import { combinationInWords, inWords, reactionInWords, type Lab, type LabState, type Subject } from '../Lab.js';
import { midway, planFor, type Substance } from '../md/plan.js';
import { Simulation, type Film } from '../md/Simulation.js';
import { learnMaterial, learntMaterials, materialNamed, type Material } from '../outdoors/materials.js';
import { sayTrial, verdictOf } from '../outdoors/say.js';
import { Mix, sayMix, verdictOf as madeOf, type KeptMix } from '../mix/Mix.js';
import { isProfile } from '../outdoors/stuffs.js';
import { hangSaid, sayHang } from '../outdoors/hang.js';
import { Trial, type Kept } from '../outdoors/Trial.js';
import { sayYard, Yard, type KeptYard } from '../outdoors/yard.js';
import { saySimulation } from '../ask.js';
import { combine } from '../combine.js';
import { sayReal } from '../real/estimate.js';
import { paperOf } from './paper.js';
import { sceneOf } from '../scene.js';
import { writeReaction } from '../reactions.js';
import type { Conditions } from '../real/conditions.js';
import { learnt, relearn, type Matter } from '../real/matter.js';
import { RealPlay, timings, useTimings } from '../real/RealPlay.js';
import { Pair, sayPair, type Half } from './pair.js';

/**
 * Every experiment, kept as it is made and without being asked.
 *
 * It listens to the bench. Whatever is put on it is written down, and whatever
 * is done to it after is written into the same one. What is small, which is what
 * it was and what came of it, is one record. What is large, the molecule as it was
 * found or the recording of a simulation, is another beside it, so that a list of
 * them all does not have to be carried about with every atom in it.
 */
export type Kind = 'molecule' | 'reaction' | 'simulation' | 'comparison' | 'elements' | 'life' | 'pair' | 'strength' | 'yard' | 'mix';
interface Glass { readonly put: string; readonly into: string; readonly how: Conditions; readonly at: number; readonly scale: 'atoms' | 'life' }
/** Where it was put to the test outside, and how it was left there. */
interface Outside { readonly world?: Kept; readonly yard?: KeptYard }
type Recipe = Outside & (
  | { readonly kind: 'molecule'; readonly name: string; readonly changed: boolean; readonly electrons: 'charge' | number | null; readonly world?: Kept }
  | { readonly kind: 'reaction'; readonly words: string; readonly real: Glass | null }
  | { readonly kind: 'simulation'; readonly put: string; readonly into: string; readonly rule: string | null; readonly spelt: readonly string[]; readonly real: Glass | null; readonly world?: Kept }
  | { readonly kind: 'comparison'; readonly names: readonly string[] }
  | { readonly kind: 'elements'; readonly symbols: readonly [string, string] }
  | { readonly kind: 'life'; readonly real: Glass; readonly world?: Kept }
  | { readonly kind: 'strength'; readonly world: Kept }
  | { readonly kind: 'mix'; readonly mix: KeptMix; readonly name: string }
  | { readonly kind: 'yard'; readonly yard: KeptYard }
  | { readonly kind: 'pair'; readonly ids: readonly [string, string] });
export interface Experiment {
  readonly id: string;
  /** What it is of. Kept up by itself, also under a name that was given. */
  readonly title: string;
  /** What they call it. */
  readonly name?: string;
  /** What they wrote about it, as they wrote it. */
  readonly notes?: string;
  readonly recipe: Recipe;
  /** What came of it, in a line. */
  readonly result: string | null;
  readonly made: number;
  /** Last worked on or opened. The latest is the one that is opened again. */
  readonly seen: number;
}
/** What is large. Not carried in a backup, since all of it can be found or run again. */
type Body = { readonly subject: Subject; readonly change: Change | null } | { readonly subjects: readonly Subject[] } | { readonly guest: Substance; readonly medium: Substance; readonly film: Film };
interface Notes { readonly strengths?: ReadonlyArray<readonly [string, Material]>; readonly timings: ReadonlyArray<readonly [string, number]>; readonly learnt: ReadonlyArray<readonly [string, Matter]> }

const SPACE = 'experiments';
const BODIES = 'experiment-bodies';
const NOTES = 'notes';
const SOON_MS = 700;
/** How often a simulation is kept while it is still running, in case the power goes. */
const FILM_MS = 10_000;
/** Recordings are about two megabytes each. The oldest past this many are run again instead of played. */
const FILMS = 100;
const WELCOME = 'caffeine';
export const KINDS: Readonly<Record<Kind, string>> = { molecule: 'Molecule', reaction: 'Reaction', simulation: 'Simulation', comparison: 'Comparison', elements: 'Two elements', life: 'Real life', pair: 'Side by side', strength: 'Real world test', yard: 'Real world test', mix: 'Mix' };
/** Two that are not two already. */
export function comparable(one: Experiment, two: Experiment): boolean {
  return one.id !== two.id && canBeCompared(one) && canBeCompared(two);
}
export const canBeCompared = (one: Experiment): boolean => ['molecule', 'life', 'simulation', 'reaction', 'strength', 'yard', 'mix'].includes(one.recipe.kind);

export interface SavedState {
  /** Newest first. */
  readonly list: readonly Experiment[];
  readonly current: string | null;
  /** When it was last written down, and really was. Null until then. */
  readonly savedAt: number | null;
  readonly opening: string | null;
  /** Why something could not be kept or brought back. */
  readonly trouble: string | null;
  /** The bench was cleared on purpose, and is left so. */
  readonly cleared: boolean;
}
/** Somewhere that a few lines can be put at once, without waiting, while the window is going away. */
export interface Pocket { read(): string | null; write(text: string | null): void }
export interface ExperimentsOptions { readonly pocket?: Pocket; readonly lab: Lab; readonly store: KeyValueStore; readonly logger: Logger; readonly now?: () => number; readonly simulate?: (guest: Substance, medium: Substance, film: Film) => Simulation | null }

/** As it is called: theirs, or else what it is of. */
export const calledOf = (one: Experiment): string => one.name ?? one.title;
const LONGEST = 80;
/** Some ten pages. Past it, it is a document and not a note. */
export const MOST_NOTES = 20_000;
const up = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const mainOf = (it: LabState): object | null => it.pair ?? it.mix ?? it.simulation?.run ?? it.reaction?.of ?? it.comparison ?? it.combination ?? it.subject ?? it.real ?? it.trial ?? it.yard;
const isExperiment = (it: unknown): it is Experiment => typeof it === 'object' && it !== null && typeof (it as Experiment).id === 'string' && typeof (it as Experiment).title === 'string' && typeof (it as Experiment).seen === 'number' && typeof (it as Experiment).recipe?.kind === 'string';

export class Experiments {
  readonly #lab: Lab;
  readonly #store: KeyValueStore;
  readonly #logger: Logger;
  readonly #now: () => number;
  readonly #replay: NonNullable<ExperimentsOptions['simulate']>;
  readonly #pocket: Pocket | undefined;
  #pocketed = false;
  readonly #heard = new Set<() => void>();
  /** Nothing is brought back or written before what is there has been read. */
  readonly ready: Promise<void>;
  #state: SavedState = { list: [], current: null, savedAt: null, opening: null, trouble: null, cleared: false };
  #main: object | null = null;
  #real: RealPlay | null = null;
  /** The bench as it last was with this one on it. By the time it is written down the next may be there. */
  #left: LabState | null = null;
  /** The record that whatever comes onto the bench next belongs to. */
  #awaited: Experiment | null = null;
  /** Caffeine is put out when there is nothing else, and nobody asked for it. */
  #welcome: 'coming' | 'out' | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #deaf: Array<() => void> = [];
  #written = '';
  #notes = '';
  #body: object | null = null;
  #filmed = { at: -Infinity, frames: 0, phase: '' };
  #line: Promise<void> = Promise.resolve();
  #reopening: Promise<void> | null = null;

  constructor({ lab, pocket, store, logger, now = Date.now, simulate }: ExperimentsOptions) {
    this.#lab = lab;
    this.#pocket = pocket;
    this.#store = store;
    this.#logger = logger;
    this.#now = now;
    this.#replay = simulate ?? ((guest, medium, film) => Simulation.fromFilm(planFor(guest, medium, film.how), film));
    this.ready = this.#load();
    lab.subscribe(() => this.#look());
  }
  get state(): SavedState { return this.#state; }
  readonly subscribe = (hear: () => void): (() => void) => { this.#heard.add(hear); return () => { this.#heard.delete(hear); }; };
  #set(next: Partial<SavedState>): void { this.#state = { ...this.#state, ...next }; for (const hear of this.#heard) hear(); }
  /** False when Victor could not get at anywhere that lasts. */
  get lasting(): boolean { return (this.#store as { durable?: boolean }).durable ?? false; }

  async #load(): Promise<void> {
    try {
      const all = await this.#store.entries<unknown>(SPACE);
      const notes = all.find(([key]) => key === NOTES)?.[1] as Partial<Notes> | undefined;
      useTimings(Array.isArray(notes?.timings) ? notes.timings : []);
      relearn(Array.isArray(notes?.learnt) ? notes.learnt : []);
      for (const [name, it] of Array.isArray(notes?.strengths) ? notes.strengths : []) if (typeof name === 'string' && Array.isArray(it?.strength) && Array.isArray(it.stretch) && typeof it.density === 'number') learnMaterial(name, it);
      this.#notes = JSON.stringify(this.#note());
      const left = this.#unpocket();
      const kept = [...all.flatMap(([key, one]) => (key !== NOTES && key !== left?.id && isExperiment(one) ? [one] : [])), ...(left === null ? [] : [left])];
      if (left !== null) { await this.#store.set(SPACE, left.id, left); this.#pocket?.write(null); }
      // Something may have been begun while this was being read.
      const here = new Set(this.#state.list.map((one) => one.id));
      this.#set({ list: [...this.#state.list, ...kept.filter((one) => !here.has(one.id))].sort((a, b) => b.seen - a.seen) });
    } catch (error) {
      this.#logger.warn('Could not read the saved experiments.', { reason: String(error) });
      this.#set({ trouble: 'I could not read your saved experiments. They have not been touched.' });
    }
  }
  /** What was in hand when the window went away, which the store may not have had the time to take. */
  #unpocket(): Experiment | null {
    try { const it: unknown = JSON.parse(this.#pocket?.read() ?? 'null'); return isExperiment(it) ? it : null; } catch { return null; }
  }
  /** The window is going away. The store is told, and in case it is not in time the one in hand is put by at once. */
  closing(): void {
    this.#keep(true);
    const one = this.#here;
    if (one === null || this.#pocket === undefined) return;
    try { this.#pocket.write(JSON.stringify(one)); this.#pocketed = true; } catch { /* the store may still be in time */ }
  }
  #note(): Notes { return { timings: timings(), learnt: learnt(), strengths: learntMaterials() }; }

  /* ---------------- keeping ---------------- */

  /** Something changed on the bench. */
  #look(): void {
    const state = this.#lab.state;
    const main = mainOf(state);
    if (this.#welcome === 'out' && state.looking !== null) this.#welcome = null;
    if (main === null) { if (state.looking === null && this.#state.current !== null && this.#awaited === null) this.#let(); return; }
    // Put out to fill the room, and nobody has touched it.
    const untouched = state.subject !== null && state.change === null && state.electrons === null;
    if (this.#welcome !== null && untouched) { this.#main = main; return; }
    // Still there while the first real one is being looked for, or because that was not found.
    if (this.#state.current === null && untouched && (state.looking !== null || main === this.#main)) return;
    if (main === this.#main && this.#state.current !== null) { this.#left = state; this.#soon(); return; }
    const recipe = this.#recipe(state);
    if (recipe === null) return;
    const had = this.#here;
    const goes = had !== null && goesOn(had.recipe, recipe, state.real !== null && state.real === this.#real);
    if (!goes) {
      this.#keep(true);
      const awaited = this.#awaited !== null && fits(this.#awaited.recipe, recipe) ? this.#awaited : null;
      this.#awaited = null;
      const now = this.#now();
      const known = awaited ?? this.#state.list.find((one) => again(one.recipe, recipe));
      const one: Experiment = { id: known?.id ?? `${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`, title: titleOf(state), recipe, result: resultOf(state), made: known?.made ?? now, seen: now, ...(known?.name === undefined ? {} : { name: known.name }), ...(known?.notes === undefined ? {} : { notes: known.notes }) };
      this.#written = '';
      this.#body = null;
      this.#filmed = { at: this.#now(), frames: 0, phase: '' };
      this.#set({ current: one.id, cleared: false, trouble: null, savedAt: null, list: [one, ...this.#state.list.filter(({ id }) => id !== one.id)] });
    }
    this.#adopt(main, state);
    this.#soon();
  }
  get #here(): Experiment | null { return this.#state.list.find(({ id }) => id === this.#state.current) ?? null; }
  #adopt(main: object, state: LabState): void {
    this.#main = main;
    this.#left = state;
    this.#welcome = null;
    this.#real = state.real;
    for (const off of this.#deaf.splice(0)) off();
    if (state.real !== null) this.#deaf.push(state.real.subscribe(() => this.#soon()));
    if (state.trial !== null) this.#deaf.push(state.trial.subscribe(() => this.#soon()));
    if (state.mix !== null) this.#deaf.push(state.mix.subscribe(() => this.#soon()));
    if (state.yard !== null) this.#deaf.push(state.yard.subscribe(() => this.#soon()));
    if (state.simulation !== null) this.#deaf.push(state.simulation.run.subscribe(() => this.#soon()));
  }
  #let(): void {
    for (const off of this.#deaf.splice(0)) off();
    this.#main = null;
    this.#real = null;
    this.#set({ current: null, savedAt: null });
  }
  #soon(): void {
    if (this.#timer !== null || this.#state.current === null) return;
    this.#timer = setTimeout(() => { this.#timer = null; this.#keep(); }, SOON_MS);
    (this.#timer as unknown as { unref?: () => void }).unref?.();
  }
  /** Written down now, as it is now, in turn with whatever is being written already. */
  #keep(closing = false): void {
    if (this.#timer !== null) { clearTimeout(this.#timer); this.#timer = null; }
    const [had, main] = [this.#here, this.#main];
    const state = this.#left;
    if (had === null || main === null || state === null) return;
    const one: Experiment = { ...had, title: titleOf(state), recipe: this.#recipe(state) ?? had.recipe, result: resultOf(state) ?? had.result };
    const body = this.#bodyFor(main, state, closing);
    const notes = this.#note();
    const [text, noted] = [JSON.stringify(one), JSON.stringify(notes)];
    const [light, heavy, also] = [text !== this.#written, body !== null, noted !== this.#notes];
    if (!light && !heavy && !also) return;
    this.#written = text;
    this.#notes = noted;
    if (light) this.#set({ list: this.#state.list.map((each) => (each.id === one.id ? one : each)) });
    const pocketed = this.#pocketed;
    this.#line = this.#line.then(async () => {
      try {
        await this.ready;
        // Deleted while it waited. It is not brought back by being saved.
        if (!this.#state.list.some(({ id }) => id === one.id)) return;
        if (light) await this.#store.set(SPACE, one.id, one);
        // It did not go away after all, and what is put by is already old.
        if (this.#pocketed && light && pocketed) { this.#pocketed = false; this.#pocket?.write(null); }
        if (also) await this.#store.set(SPACE, NOTES, notes);
        if (body !== null) { await this.#store.set(BODIES, one.id, body); if ('film' in body) await this.#thin(); }
        if (this.#state.current === one.id) this.#set({ savedAt: this.#now(), trouble: null });
      } catch (error) {
        this.#written = '';
        this.#body = null;
        this.#logger.warn('An experiment was not saved.', { reason: String(error) });
        this.#set({ trouble: `This experiment is not saved: ${error instanceof Error ? error.message : String(error)}`, savedAt: null });
      }
    });
  }
  #bodyFor(main: object, state: LabState, closing: boolean): Body | null {
    if (main instanceof Simulation) {
      const { frames, phase, plan, saved } = main;
      const due = phase === 'done' || phase === 'paused' || closing || this.#now() - this.#filmed.at >= FILM_MS;
      if (saved !== null || !due || frames.length < 2 || (frames.length === this.#filmed.frames && phase === this.#filmed.phase)) return null;
      const film = main.film();
      this.#filmed = { at: this.#now(), frames: frames.length, phase };
      return film === null ? null : { guest: plan.guest, medium: plan.medium, film };
    }
    if (state.comparison !== null) { if (this.#body === state.comparison) return null; this.#body = state.comparison; return { subjects: state.comparison.subjects }; }
    if (state.subject === null) return null;
    const it = state.change ?? state.subject;
    if (this.#body === it) return null;
    this.#body = it;
    return { subject: state.subject, change: state.change };
  }
  async #thin(): Promise<void> {
    const old = this.#state.list.filter(({ recipe }) => recipe.kind === 'simulation').slice(FILMS);
    if (old.length === 0) return;
    const there = new Set(await this.#store.keys(BODIES));
    for (const { id } of old) if (there.has(id)) await this.#store.delete(BODIES, id);
  }
  /** Everything there is to write has been, or has failed to be. */
  async settled(): Promise<void> { this.#keep(true); await this.#line; }

  #recipe(state: LabState): Recipe | null {
    const glass: Glass | null = state.real === null ? null : { put: state.real.names[0], into: state.real.names[1], how: state.real.it.how, at: state.real.playing ? 0 : state.real.at, scale: state.scale === 'life' ? 'life' : 'atoms' };
    const tried = state.trial === null || (state.trial.pull === null && state.scale !== 'world' && !state.trial.touched) ? {} : { world: state.trial.kept(state.scale === 'world') };
    const world: Outside = { ...tried, ...(state.yard === null || (state.scale !== 'world' && !state.yard.touched) ? {} : { yard: state.yard.kept(state.scale === 'world') }) };
    if (state.mix !== null) return { kind: 'mix', mix: state.mix.kept(), name: state.mix.name, ...world };
    if (state.pair !== null) return { kind: 'pair', ids: [state.pair.left.id, state.pair.right.id], ...world };
    if (state.simulation !== null) { const { run, rule, spelt } = state.simulation; return { kind: 'simulation', put: run.plan.guest.name, into: run.plan.medium.name, rule, spelt, real: glass, ...world }; }
    if (state.reaction !== null) return { kind: 'reaction', words: state.reaction.of.asked, real: glass, ...world };
    if (state.comparison !== null) return { kind: 'comparison', names: state.comparison.subjects.map((one) => one.title), ...world };
    if (state.combination !== null) return { kind: 'elements', symbols: [state.combination.elements[0].symbol, state.combination.elements[1].symbol], ...world };
    if (state.subject !== null) return { kind: 'molecule', name: state.subject.title, changed: state.change?.to != null, electrons: state.electrons?.showing ?? null, ...world };
    if (glass !== null) return { kind: 'life', real: { ...glass, scale: 'life' }, ...world };
    return state.trial !== null ? { kind: 'strength', world: state.trial.kept(true) } : state.yard === null ? null : { kind: 'yard', yard: state.yard.kept(true) };
  }

  /* ---------------- bringing back ---------------- */

  /** What was last worked on, unless there is something on the bench or it was cleared on purpose. */
  reopen(): Promise<void> {
    this.#reopening ??= (async () => {
      await this.ready;
      if (!this.#lab.empty || this.#state.cleared || this.#state.opening !== null) return;
      const last = this.#state.list[0];
      if (last !== undefined) return void await this.open(last.id);
      // Something to look at the very first time, and not an empty room. It is nobody's experiment.
      this.#welcome = 'coming';
      await this.#lab.open(WELCOME).then(() => { if (this.#welcome !== null) this.#welcome = 'out'; }, () => { this.#welcome = null; });
    })().finally(() => { this.#reopening = null; });
    return this.#reopening;
  }
  /** Put back on the bench as it was. False when it could not be, and why is said. */
  async open(id: string): Promise<boolean> {
    await this.settled();
    await this.ready;
    const one = this.#state.list.find((each) => each.id === id);
    if (one === undefined) return false;
    if (one.id === this.#state.current && this.#main !== null) return true;
    const before = this.#lab.turn;
    this.#set({ opening: calledOf(one), trouble: null });
    try {
      const body = await this.#store.get<Body>(BODIES, id).catch(() => undefined);
      // They asked for something else while it was being fetched, and that is what is wanted.
      if (this.#lab.turn !== before) return false;
      this.#awaited = one;
      await this.#put(one, body);
      return this.#state.current === id;
    } catch (error) {
      this.#logger.warn('An experiment was not opened.', { reason: String(error) });
      this.#set({ trouble: `I could not open ${calledOf(one)}: ${error instanceof Error ? error.message : String(error)} It is still saved.` });
      return false;
    } finally {
      if (this.#awaited === one) this.#awaited = null;
      this.#set({ opening: null });
    }
  }
  /** One that is saved, put to the test outside. What is in it that can be is there to choose from. */
  async test(id: string): Promise<boolean> {
    if (!(await this.open(id))) return false;
    await this.#lab.lookAt('world');
    return true;
  }
  async #put(one: Experiment, body: Body | undefined): Promise<void> {
    await this.#lay(one, body);
    // And the weather it was left in, if it is still that which is on the bench.
    const { recipe } = one;
    if (recipe.world !== undefined && recipe.kind !== 'strength') this.#lab.outdoors(recipe.world);
    if (recipe.yard !== undefined && recipe.kind !== 'yard') this.#lab.placed(recipe.yard);
  }
  async #lay({ recipe }: Experiment, body: Body | undefined): Promise<void> {
    const lab = this.#lab;
    const glass = (it: Glass | null): RealPlay | null => { const play = it === null ? null : RealPlay.of(it.put, it.into, it.how); if (it !== null && play !== null) play.seek(it.at); return play; };
    if (recipe.kind === 'molecule') {
      if (body !== undefined && 'subject' in body) lab.restore({ subject: whole(body.subject), change: body.change }); else await lab.open(recipe.name);
      const { electrons } = recipe;
      if (electrons !== null) void lab.electrons().then(({ run }) => run.settled().then((answer) => { if (answer !== null && electrons !== 'charge') run.show(electrons); })).catch(() => undefined);
    } else if (recipe.kind === 'simulation') {
      const run = body !== undefined && 'film' in body ? this.#replay(body.guest, body.medium, body.film) : null;
      const real = glass(recipe.real);
      if (run !== null) lab.restore({ simulation: run, spelt: recipe.spelt, rule: recipe.rule, real, scale: recipe.real?.scale ?? 'atoms' }); else await lab.simulate(recipe.put, recipe.into, recipe.rule, real);
    } else if (recipe.kind === 'reaction') {
      const real = glass(recipe.real);
      await lab.react(recipe.words, true, real);
      if (recipe.real?.scale === 'life' && real !== null) await lab.lookAt('life');
    } else if (recipe.kind === 'comparison') {
      if (body !== undefined && 'subjects' in body) lab.restore({ subjects: body.subjects.map(whole) }); else await lab.compare(recipe.names);
    } else if (recipe.kind === 'pair') {
      const two = recipe.ids.map((id) => this.#state.list.find((each) => each.id === id));
      if (two[0] === undefined || two[1] === undefined) throw new Error('One of the two has been deleted.');
      const turn = lab.turn;
      const pair = await this.#pair(two[0], two[1], await Promise.all(recipe.ids.map((id) => this.#store.get<Body>(BODIES, id).catch(() => undefined))));
      if (lab.turn === turn) lab.restore({ pair });
    } else if (recipe.kind === 'elements') {
      const [a, b] = recipe.symbols.map((one) => bySymbol(one));
      if (a !== undefined && b !== undefined) lab.combineElements(a, b);
    } else if (recipe.kind === 'strength') {
      if (materialNamed(recipe.world.name) === null) throw new Error('I no longer have figures for how strong it is.');
      lab.clear();
      lab.outdoors(recipe.world);
    } else if (recipe.kind === 'mix') {
      lab.mixed(recipe.mix);
    } else if (recipe.kind === 'yard') {
      if (!isProfile(recipe.yard.profile)) throw new Error('What was kept of it is not whole.');
      lab.clear();
      lab.placed(recipe.yard);
    } else {
      const real = glass(recipe.real);
      if (real !== null) lab.restore({ real });
      else if ((await lab.liveSoon(recipe.real.put, recipe.real.into, recipe.real.how)) === null) throw new Error('I can no longer find what it was worked out from.');
    }
  }
  /**
   * Two of them beside each other. Molecules are set side by side as any two are;
   * whatever takes time is put on one clock. False when it cannot be, and why is said.
   */
  async compare(first: string, second: string): Promise<boolean> {
    await this.settled();
    await this.ready;
    const [one, two] = [first, second].map((id) => this.#state.list.find((each) => each.id === id));
    if (one === undefined || two === undefined) return false;
    if (!comparable(one, two)) { this.#set({ trouble: `${calledOf(one)} and ${calledOf(two)} cannot be put side by side, since one of them is several things already.` }); return false; }
    const before = this.#lab.turn;
    try {
      const bodies = await Promise.all([one, two].map(({ id }) => this.#store.get<Body>(BODIES, id).catch(() => undefined)));
      if (this.#lab.turn !== before) return false;
      if (one.recipe.kind === 'molecule' && two.recipe.kind === 'molecule') {
        const subjects = bodies.map((body) => (body !== undefined && 'subject' in body ? asShown(body) : null));
        if (subjects.every((it) => it !== null)) this.#lab.restore({ subjects }); else await this.#lab.compare([one.title, two.title]);
      } else { const pair = await this.#pair(one, two, bodies); if (this.#lab.turn !== before) return false; this.#lab.restore({ pair }); }
      this.#set({ trouble: null });
      return true;
    } catch (error) {
      this.#set({ trouble: `I could not compare them: ${error instanceof Error ? error.message : String(error)}` });
      return false;
    }
  }
  async #pair(one: Experiment, two: Experiment, bodies: ReadonlyArray<Body | undefined>): Promise<Pair> {
    const [a, b] = await Promise.all([one, two].map(async (it, i): Promise<Half> => {
      const glass = 'real' in it.recipe ? it.recipe.real : null;
      const body = bodies[i];
      const run = body !== undefined && 'film' in body ? this.#replay(body.guest, body.medium, body.film) : null;
      // What a reaction makes, to be looked at where there is no glass of it.
      const made = it.recipe.kind === 'reaction' ? await this.#lab.react(it.recipe.words, false).then((of) => sceneOf(of)?.after ?? null, () => null) : null;
      const molecule = body !== undefined && 'subject' in body ? asShown(body).molecule : it.recipe.kind === 'strength' || it.recipe.kind === 'yard' ? await this.#lab.look(it.recipe.kind === 'yard' ? it.recipe.yard.profile.name : it.recipe.world.name).then((of) => of.molecule, () => null) : made;
      return { run, molecule, material: materialOf(it.recipe), yard: 'yard' in it.recipe ? it.recipe.yard ?? null : null, names: namesOf(it.recipe), id: it.id, title: it.title, name: it.name ?? null, made: it.made, kind: KINDS[it.recipe.kind], real: glass === null ? null : RealPlay.of(glass.put, glass.into, glass.how), finding: body !== undefined && 'film' in body ? body.film.finding : null, result: it.result };
    }));
    return new Pair(a!, b!);
  }
  /** A clear bench. What was on it stays saved. */
  async startNew(): Promise<void> {
    this.#keep(true);
    this.#welcome = null;
    this.#awaited = null;
    this.#set({ cleared: true, trouble: null });
    this.#lab.clear();
    this.#main = null;
    await this.#line;
  }
  /**
   * Called something else from now on. With nothing, it is called what it is of
   * again. It stays where it is in the list, since nothing was done with it.
   */
  async rename(id: string, name: string): Promise<boolean> {
    await this.ready;
    const said = name.replace(/\s+/g, ' ').trim().slice(0, LONGEST).trim();
    const had = this.#state.list.find((one) => one.id === id);
    if (had === undefined) return false;
    const { name: _, ...plain } = had;
    const one: Experiment = said === '' || said === had.title ? plain : { ...plain, name: said };
    this.#set({ list: this.#state.list.map((each) => (each.id === id ? one : each)) });
    return this.#writeOne(id, 'The new name');
  }
  async #writeOne(id: string, what: string): Promise<boolean> {
    let kept = false;
    this.#line = this.#line.then(async () => {
      // As it is by now, which may be further on than it was when this was asked for.
      const now = this.#state.list.find((each) => each.id === id);
      if (now === undefined) return;
      try { await this.#store.set(SPACE, id, now); kept = true; } catch (error) {
        this.#logger.warn('Something about an experiment was not saved.', { reason: String(error) });
        this.#set({ trouble: `${what} is not saved: ${error instanceof Error ? error.message : String(error)}` });
      }
    });
    await this.#line;
    return kept;
  }
  /**
   * What is written about it, all of it, as it is being typed. It is there at once,
   * and is put away a moment after the typing stops.
   */
  write(id: string, notes: string): void {
    const text = notes.slice(0, MOST_NOTES);
    this.#set({ list: this.#state.list.map((one) => { if (one.id !== id) return one; const { notes: _, ...plain } = one; return text === '' ? plain : { ...plain, notes: text }; }) });
    if (id === this.#state.current) this.#soon(); else void this.#writeOne(id, 'Your note');
  }
  /** One more line under what is there. False when there is no room for it, or it could not be put away. */
  async jot(id: string, line: string): Promise<boolean> {
    await this.ready;
    const one = this.#state.list.find((each) => each.id === id);
    if (one === undefined || line.trim() === '') return false;
    const had = one.notes?.trimEnd() ?? '';
    const all = `${had}${had === '' ? '' : '\n'}${line.trim()}`;
    if (all.length > MOST_NOTES) return false;
    this.write(id, all);
    return this.#writeOne(id, 'Your note');
  }
  /** All that came of it, in words, to be kept as a document. What is on the bench is not touched. */
  async paper(id: string, named?: string): Promise<string> {
    await this.settled();
    const one = this.#state.list.find((each) => each.id === id);
    if (one === undefined) throw new Error('That experiment is not there any more.');
    const body = await this.#store.get<Body>(BODIES, id).catch(() => undefined);
    const said = await this.#inFull(one, body).catch((error: unknown) => { this.#logger.warn('An experiment was written out by its result only.', { reason: String(error) }); return [] as string[]; });
    return paperOf(one, KINDS[one.recipe.kind], said, named);
  }
  async #inFull({ recipe }: Experiment, body: Body | undefined): Promise<string[]> {
    const life = (it: Glass | null) => { const play = it === null ? null : RealPlay.of(it.put, it.into, it.how); return play === null ? [] : [`## In real life\n\n${sayReal(play.it)}`]; };
    const outside = (): string[] => {
      const { world, yard } = recipe;
      if (world !== undefined) {
        const material = recipe.kind === 'mix' ? new Mix(recipe.mix.asked, recipe.mix.parts).blend.dry : materialNamed(world.name);
        if (material === null) return [];
        const trial = new Trial(material, world.how);
        trial.hang(world.hung ?? 0);
        return [`## In the real world\n\n${sayTrial(trial)}`, ...(trial.hung > 0 ? [`## With weights hung from it\n\n${sayHang(trial)}`] : [])];
      }
      return yard !== undefined && isProfile(yard.profile) ? [`## In the real world\n\n${sayYard(new Yard(yard.profile, yard.how))}`] : [];
    };
    if (recipe.kind === 'mix') {
      const { asked, parts } = recipe.mix;
      return [`## What went in\n\n${asked.ingredients.map((it) => `- ${it.name}: ${Math.round(it.amount * 100) / 100} g`).join('\n')}`, `## What came of it\n\n${sayMix(new Mix(asked, parts))}`, ...outside()];
    }
    if (recipe.kind === 'simulation') {
      const run = body !== undefined && 'film' in body ? this.#replay(body.guest, body.medium, body.film) : null;
      return [...(run === null ? [] : [`## Atom by atom\n\n${saySimulation(run)}`]), ...life(recipe.real), ...outside()];
    }
    if (recipe.kind === 'molecule') return [...(body !== undefined && 'subject' in body ? [`## What it is\n\n${inWords(asShown(body))}`] : []), ...outside()];
    if (recipe.kind === 'reaction') return [`## The reaction\n\n${reactionInWords(await this.#lab.react(recipe.words, false))}`, ...life(recipe.real), ...outside()];
    if (recipe.kind === 'comparison') return body !== undefined && 'subjects' in body ? body.subjects.map((it) => `## ${it.title}\n\n${inWords(whole(it))}`) : [];
    if (recipe.kind === 'elements') { const [a, b] = recipe.symbols.map((it) => bySymbol(it)); return a === undefined || b === undefined ? [] : [`## What they could make\n\n${combinationInWords(combine(a, b))}`]; }
    if (recipe.kind === 'pair') {
      const two = recipe.ids.map((each) => this.#state.list.find((it) => it.id === each));
      if (two[0] === undefined || two[1] === undefined) return [];
      return [`## Side by side\n\n${sayPair(await this.#pair(two[0], two[1], await Promise.all(recipe.ids.map((each) => this.#store.get<Body>(BODIES, each).catch(() => undefined)))))}`];
    }
    return recipe.kind === 'life' ? [...life(recipe.real), ...outside()] : outside();
  }
  /** For good. Only ever called once somebody has said yes. */
  async remove(id: string): Promise<void> {
    const current = this.#state.current === id;
    if (current && this.#timer !== null) { clearTimeout(this.#timer); this.#timer = null; }
    this.#set({ list: this.#state.list.filter((one) => one.id !== id), ...(current ? { cleared: true } : {}) });
    if (current) { this.#let(); this.#lab.clear(); }
    if (this.#pocketed) { this.#pocketed = false; this.#pocket?.write(null); }
    await this.#line;
    await this.#store.delete(SPACE, id);
    await this.#store.delete(BODIES, id);
  }
  /** Those that were meant by it, the latest first. */
  find(words: string): readonly Experiment[] {
    const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const wanted = plain(words).split(' ').filter((one) => !/^(?:the|my|and|in|with|of|on|a|an|experiment|project|one|from|about)$/.test(one) && one !== '');
    // The very name of one comes first, whatever else has the same words in it.
    const exact = this.#state.list.filter((one) => plain(calledOf(one)) === plain(words));
    if (wanted.length === 0) return exact;
    const having = (of: (one: Experiment) => string) => this.#state.list.filter((one) => { const has = plain(of(one)); return wanted.every((word) => has.includes(word)); });
    const called = having((one) => `${one.name ?? ''} ${one.title} ${KINDS[one.recipe.kind]}`);
    // And then by what was written about them, which is often what is remembered.
    return [...new Set([...exact, ...called, ...having((one) => `${one.name ?? ''} ${one.title} ${one.notes ?? ''}`)])];
  }
}
/** An element is one of the table's own, and not a copy of it. */
/** A molecule with an atom exchanged, as a thing of its own. What was known of the old one is not known of it. */
const asShown = ({ subject, change }: { readonly subject: Subject; readonly change: Change | null }): Subject => (change?.to == null ? whole(subject) : { title: change.to.name, molecule: change.to, element: null, compound: null, facts: [], concern: subject.concern });
const whole = (it: Subject): Subject => (it.element === null ? it : { ...it, element: bySymbol(it.element.symbol) ?? it.element });
function same(a: Recipe, b: Recipe): boolean {
  if (a.kind === 'molecule' && b.kind === 'molecule') return a.name === b.name;
  if (a.kind === 'reaction' && b.kind === 'reaction') return a.words.trim().toLowerCase() === b.words.trim().toLowerCase();
  if (a.kind === 'comparison' && b.kind === 'comparison') return a.names.join('|') === b.names.join('|');
  if (a.kind === 'elements' && b.kind === 'elements') return a.symbols.join() === b.symbols.join();
  if (a.kind === 'pair' && b.kind === 'pair') return [...a.ids].sort().join() === [...b.ids].sort().join();
  if (a.kind === 'mix' && b.kind === 'mix') return JSON.stringify(a.mix.asked) === JSON.stringify(b.mix.asked);
  if (a.kind === 'yard' && b.kind === 'yard') return a.yard.profile.name === b.yard.profile.name;
  if (a.kind === 'strength' && b.kind === 'strength') return a.world.name === b.world.name;
  if (a.kind === 'life' && b.kind === 'life') return a.real.put.toLowerCase() === b.real.put.toLowerCase() && a.real.into.toLowerCase() === b.real.into.toLowerCase() && JSON.stringify(Object.entries(a.real.how).sort()) === JSON.stringify(Object.entries(b.real.how).sort());
  return false;
}
/** Whether what is on the bench now is still the one that was, and not the next. */
function goesOn(had: Recipe, now: Recipe, sameGlass: boolean): boolean {
  // Its atoms are being shown, or it is back in its glass. Run again, it is another run.
  if (sameGlass) return !(had.kind === 'simulation' && now.kind === 'simulation');
  if (now.kind === 'simulation' || now.kind === 'life') return false;
  // One that was changed, and is asked for by name again, is asked for as it was.
  return same(had, now) && !(had.kind === 'molecule' && had.changed && now.kind === 'molecule' && !now.changed);
}
/** Whether this is the one that was sent for. */
function fits(had: Recipe, now: Recipe): boolean {
  if (had.kind === 'simulation' && now.kind === 'simulation') return had.put === now.put && had.into === now.into;
  if (had.kind === 'life' && now.kind === 'life') return had.real.put === now.real.put && had.real.into === now.real.into;
  return same(had, now);
}
/**
 * The same thing looked at once more, and not another experiment. A simulation is
 * always another, since no two go alike, and so is salt in hotter water. A molecule
 * that was changed is left as it was changed.
 */
const again = (had: Recipe, now: Recipe): boolean => same(had, now) && !(had.kind === 'molecule' && had.changed);
/** What is in it, to be put outside. */
function namesOf(recipe: Recipe): string[] {
  return recipe.kind === 'mix' ? recipe.mix.asked.ingredients.map((one) => one.name) : recipe.kind === 'simulation' ? [recipe.put, recipe.into] : recipe.kind === 'life' ? [recipe.real.put, recipe.real.into] : recipe.kind === 'molecule' && !recipe.changed ? [recipe.name] : recipe.kind === 'strength' ? [recipe.world.name] : recipe.kind === 'yard' ? [recipe.yard.profile.name] : [];
}
/** Whichever of the things in it has a strength. */
function materialOf(recipe: Recipe): Material | null {
  if (recipe.kind === 'mix') return new Mix(recipe.mix.asked, recipe.mix.parts).blend.dry;
  if (recipe.world !== undefined) return materialNamed(recipe.world.name);
  return namesOf(recipe).map(materialNamed).find((one) => one !== null) ?? null;
}
function titleOf({ mix, pair, simulation, reaction, comparison, combination, subject, change, real, trial, yard }: LabState): string {
  if (mix !== null) return mix.name;
  if (pair !== null) return pair.title;
  if (simulation !== null) return `${simulation.run.plan.guest.name} in ${midway(simulation.run.plan.medium.name)}`;
  if (reaction !== null) return up(reaction.of.reactants.map(({ of }) => of.name).join(' + ') || reaction.of.asked);
  if (comparison !== null) return comparison.subjects.map((one) => one.title).join(' and ');
  if (combination !== null) return `${combination.elements[0].name} and ${combination.elements[1].name}`;
  if (subject !== null) return change?.to == null ? subject.title : `${subject.title}, changed`;
  return real === null ? trial !== null ? `${trial.material.name}, outside` : yard !== null ? `${yard.profile.name}, outside` : 'Experiment' : up(`${real.it.put} in ${real.it.into}`);
}
function resultOf({ mix, pair, simulation, reaction, combination, subject, change, real, scale, trial, yard }: LabState): string | null {
  if (mix !== null) return madeOf(mix);
  if (pair !== null) return pair.says[0] ?? null;
  if (trial !== null && !trial.playing && (scale === 'world' || subject === null && simulation === null && real === null)) return trial.view === 'hang' && trial.hung > 0 ? hangSaid(trial) : verdictOf(trial.material, trial.how, trial.out);
  if (yard !== null && (scale === 'world' || (subject === null && simulation === null && real === null && reaction === null && combination === null))) return yard.report.verdict;
  if (simulation !== null) return simulation.run.finding?.headline ?? null;
  if (real !== null && (scale === 'life' || reaction === null)) return real.it.headline;
  if (reaction !== null) return reaction.of.products.length === 0 ? reaction.of.why : writeReaction(reaction.of);
  if (combination !== null) return null;
  return change?.to?.name ?? subject?.compound?.formula ?? null;
}
