import { VictorError } from '../core/VictorError.js';
import type { WebTransport } from '../web/types.js';
import type { Change } from './change.js';
import { askedToChange, swap, SWAPPED, whichAtom } from './change.js';
import { Builder } from './build.js';
import { Chebi, chebiFacts, type ChebiEntry } from './chebi.js';
import { combine, withStanding, type Combination } from './combine.js';
import { CannotSimulate, planFor } from './md/plan.js';
import { howOf, type Ways } from './md/ways.js';
import { Simulation } from './md/Simulation.js';
import { chainNamed } from './polymers.js';
import { find } from './substances.js';
import type { Conditions } from './real/conditions.js';
import { matterFrom } from './real/learn.js';
import { learn, unknown } from './real/matter.js';
import { momentOfPair, type Pair } from './saved/pair.js';
import { momentOfReal } from './real/moment.js';
import { RealPlay } from './real/RealPlay.js';
import { assess, overview, namesOf, type Assessment, type Judge, type Overview } from './uses/applications.js';
import { EuropePmc } from './uses/literature.js';
import { nist } from './uses/nist.js';
import { explain, explainReaction, type Section } from './explain.js';
import type { Level } from './levels.js';
import { mended } from './spelling.js';
import { cannotSolve } from './quantum/describe.js';
import { Electrons } from './quantum/Electrons.js';
import { compare, type Comparison } from './compare.js';
import { crystalOf, formOf } from './crystals.js';
import { bySymbol, findElement, notesOn, shells, valence, whyItBehaves, type Element } from './elements.js';
import { bondLength, centreOf, kindOfBond, pointGroup, polarity, shapeAt } from './geometry.js';
import { groupsIn } from './groups.js';
import { formulaOf, readFormula, readPdb, readSdf, type Molecule } from './molecule.js';
import { PubChem, type Compound, type Fact } from './pubchem.js';
import type { WebResearch } from '../web/WebResearch.js';
import { react, sidesOf, signed, writeReaction, writeSide, writeSpecies, type Reaction } from './reactions.js';
import { concern } from './safety.js';
import { learnMaterial, materialNamed, type Material } from './outdoors/materials.js';
import { materialFrom } from './outdoors/learn.js';
import { asAtoms } from './mix/atoms.js';
import { forbidden, NO_WANTS } from './mix/blend.js';
import { askedFor, Mix, momentOfMix, MOST_INGREDIENTS, soundly, type Asked, type KeptMix } from './mix/Mix.js';
import { asPart, partsKept, type Part } from './mix/parts.js';
import { bared, namedIn, weatherIn } from './outdoors/asking.js';
import { momentOfTrial } from './outdoors/say.js';
import { isProfile, mixed, profileFrom, profileGuessed, profileKept, type Liquid, type Profile } from './outdoors/stuffs.js';
import { momentOfYard, Yard, type Air, type KeptYard } from './outdoors/yard.js';
import { Trial, type Kept, type MakePull, type PullTest } from './outdoors/Trial.js';
import type { Weather } from './outdoors/weather.js';
import type { Chain } from './polymers.js';
import { MORE, SAMPLES } from './samples.js';
import { ReactionPlay } from './aware/ReactionPlay.js';
import { momentOfReaction, momentOfSimulation, momentOfStill, type Moment } from './aware/moment.js';
import { sceneOf, type Scene } from './scene.js';
import { readSpecies, type Species } from './species.js';

export interface Subject {
  readonly title: string;
  /** Null where nobody has measured or worked out a structure to show. */
  readonly molecule: Molecule | null;
  readonly element: Element | null;
  readonly compound: Compound | null;
  /** Where it was found, when it was not PubChem's compounds. */
  readonly chebi?: ChebiEntry;
  /** What it is used for, each with who says so. */
  readonly uses?: readonly Fact[];
  /** Null while they are being fetched. */
  readonly facts: readonly Fact[] | null;
  /** What it is, if it is dangerous enough that making it is not discussed. */
  readonly concern: string | null;
  /** Shown from what is kept here. PubChem is still to be asked, by this name. */
  readonly ask?: string;
  readonly trouble?: string;
}
export interface LabState {
  readonly subject: Subject | null;
  /** Instead of a subject. */
  readonly reaction: { readonly of: Reaction; readonly scene: Scene | null; /** How far the picture has got. */ readonly play: ReactionPlay } | null;
  /** Instead of either. */
  readonly comparison: Comparison | null;
  /** An atom of what is on the bench, exchanged. */
  readonly change: Change | null;
  /** Two elements, and what they could make. */
  readonly combination: Combination | null;
  /** Two things in a box, moving. */
  readonly simulation: { readonly run: Simulation; readonly spelt: readonly string[]; readonly rule: string | null } | null;
  /** The same thing in a glass on a table, in seconds and minutes. Beside the atoms, or by itself. */
  readonly real: RealPlay | null;
  /** Which of them is looked at. */
  readonly scale: 'atoms' | 'life' | 'world' | 'mix';
  /** How strong it is and what the weather does to it, where it is something that has a strength. Beside the others, or by itself. */
  readonly trial: Trial | null;
  /** What cannot be pulled on, put outside: a spill, a heap, a balloon of gas, or a thing. Instead of a trial. */
  readonly yard: Yard | null;
  /** Several things put together, what was wanted of them, and what comes of it. Its atoms go with it, as the simulation. */
  readonly mix: Mix | null;
  /** The form that is filled in before anything is mixed or simulated. */
  readonly form: Asked | null;
  /** Two saved experiments beside each other. Instead of all of the others. */
  readonly pair: Pair | null;
  /** Asked for just this once. Null is as deep as they usually like it. */
  readonly level: Level | null;
  /** Round the molecule that is on the bench. */
  readonly electrons: Electrons | null;
  readonly looking: string | null;
  readonly error: string | null;
}

const PUBCHEM_3D = { origin: 'computed', name: 'PubChem 3D conformer', note: 'Worked out by a force field (MMFF94), and not measured. One likely shape of the molecule on its own.' } as const;
const NOTHING = { subject: null, reaction: null, comparison: null, change: null, combination: null, simulation: null, electrons: null, real: null, trial: null, yard: null, mix: null, form: null, pair: null, scale: 'atoms', looking: null, error: null } as const satisfies Partial<LabState>;
/** The same, for when something is put on the bench: whether it can be tested outside is worked out from what it is. */
const { trial: _trial, yard: _yard, mix: _mix, form: _form, ...AFRESH } = NOTHING;
const AGAIN_MS = 60_000;
/** As much as the shell will bring back of a page. */
const WHOLE = 2 * 1024 * 1024 - 8;

/**
 * What is on the bench. A screen shows it, and Victor puts things on it, so
 * neither has to know about the other.
 */
/** As much of it as a glass on a table can be. Nobody has one at a thousand atmospheres. */
const glassOf = (how: Ways = {}) => ({ ...(how.celsius === undefined ? {} : { celsius: how.celsius }), ...(how.mixing === undefined ? {} : { mixing: how.mixing }), ...(how.grain === undefined ? {} : { grain: how.grain }) });
export class Lab {
  readonly #pubchem: PubChem;
  readonly #transport: WebTransport;
  #state: LabState = { subject: null, reaction: null, comparison: null, change: null, combination: null, simulation: null, electrons: null, real: null, trial: null, yard: null, mix: null, form: null, pair: null, scale: 'atoms', level: null, looking: null, error: null };
  readonly #heard = new Set<() => void>();
  #turn = 0;

