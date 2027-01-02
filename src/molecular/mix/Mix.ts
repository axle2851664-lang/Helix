import type { Moment } from '../aware/moment.js';
import { lasting } from '../real/conditions.js';
import { num, press } from '../outdoors/say.js';
import { likely } from '../outdoors/materials.js';
import { Told } from '../outdoors/Trial.js';
import { blend, capital, checks, forbidden, MEETS, NO_WANTS, scoreOf, type Blend, type Check, type Ingredient, type Meets, type Wants } from './blend.js';
import { soundWays, type Ways } from '../md/ways.js';
import { partsKept, type Part, type Taken } from './parts.js';

/** What is asked before anything is run. Filled in by them, or begun by Victor from what they said. */
export interface Asked { readonly ingredients: readonly Ingredient[]; readonly wants: Wants; /** How it is to be run, where it is not as usual. */ readonly how?: Ways }
export const MOST_INGREDIENTS = 8;
/** As much as is usually wanted of a thing: a solid is stirred into more of a liquid. */
export function usual(name: string): number {
  const it = partsKept(name);
  if (it === null || typeof it === 'string') return 50;
  return it.parts.length > 1 || it.parts[0]!.kind === 'liquid' ? 100 : 10;
}
export const askedFor = (names: readonly string[], wants: Partial<Wants> = {}, how?: Ways): Asked => ({ ...(how === undefined || Object.keys(how).length === 0 ? {} : { how }), ingredients: names.slice(0, MOST_INGREDIENTS).map((name) => ({ name, amount: usual(name) })), wants: { ...NO_WANTS, ...wants } });
/** One that came out of storage, or from a model, if there is sense in it. */
export function soundly(it: Asked): Asked | string {
  const ingredients = it.ingredients.map((one) => ({ name: one.name.trim(), amount: one.amount })).filter((one) => one.name !== '');
  if (ingredients.length === 0) return 'Put in at least one ingredient.';
  const bad = ingredients.find((one) => !Number.isFinite(one.amount) || one.amount <= 0);
  if (bad !== undefined) return `How much ${bad.name}? Give it in grams, more than nothing.`;
  if (new Set(ingredients.map((one) => one.name.toLowerCase())).size < ingredients.length) return 'The same ingredient is there twice. Put its amounts together.';
  if (it.wants.when !== null && it.wants.becomes === null) return 'Say what it should turn into.';
  const how = soundWays(it.how);
  return { ...(how === undefined ? {} : { how }), ingredients: ingredients.slice(0, MOST_INGREDIENTS), wants: { ...it.wants, thick: Math.min(20, Math.max(0.01, Number.isFinite(it.wants.thick) ? it.wants.thick : 1)) } };
}

export interface Suggestion { readonly what: string; readonly why: string; readonly asked: Asked }
const GOOD: ReadonlyArray<readonly [name: string, say: string]> = [
  ['polyvinyl alcohol', 'It is cheap, dissolves in water and dries to a tough film.'], ['polyvinyl acetate', 'It is what white glue dries to.'], ['styrofoam', 'It dissolves in acetone and dries hard.'], ['raw rubber', 'It dissolves in heptane and dries stretchy.'], ['abs', 'It dissolves in acetone and dries tough.'], ['gelatin', 'It sets as it cools.'], ['glycerol', 'It stays in and makes the rest softer and stretchier.'], ['contact cement', 'It dries to neoprene, which is stronger than raw rubber.'], ['liquid latex', 'It dries to real, cured rubber.'], ['uv resin', 'It stays liquid until sunlight sets it.'],
];
const STARTS: ReadonlyArray<readonly [what: string, all: ReadonlyArray<readonly [string, number]>, why: string]> = [
  ['liquid latex', [['liquid latex', 100]], 'Specks of cured rubber in water. It dries strong and very stretchy.'], ['polyvinyl alcohol in water', [['polyvinyl alcohol', 12], ['water', 88]], 'It dries to a tough, clear film.'], ['contact cement', [['contact cement', 100]], 'It dries to neoprene within minutes.'], ['ABS in acetone', [['abs', 15], ['acetone', 85]], 'It dries tough, and turns solid at once in water.'], ['UV resin', [['uv resin', 50]], 'It stays liquid until sunlight sets it.'], ['gelatin in water', [['gelatin', 8], ['water', 92]], 'It sets as it cools.'],
];

