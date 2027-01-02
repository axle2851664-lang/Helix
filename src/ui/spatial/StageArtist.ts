import { extentOf, facing, farEnough, seenAt, spin, times, trued, type Extent } from '../molecular/turning.js';
import { BUILDS, Painter, type Aside, type Eye, type Style } from '../molecular/painter.js';
import { boxOf } from '../molecular/boxOf.js';
import type { Moving } from '../molecular/MoleculeView.js';
import { between } from '../../molecular/scene.js';
import { elementRegistry } from '../../molecular/registry.js';
import type { Molecule } from '../../molecular/molecule.js';
import type { Live } from '../../spatial/live.js';
import type { SpatialObject, SpatialScene } from '../../spatial/SpatialScene.js';
import { posed, type Solid } from '../../solid/solid.js';
import { keepDrawing } from '../graphics/keepDrawing.js';
import { fitOf, SolidView } from '../solid/SolidView.js';

/** More points than this across is finer than can be told, however large it is made. */
const FINEST = 1_400;
const LEAST = 96;
/** Thirty in a second is as many as any of this needs. */
const EACH_MS = 31;
const TURNS_A_SECOND = 0.42;

/** What is kept of each, from one painting to the next. */
interface Kept { live: Live; aside: Aside | null; molecule: Molecule | null; moving: Moving | null; extent: Extent; faces: readonly number[]; drawn: string; seconds: number; fresh: boolean; places: Float32Array | null; style: Style; /** Its colours have been changed in the table. */ stale: boolean }

/** As far as it really reaches from its middle, whichever way it is turned, so that it fills the room it has and never goes out of it. */
const reaches = new WeakMap<Solid, number>();
function fitted({ solid, size }: Extract<Live, { kind: 'solid' }>) {
  const fit = fitOf(size.low, size.high);
  if (solid.motions.length > 0) return fit;
  let most = reaches.get(solid);
  if (most === undefined) {
    most = 0;
    const mats = posed(solid, null, 0);
    for (const piece of solid.pieces) { const m = mats[piece.node]!; for (let i = 0; i < piece.at.length; i += 9) { const [x, y, z] = [piece.at[i]!, piece.at[i + 1]!, piece.at[i + 2]!]; let far = 0; for (let k = 0; k < 3; k += 1) far += (m[k]! * x + m[4 + k]! * y + m[8 + k]! * z + m[12 + k]! - fit.middle[k]!) ** 2; if (far > most) most = far; } }
    most = Math.sqrt(most) || 1;
    reaches.set(solid, most);
  }
  const by = 1 / most;
  return { ...fit, by, floor: (fit.floor / fit.by) * by, mat: Float64Array.of(by, 0, 0, 0, 0, by, 0, 0, 0, 0, by, 0, ...fit.middle.map((one) => -one * by), 1) };
}

/**
 * Draws everything in 3D that is on the stage, each on a canvas of its own with nothing
 * behind it, so that they can lie over and under one another and the camera's picture.
 *
 * The graphics card is asked for once for all the molecules and once for all the other
 * things, however many there are. One each, and the card drops the oldest at the
 * sixteenth, which would be somebody's.
 */
