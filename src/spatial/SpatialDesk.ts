import { messageFrom } from '../ai/transport.js';
import type { EventBus } from '../core/EventBus.js';
import type { ImageResultsStore } from '../images/ImageResultsStore.js';
import type { PaintDesk } from '../images/PaintDesk.js';
import { answerMoment, askedOfMoment } from '../molecular/aware/moment.js';
import type { Lab } from '../molecular/Lab.js';
import { Told } from '../molecular/outdoors/Trial.js';
import type { Shelf } from '../projects/Shelf.js';
import type { SolidDesk } from '../solid/SolidDesk.js';
import { ALL, askedStage, IT, named, type Asked, type Named, type OfOne, type StageAsked } from './ask.js';
import { again, canPlay, canTurn, engine, momentOf, pause, play, playing, type Live } from './live.js';
import { SpatialScene, type SpatialObject } from './SpatialScene.js';
import type { Stage } from './stage.js';

/** Something that could be put there. */
export interface Placing { readonly label: string; readonly live?: Live; readonly src?: string; readonly wide?: number; readonly scale?: number; readonly sourceUrl?: string; readonly assetId?: string; readonly projectId?: string }
type From = 'solid' | 'lab' | 'paint';
export interface SpatialOptions {
  readonly bus: EventBus;
  readonly stage: Stage;
  readonly lab: Lab;
  readonly solid: SolidDesk;
  readonly paint: PaintDesk;
  readonly shelf: Shelf;
  readonly results: ImageResultsStore;
  /** The chemistry that a whole sentence is given to: "simulate salt in water". */
  readonly chemistry: { matches(text: string): boolean; answer(text: string, aloud: boolean, later?: (said: string) => void): Promise<string | null> };
  /** Taking something off is asked about first, by the same question as in the menu. What to say after. */
  readonly remove: (id: string) => Promise<string>;
  readonly clear: () => Promise<string>;
  /** They would rather nothing moved by itself. */
  readonly still: () => boolean;
}