export interface KeptMix { readonly asked: Asked; readonly parts: Readonly<Record<string, readonly Part[]>> }
const FILM_MS = 8_000;
/** Several things put together, what was wanted of them, and what comes of it. */
export class Mix extends Told {
  readonly asked: Asked;
  readonly name: string;
  readonly blend: Blend;
  readonly checks: readonly Check[];
  /** What was taken for what. */
  readonly took: readonly string[];
  /** What it is being exposed to, in the picture. */
  meets: Meets;
  /** 0 to 1 of the way there. */
  part = 0;
  playing = false;
  /** How its box of atoms is getting on: on its way, or why there is none or what it lacks. */
  atoms: 'coming' | string | null = null;
  readonly #parts: Readonly<Record<string, readonly Part[]>>;
  /** Looked up once, and not again for every change that is tried out. */
  readonly #found = new Map<string, readonly Part[]>();
  #tips: readonly Suggestion[] | null = null;
  #timer: ReturnType<typeof setInterval> | undefined;
  constructor(asked: Asked, parts: Readonly<Record<string, readonly Part[]>>, took: readonly string[] = []) {
    super();
    this.asked = asked;
    this.#parts = parts;
    this.took = took;
    this.name = capital(asked.ingredients.map((one) => one.name).join(' + ')).slice(0, 70);
    this.blend = blend(this.name, this.#all(asked.ingredients), asked.wants);
    this.checks = checks(this.blend, asked.wants);
    // What they asked about, or else whatever does something to it.
    this.meets = asked.wants.when ?? (['air', 'water', 'light', 'cold', 'heat'] as const).find((one) => this.blend.changes[one].takes !== null && this.blend.changes[one].danger === undefined) ?? 'air';
  }
  #all(ingredients: readonly Ingredient[]): Part[] {
    return ingredients.flatMap((one) => { const mine = this.#of(one.name); return mine.map((part) => ({ ...part, share: part.share * one.amount })); });
  }
  #of(name: string): readonly Part[] {
    const key = name.toLowerCase();
    let mine = this.#parts[key] ?? this.#found.get(key);
    if (mine === undefined) { mine = kept(name); this.#found.set(key, mine); }
    return mine;
  }
  kept(): KeptMix { return { asked: this.asked, parts: this.#parts }; }
  /** What would bring it nearer to what was asked for, each tried out first. */
  get tips(): readonly Suggestion[] { return (this.#tips ??= this.#look()); }
  #look(): Suggestion[] {
    const { ingredients, wants } = this.asked;
    if (this.checks.every((one) => one.is === 'yes')) return [];
    const now = scoreOf(this.checks);
    const whole = ingredients.reduce((sum, one) => sum + one.amount, 0);
    const has = new Set(ingredients.map((one) => one.name.toLowerCase()));
    const tries: Array<readonly [what: string, why: string, ingredients: readonly Ingredient[], wants: Wants]> = [];
    const wet = ingredients.filter((one) => this.#of(one.name).every((part) => part.kind === 'liquid'));
    if (!wants.drawn && wants.strength !== null) tries.push(['Stretch it out as it sets', 'Pulling a thread longer while it is still soft lines its chains up, which is where the strength of spun threads comes from.', ingredients, { ...wants, drawn: true }]);
    if (ingredients.length > 1) for (const one of ingredients) tries.push([`Leave out the ${one.name}`, 'It does more harm than good here.', ingredients.filter((each) => each !== one), wants]);
    for (const one of ingredients) { tries.push([`Use three times as much ${one.name}`, 'There is too little of it to hold the rest together.', ingredients.map((each) => (each === one ? { ...each, amount: each.amount * 3 } : each)), wants]); tries.push([`Use a third as much ${one.name}`, 'There is more of it than it needs.', ingredients.map((each) => (each === one ? { ...each, amount: each.amount / 3 } : each)), wants]); }
    for (const [name, say] of GOOD) if (!has.has(name)) tries.push([`Add some ${name}`, say, [...ingredients, { name, amount: Math.max(1, Math.round(whole * (name === 'glycerol' ? 0.03 : 0.12))) }], wants]);
    if (wet.length > 0) for (const name of ['water', 'acetone', 'heptane', 'toluene']) if (!has.has(name)) tries.push([`Use ${name} in place of the ${wet.map((one) => one.name).join(' and ')}`, 'What is dissolved has to suit what it is dissolved in.', [...ingredients.filter((one) => !wet.includes(one)), { name, amount: wet.reduce((sum, one) => sum + one.amount, 0) }], wants]);
    for (const [what, all, why] of STARTS) tries.push([`Start from ${what} instead`, why, all.map(([name, amount]) => ({ name, amount })), wants], [`Start from ${what}, and stretch it out as it sets`, why, all.map(([name, amount]) => ({ name, amount })), { ...wants, drawn: true }]);
    const good = tries.flatMap(([what, why, list, want], order) => {
      if (list.length === 0 || list.length > MOST_INGREDIENTS) return [];
      const parts = this.#all(list);
      if (forbidden(list.map((one) => one.name), parts) !== null) return [];
      const made = blend('x', parts, want);
      const score = scoreOf(checks(made, want));
      return score > now + 0.24 ? [{ what, why, asked: { ingredients: list, wants: want }, score, order }] : [];
    }).sort((a, b) => b.score - a.score || a.order - b.order);
    return good.slice(0, 3).map(({ what, why, asked, score }) => ({ what, why: `${why} That would meet ${score >= this.checks.length ? 'all' : `about ${num(score)}`} of the ${this.checks.length} things you asked for.`, asked }));
  }
  /** Where no mixing gets there, and why. */
  get beyond(): string | null {
    const strong = this.asked.wants.strength;
    return strong === null || strong < 200 || this.checks.every((one) => one.what !== 'Tensile strength' || one.is === 'yes') ? null : `Nothing that only dries or sets gets to ${num(strong)} MPa by itself. Nylon, silk and the like are stretched many times over as they are spun, by a machine or a spider, and that is what makes them strong.`;
  }
  tellAtoms(how: string | null): void { this.atoms = how; this.tell(); }
  expose(meets: Meets): void { this.pause(); this.meets = meets; this.part = 0; this.tell(); this.play(); }
  seek(part: number): void { this.pause(); this.part = Math.min(1, Math.max(0, part)); this.tell(); }
  play(): void {
    this.pause();
    if (this.blend.changes[this.meets].takes === null) return;
    if (this.part >= 1) this.part = 0;
    this.playing = true;
    const [from, start] = [this.part, performance.now()];
    this.#timer = setInterval(() => { this.part = Math.min(1, from + (performance.now() - start) / FILM_MS); if (this.part >= 1) this.pause(); else this.tell(); }, 50);
    this.tell();
  }
  pause(): void { clearInterval(this.#timer); if (!this.playing) return; this.playing = false; this.tell(); }
  end(): void { clearInterval(this.#timer); this.playing = false; }
}
function kept(name: string): readonly Part[] { const it: Taken | string | null = partsKept(name); return it === null || typeof it === 'string' ? [] : it.parts; }

const middle = ([a, b]: readonly [number, number]) => Math.sqrt(a * b);
export function verdictOf(mix: Mix): string {
  const { blend: it, checks: all } = mix;
  const [yes, no] = [all.filter((one) => one.is === 'yes').length, all.filter((one) => one.is === 'no')];
  const change = it.changes[mix.asked.wants.when ?? 'air'];
  const does = `${it.start.form === 'gas' ? 'A gas' : `A ${it.start.form}`}${change.takes === null || change.form === it.start.form ? ' that stays one' : ` that turns ${change.form === 'gas' ? 'to gas' : change.form} in about ${lasting(middle(change.takes))}`}${mix.asked.wants.when === null ? '' : ` when ${MEETS[mix.asked.wants.when][1]}`}`;
  return all.length === 0 ? `${does}.` : yes === all.length ? `It does all you asked for. ${does}.` : `It meets ${yes} of the ${all.length} things you asked for${no.length === 0 ? ', and comes close on the rest' : ''}. ${does}.`;
}
export const HOW_SURE = 'Whether it is a liquid and what dissolves in what follows known rules, and is mostly right. How fast it sets is within a few times. The strength and stretch of a blend are only a range that it should fall in, since nobody can say without making it.';
export function sayMix(mix: Mix, aloud = false): string {
  const { blend: it } = mix;
  if (aloud) return `${it.warns.length === 0 ? '' : `${it.warns[0]} `}${verdictOf(mix)}${it.dry === null ? '' : ` Once it is solid it stretches by about ${num(likely(it.dry.stretch))} percent.`}`.replace(/\u00b0C/g, 'degrees');
  const tick = { yes: '\u2713', close: '~', no: '\u2717' } as const;
  return [
    `**${verdictOf(mix)}**`, ...(it.warns.length === 0 ? [] : [`**Careful:** ${it.warns.join(' ')}`]),
    ...(mix.checks.length === 0 ? [] : [mix.checks.map((one) => `- ${tick[one.is]} **${one.what}:** you wanted ${one.wanted.charAt(0).toLowerCase()}${one.wanted.slice(1)}. ${one.got}.`).join('\n')]),
    [`- **In the pot:** ${it.start.says}`, ...(Object.keys(MEETS) as Meets[]).map((one) => `- **${MEETS[one][0]}:** ${it.changes[one].why}${it.changes[one].danger === undefined ? '' : ` **${it.changes[one].danger}**`}`), it.dry === null ? '- **Once solid:** there is nothing that holds together to pull on.' : `- **Once solid:** it breaks at ${press(it.dry.strength)}, and stretches by ${num(it.dry.stretch[0])} to ${num(it.dry.stretch[1])}% first.`].join('\n'),
    ...(mix.tips.length === 0 ? [] : [`**What would get it nearer**\n${mix.tips.map((one) => `- **${one.what}.** ${one.why}`).join('\n')}`]), ...(mix.beyond === null ? [] : [mix.beyond]),
    `_${[...mix.took, HOW_SURE, ...it.notes].join(' ')}_`,
  ].join('\n\n');
}
export function momentOfMix(mix: Mix): Moment {
  const { blend: it, meets, part, playing } = mix;
  const change = it.changes[meets];
  const chemical = it.parts.some((one) => one.sets !== undefined) && change.form === 'solid';
  return {
    kind: 'glass', title: mix.name, purpose: 'To show what several things make when they are mixed, and what sets it off.',
    where: { says: change.takes === null ? 'It stays as it is.' : part <= 0 ? 'Just mixed.' : `${capital(lasting(middle(change.takes) * part))} in.`, part, state: playing ? 'running' : part >= 1 ? 'finished' : 'paused' },
    evidence: { kind: 'computational prediction', says: [...mix.took, HOW_SURE, ...it.notes].join(' ') },
    molecules: [], atoms: { total: 0, elements: [] }, bonds: { total: 0, gone: [], made: [], ahead: 0 },
    changes: [{ kind: chemical ? 'chemical transformation' : 'position', says: chemical ? 'It is setting: its molecules are joining into chains.' : 'Drying, melting and freezing are not chemical reactions.' }], events: [],
    involved: `It is ${it.parts.map((one) => `${Math.round(one.share * 100)}% ${one.name.toLowerCase()}`).join(', ')}.`,
    measures: [...mix.checks.map((one) => [one.what, one.got] as const), ...(it.dry === null ? [] : [['Breaks at', press(it.dry.strength)] as const, ['Stretches by', `${num(it.dry.stretch[0])} to ${num(it.dry.stretch[1])}%`] as const])], result: null,
    now: [[1, `${verdictOf(mix)} ${it.start.says}`], [1, `${MEETS[meets][0]}: ${change.why}`], [2, it.parts.map((one) => `${Math.round(one.share * 100)}% ${one.name.toLowerCase()}`).join(', ')]], why: change.why,
    says: { why: change.why, reaction: chemical ? 'Yes. Its molecules join up into long chains, and it cannot be undone.' : 'No. Nothing new is made: a liquid leaves, or it freezes or melts.', real: [...mix.took, HOW_SURE].join(' ') },
  };
}