  readonly #chebi: Chebi;
  readonly #builder: Builder;
  readonly #research: WebResearch | undefined;
  readonly #papers: EuropePmc;
  readonly #usual: { get: () => Level; set: (level: Level) => void };
  readonly #solve: (molecule: Molecule) => Electrons;
  readonly #standIn: ((name: string) => Promise<string | null>) | undefined;
  readonly #simulate: (plan: ReturnType<typeof planFor>) => Simulation;
  readonly #puller: MakePull | null | undefined;
  /** Its size, weight and the like, by the AI model, where nobody has measured any. */
  readonly #guess: ((name: string) => Promise<string | null>) | undefined;
  constructor(transport: WebTransport, options: { pubchem?: PubChem; chebi?: Chebi; builder?: Builder; research?: WebResearch; standIn?: (name: string) => Promise<string | null>; simulate?: (plan: ReturnType<typeof planFor>) => Simulation; pull?: MakePull; guess?: (name: string) => Promise<string | null>; solve?: (molecule: Molecule) => Electrons; level?: { get: () => Level; set: (level: Level) => void } } = {}) {
    let mine: Level = 'educational';
    this.#usual = options.level ?? { get: () => mine, set: (level) => { mine = level; } };
    this.#solve = options.solve ?? ((molecule) => new Electrons(molecule));
    this.#standIn = options.standIn;
    this.#simulate = options.simulate ?? ((plan) => new Simulation(plan));
    this.#puller = options.pull;
    this.#guess = options.guess;
    this.#transport = transport;
    this.#papers = new EuropePmc(transport);
    this.#pubchem = options.pubchem ?? new PubChem(transport);
    this.#chebi = options.chebi ?? new Chebi(transport);
    this.#builder = options.builder ?? new Builder();
    this.#research = options.research;
  }
  get state(): LabState {
    return this.#state;
  }
  readonly subscribe = (hear: () => void): (() => void) => {
    this.#heard.add(hear);
    return () => { this.#heard.delete(hear); };
  };
  /** What is shown somewhere else as well, and goes on there when the bench goes on to something else. */
  readonly #held = new Map<object, number>();
  /** Kept going for as long as it is held. What is given back ends it, unless it is on the bench. */
  hold(it: { end(): void }): () => void {
    this.#held.set(it, (this.#held.get(it) ?? 0) + 1);
    let over = false;
    return () => {
      if (over) return;
      over = true;
      const left = (this.#held.get(it) ?? 1) - 1;
      if (left > 0) { this.#held.set(it, left); return; }
      this.#held.delete(it);
      if (!this.has(it)) it.end();
    };
  }
  /** Whether it is on the bench now. */
  has(it: object): boolean {
    const { simulation, reaction, real, trial, yard, mix, pair } = this.#state;
    return [simulation?.run, reaction?.play, real, trial, yard, mix, pair].includes(it as never);
  }
  #end(it: { end(): void } | null | undefined): void { if (it != null && !this.#held.has(it)) it.end(); }
  #set(next: Partial<LabState>) {
    // It would go on computing with nobody looking.
    const old = this.#state.simulation;
    if (old !== null && ('subject' in next || 'simulation' in next) && next.simulation?.run !== old.run) { this.#end(old.run); next = { simulation: null, ...next }; }
    // One thing asked for at another depth is not a wish about the next.
    if ('looking' in next && next.looking !== null && !('level' in next)) next = { level: null, ...next };
    // It is of those two things, and of nothing that is opened after.
    if (('subject' in next || 'reaction' in next || 'simulation' in next) && !('real' in next)) {
      // More has been found out about the same thing. That is no reason to take them from where they are looking.
      const same = next.subject != null && next.subject.title === this.#state.subject?.title && !('reaction' in next) && !('simulation' in next);
      next = { real: null, ...(same ? {} : { scale: 'atoms' as const }), ...next };
    }
    if (!('pair' in next) && this.#state.pair !== null && ['subject', 'reaction', 'simulation', 'comparison', 'combination', 'real'].some((one) => one in next)) next = { pair: null, ...next };
    // More being found out about what is open is nothing new being opened.
    const more = next.subject != null && next.subject.title === this.#state.subject?.title && !('reaction' in next) && !('simulation' in next);
    const moves = !more && ['subject', 'reaction', 'simulation', 'real', 'comparison', 'combination', 'pair'].some((one) => one in next);
    // Something else is on the bench now. It is not of that mix, and the form was for what is no longer wanted.
    if (moves && !('mix' in next)) next = { ...next, mix: null };
    if (moves && !('form' in next)) next = { ...next, form: null };
    if ('mix' in next && next.mix !== this.#state.mix) this.#end(this.#state.mix);
    if (!('trial' in next) && !('yard' in next) && ['mix', 'subject', 'reaction', 'simulation', 'real', 'comparison', 'combination', 'pair'].some((one) => one in next)) { const now = { ...this.#state, ...next }; const trial = this.#trialFor(now); next = { ...next, trial, yard: trial === null ? this.#yardFor(now) : null }; }
    if ('yard' in next && next.yard !== this.#state.yard) this.#end(this.#state.yard);
    if ('trial' in next && next.trial !== this.#state.trial) this.#end(this.#state.trial);
    if ('pair' in next && next.pair !== this.#state.pair) this.#end(this.#state.pair);
    if ('real' in next && next.real !== this.#state.real) this.#end(this.#state.real);
    const cloud = this.#state.electrons;
    if ('reaction' in next && next.reaction?.play !== this.#state.reaction?.play) this.#end(this.#state.reaction?.play);
    this.#state = { ...this.#state, ...next };
    // They are the electrons of one molecule in one shape. Of another they would be a lie.
    if (cloud !== null && (this.#state.electrons !== cloud || this.#shown() !== cloud.molecule)) {
      cloud.end();
      if (this.#state.electrons === cloud) this.#state = { ...this.#state, electrons: null };
    }
    for (const hear of this.#heard) hear();
  }

  /**
   * What is on the screen at this moment, for explaining it. Taken from the very
   * object that is drawn from, so it is wherever it was paused or gone back to.
   */
  moment(): Moment | null {
    const { simulation, reaction, subject, change, real, scale, pair, trial, yard } = this.#state;
    if (pair !== null) return momentOfPair(pair);
    if (this.#state.mix !== null && scale === 'mix') return momentOfMix(this.#state.mix);
    if (trial !== null && scale === 'world') return momentOfTrial(trial);
    if (yard !== null && scale === 'world') return momentOfYard(yard);
    if (real !== null && scale === 'life') return momentOfReal(real);
    if (simulation !== null) return momentOfSimulation(simulation.run);
    if (reaction !== null) return momentOfReaction(reaction.play);
    const molecule = change?.to ?? subject?.molecule ?? null;
    return molecule === null ? null : momentOfStill(change?.to?.name ?? subject?.title ?? molecule.name, molecule);
  }
  /** Goes up each time something else is asked for. What was found out more about the same is not something else. */
  get turn(): number { return this.#turn; }
  /** Nothing is on it, and nothing is on its way. */
  get empty(): boolean {
    // A form that is being filled in is something, and was swept away by what is put out on an empty bench.
    const { subject, reaction, comparison, combination, simulation, real, pair, trial, yard, mix, form, looking } = this.#state;
    return [mix, subject, reaction, comparison, combination, simulation, real, pair, trial, yard, form, looking].every((one) => one === null);
  }
  /** Put away. Whatever was still being looked up is no longer wanted. */
  clear(): void {
    this.#turn += 1;
    this.#set({ ...NOTHING });
  }
  /** Something that was kept, put back as it was. */
  restore(it: { readonly subject: Subject; readonly change: Change | null } | { readonly simulation: Simulation; readonly spelt: readonly string[]; readonly rule: string | null; readonly real: RealPlay | null; readonly scale: LabState['scale'] } | { readonly subjects: readonly Subject[] } | { readonly real: RealPlay } | { readonly pair: Pair }): void {
    this.#turn += 1;
    if ('pair' in it) this.#set({ ...AFRESH, pair: it.pair });
    else if ('subjects' in it) this.#set({ ...AFRESH, comparison: compare(it.subjects) });
    else if ('simulation' in it) this.#set({ ...AFRESH, simulation: { run: it.simulation, spelt: it.spelt, rule: it.rule }, real: it.real, scale: it.real === null ? 'atoms' : it.scale });
    else if ('real' in it) this.#set({ ...AFRESH, real: it.real, scale: 'life' });
    else {
      const { subject, change } = it;
      this.#set({ ...AFRESH, subject, change });
      if (subject.facts === null) void this.facts(subject).then((full) => { if (this.#state.subject === subject) this.#set({ subject: full }); }).catch(() => undefined);
    }
  }
  /** The same two in the same box, from the beginning. */
  again(ways?: Ways): Simulation | null {
    const { simulation, real } = this.#state;
    if (simulation === null) return null;
    this.#turn += 1;
    const { plan } = simulation.run;
    const run = this.#simulate(ways === undefined ? plan : planFor(plan.guest, plan.medium, howOf(ways)));
    this.#set({ simulation: { ...simulation, run }, real, trial: this.#state.trial, yard: this.#state.yard, mix: this.#state.mix, scale: 'atoms', error: null });
    return run;
  }
  /** When whatever is being looked up has been, or has failed to be. */
  found(most: number): Promise<void> {
    if (this.#state.looking === null) return Promise.resolve();
    return new Promise((done) => {
      const stop = () => { clearTimeout(timer); off(); done(); };
      const timer = setTimeout(stop, most);
      const off = this.subscribe(() => { if (this.#state.looking === null) stop(); });
    });
  }
  /**
   * The same in real life: minutes and not picoseconds. Null when there is nothing
   * honest to go by, and then the screen is left as it was.
   */
  live(put: string, into: string, given: Partial<Conditions> = {}): RealPlay | null {
    const play = RealPlay.of(put, into, given);
    if (play === null) return null;
    this.#turn += 1;
    this.#set({ subject: null, reaction: null, comparison: null, change: null, combination: null, simulation: null, looking: null, error: null, real: play, scale: 'life' });
    return play;
  }
  /**
   * The same, and what is not kept here is looked up first. Not waited for longer
   * than anybody would: whatever comes after that is there for the next time.
   */
  async liveSoon(put: string, into: string, given: Partial<Conditions> = {}, most = 9_000): Promise<RealPlay | null> {
    const now = this.live(put, into, given);
    if (now !== null) return now;
    const turn = this.#turn;
    const missing = [put, into].filter((one) => unknown(one));
    if (missing.length === 0 || this.#transport.unavailableReason() !== null) return null;
    const asked = Promise.all(missing.map(async (one) => { const record = await this.#pubchem.asSubstance(one).catch(() => null); const it = record === null ? null : matterFrom(record, one); if (it !== null) learn(one, it); }));
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([asked, new Promise((done) => { timer = setTimeout(done, most); })]).finally(() => clearTimeout(timer));
    // Something else was opened meanwhile, and that is what they want to see.
    return turn === this.#turn ? this.live(put, into, given) : null;
  }

  /* ---------------- how strong it is, and the weather ---------------- */

  readonly #chain = (chain: Chain): Promise<Molecule> => this.#builder.molecule(chain.smiles, chain.name);
  /** Of whichever thing on the bench has a strength. The same one goes on, with the weather it was in. */
  #trialFor({ subject, change, simulation, real, trial, comparison, combination, pair, mix }: LabState): Trial | null {
    if (mix !== null) return mix.blend.dry === null ? null : trial?.material === mix.blend.dry ? trial : new Trial(mix.blend.dry, { thick: mix.asked.wants.thick });
    if (pair !== null || comparison !== null || combination !== null || change?.to != null) return null;
    const names = simulation !== null ? [simulation.run.plan.guest.name, simulation.run.plan.medium.name] : real !== null ? [...real.names] : subject !== null ? [subject.title] : [];
    const material = names.map(materialNamed).find((one) => one !== null) ?? null;
    if (material === null) return null;
    // Its atoms are only now being shown, or it has been opened by its name after.
    const goesOn = simulation === null || (real !== null && real === this.#state.real);
    return trial?.material === material && goesOn ? trial : new Trial(material, simulation !== null && /^water$/i.test(simulation.run.plan.medium.name) && material.wet > 0.1 ? { wet: true } : {});
  }
  /** Something put outside. What is on the bench already stays, where it is of that. Null where nothing is known of its strength. */
  outside(name: string | null, given: Partial<Weather> = {}): Trial | null {
    const material = name === null ? this.#state.trial?.material ?? null : materialNamed(name);
    if (material === null) return null;
    if (this.#state.trial?.material !== material) {
      const trial = new Trial(material, given);
      // One of the things on the bench is tested where it is. Anything else has the bench to itself.
      if (this.#benchNames(this.#state).some((one) => materialNamed(one) === material)) { this.#still(); this.#set({ trial, yard: null, scale: 'world' }); }
      else { this.#turn += 1; this.#set({ ...NOTHING, trial, scale: 'world' }); }
    }
    else { if (Object.keys(given).length > 0) this.#state.trial.change(given); void this.lookAt('world'); }
    this.pull();
    return this.#state.trial;
  }
  /** Whatever runs by itself is held while something else is looked at. */
  #still(): void { const { simulation, reaction, real } = this.#state; if (simulation?.run.phase === 'running') simulation.run.pause(); reaction?.play.pause(); real?.pause(); }
  #benchNames({ subject, change, simulation, reaction, real, comparison, combination, pair, mix }: LabState): string[] {
    const all = mix !== null ? mix.asked.ingredients.map((one) => one.name) : pair !== null ? [...(pair.left.names ?? []), ...(pair.right.names ?? [])]
      : simulation !== null ? [simulation.run.plan.guest.name, simulation.run.plan.medium.name]
        : reaction !== null ? [...reaction.of.products, ...reaction.of.reactants].map(({ of }) => of.name)
          : comparison !== null ? comparison.subjects.map((one) => one.title)
            : combination !== null ? combination.elements.map((one) => one.name)
              : real !== null ? [...real.names]
                : subject !== null && change?.to == null ? [subject.title] : [];
    return [...new Map(all.map((one) => [one.toLowerCase(), one])).values()];
  }
  /** What the two of them make in the glass, where the one goes into the other. */
  #mix({ simulation, real, mix }: LabState): Liquid | null {
    if (mix !== null) return mix.blend.dry === null ? mix.blend.spill : null;
    const names = simulation !== null ? [simulation.run.plan.guest.name, simulation.run.plan.medium.name] : real !== null ? real.names : null;
    if (names === null) return null;
    const [a, b] = names.map((one) => (materialNamed(one) === null ? profileKept(one) : null));
    return a == null || b == null || typeof a === 'string' || typeof b === 'string' ? null : mixed(a, b, real?.it.how.grams, real?.it.how.ml);
  }
  #yardFor(now: LabState): Yard | null {
    const mix = this.#mix(now);
    const profile = mix ?? this.#benchNames(now).map(profileKept).find((one): one is Profile => one !== null && typeof one !== 'string') ?? null;
    if (profile === null || now.change?.to != null) return null;
    const { yard } = this.#state;
    return yard?.profile.name === profile.name && (now.simulation === null || (now.real !== null && now.real === this.#state.real)) ? yard : new Yard(profile);
  }
  /** Everything of what is open that can be put outside, the whole of it first. */
  get testables(): readonly string[] {
    const mix = this.#mix(this.#state);
    const { mix: made } = this.#state;
    return [...(made?.blend.dry == null ? [] : [made.name]), ...(made?.blend.spill == null ? [] : [made.blend.spill.name]), ...(mix === null || made !== null ? [] : [mix.name]), ...this.#benchNames(this.#state)];
  }
  /** What is being tested now, by the name it goes by. */
  get tested(): string | null { return this.#state.trial?.material.name ?? this.#state.yard?.profile.name ?? null; }
  #place(profile: Profile, how: Partial<Air>, asked: string): Yard {
    const same = (one: string) => [profile.name, asked].some((name) => name.toLowerCase() === one.toLowerCase());
    const { yard } = this.#state;
    if (yard !== null && yard.profile.name === profile.name) { if (Object.keys(how).length > 0) yard.change(how); this.#still(); this.#set({ scale: 'world' }); yard.play(); return yard; }
    const made = new Yard(profile, how);
    if (this.testables.some(same)) { this.#still(); this.#set({ yard: made, trial: null, scale: 'world' }); }
    else { this.#turn += 1; this.#set({ ...NOTHING, yard: made, scale: 'world' }); }
    made.play();
    return made;
  }
  /**
   * Anything whatever put to the test, with its size and the weather if they are
   * said. Null when it is, and otherwise why not. What is kept here comes first,
   * then what has been measured and can be looked up, and last a guess, which is
   * said to be one.
   */
  async test(words: string): Promise<string | null> {
    const asked = words.trim().replace(/[?.!]+$/, '').replace(/^(?:please )?(?:test|try|simulate|how strong (?:is|are)) /i, '');
    const { mix: made } = this.#state;
    if (made !== null && made.blend.dry !== null && made.name.toLowerCase() === words.trim().toLowerCase()) { this.#still(); this.#set({ trial: new Trial(made.blend.dry, { thick: made.asked.wants.thick }), yard: null, scale: 'world' }); this.pull(); return null; }
    if (made !== null && made.blend.spill !== null && made.blend.spill.name.toLowerCase() === words.trim().toLowerCase()) { this.#place(made.blend.spill, {}, words); return null; }
    const mix = this.#mix(this.#state);
    if (mix !== null && mix.name.toLowerCase() === asked.toLowerCase()) { this.#place(mix, {}, asked); return null; }
    const volume = /(?<![\w.])(\d+(?:\.\d+)?) ?(ml|millilit(?:re|er)s?|l|lit(?:re|er)s?)\b(?: of)?/i.exec(asked);
    const whole = (volume === null ? asked : asked.replace(volume[0], ' ')).replace(/\s+/g, ' ').trim();
    // "Ice cream in the sun" has ice in it, and is not about frost: what is known by name comes first, and the weather is what is left.
    const named = namedIn(whole, (one) => materialNamed(one) !== null || profileKept(one) !== null);
    const { given, rest: left_ } = weatherIn(named?.rest ?? whole);
    const rest = named?.name ?? bared(left_);
    const turn = this.#turn;
    const plain = (rest === '' ? asked : rest).replace(/^(?:(?:an? |the |some |of |my |your )+)/i, '').trim();
    const names = [...new Set([...(named === null ? [asked] : []), rest, plain].flatMap((name) => [name, mended(name) ?? name]))].filter((one) => one !== '');
    const air: Partial<Air> = { ...(given.wind === undefined ? {} : { wind: given.wind }), ...(given.celsius === undefined ? {} : { celsius: given.celsius }), ...(given.wet === undefined ? {} : { wet: given.wet }), ...(volume !== null ? { amount: Number(volume[1]) * (/^m/i.test(volume[2] ?? '') ? 1 : 1_000) } : given.load === undefined ? {} : { amount: given.load * 1_000 }) };
    const litres = (one: Profile): Partial<Air> => (one.kind === 'gas' && volume !== null ? { ...air, amount: Number(volume[1]) * (/^m/i.test(volume[2] ?? '') ? 0.001 : 1) } : one.kind === 'thing' ? { ...air, amount: 1 } : air);
    // What is known by the very words that were used comes before anything that is only spelt like it.
    for (const one of names) {
      if (materialNamed(one) !== null) { this.outside(one, given); return null; }
      const kept = profileKept(one);
      if (typeof kept === 'string') return kept;
      if (kept !== null) { this.#place(kept, litres(kept), one); return null; }
    }
    // Rubber cement, or acetone/heptane: known by what is in it.
    const inside = partsKept(plain);
    if (inside !== null && typeof inside !== 'string' && inside.parts.length > 1 && this.#benchNames(this.#state).some((one) => one.toLowerCase() === plain.toLowerCase())) {
      // It is part of what is open, which stays as it is.
      const made_ = await this.forecast({ ingredients: [{ name: plain, amount: 100 }], wants: NO_WANTS });
      if (typeof made_ === 'string') return made_;
      const { dry, spill } = made_.blend;
      if (dry !== null) { this.#still(); this.#set({ trial: new Trial({ ...dry, name: plain }, given), yard: null, scale: 'world' }); this.pull(); return null; }
      if (spill !== null) { this.#place({ ...spill, name: plain }, air, plain); return null; }
    }
    if (inside !== null && typeof inside !== 'string' && inside.parts.length > 1) { const why = await this.start({ ingredients: [{ name: plain, amount: 100 }], wants: NO_WANTS }, false); if (why === null) { await this.lookAt('world'); } return why; }
    const found = await this.#profileOf(plain);
    if (typeof found === 'string') return found;
    // Something else was opened while it was being looked up.
    if (turn !== this.#turn) return null;
    if (found === null) return `I could not find anything out about \u201c${plain}\u201d, so there is nothing honest to test. Is it something that could be put outside? Try another name for it.`;
    if ('strength' in found) this.outside(plain, given); else this.#place(found, litres(found), plain);
    return null;
  }
  async #profileOf(name: string): Promise<Profile | Material | string | null> {
    const told = concern(name);
    if (told !== null) return `${name} is ${told}, so I will not test it.`;
    const chemical = /\d|acid|(?:ine|ane|ene|yne|ol|al|one|ate|ite|ide|ose|ium|yl|ether|ester|oxide)$/i.test(name) || this.#state.subject?.title.toLowerCase() === name.toLowerCase() || readSpecies(name) !== null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const within = <T>(it: Promise<T>, most: number): Promise<T | null> => Promise.race([it.catch(() => null), new Promise<null>((done) => { timer = setTimeout(() => done(null), most); })]).finally(() => clearTimeout(timer));
    const record = this.#transport.unavailableReason() !== null ? null : await within(this.#pubchem.asSubstance(name), 12_000);
    // "Dragon" is a weedkiller there, and that is not what anybody meant.
    if (record !== null && (chemical || record.title.toLowerCase() === name.toLowerCase())) { const it = profileFrom(record, name); if (it !== null) return it; }
    const strong = /fib(?:re|er)|alloy|steel|plastic|rope|thread|cloth|fabric|composite|polymer|metal|resin/i.test(name);
    if (strong) { const it = await within(this.strengthOf(name), 15_000); if (it !== null) return it; }
    const guess = this.#guess === undefined ? null : await within(this.#guess(name), 20_000);
    const made = guess === null ? null : profileGuessed(name, guess);
    if (made !== null) return made;
    return strong ? null : within(this.strengthOf(name), 15_000);
  }
  /* ---------------- several things put together ---------------- */

  /** What is asked before it is mixed. What was open stays, until it is begun. */
  ask(asked: Asked | null): void { this.#set({ form: asked, error: null }); }
  /** With what is on the bench, or with nothing yet. */
  askFromBench(): void { const { mix } = this.#state; this.ask(mix !== null ? mix.asked : askedFor(this.#benchNames(this.#state).slice(0, MOST_INGREDIENTS))); }
  /** Every ingredient looked up that is not known here. Why not, where one of them cannot go in. */
  async #gather(asked: Asked): Promise<{ parts: Record<string, readonly Part[]>; took: string[] } | string> {
    const parts: Record<string, readonly Part[]> = {};
    const took: string[] = [];
    for (const { name } of asked.ingredients) {
      const key = name.toLowerCase();
      const known = partsKept(name) ?? partsKept(mended(name) ?? name);
      if (typeof known === 'string') return known;
      if (known !== null) { parts[key] = known.parts; if (known.says !== null) took.push(known.says); continue; }
      const found = await this.#profileOf(name);
      if (typeof found === 'string') return found;
      if (found === null) return `I could not find out what \u201c${name}\u201d is, so I can\u2019t say what it would do in there. Try another name for it, or what it is made of.`;
      const part = 'strength' in found ? { name: found.name, share: 1, kind: 'solid' as const, material: found } : asPart(found, 1);
      if (typeof part === 'string') return part;
      parts[key] = [part];
    }
    return { parts, took };
  }
  /** What would come of it, without putting it on the bench. Why not, where it cannot be. */
  async forecast(wanted: Asked): Promise<Mix | string> {
    const asked = soundly(wanted);
    if (typeof asked === 'string') return asked;
    const got = await this.#gather(asked);
    if (typeof got === 'string') return got;
    return forbidden(asked.ingredients.map((one) => one.name), Object.values(got.parts).flat()) ?? new Mix(asked, got.parts, got.took);
  }
  /** What was asked for on the form, begun. Null when it is, and otherwise why not. */
  async start(wanted: Asked, atoms = true): Promise<string | null> {
    const asked = soundly(wanted);
    if (typeof asked === 'string') return asked;
    const turn = (this.#turn += 1);
    const got = await this.#gather(asked);
    if (typeof got === 'string') return got;
    const no = forbidden(asked.ingredients.map((one) => one.name), Object.values(got.parts).flat());
    if (no !== null) return no;
    if (turn !== this.#turn) return null;
    const mix = new Mix(asked, got.parts, got.took);
    const { ingredients: [a, b], ingredients } = asked;
    const real = ingredients.length === 2 ? RealPlay.of(mended(a!.name) ?? a!.name, mended(b!.name) ?? b!.name, { grams: a!.amount, ml: b!.amount, ...glassOf(asked.how) }) : null;
    this.#set({ ...AFRESH, mix, form: null, real, scale: 'mix' });
    mix.play();
    if (atoms) { void this.#atomsOf(mix); this.pull(); }
    return null;
  }
  /** Its atoms, where there are two things in it that can be followed. Why not is said beside it. */
  async #atomsOf(mix: Mix): Promise<void> {
    if (mix.atoms === 'coming') return;
    mix.tellAtoms('coming');
    try {
      const places = { look: (name: string) => this.look(name), here: (name: string) => this.here(name), builder: this.#builder, ...(this.#standIn === undefined ? {} : { standIn: this.#standIn }) };
      const { guest, medium, left } = await asAtoms(mix.blend.parts, { smiles: (smiles, name) => this.#builder.molecule(smiles, name), find: async (name) => (await find(name, places)).substance });
      const run = this.#simulate(planFor(guest, medium, howOf(mix.asked.how)));
      if (this.#state.mix !== mix) { run.end(); return; }
      const { real, trial, yard, scale } = this.#state;
      this.#set({ simulation: { run, spelt: [], rule: null }, mix, real, trial, yard, scale, form: this.#state.form });
      mix.tellAtoms(left.length === 0 ? null : `The box of atoms leaves out the ${left.join(' and ').toLowerCase()}.`);
    } catch (error) { mix.tellAtoms(`Its atoms can\u2019t be shown: ${error instanceof Error ? error.message : String(error)}`); }
  }
  /** One that was kept, as it was. Nothing is looked up again. */
  mixed({ asked, parts }: KeptMix, scale: LabState['scale'] = 'mix'): void {
    this.#turn += 1;
    const mix = new Mix(asked, parts);
    this.#set({ ...AFRESH, mix, form: null, scale: scale === 'world' ? 'world' : 'mix' });
  }
  /** Put back outside as it was left. */
  placed({ profile, how, open }: KeptYard): void {
    if (!isProfile(profile)) return;
    const yard = new Yard(profile, how);
    if (this.empty) { this.#turn += 1; this.#set({ ...NOTHING, yard, scale: 'world' }); } else this.#set({ yard, trial: null, scale: open ? 'world' : this.#state.scale });
  }
  /** Its chain pulled apart, on a thread of its own. Nothing happens where there is none, or where that is done. */
  pull(again = false): PullTest | null { return this.#state.trial?.begin(this.#chain, again, this.#puller) ?? null; }
  /** What the mix dries to, pulled, or with weights hung from it. Null, or why not. */
  async testMix(view: 'stretch' | 'hang'): Promise<string | null> {
    const { mix } = this.#state;
    if (mix === null || mix.blend.dry === null) return 'There is nothing in it that holds together, so nothing can be hung from it.';
    const why = await this.test(mix.name);
    const { trial } = this.#state;
    if (why !== null || trial === null) return why;
    trial.look(view);
    if (view === 'stretch') trial.stretch();
    return null;
  }
  /** Put back with what was kept of it. */
  outdoors(kept: Kept): void {
    const had = this.#state.trial;
    if (had === null || had.material.name !== kept.name) { const material = materialNamed(kept.name); if (material === null || !this.empty && had === null) return; if (had === null) { this.#turn += 1; this.#set({ ...NOTHING, trial: new Trial(material), scale: 'world' }); } else return; }
    const trial = this.#state.trial!;
    trial.keep(kept.pulled, this.#chain);
    trial.change(kept.how);
    if (typeof kept.hung === 'number' && kept.hung > 0) { trial.hang(kept.hung); trial.look('hang'); }
    this.#set({ scale: kept.open ? 'world' : this.#state.scale });
  }
  /** Looked up, where nothing is kept of it here. Null when two pages do not agree, or there is no looking. */
  async strengthOf(name: string): Promise<Material | null> {
    const had = materialNamed(name);
    if (had !== null || this.#research === undefined || concern(name) !== null) return had;
    const found = await this.#research.search(`${name} tensile strength MPa elongation at break density`).catch(() => null);
    if (found === null) return null;
    const pages = new Map(found.pages.map((page) => [page.url, page.text]));
    const it = materialFrom(name, found.results.map((one) => ({ title: one.title, url: one.url, text: pages.get(one.url) ?? one.snippet })));
    if (it !== null) learnMaterial(name, it);
    return it;
  }
  /**
   * Whether something that looks like a slip of the pen is the name of something
   * else. Sucralose is not sucrose spelt badly.
   */
  async isReal(name: string, most = 2_500): Promise<boolean> {
    if (this.#transport.unavailableReason() !== null) return false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([this.#pubchem.find(name).then((one) => one !== null).catch(() => false), new Promise<boolean>((done) => { timer = setTimeout(() => done(false), most); })]).finally(() => clearTimeout(timer));
  }
  /** From the one to the other. The atoms are only set going once somebody wants to see them. */
  async lookAt(scale: LabState['scale']): Promise<void> {
    const { real, simulation, reaction, subject, trial, mix } = this.#state;
    if (scale === 'mix') { if (mix !== null) { this.#still(); trial?.pause(); this.#state.yard?.pause(); this.#set({ scale }); mix.play(); } return; }
    mix?.pause();
    if (scale === 'world' && trial === null && this.#state.yard !== null) { this.#still(); this.#set({ scale }); this.#state.yard.play(); return; }
    if (scale === 'world') { if (trial !== null) { if (simulation?.run.phase === 'running') simulation.run.pause(); reaction?.play.pause(); real?.pause(); this.#set({ scale }); this.pull(); } return; }
    trial?.pause();
    this.#state.yard?.pause();
    if (scale === 'atoms' && mix !== null) { this.#set({ scale }); if (simulation === null) await this.#atomsOf(mix); return; }
    if (scale === 'atoms' && this.#state.yard !== null && subject === null && real === null && simulation === null && reaction === null && this.#state.comparison === null) { await this.open(this.#state.yard.profile.name).catch(() => undefined); return; }
    if (scale === 'atoms' && trial?.chain != null && subject === null && real === null && simulation === null && reaction === null) { await this.open(trial.chain.name).catch(() => undefined); return; }
    if (subject !== null && scale === 'atoms') return this.#set({ scale });
    if (scale === 'life') { if (real !== null) { if (simulation?.run.phase === 'running') simulation.run.pause(); reaction?.play.pause(); this.#set({ scale }); } return; }
    real?.pause();
    if (simulation !== null || reaction !== null || real === null) return this.#set({ scale });
    const { put, into } = real.it;
    const [a, b] = [readSpecies(put), readSpecies(into)];
    const rule = a === null || b === null ? null : react(`${put} + ${into}`, [a, b], []);
    try {
      if (rule?.verdict === 'established') await this.react(`${put} + ${into}`, true, real);
      else await this.simulate(put, into, rule?.why ?? null, real);
    } catch {
      // It says why it cannot, and the glass is still there to be looked at.
      if (this.#state.real === real) this.#set({ scale: 'life' });
    }
  }
  /** One particular use looked into, of something that need not be on the screen. */
  async assess(subject: Subject, words: string, judge?: Judge): Promise<Assessment> {
    const cloud = this.#state.electrons;
    const answer = cloud !== null && cloud.molecule === subject.molecule ? cloud.answer : null;
    const [top, next] = answer === null ? [undefined, undefined] : [answer.levels[answer.filled - 1], answer.levels[answer.filled]];
    return assess(await this.soon(subject, 2_500), words, this.#papers, top === undefined || next === undefined ? null : next.energy - top.energy, judge);
  }
  /** Everything it is used for. */
  async uses(subject: Subject): Promise<Overview> {
    return overview(await this.soon(subject, 2_500), this.#papers);
  }
  /**
   * What the usual look at a compound leaves out: measurements from NIST, what it
   * is being studied for, and what becomes of it outdoors. Only for when everything
   * is asked for, since it is several more questions to other people's computers.
   */
  async profile(subject: Subject): Promise<Subject> {
    const full = await this.soon(subject, 3_000);
    if (this.#transport.unavailableReason() !== null || full.facts === null) return full;
    const none = (): Fact[] => [];
    const [measured, papers, outside] = await Promise.all([
      full.element !== null || chainNamed(full.title) !== null ? none() : nist(this.#transport, { inchikey: full.compound?.inchikey ?? null, name: namesOf(full)[0] ?? full.title }).catch(none),
      this.#papers.reviews(namesOf(full)).then((all) => all.papers.filter((one) => one.part !== 'about it as a problem').slice(0, 3).map((one): Fact => ({ what: 'Being studied for', value: `${one.says} (${one.by} ${one.where}, ${one.year})`, source: { origin: 'database', name: one.title.length > 70 ? `${one.title.slice(0, 69)}\u2026` : one.title, url: one.url } }))).catch(none),
      full.compound === null ? none() : this.#pubchem.outside(full.compound.cid).catch(none),
    ]);
    const has = new Set(full.facts.map((one) => `${one.what}|${one.source.name}`));
    return { ...full, facts: [...full.facts, ...[...measured, ...papers, ...outside].filter((one) => one.what === 'Being studied for' || !has.has(`${one.what}|${one.source.name}`))] };
  }
  /** As deep as things are being explained now. */
  get level(): Level {
    return this.#state.level ?? this.#usual.get();
  }
  /** From now on, for everything. */
  setLevel(level: Level): void {
    this.#usual.set(level);
    this.#set({ level: null });
  }
  /** What is on the bench explained, or what is named. Null where there is nothing there. */
  async explain(name: string | null, level: Level | null, everything = false): Promise<{ title: string; sections: Section[]; level: Level } | null> {
    if (name !== null) await this.soon(await this.open(name)).then((full) => { if (this.#state.subject?.title === full.title && this.#state.subject.facts === null && full.facts !== null) this.#set({ subject: full }); });
    if (everything && this.#state.subject !== null) { const was = this.#state.subject; const full = await this.profile(was); if (this.#state.subject?.molecule === was.molecule && this.#state.subject.title === was.title) this.#set({ subject: full }); }
    if (level !== null) this.#set({ level: level === this.#usual.get() ? null : level });
    const { subject, reaction, change } = this.#state;
    if (reaction !== null) return { title: 'That reaction', sections: explainReaction(reaction.of, this.level), level: this.level };
    if (subject === null) return null;
    // One with an atom exchanged is no longer the thing that the facts are about.
    if (change?.to != null) return { title: change.to.name, level: this.level, sections: explain({ title: change.to.name, molecule: change.to, element: null, compound: null, facts: [], concern: subject.concern }, this.level, this.#state.electrons?.answer ?? null) };
    return { title: subject.title, sections: explain(subject, this.level, this.#state.electrons?.answer ?? null), level: this.level };
  }

  #shown(): Molecule | null {
    return this.#state.change?.to ?? this.#state.subject?.molecule ?? null;
  }
  /** Where the electrons are, by solving for them. Of what is on the bench, unless another is named. */
  async electrons(name: string | null = null, which: 'charge' | 'highest' | 'lowest' = 'charge'): Promise<{ run: Electrons; title: string }> {
    if (name !== null) await this.open(this.here(name) === null ? mended(name) ?? name : name);
    const molecule = this.#shown();
    const why = molecule === null ? 'Open a molecule first, or say which.' : cannotSolve(molecule);
    if (molecule === null || why !== null) {
      this.#set({ error: why });
      throw new VictorError('VALIDATION_FAILED', why ?? '', { technical: 'electrons not solvable' });
    }
    const run = this.#state.electrons ?? this.#solve(molecule);
    if (run !== this.#state.electrons) this.#set({ electrons: run, error: null });
    if (which === 'charge' || run.phase === 'ready') run.show(which);
    else void run.settled().then((answer) => { if (answer !== null) run.show(which); });
    return { run, title: this.#state.subject?.title ?? molecule.name };
  }
  hideElectrons(): void {
    this.#set({ electrons: null });
  }

  /** One atom of what is on the bench exchanged for another. Nothing is fetched. */
  change(at: number, symbol: string): Change | null {
    const molecule = this.#state.subject?.molecule ?? null;
    if (molecule === null) return null;
    const made = swap(this.#state.change?.to ?? molecule, at, symbol);
    this.#set({ change: made.refused === null ? made : { ...made, from: this.#state.change?.from ?? molecule } });
    return made;
  }
  putBack(): void {
    this.#set({ change: null });
  }
  /** "Change the oxygen in water to sulfur". The molecule as well, when it is named. */
  async changeAsked(text: string): Promise<Change | null> {
    const asked = askedToChange(text);
    if (asked === null) return null;
    if (asked.molecule !== null) await this.open(asked.molecule);
    const molecule = this.#state.subject?.molecule ?? null;
    if (molecule === null) return null;
    const at = whichAtom(molecule, asked.was);
    if (at === null) {
      const refused = `There is no ${bySymbol(asked.was)?.name.toLowerCase() ?? asked.was} atom in ${this.#state.subject?.title ?? 'it'}.`;
      this.#set({ error: refused });
      return { from: molecule, to: null, at: -1, was: asked.was, now: asked.now, hydrogens: 0, lit: new Set(), refused, follows: [], source: SWAPPED };
    }
    return this.change(at, asked.now);
  }

  /**
   * Two things put in a box and left to move. Finding them can take a while;
   * after that it is on the screen, and goes on by itself.
   */
  async simulate(put: string, into: string, rule: string | null = null, keep: RealPlay | null = null, ways: Ways = {}): Promise<{ run: Simulation; spelt: readonly string[] }> {
    const turn = (this.#turn += 1);
    this.#set({ looking: `${put} and ${into}, to simulate them`, error: null });
    try {
      const places = { look: (name: string) => this.look(name), here: (name: string) => this.here(name), builder: this.#builder, ...(this.#standIn === undefined ? {} : { standIn: this.#standIn }) };
      const [a, b] = await Promise.all([find(put, places), find(into, places)]);
      if (a.substance.name === b.substance.name) throw new CannotSimulate(`That is ${a.substance.name.toLowerCase()} twice.`);
      const spelt = [a.spelt, b.spelt].filter((one) => one !== null);
      const run = this.#simulate(planFor(a.substance, b.substance, howOf(ways)));
      if (turn !== this.#turn) run.end();
      else {
        this.#set({ subject: null, reaction: null, comparison: null, change: null, combination: null, simulation: { run, spelt, rule }, looking: null, real: keep ?? RealPlay.of(mended(put) ?? put, mended(into) ?? into, glassOf(ways)), scale: 'atoms' });
        // At the same time, on another thread. Both are over in about a minute.
        this.pull();
      }
      return { run, spelt };
    } catch (error) {
      if (turn === this.#turn) this.#set({ looking: null, error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

  /**
   * What two elements could make, and which of those anybody has a record of.
   *
   * The arithmetic is here and instant. Whether each thing exists is PubChem's
   * to say, and it is asked afterwards, one formula at a time, so the list is
   * on the screen before the asking begins.
   */
  combineElements(one: Element, two: Element): Combination {
    const turn = (this.#turn += 1);
    const worked = combine(one, two);
    this.#set({ subject: null, reaction: null, comparison: null, change: null, combination: worked, looking: null, error: null });
    if (worked.candidates.length > 0 && this.#pubchem.unavailable() === null) void this.#verify(worked, turn);
    return worked;
  }
  async #verify(worked: Combination, turn: number): Promise<void> {
    const mine = () => turn === this.#turn && this.#state.combination?.elements === worked.elements;
    for (const { formula } of worked.candidates) {
      if (!mine()) return;
      this.#set({ combination: withStanding(this.#state.combination as Combination, formula, 'looking') });
      const found = await this.#pubchem.withFormula(formula).catch(() => undefined);
      if (!mine()) return;
      this.#set({
        combination: found === undefined
          ? withStanding(this.#state.combination as Combination, formula, 'could not ask')
          : found === null
            ? withStanding(this.#state.combination as Combination, formula, 'not in PubChem')
            : withStanding(this.#state.combination as Combination, formula, 'found', { cid: found.cid, title: found.title, url: found.url }),
      });
    }
  }

  /** Side by side at once from what is known, and again when PubChem has said its part. */
  async compare(names: readonly string[], show = true): Promise<Comparison> {
    const turn = show ? (this.#turn += 1) : -1;
    if (show) this.#set({ looking: names.join(' and '), error: null });
    try {
      if (names.length < 2) throw new VictorError('VALIDATION_FAILED', 'Which two? Name them, such as "compare methane and carbon dioxide".', { technical: 'fewer than two' });
      if (names.length > 4) throw new VictorError('VALIDATION_FAILED', 'Four at most can be read side by side.', { technical: 'more than four' });
      const subjects = await Promise.all(names.map((name) => this.look(name)));
      const first = compare(subjects);
      if (turn === this.#turn) {
        this.#set({ subject: null, reaction: null, change: null, combination: null, comparison: first, looking: null });
        if (subjects.some((one) => one.facts === null)) void Promise.all(subjects.map((one) => this.facts(one))).then((full) => {
          // The shapes stay the ones that are there, or they would all be come upon again.
          if (this.#state.comparison === first) this.#set({ comparison: { ...compare(full), molecules: first.molecules, only: first.only } });
        });
      }
      return first;
    } catch (error) {
      if (turn === this.#turn) this.#set({ looking: null, error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }
  /** What there is without asking anybody. Null for what would have to be looked up. */
  here(name: string): Subject | null {
    const said = name.trim().replace(/^(?:an? |the )/i, '');
    const element = findElement(said);
    if (element !== undefined && !/^\d+$/.test(said)) return this.element(element);
    const sample = this.#sample(said);
    if (sample !== null) return sample;
    const known = readSpecies(said);
    if (known === null) return null;
    const by = known.ions === null ? this.#sample(known.formula) : null;
    if (by !== null) return by;
    const crystal = known.ions === null ? null : crystalOf(known.counts, known.name);
    if (crystal === null) return null;
    const online = this.#pubchem.unavailable() === null;
    return { title: known.name.charAt(0).toUpperCase() + known.name.slice(1), element: null, compound: null, facts: online ? null : [], concern: null, molecule: crystal, ...(online ? { ask: known.name } : {}) };
  }

  /**
   * What becomes of them. All of it is worked out here, so there is an answer at
   * once; only a name that is not known here has to be looked up first.
   */
  async react(words: string, show = true, keep: RealPlay | null = null): Promise<Reaction> {
    const turn = show ? (this.#turn += 1) : -1;
    if (show) this.#set({ looking: words, error: null });
    try {
      const found = await Promise.all(sidesOf(words).map((side) => Promise.all(side.map((one) => this.#species(one)))));
      const [left = [], right = []] = found;
      if (left.length === 0) throw new VictorError('VALIDATION_FAILED', 'Which substances? Write them with a plus between, such as "sodium + water".', { technical: 'no reactants' });
      const reaction = react(words, left, right);
      const scene = turn === this.#turn ? sceneOf(reaction) : null;
      if (turn === this.#turn) this.#set({ subject: null, comparison: null, change: null, combination: null, reaction: { of: reaction, scene, play: new ReactionPlay(reaction, scene) }, looking: null, real: keep ?? (left.length === 2 && right.length === 0 ? RealPlay.of(...(sidesOf(words)[0].map((one) => mended(one) ?? one) as [string, string])) : null), scale: 'atoms' });
      return reaction;
    } catch (error) {
      if (turn === this.#turn) this.#set({ looking: null, error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }
  async #species(name: string): Promise<Species> {
    const here = readSpecies(name);
    if (here !== null) return here;
    const compound = this.#pubchem.unavailable() === null ? await this.#pubchem.find(name) : null;
    const counts = compound === null ? undefined : readFormula(compound.formula)?.counts;
    if (compound === null || counts === undefined) throw new VictorError('NOT_FOUND', `I do not know a substance called "${name}".`, { technical: 'not a species' });
    return { ...(readSpecies(compound.formula) ?? { ions: null, state: null }), formula: compound.formula.replace(/[+-]\d*$/, ''), name: compound.title.toLowerCase(), counts, charge: compound.charge };
  }

  /** Put it on the bench, and fetch the rest about it afterwards. */
  async open(words: string): Promise<Subject> {
    const turn = (this.#turn += 1);
    this.#set({ looking: words, error: null });
    try {
      const subject = await this.look(words);
      // Something else was asked for meanwhile, and that is what is wanted.
      if (turn === this.#turn) {
        this.#set({ subject, reaction: null, comparison: null, change: null, combination: null, looking: null });
        void this.facts(subject).then((full) => {
          if (this.#state.subject === subject) this.#set({ subject: full });
        });
      }
      return subject;
    } catch (error) {
      if (turn === this.#turn) this.#set({ looking: null, error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

  /** Find it without showing it. */
  async look(words: string): Promise<Subject> {
    const said = words.trim().replace(/[.?!]+$/, '').replace(/^(?:the )?(?:(?:3d )?(?:molecular )?(?:structure|model|molecule) of )?(?:an? |the )?/i, '').trim();
    if (said === '') throw new VictorError('VALIDATION_FAILED', 'Which molecule or element?', { technical: 'empty name' });
    const element = findElement(said);
    if (element !== undefined) return this.element(element);
    const protein = /^(?:pdb[ :]*)([1-9][a-z0-9]{3})$/i.exec(said)?.[1];
    if (protein !== undefined) return this.#protein(protein.toUpperCase());

    // One that is kept here is shown at once, and PubChem asked about it after.
    const kept = this.here(said);
    if (kept !== null) return kept;
    const chain = chainNamed(said);
    if (chain !== null) {
      const source: Fact['source'] = { origin: 'theory', name: 'general reference, written for Victor' };
      return { title: chain.name, element: null, compound: null, concern: null, molecule: { ...(await this.#builder.molecule(chain.smiles, chain.name)) }, facts: [{ what: 'Description', value: chain.what, source }, { what: 'In water', value: chain.wet, source }], uses: [{ what: 'Used for', value: chain.uses, source }], trouble: `The whole of it is not one molecule. Shown is ${chain.piece}.` };
    }
    const formula = readFormula(said);
    if (this.#pubchem.unavailable() !== null) return this.#kept(said, formula?.counts ?? null);
    /*
      ChEBI is asked at the same time, not after.
      Everything PubChem's compounds do not have is something ChEBI might, and
      waiting out PubChem's retries first put nine seconds in front of every
      answer about xanthan gum. Formulas are not sent: ChEBI searches by name.
    */
    const elsewhere = formula === null ? this.#chebi.find(said).catch(() => null) : Promise.resolve(null);
    let compound: Compound | null = null;
    let busy: string | null = null;
    try {
      compound = await this.#pubchem.find(said) ?? (formula === null || formula.counts.size + [...formula.counts.values()].reduce((a, b) => a + b, 0) < 3 ? null : await this.#pubchem.withFormula(said));
    } catch (error) {
      // No internet is no reason not to show what is here already, and PubChem
      // being busy is no reason not to ask anybody else.
      try { return this.#kept(said, formula?.counts ?? null); } catch { /* then the others */ }
      busy = error instanceof Error ? error.message : String(error);
    }
    if (compound === null) return this.#elsewhere(said, busy, await elsewhere);
    const title = compound.title;
    const base = { title, element: null, compound, facts: null, concern: concern(said, title, compound.iupac ?? undefined, compound.formula) };
    const counts = readFormula(compound.formula)?.counts;
    const crystal = counts === undefined || counts.size > 2 || counts.size < 2 ? null : crystalOf(counts, title);
    if (crystal !== null) return { ...base, molecule: crystal };
    const deep = await this.#pubchem.structure(compound.cid, true);
    if (deep !== null) return { ...base, molecule: readSdf(deep, title, { ...PUBCHEM_3D, url: compound.url }) };
    // Nobody has a shape for it, so one is worked out from how its atoms are joined.
    if (compound.smiles !== null) {
      try {
        return { ...base, molecule: await this.#builder.molecule(compound.smiles, title, compound.url), trouble: 'PubChem has no measured or computed shape for this one, so I worked one out here.' };
      } catch {
        // Then the flat drawing, which at least says what is joined to what.
      }
    }
    const drawn = await this.#pubchem.structure(compound.cid, false);
    if (drawn === null) return { ...base, molecule: null, trouble: 'PubChem has a record of this but no structure.' };
    const flat = readSdf(drawn, title, { origin: 'database', name: 'PubChem 2D drawing', url: compound.url, note: 'No 3D shape is known for this one, so this is the flat drawing. Its angles and lengths mean nothing.' });
    return { ...base, molecule: { ...flat, flat: true } };
  }

  /**
   * What PubChem's compounds do not have.
   *
   * Xanthan gum, guar gum, carrageenan and the like are not one molecule, so
   * they have no compound record at all. ChEBI keeps them, and after that the
   * open web, which is read for what the thing is and never for a structure.
   */
  async #elsewhere(said: string, busy: string | null = null, found: ChebiEntry | null = null): Promise<Subject> {
    const entry = found ?? (await this.#chebi.find(said).catch(() => null));
    if (entry !== null) {
      // A bare entry is a name and nothing else, which tells nobody anything.
      // Then the web is read as well, for what the thing is and is used for.
      const thin = entry.definition === null && entry.uses.length === 0;
      const also = thin ? (await this.#web(said))?.facts ?? [] : [];
      const facts = [...chebiFacts(entry), ...also];
      const base: Subject = { title: entry.name.charAt(0).toUpperCase() + entry.name.slice(1), element: null, compound: null, chebi: entry, molecule: null, facts, uses: facts.filter((one) => one.what === 'Used for'), concern: concern(said, entry.name, entry.formula ?? undefined) };
      if (entry.smiles === null) return { ...base, trouble: `ChEBI knows ${entry.name}, but holds no structure for it. Things like this are often a mixture, or a chain that goes on and on, so there is no one molecule to draw.` };
      try {
        return { ...base, molecule: await this.#builder.molecule(entry.smiles, entry.name, entry.url) };
      } catch (error) {
        return { ...base, trouble: `I could not work a shape out for it: ${error instanceof Error ? error.message : String(error)}` };
      }
    }
    const read = await this.#web(said);
    if (read !== null) return busy === null ? read : { ...read, trouble: `${busy} ${read.trouble ?? ''}`.trim() };
    if (busy !== null) throw new VictorError('PROVIDER_UNREACHABLE', busy, { technical: 'PubChem busy, and nobody else had it' });
    throw new VictorError('NOT_FOUND', `Neither PubChem nor ChEBI has anything called "${said}", and I found nothing on the web either. That does not prove there is none, but I will not make one up.`, { technical: 'not found anywhere' });
  }

  /** The open web, for what a thing is when no chemical database has it. */
  async #web(said: string): Promise<Subject | null> {
    if (this.#research === undefined) return null;
    const finding = await this.#research.search(`${said} chemical compound what it is used for`).catch(() => null);
    const results = finding?.results.slice(0, 3) ?? [];
    if (results.length === 0) return null;
    const facts: Fact[] = results.map((one) => ({ what: 'From the web', value: one.snippet.slice(0, 400), source: { origin: 'database', name: one.provider, url: one.url, note: `"${one.title}". Written by other people, and not a chemical database.` } }));
    return {
      title: said.charAt(0).toUpperCase() + said.slice(1), element: null, compound: null, molecule: null, facts, uses: [], concern: concern(said),
      trouble: 'No chemical database I use has this, so there is no structure and no measured figures. What is below was read on the web, and is somebody else\'s writing rather than a record.',
    };
  }

  element(element: Element): Subject {
    const molecule = formOf(element.symbol);
    return { title: element.name, element, compound: null, molecule, facts: [], concern: null, ...(molecule === null ? { trouble: `I have no measured structure of ${element.name.toLowerCase()} to show, so there is only its data.` } : {}) };
  }

  #sample(said: string): Subject | null {
    const words = said.toLowerCase();
    const one = SAMPLES.find((each) => each.name.toLowerCase() === words || each.formula === said || (each.formula.toLowerCase() === words && /\d/.test(words)) || each.also.includes(words))
      ?? MORE.find((each) => each.name.toLowerCase() === words || each.also.includes(words));
    if (one === undefined) return null;
    const online = this.#pubchem.unavailable() === null;
    return { title: one.name, element: null, compound: null, facts: online ? null : [], concern: null, molecule: readSdf(one.sdf, one.name, { ...PUBCHEM_3D, url: `https://pubchem.ncbi.nlm.nih.gov/compound/${one.cid}` }), ...(online ? { ask: one.name } : {}) };
  }

  #kept(said: string, counts: ReadonlyMap<string, number> | null): Subject {
    const crystal = counts !== null && counts.size === 2 ? crystalOf(counts, said) : null;
    if (crystal !== null) return { title: said, element: null, compound: null, facts: [], concern: null, molecule: crystal };
    throw new VictorError('PROVIDER_UNREACHABLE', `I cannot reach PubChem from here, and "${said}" is not one of the few I keep.`, { technical: 'not in samples' });
  }

  async #protein(id: string): Promise<Subject> {
    const blocked = this.#transport.unavailableReason();
    if (blocked !== null) throw new VictorError('PROVIDER_UNREACHABLE', 'I can only fetch proteins from the desktop app.', { technical: blocked });
    const { status, body } = await this.#transport.fetch(`https://files.rcsb.org/download/${id}.pdb`);
    if (status !== 200) throw new VictorError('NOT_FOUND', `The Protein Data Bank has no file I can read for ${id}.`, { technical: `RCSB ${status}` });
    if (body.length >= WHOLE) throw new VictorError('VALIDATION_FAILED', `${id} is too large for me to show whole, and I will not show part of it as if it were all.`, { technical: `${body.length} letters` });
    const title = body.split(/\r?\n/).filter((line) => line.startsWith('TITLE')).map((line) => line.slice(10).trim()).join(' ');
    const how = /^EXPDTA\s+(.+)$/m.exec(body)?.[1]?.trim();
    return { title: `${id}`, element: null, compound: null, concern: null, facts: title === '' ? [] : [{ what: 'Description', value: title.charAt(0) + title.slice(1).toLowerCase(), source: { origin: 'database', name: 'RCSB Protein Data Bank', url: `https://www.rcsb.org/structure/${id}` } }],
      molecule: readPdb(body, id, { origin: how === undefined || /THEORETICAL/.test(how) ? 'database' : 'experiment', name: 'RCSB Protein Data Bank', url: `https://www.rcsb.org/structure/${id}`, ...(how === undefined ? {} : { note: `${how.charAt(0)}${how.slice(1).toLowerCase()}. Bonds are drawn where atoms are close enough. Water is left out.` }) }) };
  }

  /** As much as there is in a moment. Somebody is waiting for the answer, and the screen has the rest when it comes. */
  async soon(subject: Subject, most = 1_500): Promise<Subject> {
    if (subject.facts !== null) return subject;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<Subject>((done) => { timer = setTimeout(() => done({ ...subject, trouble: 'PubChem\u2019s measurements had not arrived in time for this answer.' }), most); });
    return Promise.race([this.facts(subject), late]).finally(() => clearTimeout(timer));
  }

  /** Asked once for each. What did not come through is asked again, but not at every question. */
  readonly #asked = new Map<string, { readonly at: number; readonly full: Promise<Subject> }>();
  facts(subject: Subject): Promise<Subject> {
    if (subject.facts !== null) return Promise.resolve(subject);
    const key = `${subject.title}|${subject.compound?.cid ?? ''}`;
    const had = this.#asked.get(key);
    const made = had !== undefined && Date.now() - had.at < AGAIN_MS ? had.full : this.#fetched(subject);
    if (made !== had?.full) { this.#asked.set(key, { at: Date.now(), full: made }); void made.then((full) => { if (full.trouble === undefined) this.#asked.set(key, { at: Infinity, full: made }); }, () => this.#asked.delete(key)); }
    // The molecule on the screen stays the very one that is there.
    return made.then((full) => ({ ...full, molecule: subject.molecule }));
  }
  /** Each on its own, so one that fails does not lose the others. */
  async #fetched(subject: Subject): Promise<Subject> {
    const compound = subject.compound ?? (subject.ask === undefined ? null : await this.#pubchem.find(subject.ask).catch(() => null));
    if (compound === null) return { ...subject, facts: [], trouble: 'PubChem could not be reached, so this is only what I keep here.' };
    const { cid } = compound;
    const failed: string[] = [];
    const or = (what: string) => (error: unknown): Fact[] => { failed.push(`${what}: ${error instanceof Error ? error.message : String(error)}`); return []; };
    const parts = await Promise.all([this.#pubchem.description(cid).catch(or('description')), this.#pubchem.uses(cid).catch(or('uses')), this.#pubchem.measured(cid).catch(or('measurements')), this.#pubchem.hazards(cid).catch(or('hazards'))]);
    // ChEBI says plainly what a thing is for, where PubChem quotes a report.
    const also = subject.chebi ?? (await this.#chebi.find(subject.title).catch(() => null));
    const uses = [...(parts[1] ?? []), ...(also === null || also === undefined ? [] : chebiFacts(also).filter((one) => one.what === 'Used for'))];
    return { ...subject, compound, uses, facts: [...parts.flat(), ...(also === null || also === undefined ? [] : chebiFacts(also).filter((one) => one.what === 'Its part in living things'))], ...(failed.length > 0 ? { trouble: `Some of it could not be fetched (${failed.map((one) => one.split(':')[0]).join(', ')}).` } : {}) };
  }
}

/** Everything known of it, each with where it is from, for a model to explain. */
/** The two elements, what balances, and what was actually found. */
export function combinationInWords(it: Combination): string {
  const [one, two] = it.elements;
  return [
    `${one.name} with ${two.name}: ${it.kind}.`,
    `- ${it.why} [theory]`,
    ...it.candidates.map((each) => `- ${each.formula} (${each.name}): ${each.why} ${each.standing === 'found' ? `PubChem has a compound of this formula: ${each.title ?? ''} [database: PubChem]` : each.standing === 'not in PubChem' ? 'PubChem has no compound of this formula, so it is arithmetic and not an established substance. [database: PubChem]' : 'Not checked against any database, so it is arithmetic only.'}`),
    ...it.notes.map((each) => `- ${each} [theory]`),
    '- Balancing the charges says what would be even, not what exists or is stable. Say so.',
  ].join('\n');
}

export function changeInWords({ was, now, to, follows, refused }: Change): string {
  if (to === null) return `Not changed: ${refused ?? ''}`;
  return [`${bySymbol(was)?.name} changed to ${bySymbol(now)?.name}, giving ${formulaOf(to)}.`, '- This molecule has been drawn by exchanging an atom. It is not a measured structure, and nothing here says the substance exists or is stable. [theory]', ...follows.map((one) => `- ${one} [theory]`)].join('\n');
}

export function inWords({ title, molecule, element, compound, facts, uses, chebi, trouble }: Subject): string {
  const lines: string[] = [title];
  const say = (origin: string, text: string) => lines.push(`- ${text} [${origin}]`);
  if (element !== null) {
    const notes = notesOn(element);
    say('database: PubChem periodic table', `Element ${element.z}, ${element.symbol}. ${element.kind}. Atomic mass ${element.mass}. Configuration ${element.config}; shells ${shells(element).join(', ')}; valence electrons ${valence(element) ?? 'vary'}. Oxidation states ${element.oxidation.join(', ') || 'not known'}.`);
    say('database: PubChem periodic table', `Electronegativity ${element.en ?? 'not measured'}; ionisation energy ${element.ionization ?? 'not measured'} eV; electron affinity ${element.affinity ?? 'not measured'} eV; melts ${element.melt ?? 'not measured'} K; boils ${element.boil ?? 'not measured'} K; density ${element.density ?? 'not measured'} g/cm3.`);
    say('theory', whyItBehaves(element));
    say('general reference', `${notes.behaviour}. Compounds: ${notes.compounds}. Uses: ${notes.uses}. Hazards: ${notes.hazards}.`);
  }
  if (chebi !== null && chebi !== undefined) say(`database: ChEBI ${chebi.accession}, ${chebi.url}`, `${chebi.name}${chebi.formula === null ? '' : `, formula ${chebi.formula}`}${chebi.definition === null || chebi.definition === '' ? '' : `. ${chebi.definition.replace(/<[^>]+>/g, '')}`}`);
  if (compound !== null) {
    say(`database: PubChem, ${compound.url}`, `Formula ${compound.formula}, molar mass ${compound.mass} g/mol${compound.iupac === null ? '' : `, IUPAC name ${compound.iupac}`}${compound.smiles === null ? '' : `, SMILES ${compound.smiles}`}.`);
    if (compound.xlogp !== null) say('computed by PubChem', `XLogP ${compound.xlogp}; polar surface ${compound.tpsa ?? '?'} \u00c5\u00b2; hydrogen bond donors ${compound.donors ?? '?'}, acceptors ${compound.acceptors ?? '?'}.`);
  }
  if (molecule !== null) {
    say(`${molecule.shape.origin}: ${molecule.shape.name}`, `Structure shown: ${molecule.lattice ?? `${molecule.atoms.length} atoms${molecule.protein === true ? '' : `, ${formulaOf(molecule)}`}`}.${molecule.shape.note === undefined ? '' : ` ${molecule.shape.note}`}`);
    if (molecule.lattice === undefined && molecule.protein !== true && element === null) {
      const centre = centreOf(molecule);
      const shape = centre === null ? null : shapeAt(molecule, centre);
      const [group, polar, groups] = [pointGroup(molecule), polarity(molecule), groupsIn(molecule)];
      if (shape !== null && centre !== null && molecule.atoms.length <= 12) say('theory (VSEPR), angles from the structure', `Around ${molecule.atoms[centre]?.symbol}: ${shape.shape}, ${shape.pairs} lone pairs, angles ${shape.angles.map((one) => `${one.toFixed(1)}\u00b0`).join(', ') || 'not known'}.`);
      if (group !== null) say('worked out from the structure', `Point group ${group}.`);
      if (polar !== null) say('worked out from the symmetry', `${polar.polar ? 'Polar' : 'Not polar'}. ${polar.why}`);
      if (groups.length > 0) say('worked out from the structure', `Functional groups: ${groups.map((one) => one.name).join(', ')}.`);
      const kinds = new Map(molecule.bonds.map((bond) => { const [a, b] = [molecule.atoms[bond.a]?.symbol ?? '', molecule.atoms[bond.b]?.symbol ?? ''].sort() as [string, string]; return [`${a}-${b}`, `${a}-${b} ${kindOfBond(a, b).kind}${molecule.flat === true ? '' : ` (about ${bondLength(molecule, bond).toFixed(2)} \u00c5)`}`] as const; }));
      say('worked out from electronegativity', `Bonds: ${[...kinds.values()].slice(0, 12).join('; ')}.`);
    }
  }
  for (const fact of (uses ?? []).slice(0, 4)) say(`database: ${fact.source.name}`, `Used for: ${fact.value.slice(0, 400)}`);
  for (const fact of facts ?? []) say(`database: ${fact.source.name}`, `${fact.what}: ${fact.value.slice(0, 700)}`);
  if (trouble !== undefined) lines.push(trouble);
  return lines.join('\n');
}

/** The same of a reaction. */
export function reactionInWords(it: Reaction): string {
  const verdict = { established: 'A well established kind of reaction, by standard rules. Not a record of this very experiment.', given: 'The products are the person\u2019s own. Only the balancing has been checked.', none: 'Nothing to speak of happens.', unknown: 'NOT KNOWN. Say so, and do not supply products.', refused: 'Not worked out, on purpose.' }[it.verdict];
  const lines = [`- Verdict: ${verdict}`, `- Kind: ${it.kind}`, `- Starting substances: ${it.reactants.map(({ of }) => `${of.name} (${writeSpecies(of)})`).join(', ')}`];
  if (it.verdict === 'established' || it.verdict === 'given') {
    const scene = sceneOf(it);
    lines.push(`- Balanced: ${writeReaction(it)} [worked out]`, `- Products: ${it.products.map(({ of }) => of.name).join(', ')}`);
    if (it.net !== null) lines.push(`- What really changes: ${writeSide(it.net.reactants)} \u2192 ${writeSide(it.net.products)}. Only watching: ${it.net.watching.join(', ')} [worked out]`);
    if (scene !== null) lines.push(`- Bonds broken: ${scene.broken.map(([bond, n]) => `${n} ${bond}`).join(', ') || 'none that are shared pairs'}. Made: ${scene.made.map(([bond, n]) => `${n} ${bond}`).join(', ') || 'none that are shared pairs; ions come together'} [worked out]`);
    lines.push(it.electrons.length === 0 ? !it.electronsWhole ? '- Whether electrons change hands could not be worked out' : '- No oxidation or reduction' : `- Oxidation numbers: ${it.electrons.map(({ symbol, from, to }) => `${symbol} ${from.map(signed).join(' and ')} to ${to.map(signed).join(' and ')}`).join('; ')}${it.electronsWhole ? '' : ' (not all could be worked out)'} [worked out]`);
    lines.push(it.heat === null ? '- Energy: not known here, as I lack a value for one of them' : `- Energy: ${Math.abs(it.heat)} kJ ${it.heat < 0 ? 'given out' : 'taken in'} for the amounts as balanced, at 25 C [from measured enthalpies of formation]`);
    if (it.reversible) lines.push('- It goes both ways, to an equilibrium');
  }
  return [...lines, `- Why: ${it.why} [theory]`, ...(it.conditions === '' ? [] : [`- What affects it: ${it.conditions}`]), ...it.notes.map((note) => `- Note: ${note}`)].join('\n');
}