/** A real-world scene has a canvas of the graphics card to itself, and there are only so many. */
export const MOST_SCENES = 3;
const SCENE = { wide: 1.5, scale: 2 } as const;
/** For this long "more" and "again" mean the same once more. */
const RECENT_MS = 2 * 60_000;
const LOOP_MS = 1_400;
const WHERE: Readonly<Record<string, readonly [number | null, number | null]>> = { middle: [0.5, 0.48], top: [null, 0.24], bottom: [null, 0.74], 'far left': [0.16, null], 'far right': [0.84, null], 'top left': [0.18, 0.27], 'top right': [0.82, 0.27], 'bottom left': [0.18, 0.72], 'bottom right': [0.82, 0.72] };
const list = (all: readonly string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
const others = (n: number) => (n === 1 ? 'the other one' : `the ${n} others`);
const plain = (text: string) => text.toLowerCase().replace(/\.[a-z0-9]{2,4}$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** What something on the stage can be called, besides its name. */
export function sortsOf(one: SpatialObject): readonly string[] {
  if (one.test === true) return ['square', 'test', 'practice'];
  switch (one.live?.kind) {
    case 'molecule': return ['molecule', 'structure', 'model', '3d'];
    case 'simulation': return ['simulation', 'experiment', 'animation', 'atoms'];
    case 'reaction': return ['reaction', 'animation', 'simulation'];
    case 'solid': return ['model', 'shape', '3d', 'print'];
    case 'world': return ['simulation', 'experiment', 'test', 'scene', ...(one.live.of === 'mix' ? ['mix', 'mixture'] : one.live.of === 'real' ? ['glass'] : ['weather', 'strength'])];
    default: return one.src === undefined ? [] : ['picture', 'image', 'photo', 'drawing', 'painting'];
  }
}

/**
 * The stage in Spatial: what is on it, how it got there, and what is done to it when he
 * is told. It stays as it is when the screen is left, since most of what is put there
 * comes from other screens.
 */
export class SpatialDesk extends Told {
  readonly scene: SpatialScene;
  open = false;
  busy: string | null = null;
  trouble: string | null = null;
  /** What a finger or the mouse is over, which is what "this one" means. */
  pointed: string | null = null;
  /** One that has just been told to go somewhere, which it does in a moment and not at once. */
  glides: string | null = null;
  #glided: ReturnType<typeof setTimeout> | undefined;
  readonly #options: SpatialOptions;
  /** The screen they were on last that had something to put there. */
  #from: From | null = null;
  /** The one that something was last done to. */
  #touched: string | null = null;
  #did: { readonly all: readonly OfOne[]; readonly at: number } | null = null;
  /** "Which one?" was asked, and this is what was to be done to it. */
  #asking: { readonly it: StageAsked; readonly of: readonly string[]; readonly at: number } | null = null;
  readonly #holds = new Map<object, () => void>();
  readonly #loops = new Map<string, () => void>();
  /** Stopped when the screen was left, and to go on when it is come back to. */
  readonly #rested = new Set<string>();
  #pictures: readonly string[] = [];
  #waiting: (() => void) | null = null;

  constructor(options: SpatialOptions) {
    super();
    this.#options = options;
    this.scene = new SpatialScene(options.bus);
    this.scene.subscribe(() => { this.#sync(); this.tell(); });
    options.bus.on('WORKSPACE_CHANGED', ({ workspace }) => { const from = ({ solid: 'solid', molecular: 'lab', 'image-generation': 'paint' } as Record<string, From>)[workspace]; if (from !== undefined) this.#from = from; });
  }

  /* ---------------------------- being looked at ---------------------------- */

  /** The screen is open. Returns what is to be called when it is left. */
  show(): () => void {
    const off = this.#options.stage.show(this.scene);
    this.open = true;
    for (const id of this.#rested) { const live = this.scene.get(id)?.live; if (live !== undefined) play(live); }
    this.#rested.clear();
    this.tell();
    return () => {
      off();
      this.open = false;
      this.pointed = null;
      // It would go on computing with nobody looking. What is on the bench belongs to the bench.
      for (const one of this.scene.objects) { const it = one.live === undefined ? null : engine(one.live); if (one.live !== undefined && it !== null && playing(one.live) && !this.#options.lab.has(it)) { pause(one.live); this.#rested.add(one.id); } }
      this.tell();
    };
  }
  /** What the bench made is kept for as long as it is here, and given back when it is taken off. */
  #sync(): void {
    const now = new Map<object, Live>();
    for (const { live } of this.scene.objects) { const it = live === undefined ? null : engine(live); if (live !== undefined && it !== null) now.set(it, live); }
    for (const it of now.keys()) if (!this.#holds.has(it)) this.#holds.set(it, this.#options.lab.hold(it as { end(): void }));
    for (const [it, back] of this.#holds) if (!now.has(it)) { this.#holds.delete(it); back(); }
    for (const [id, stop] of this.#loops) if (this.scene.get(id) === undefined) { stop(); this.#loops.delete(id); }
    // Pictures that were made into an address here are let go of with the last that shows them.
    const shown = this.scene.objects.flatMap((one) => (one.src?.startsWith('blob:') === true ? [one.src] : []));
    for (const old of this.#pictures) if (!shown.includes(old)) URL.revokeObjectURL(old);
    this.#pictures = [...new Set(shown)];
  }

  /* ---------------------------- going and stopping ---------------------------- */

  /** Set going. What has an end is shown over and over, until it is held still. */
  play(id: string, from: 'here' | 'start' = 'here'): void {
    const one = this.scene.get(id);
    if (one?.live === undefined) return;
    const { live } = one;
    if (live.kind === 'solid') { this.scene.hold(id, false); return; }
    if (from === 'start') again(live); else play(live);
    if ((live.kind === 'simulation' || live.kind === 'reaction') && !this.#loops.has(id)) {
      const it = live.kind === 'simulation' ? live.run : live.play;
      let soon: ReturnType<typeof setTimeout> | undefined;
      const look = () => {
        const over = live.kind === 'simulation' ? live.run.phase === 'done' && !live.run.replaying && live.run.frames.length > 1 : live.play.at >= 1 && !live.play.playing;
        if (!over) { clearTimeout(soon); soon = undefined; return; }
        if (soon !== undefined || this.#options.still()) return;
        soon = setTimeout(() => { soon = undefined; if (this.open) again(live); }, LOOP_MS);
      };
      const off = it.subscribe(look);
      this.#loops.set(id, () => { off(); clearTimeout(soon); });
      look();
    }
    this.tell();
  }
  pause(id: string): void {
    const live = this.scene.get(id)?.live;
    if (live === undefined) return;
    this.#loops.get(id)?.();
    this.#loops.delete(id);
    if (live.kind === 'solid') this.scene.hold(id, true); else pause(live);
    this.tell();
  }
  /** Going, or about to go round again. */
  goes(one: SpatialObject): boolean { return one.live !== undefined && (one.live.kind === 'solid' ? one.live.solid.motions.length > 0 && one.held !== true : playing(one.live) || this.#loops.has(one.id)); }
  toggle(id: string): boolean { const one = this.scene.get(id); if (one === undefined) return false; if (this.goes(one)) { this.pause(id); return false; } this.play(id); return true; }

  /* ---------------------------- what there is to put there ---------------------------- */

  fromSolid(): readonly Placing[] {
    const { solid, size, style, stuff } = this.#options.solid;
    return solid === null || size === null ? [] : [{ label: solid.name, scale: 1.5, live: { kind: 'solid', solid, size, mm: this.#options.solid.sized ? this.#options.solid.unit : null, style, stuff } }];
  }
  /** Whatever the bench is showing, which may be several things. */
  fromLab(): readonly Placing[] {
    const { comparison, mix, trial, yard, real, scale, simulation, reaction, change, subject } = this.#options.lab.state;
    const molecule = (label: string, it: Extract<Live, { kind: 'molecule' }>['molecule']): Placing => ({ label, scale: 1.4, live: { kind: 'molecule', molecule: it } });
    if (comparison !== null) return comparison.subjects.flatMap((one, i) => { const it = comparison.molecules[i] ?? null; return it === null ? [] : [molecule(one.title, it)]; });
    if (mix !== null && scale === 'mix') return [{ label: mix.name, ...SCENE, live: { kind: 'world', of: 'mix', it: mix } }];
    if (trial !== null && scale === 'world') return [{ label: `${trial.material.name}, tested`, ...SCENE, live: { kind: 'world', of: 'trial', it: trial } }];
    if (yard !== null && scale === 'world') return [{ label: `${yard.profile.name}, outside`, ...SCENE, live: { kind: 'world', of: 'yard', it: yard } }];
    if (real !== null && scale === 'life') return [{ label: `${real.it.put} in ${real.it.into}`, ...SCENE, live: { kind: 'world', of: 'real', it: real } }];
    if (simulation !== null) return [{ label: `${simulation.run.plan.guest.name} in ${simulation.run.plan.medium.name.replace(/^[A-Z](?=[a-z])/, (one) => one.toLowerCase())}`, scale: 1.9, live: { kind: 'simulation', run: simulation.run } }];
    if (reaction !== null) return reaction.scene === null ? [] : [{ label: reaction.of.reactants.map((one) => one.of.name).join(' + '), scale: 1.5, wide: 1.5, live: { kind: 'reaction', play: reaction.play } }];
    const it = change?.to ?? subject?.molecule ?? null;
    return it === null ? [] : [molecule(change?.to?.name ?? subject?.title ?? it.name, it)];
  }
  async fromPaint(): Promise<readonly Placing[]> {
    const { now } = this.#options.paint;
    if (now === null) return [];
    const { blob } = await this.#options.paint.file();
    const points = this.#options.paint.points() ?? now.points;
    return [{ label: now.name, scale: 1.4, wide: points.wide / points.high, src: URL.createObjectURL(blob) }];
  }
  #current(from: From): Promise<readonly Placing[]> | readonly Placing[] { return from === 'solid' ? this.fromSolid() : from === 'lab' ? this.fromLab() : this.fromPaint(); }

  /** What was meant by it, or what to say where there is no such thing. */
  async find(said: string): Promise<readonly Placing[] | string> {
    const what = said.trim();
    const { solid, lab, paint, shelf, results } = this.#options;
    if (IT.test(what)) {
      const order = [...new Set<From>([...(this.#from === null ? [] : [this.#from]), 'lab', 'solid', 'paint'])];
      for (const from of order) { const got = await this.#current(from); if (got.length > 0) return got; }
      return 'There is nothing open to put there. Open something on the 3D or the Molecular screen first, or tell me what: \u201cput benzene in Spatial\u201d, or \u201cmake a 3D mug in Spatial\u201d.';
    }
    const name = what.replace(/^(?:the|a|an|my|your|this|that|some|our)(?: 3-?d)? /i, '').replace(/^3-?d /i, '').trim();
    const only = (from: From, none: string) => async () => { const got = await this.#current(from); return got.length > 0 ? got : none; };
    if (/^(?:(?:last|current|latest|new) )?(?:simulation|experiment|reaction|mix|mixture|molecule|test|comparison|atoms)s?$/i.test(name)) return only('lab', 'There is nothing on the Molecular bench. Simulate something there first, or ask me to: \u201csimulate salt in water in Spatial\u201d.')();
    if (/^(?:(?:last|current|latest|new) )?(?:model|object|print|design|3-?d (?:model|object|image|thing|picture))s?$/i.test(name)) return only('solid', 'Nothing is open on the 3D screen. Ask me to make something: \u201cmake a 3D mug in Spatial\u201d.')();
    if (/^(?:image|search|picture) results$|^(?:(?:the|my) )?(?:pictures|images) (?:you |i )?(?:just )?(?:found|searched for)$/i.test(name)) { const found = (results.outcome?.results ?? []).slice(0, 12); return found.length === 0 ? 'There are no image results to put there. Search for some first.' : found.map((one) => ({ label: one.title, src: one.thumbnailUrl, sourceUrl: one.sourceUrl })); }
    if (/^(?:(?:last|current|latest|new) )?(?:picture|image|drawing|painting)$/i.test(name)) return only('paint', 'There is no picture open on the Pictures screen. Ask me to draw one: \u201cdraw a lighthouse in Spatial\u201d.')();

    // By name: what is open now, before what is kept, before what has to be looked for.
    const wanted = plain(name.replace(/ (?:simulation|experiment|reaction|mix|molecule|model|picture|image|drawing|test|object)$/i, ''));
    const fitting = (label: string) => { const words = plain(label).split(' '); return wanted !== '' && wanted.split(' ').every((word) => words.includes(word)); };
    for (const from of ['lab', 'solid'] as const) { const got = (from === 'lab' ? this.fromLab() : this.fromSolid()).filter((one) => fitting(one.label)); if (got.length > 0) return got; }
    if (paint.now !== null && fitting(paint.now.name)) return this.fromPaint();
    const kept = await shelf.find(name).catch(() => []);
    const picture = kept.find(({ asset }) => asset.kind === 'image');
    if (kept.some(({ asset }) => /\.(?:glb|gltf|obj|stl|ply)$/i.test(asset.fileName)) || /\.(?:glb|gltf|obj|stl|ply)$/i.test(name)) { if (await solid.fetch(name)) return this.fromSolid(); }
    else if (picture !== undefined) { const type = /\.svg$/i.test(picture.asset.fileName) ? 'image/svg+xml' : picture.asset.mimeType; return [{ label: picture.asset.fileName, scale: 1.4, assetId: picture.asset.id, projectId: picture.project.id, src: URL.createObjectURL(new Blob([(await shelf.data(picture)).slice()], { type })) }]; }
    // Several at once: "benzene and caffeine".
    const parts = name.split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).filter((part) => part !== '');
    if (parts.length > 1 && parts.length <= 6) {
      const all: Placing[] = [];
      for (const part of parts) { const got = await this.find(part); if (typeof got === 'string') return got; all.push(...got); }
      return all;
    }
    const found = await lab.look(name.replace(/ (?:molecule|model|structure)$/i, '')).catch(() => null);
    if (found !== null) return found.molecule !== null ? [{ label: found.title, scale: 1.4, live: { kind: 'molecule', molecule: found.molecule } }] : found.trouble ?? `I know ${found.title}, and have no model of it to show.`;
    return `I have nothing called ${what}: not on the 3D or the Molecular screen, not in your Files, and it is no substance that I know. I can make it, if you say \u201cmake a 3D ${name} in Spatial\u201d.`;
  }

  /** Each where there is room for it, before what is there already. What to say about it. */
  put(things: readonly Placing[]): string {
    let first: SpatialObject | null = null;
    const names: string[] = [];
    let full = false;
    for (const one of things) {
      // The very same one is not put there twice.
      const it = one.live === undefined ? null : engine(one.live);
      const had = it === null ? undefined : this.scene.objects.find((each) => each.live !== undefined && engine(each.live) === it);
      if (had !== undefined) { this.scene.lift(had.id); first ??= had; names.push(had.label); continue; }
      if (one.live?.kind === 'world' && this.scene.objects.filter((each) => each.live?.kind === 'world').length >= MOST_SCENES) { full = true; continue; }
      const scale = one.scale ?? 1;
      const [x, y] = this.#room(scale, one.wide ?? 1);
      const made = this.scene.add({
        label: one.label, x, y, scale, base: scale, natural: scale, rotation: 0,
        ...(one.live === undefined ? {} : { live: one.live }), ...(one.live !== undefined && canTurn(one.live) ? { turn: 0, tilt: 0, spinning: !this.#options.still() && one.live.kind !== 'simulation' } : {}),
        ...(one.src === undefined ? {} : { src: one.src }), ...(one.wide === undefined ? {} : { wide: one.wide }), ...(one.sourceUrl === undefined ? {} : { sourceUrl: one.sourceUrl }), ...(one.assetId === undefined ? {} : { assetId: one.assetId }), ...(one.projectId === undefined ? {} : { projectId: one.projectId }),
      });
      first ??= made;
      names.push(made.label);
      if (canPlay(made.live) && !(made.live?.kind === 'world' && made.live.of === 'trial')) this.play(made.id);
    }
    if (first !== null) { this.scene.select(first.id); this.#touched = first.id; }
    const no = full ? `${MOST_SCENES} real-world scenes at once is as many as the graphics card should carry. Take one off first.` : '';
    return [names.length === 0 ? '' : `${list(names)} ${names.length === 1 ? 'is' : 'are'} in Spatial.`, no].filter((part) => part !== '').join(' ');
  }
  /** Where it lies over the least of what is there already, and as near to the middle as that can be. */
  #room(scale: number, wide: number): readonly [number, number] {
    const { layout, objects } = this.scene;
    const half = (size: number, times: number) => [(layout.object * size * times) / 2 / layout.width, (layout.object * size) / 2 / layout.height] as const;
    const [w, h] = half(scale, wide);
    const over = (x: number, y: number) => objects.reduce((sum, each) => { const [a, b] = half(each.scale, each.wide ?? 1); return sum + Math.max(0, Math.min(x + w, each.x + a) - Math.max(x - w, each.x - a)) * Math.max(0, Math.min(y + h, each.y + b) - Math.max(y - h, each.y - b)); }, 0);
    let best: readonly [number, number] = [0.5, 0.45];
    let least = Infinity;
    for (const y of [0.45, 0.33, 0.57, 0.26, 0.66]) for (let i = 0; i < 17; i += 1) { const x = 0.5 + (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * 0.045; if (x - w < -0.02 || x + w > 1.0) continue; const cost = over(x, y) * 40 + Math.hypot(x - 0.5, (y - 0.45) * 1.4); if (cost < least - 1e-9) { least = cost; best = [x, y]; } }
    return best;
  }
  /** One of the buttons on the other screens: this, there, and go there to see it. */
  async send(from: From): Promise<string> {
    const things = await this.#current(from);
    if (things.length === 0) return 'There is nothing here to put there yet.';
    const said = this.put(things);
    this.#go();
    return said;
  }
  #go(): void { if (!this.open) this.#options.bus.emit('WORKSPACE_REQUESTED', { workspace: 'spatial' }); }
  async #busy<T>(what: string, work: () => Promise<T>): Promise<T> { this.busy = what; this.trouble = null; this.tell(); try { return await work(); } finally { this.busy = null; this.tell(); } }

  /** Make it first, by whoever makes such things, and then put it there. */
  /** It is put there as soon as there is something to put, and swapped for the finer one where it stands, once that is done. */
  #sharpen(): void {
    const { solid } = this.#options;
    const was = solid.solid;
    void solid.finished.then(() => {
      const now = solid.solid;
      if (was === null || now === null || now === was || now.name !== was.name) return;
      for (const one of this.scene.objects) if (one.live?.kind === 'solid' && one.live.solid === was) this.scene.renew(one.id, { ...one.live, solid: now });
    });
  }
  async #make(text: string, aloud: boolean, later?: (said: string) => void): Promise<string> {
    const { solid, paint, lab, chemistry } = this.#options;
    const design = solid.wanted(text);
    if (design !== null) { await this.#busy(`Designing ${design.what}`, () => solid.make(design.what)); this.#sharpen(); const said = this.put(this.fromSolid()); this.#go(); return `${said}${solid.ready ? '' : ' I built it from simple shapes, so it is plain.'}`; }
    const picture = paint.wanted(text);
    if (picture !== null) {
      await this.#busy(`Drawing ${picture.what}`, async () => (picture.how === 'paint' && paint.cannotPaint === null ? paint.paint(picture.what) : paint.draw(picture.what)));
      const said = this.put(await this.fromPaint());
      this.#go();
      return said;
    }
    if (chemistry.matches(text)) {
      const before = lab.state;
      const answer = await chemistry.answer(text, aloud, later);
      const { state } = lab;
      // It asks for the details first, and is put there once they are given.
      if (state.form !== null && state.simulation === before.simulation && state.mix === before.mix) { this.#await(); return `${answer ?? ''} When it starts I will put it in Spatial.`.trim(); }
      const things = state === before ? [] : this.fromLab();
      if (things.length === 0) return answer ?? 'That came to nothing that can be shown.';
      const said = this.put(things);
      this.#options.bus.emit('WORKSPACE_REQUESTED', { workspace: 'spatial' });
      return [answer, said].filter((part) => part !== null && part !== '').join(aloud ? ' ' : '\n\n');
    }
    // Something that is there already, called by a whole sentence: "show benzene in Spatial".
    const things = await this.find(text.replace(/^(?:give(?: me| us)?|get me|i (?:want|need|'d like)|let me (?:see|have)|have|make|create|show(?: me)?|run|draw|build|generate) /i, ''));
    if (typeof things === 'string') return things;
    const said = this.put(things);
    this.#go();
    return said;
  }
  /** Once, and not for ever: what is begun within a few minutes is what was meant. */
  #await(): void {
    this.#waiting?.();
    const { lab, bus } = this.#options;
    const had = lab.state;
    const stop = () => { off(); clearTimeout(timer); this.#waiting = null; };
    const off = lab.subscribe(() => { const { state } = lab; if (state.form !== null) return; stop(); if ((state.simulation !== null && state.simulation !== had.simulation) || (state.mix !== null && state.mix !== had.mix)) { this.put(this.fromLab()); bus.emit('WORKSPACE_REQUESTED', { workspace: 'spatial' }); } });
    const timer = setTimeout(stop, 10 * 60_000);
    this.#waiting = stop;
  }

  /* ---------------------------- being told ---------------------------- */

  #named(): readonly Named[] { return this.scene.objects.map((one) => ({ id: one.id, label: one.label, sorts: sortsOf(one) })); }
  /** Those that were meant, or those there is a choice between, or null where it was none of them. */
  #meant(what: string, it: StageAsked): { readonly ids: readonly string[] } | { readonly which: readonly string[] } | null {
    const all = this.scene.objects;
    if (all.length === 0) return null;
    const able = it.do === 'play' || it.do === 'pause' || it.do === 'again' ? all.filter((one) => canPlay(one.live)) : all;
    if (able.length === 0) return null;
    if (ALL.test(what)) return { ids: able.map((one) => one.id) };
    if (IT.test(what)) {
      const here = (id: string | null) => (id !== null && able.some((one) => one.id === id) ? id : null);
      const id = (/^(?:this|that)/i.test(what) ? here(this.pointed) : null) ?? here(this.scene.selectedId) ?? here(this.#touched) ?? here(this.pointed) ?? (able.length === 1 ? able[0]!.id : null);
      return id === null ? { which: able.map((one) => one.id) } : { ids: [id] };
    }
    const found = named(what, this.#named());
    if (found.length === 0) return null;
    if (found.length === 1 || (/s$/i.test(what) && !/^(?:the )?[\w-]*ss$/i.test(what) && found.every((one) => !new RegExp(`\\b${what.replace(/^the /i, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i').test(one.label)))) return { ids: found.map((one) => one.id) };
    const near = found.find((one) => one.id === this.scene.selectedId);
    return near !== undefined ? { ids: [near.id] } : { which: found.map((one) => one.id) };
  }
  #moment(text: string): { readonly what: NonNullable<ReturnType<typeof askedOfMoment>>['what']; readonly of: SpatialObject } | null {
    if (!this.open) return null;
    const asked = askedOfMoment(text);
    if (asked === null) return null;
    const live = this.scene.objects.filter((one) => one.live !== undefined && one.live.kind !== 'solid');
    const of = live.find((one) => one.id === this.scene.selectedId) ?? live.find((one) => one.id === this.#touched) ?? (live.length === 1 ? live[0] : undefined);
    return of === undefined ? null : { what: asked.what, of };
  }
  #pending(text: string): { readonly it: StageAsked; readonly ids: readonly string[] } | null {
    const asking = this.#asking;
    if (asking === null || !this.open || Date.now() - asking.at > RECENT_MS) return null;
    const said = text.trim().replace(/[.!?]+$/, '');
    if (ALL.test(said)) return { it: asking.it, ids: asking.of };
    const found = named(said, this.#named()).filter((one) => asking.of.includes(one.id));
    return found.length === 1 ? { it: asking.it, ids: [found[0]!.id] } : null;
  }
  #fits(it: Asked): boolean {
    if (it.kind === 'put' || it.kind === 'test') return true;
    if (this.scene.objects.length === 0) return false;
    if (it.kind === 'more') return this.#did !== null && Date.now() - this.#did.at < RECENT_MS;
    return it.kind !== 'one' || it.all.every((one) => this.#meant(one.what, one.it) !== null && (one.it.do !== 'beside' || named(one.it.other, this.#named()).length > 0 || IT.test(one.it.other)));
  }
  matches(text: string): boolean {
    if (this.#pending(text) !== null) return true;
    const it = askedStage(text, this.open);
    return it !== null ? this.#fits(it) : this.#moment(text) !== null;
  }
  async answer(text: string, aloud = false, later?: (said: string) => void): Promise<string | null> {
    try {
      const pending = this.#pending(text);
      if (pending !== null) { this.#asking = null; return this.#each([{ it: pending.it, what: '' }], [pending.ids]); }
      const it = askedStage(text, this.open);
      if (it === null) { const asked = this.#moment(text); const moment = asked === null ? null : momentOf(asked.of.live!, asked.of.label); return asked === null || moment === null ? null : answerMoment(asked.what, moment, this.#options.lab.level, aloud); }
      if (!this.#fits(it)) return null;
      this.#asking = null;
      return await this.does(it, aloud, later);
    } catch (error) { const said = error instanceof Error && 'userMessage' in error ? String(error.userMessage) : messageFrom(error); this.trouble = said; this.tell(); return said; }
  }
  async does(it: Asked, aloud = false, later?: (said: string) => void): Promise<string> {
    if (it.kind === 'put') {
      if (it.make) return this.#make(it.what, aloud, later);
      const things = await this.#busy(`Looking for ${it.what}`, () => this.find(it.what));
      if (typeof things === 'string') return things;
      const said = this.put(things);
      this.#go();
      return said;
    }
    if (it.kind === 'test') { this.test(); this.#go(); return 'A test object is on the stage, to practise on.'; }
    if (it.kind === 'clear') return this.#options.clear();
    if (it.kind === 'order') return `From the front to the back: ${list([...this.scene.objects].reverse().map((one) => one.label))}.`;
    const all = it.kind === 'more' ? this.#did?.all ?? [] : it.all;
    const meant: string[][] = [];
    for (const one of all) {
      // The second of two things is done to what the first was done to.
      const got = IT.test(one.what) && meant.length > 0 ? { ids: meant.at(-1)! } : this.#meant(one.what, one.it);
      if (got === null) return 'I could not tell which one you mean.';
      if ('which' in got) { this.#asking = { it: one.it, of: got.which, at: Date.now() }; return `Which one: ${list(got.which.slice(0, 8).map((id) => this.scene.get(id)?.label ?? '')).replace(/ and (?=[^,]*$)/, ' or ')}?`; }
      meant.push([...got.ids]);
    }
    return this.#each(all, meant);
  }
  async #each(all: readonly OfOne[], meant: ReadonlyArray<readonly string[]>): Promise<string> {
    const said: string[] = [];
    for (const [i, { it }] of all.entries()) for (const id of meant[i] ?? []) said.push(await this.act(it, id));
    const last = meant.at(-1)?.at(-1) ?? null;
    if (last !== null) this.#touched = last;
    if (all.every(({ it }) => !['remove', 'select', 'reset'].includes(it.do))) this.#did = { all: all.map((one, i) => ({ ...one, what: (meant[i]?.length ?? 0) > 1 ? one.what : 'it' })), at: Date.now() };
    return said.join(' ');
  }
  test(): SpatialObject { const { scene } = this; return scene.add({ label: `Test object ${scene.objects.filter((one) => one.test === true).length + 1}`, test: true, x: 0.5, y: 0.5, scale: 1, rotation: 0 }); }

  /** How large it is now beside what it was, in words. */
  size(one: SpatialObject): string {
    const ratio = this.scene.ratio(one.id);
    const much = Math.round(Math.abs(ratio - 1) * 100);
    const was = (one.base ?? one.scale) === (one.natural ?? 1) ? 'its original size' : 'you had made it';
    return much === 0 ? (was === 'its original size' ? 'its original size' : 'as large as you made it') : `${much}% ${ratio < 1 ? 'smaller' : 'bigger'} than ${was}`;
  }
  /** One thing done to one of them, and what there is to say about it. */
  async act(it: StageAsked, id: string): Promise<string> {
    const { scene } = this;
    const one = scene.get(id);
    if (one === undefined) return 'That is not on the stage any more.';
    const name = one.test === true || one.label.length > 40 ? one.label.slice(0, 60) : one.label;
    const now = () => scene.get(id)!;
    const back = scene.objects.length - 1;
    if (it.do !== 'remove' && it.do !== 'copy' && scene.selectedId !== id) scene.select(id);
    if (['size', 'times', 'reset', 'move', 'turn'].includes(it.do)) { this.glides = id; clearTimeout(this.#glided); this.#glided = setTimeout(() => { this.glides = null; this.tell(); }, 420); }
    switch (it.do) {
      case 'size': {
        if (scene.step(id, it.way) === null) return `${name} is ${this.size(one)}, and ${it.way > 0 ? '60% bigger' : '60% smaller'} is as far as I go when you say it. With your hands, or the wheel of the mouse, you can make it any size.`;
        return `${name} is ${this.size(now())}.`;
      }
      case 'times': scene.sizeTo(id, it.by); return `${name} is ${this.size(now())}.`;
      case 'reset': scene.resetSize(id); return `${name} is back to its original size.`;
      case 'layer': if (it.to === 'back') scene.sendToBack(id); else scene.bringToFront(id); return back === 0 ? `${name} is the only thing there, so there is nothing ${it.to === 'back' ? 'to be behind' : 'to be in front of'} yet. It will stay at the ${it.to}.` : `${name} is all the way at the ${it.to}, ${it.to === 'back' ? 'behind' : 'in front of'} ${others(back)}.`;
      case 'shift': return scene.shift(id, it.way) ? `${name} is one layer further ${it.way > 0 ? 'forward' : 'back'}. It is layer ${scene.layer(id)} of ${back + 1}, counted from the front.` : `${name} is already all the way at the ${it.way > 0 ? 'front' : 'back'}.`;
      case 'beside': { const other = IT.test(it.other) ? this.#touched : named(it.other, this.#named()).find((each) => each.id !== id)?.id ?? null; return other !== null && scene.beside(id, other, it.way) ? `${name} is just ${it.way > 0 ? 'in front of' : 'behind'} ${scene.get(other)?.label ?? 'it'}.` : 'I could not tell what to put it beside.'; }
      case 'turn': {
        const deep = one.live !== undefined && canTurn(one.live);
        if (deep && (it.round !== 0 || it.over !== 0)) { scene.spin(id, false); scene.turnBy(id, it.round, it.over); return `${name} is turned.`; }
        if (it.flat === 0 && it.round === 0) return `${name} is flat, so it cannot be tilted. Only what is in 3D can.`;
        scene.setRotation(id, one.rotation + (it.flat !== 0 ? it.flat : it.round));
        return `${name} is turned.`;
      }
      case 'spin': if (one.live === undefined || !canTurn(one.live)) return `${name} is flat. Only what is in 3D can go round by itself.`; scene.spin(id, it.on); return `${name} is ${it.on ? 'turning' : 'still'}.`;
      case 'move': {
        const by = it.some ? 0.07 : 0.18;
        const at = WHERE[it.to];
        scene.move(id, at !== undefined ? at[0] ?? one.x : one.x + (it.to === 'left' ? -by : it.to === 'right' ? by : 0), at !== undefined ? at[1] ?? one.y : one.y + (it.to === 'up' ? -by : it.to === 'down' ? by : 0));
        return `${name} is moved.`;
      }
      case 'play': case 'again': if (!canPlay(one.live)) return `There is nothing in ${name} to play.`; this.play(id, it.do === 'again' ? 'start' : 'here'); return it.do === 'again' ? `${name} is playing from the start.` : `${name} is going.`;
      case 'pause': if (!canPlay(one.live)) return `There is nothing in ${name} to pause.`; this.pause(id); return `${name} is paused.`;
      case 'select': return `${name} is selected.`;
      case 'copy': { const copy = scene.duplicate(id); if (copy !== null) this.#touched = copy.id; return `There are two of ${name} now.`; }
      case 'remove': return this.#options.remove(id);
    }
  }
}