export class StageArtist {
  readonly #scene: SpatialScene;
  readonly #still: () => boolean;
  readonly #failed: (why: string) => void;
  readonly #canvases = new Map<string, HTMLCanvasElement>();
  readonly #kept = new Map<string, Kept>();
  #painter: { readonly it: Painter; readonly canvas: HTMLCanvasElement } | null = null;
  #view: { readonly it: SolidView; readonly canvas: HTMLCanvasElement } | null = null;
  readonly #stops: Array<() => void> = [];
  #asked = { painter: false, view: false };
  #request = 0;
  #before = 0;
  constructor(scene: SpatialScene, still: () => boolean, failed: (why: string) => void) { this.#scene = scene; this.#still = still; this.#failed = failed; }

  attach(id: string, canvas: HTMLCanvasElement): () => void {
    this.#canvases.set(id, canvas);
    const had = this.#kept.get(id);
    if (had !== undefined) had.drawn = '';
    return () => { if (this.#canvases.get(id) === canvas) this.#canvases.delete(id); };
  }
  start(): () => void {
    const loop = (now: number) => { this.#request = requestAnimationFrame(loop); if (!document.hidden) this.#paint(now); };
    this.#request = requestAnimationFrame(loop);
    const recoloured = elementRegistry.subscribe(() => { for (const one of this.#kept.values()) { one.stale = true; one.drawn = ''; } });
    return () => { cancelAnimationFrame(this.#request); recoloured(); this.#stops.splice(0).forEach((stop) => stop()); this.#painter = null; this.#view = null; this.#kept.clear(); this.#asked = { painter: false, view: false }; };
  }
  /** Only when there is something for it. */
  #cards(molecules: boolean, solids: boolean): void {
    const made = () => { const it = document.createElement('canvas'); it.width = it.height = 256; return it; };
    const again = () => { for (const one of this.#kept.values()) { one.aside = null; one.drawn = ''; } };
    if (molecules && !this.#asked.painter) { this.#asked.painter = true; this.#stops.push(keepDrawing<Painter>({ canvas: made, make: (canvas, light) => new Painter(canvas, light, true), ready: (it, canvas) => { this.#painter = { it, canvas }; again(); }, gone: () => { this.#painter = null; }, failed: this.#failed })); }
    if (solids && !this.#asked.view) { this.#asked.view = true; this.#stops.push(keepDrawing<SolidView>({ canvas: made, make: (canvas) => new SolidView(canvas, again, true), ready: (it, canvas) => { this.#view = { it, canvas }; again(); }, gone: () => { this.#view = null; }, failed: this.#failed })); }
  }
  #keep(one: SpatialObject, live: Live): Kept {
    const had = this.#kept.get(one.id);
    if (had !== undefined && had.live === live) return had;
    if (had?.aside != null) this.#painter?.it.forget(had.aside);
    const base = { live, aside: null, drawn: '', seconds: 0, fresh: true, places: null, moving: null, molecule: null, extent: { middle: [0, 0, 0], reach: 1 } as Extent, faces: spin(1, 0), style: 'ball' as Style, stale: false };
    let kept: Kept = base;
    if (live.kind === 'molecule') { const extent = extentOf(live.molecule); kept = { ...base, molecule: live.molecule, extent, faces: facing(live.molecule, extent), style: live.molecule.atoms.length > 250 ? 'stick' : 'ball' }; }
    else if (live.kind === 'simulation') { const { molecule, moving } = boxOf(live.run, live.run.plan.world.atoms.length, this.#still); const box = moving.box(); kept = { ...base, molecule, moving, extent: { middle: [0, 0, 0], reach: box * 0.84 }, faces: times(spin(0, 0.32), spin(1, -0.5)) }; }
    else if (live.kind === 'reaction' && live.play.scene !== null) { const { before, after } = live.play.scene; kept = { ...base, molecule: before, extent: extentOf({ ...before, atoms: [...before.atoms, ...after.atoms] }), faces: spin(0, 0.22) }; }
    this.#kept.set(one.id, kept);
    return kept;
  }

  #paint(now: number): void {
    if (now - this.#before < EACH_MS) return;
    const passed = Math.min(0.1, (now - this.#before) / 1_000);
    this.#before = now;
    const { objects, layout } = this.#scene;
    const shown = objects.flatMap((one) => (one.live !== undefined && one.live.kind !== 'world' && this.#canvases.has(one.id) ? [{ one, live: one.live, canvas: this.#canvases.get(one.id)! }] : []));
    for (const id of this.#kept.keys()) if (!objects.some((one) => one.id === id)) { const aside = this.#kept.get(id)?.aside; if (aside != null) this.#painter?.it.forget(aside); this.#kept.delete(id); this.#scene.gone.delete(id); }
    if (shown.length === 0) return;
    this.#cards(shown.some(({ live }) => live.kind !== 'solid'), shown.some(({ live }) => live.kind === 'solid'));
    this.#view?.it.keepOnly(new Set(shown.flatMap(({ live }) => (live.kind === 'solid' ? [live.solid] : []))));
    const sharp = Math.min(2, window.devicePixelRatio || 1);
    for (const { one, live, canvas } of shown) {
      const kept = this.#keep(one, live);
      if (one.spinning === true && !this.#still()) this.#scene.gone.set(one.id, (this.#scene.gone.get(one.id) ?? 0) + passed * TURNS_A_SECOND);
      // In steps, so that being made larger by hand is not a new size sixty times a second.
      const high = Math.max(LEAST, Math.min(FINEST, Math.ceil((layout.object * one.scale * sharp) / 64) * 64));
      const wide = Math.round(high * (one.wide ?? 1));
      const turn = (one.turn ?? 0) + (this.#scene.gone.get(one.id) ?? 0);
      const key = `${wide}x${high} ${turn.toFixed(4)} ${(one.tilt ?? 0).toFixed(4)}`;
      if (live.kind === 'solid') this.#solid(live, kept, canvas, { wide, high, turn, tilt: one.tilt ?? 0, held: one.held === true, spins: one.spinning === true, passed, key });
      else this.#atoms(live, kept, canvas, { wide, high, turn, tilt: one.tilt ?? 0, now, key });
    }
  }
  #onto(canvas: HTMLCanvasElement, from: HTMLCanvasElement, wide: number, high: number): CanvasRenderingContext2D | null {
    if (canvas.width !== wide || canvas.height !== high) { canvas.width = wide; canvas.height = high; }
    const on = canvas.getContext('2d');
    if (on === null) return null;
    on.clearRect(0, 0, wide, high);
    on.drawImage(from, 0, 0, wide, high);
    return on;
  }
  #solid(live: Extract<Live, { kind: 'solid' }>, kept: Kept, canvas: HTMLCanvasElement, at: { wide: number; high: number; turn: number; tilt: number; held: boolean; spins: boolean; passed: number; key: string }): void {
    if (this.#view === null) return;
    const { it, canvas: card } = this.#view;
    const moves = live.solid.motions.length > 0 && !at.held && !this.#still();
    if (moves) kept.seconds += at.passed;
    const key = `${at.key} ${kept.seconds.toFixed(3)}`;
    if (kept.drawn === key) return;
    kept.drawn = key;
    if (card.width !== at.wide || card.height !== at.high) { card.width = at.wide; card.height = at.high; }
    it.use(live.solid);
    const fit = fitted(live);
    it.paint(live.solid, fit, { turn: at.turn + 0.5, tilt: Math.max(-1.5, Math.min(1.5, 0.22 + at.tilt)), away: 3.45, pan: [0, 0] }, { wide: at.wide, high: at.high, middle: at.wide / 2, up: at.high / 2, half: at.high / 2 }, { style: live.style, stuff: live.stuff, cut: null, motion: live.solid.motions.length > 0 ? 0 : null, seconds: kept.seconds, grid: 1, best: !at.spins && !moves, unit: live.mm ?? (150 * fit.by) / 2 });
    this.#onto(canvas, card, at.wide, at.high);
    canvas.dataset['painted'] = String(Number(canvas.dataset['painted'] ?? 0) + 1);
  }
  #atoms(live: Exclude<Live, { kind: 'solid' | 'world' }>, kept: Kept, canvas: HTMLCanvasElement, at: { wide: number; high: number; turn: number; tilt: number; now: number; key: string }): void {
    if (this.#painter === null || kept.molecule === null) return;
    const { it, canvas: card } = this.#painter;
    const places = kept.moving?.next(at.now) ?? null;
    if (places !== null) kept.places = places;
    const where = live.kind === 'reaction' ? ` ${live.play.at.toFixed(4)}` : '';
    const key = `${at.key}${where}`;
    if (kept.drawn === key && places === null && kept.aside !== null) return;
    kept.drawn = key;
    if (card.width !== at.wide || card.height !== at.high) { card.width = at.wide; card.height = at.high; }
    const { scene } = live.kind === 'reaction' ? live.play : { scene: null };
    const molecule = scene === null || live.kind !== 'reaction' ? kept.molecule : between(scene, live.play.at);
    if (kept.aside === null || kept.stale || live.kind === 'reaction') {
      // What it was before is given back to the card by what takes its place.
      if (kept.aside !== null) it.take(kept.aside);
      kept.stale = false;
      it.load(molecule);
      const { moving } = kept;
      const mark = (i: number) => (moving !== null && i >= moving.front ? (moving.crowd ? 4 : 3) : 0);
      it.mark(mark, (i) => mark(molecule.bonds[i]?.a ?? 0));
      if (kept.places !== null) it.move(kept.places);
    } else { it.take(kept.aside); if (places !== null) it.move(places); }
    const [x, y, z] = kept.extent.middle;
    const eye: Eye = { turn: trued(times(times(spin(0, at.tilt), spin(1, at.turn)), kept.faces)), target: [x, y, z], away: farEnough(kept.extent, at.wide, at.high) * 0.85 };
    it.paint({ eye, build: BUILDS[kept.style], width: at.wide, height: at.high, shift: 0, reach: kept.extent.reach });
    kept.aside = it.aside();
    const on = this.#onto(canvas, card, at.wide, at.high);
    if (on !== null && kept.moving !== null) {
      // The edges of the box that it is all in.
      const half = kept.moving.box() / 2;
      const corners = Array.from({ length: 8 }, (_, i) => seenAt({ x: i & 1 ? half : -half, y: i & 2 ? half : -half, z: i & 4 ? half : -half }, eye, at.high));
      on.strokeStyle = 'rgba(255, 120, 138, 0.45)';
      on.lineWidth = Math.max(1, at.high / 420);
      on.beginPath();
      for (let i = 0; i < 8; i += 1) for (const step of [1, 2, 4]) { const [p, q] = [corners[i], corners[i | step]]; if ((i & step) === 0 && p != null && q != null) { on.moveTo(at.wide / 2 + p.x, at.high / 2 + p.y); on.lineTo(at.wide / 2 + q.x, at.high / 2 + q.y); } }
      on.stroke();
    }
    canvas.dataset['painted'] = String(Number(canvas.dataset['painted'] ?? 0) + 1);
  }
}
