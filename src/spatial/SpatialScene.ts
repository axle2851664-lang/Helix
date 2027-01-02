import type { EventBus } from '../core/EventBus.js';
import { canTurn, type Live } from './live.js';

/**
 * Spatial object state (spec 12).
 *
 * Positions are normalised 0..1 against the viewport, so an object stays where
 * the user put it when the window resizes and when the camera resolution
 * differs from the display. Gestures produce normalised coordinates too, which
 * means the same numbers drive both gesture and mouse input - the fallback is
 * genuinely the same code path, not a parallel implementation.
 */

export interface SpatialObject {
  id: string;
  label: string;
  /** Put there to practise on. It stands for nothing. */
  test?: boolean;
  /** Normalised centre, 0..1 of the viewport. */
  x: number;
  y: number;
  /** Relative size, 1 being the natural size. */
  scale: number;
  /**
   * What "smaller" and "bigger" are counted from when they are said: the size it
   * was put there at, or the one that hands have given it since.
   */
  base?: number;
  /** The size it was put there at, which is what it goes back to. */
  natural?: number;
  /** How many times as wide as it is high. */
  wide?: number;
  /** Sent to the back or the front on purpose, and so not moved from there by being picked up. */
  pin?: 'back' | 'front';
  /** Something in 3D or a simulation, which is drawn afresh as it moves. */
  live?: Live;
  /** How far it is turned round, and tipped. Only what is in 3D can be. In radians. */
  turn?: number;
  tilt?: number;
  /** Going round by itself. */
  spinning?: boolean;
  /** Its own moving parts are held still. */
  held?: boolean;
  /** Rotation in radians. */
  rotation: number;
  /** Asset backing this object, when it came from a project. */
  assetId?: string;
  projectId?: string;
  /** Object-URL or data source for rendering. */
  src?: string;
  /**
   * The page an image came from, when it came from a search.
   *
   * Kept on the object so the palm-out menu can offer to open it. An image
   * separated from its page cannot be credited or checked, and the stage is
   * exactly where that separation would otherwise happen.
   */
  sourceUrl?: string;
}

function newId(): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `obj_${random}`;
}

const MIN_SCALE = 0.05;
/**
 * As much as they want with their hands. At this one of them is twenty screens wide, and
 * past it the numbers that a picture is drawn by begin to run out.
 */
const MAX_SCALE = 80;

/** What is said makes it this much smaller or bigger than it was, one after another and no further. */
export const STEPS = [0.15, 0.3, 0.45, 0.6] as const;
const RUNGS = [...STEPS.map((step) => 1 - step).reverse(), 1, ...STEPS.map((step) => 1 + step)];
/** The next of them from here. Null where that was the last. */
export function nextRung(now: number, way: 1 | -1): number | null {
  const more = way > 0 ? RUNGS.find((rung) => rung > now + 0.004) : [...RUNGS].reverse().find((rung) => rung < now - 0.004);
  return more ?? null;
}

export interface StageLayout {
  /** In pixels, as drawn. */
  readonly width: number;
  readonly height: number;
  /** The side of an object whose scale is 1. */
  readonly object: number;
}

/** How far outside an object still picks it up, in its own natural sizes. */
const NEAR = 0.22;

const fits = (scale: number): number => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

/** An object's natural size on a stage of this size. It grows with the stage. */
export const objectSize = (width: number, height: number): number => Math.round(Math.max(110, Math.min(320, Math.min(width / 1.78, height) * 0.22)));

export class SpatialScene {
  #layout: StageLayout = { width: 1280, height: 720, object: objectSize(1280, 720) };
  #objects: SpatialObject[] = [];
  #selectedId: string | null = null;
  readonly #bus: EventBus | undefined;
  readonly #listeners = new Set<() => void>();

  constructor(bus?: EventBus) {
    this.#bus = bus;
  }

  get objects(): readonly SpatialObject[] {
    return this.#objects;
  }

  get selectedId(): string | null {
    return this.#selectedId;
  }

  get selected(): SpatialObject | null {
    return this.#objects.find((object) => object.id === this.#selectedId) ?? null;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #notify(): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener();
      } catch {
        // A broken listener must not corrupt scene state.
      }
    }
  }

  add(object: Omit<SpatialObject, 'id'> & { id?: string }): SpatialObject {
    const created: SpatialObject = {
      id: object.id ?? newId(),
      label: object.label,
      x: this.#keep(object, object.x, 'width'),
      y: this.#keep(object, object.y, 'height'),
      scale: fits(object.scale),
      rotation: object.rotation,
      ...(object.assetId !== undefined ? { assetId: object.assetId } : {}),
      ...(object.projectId !== undefined ? { projectId: object.projectId } : {}),
      ...(object.src !== undefined ? { src: object.src } : {}),
      ...(object.sourceUrl !== undefined ? { sourceUrl: object.sourceUrl } : {}),
      ...(object.test === true ? { test: true } : {}),
      ...(object.base !== undefined ? { base: object.base } : {}),
      ...(object.natural !== undefined ? { natural: object.natural } : {}),
      ...(object.wide !== undefined ? { wide: object.wide } : {}),
      ...(object.live !== undefined ? { live: object.live } : {}),
      ...(object.turn !== undefined ? { turn: object.turn } : {}),
      ...(object.tilt !== undefined ? { tilt: object.tilt } : {}),
      ...(object.spinning === true ? { spinning: true } : {}),
    };
    this.#objects = [...this.#objects, created];
    this.#settle();
    this.#notify();
    return created;
  }

  get(id: string): SpatialObject | undefined {
    return this.#objects.find((object) => object.id === id);
  }

  /** How big the stage is drawn, and an object on it at its natural size. */
  get layout(): StageLayout {
    return this.#layout;
  }
  set layout(next: StageLayout) {
    if (next.width > 0 && next.height > 0 && next.object > 0) this.#layout = next;
  }

  /**
   * The object at a point, as it is drawn: its own size, turned as it is.
   *
   * It used to be anything within a fixed distance of the centre, measured
   * across and down as though the stage were square. Corners could not be
   * picked up, and the empty space beside a small picture could.
   *
   * Topmost first. If the point is on nothing, the nearest within `reach`
   * pixels: a hand in the air is not a mouse, and nobody aims at nothing.
   */
  hitTest(point: { x: number; y: number }, reach = this.#layout.object * NEAR): SpatialObject | null {
    let near: { object: SpatialObject; away: number } | null = null;
    for (let i = this.#objects.length - 1; i >= 0; i -= 1) {
      const object = this.#objects[i];
      if (!object) continue;
      const away = this.#distance(object, point);
      if (away <= 0) return object;
      if (away <= reach && (near === null || away < near.away)) near = { object, away };
    }
    return near?.object ?? null;
  }

  /** From a point to an object's edge in pixels. Nothing or less is on it. */
  #distance(object: SpatialObject, point: { x: number; y: number }): number {
    const dx = (point.x - object.x) * this.#layout.width;
    const dy = (point.y - object.y) * this.#layout.height;
    const cos = Math.cos(-object.rotation);
    const sin = Math.sin(-object.rotation);
    const half = (this.#layout.object * object.scale) / 2;
    // A molecule has no corners, and what is seen through beside it can be picked up.
    if (object.live !== undefined && canTurn(object.live) && object.live.kind !== 'simulation') return Math.hypot(dx, dy) - half * 0.92;
    const across = Math.abs(dx * cos - dy * sin) - half * (object.wide ?? 1);
    const down = Math.abs(dx * sin + dy * cos) - half;
    return across <= 0 && down <= 0 ? Math.max(across, down) : Math.hypot(Math.max(0, across), Math.max(0, down));
  }

  select(id: string | null): void {
    if (this.#selectedId === id) return;
    this.#selectedId = id;
    this.#bus?.emit('SPATIAL_OBJECT_SELECTED', { objectId: id });
    this.#notify();
  }

  move(id: string, x: number, y: number): void {
    const object = this.get(id);
    if (!object) return;
    const nextX = this.#keep(object, x, 'width');
    const nextY = this.#keep(object, y, 'height');
    if (object.x === nextX && object.y === nextY) return;

    this.#objects = this.#objects.map((candidate) =>
      candidate.id === id ? { ...candidate, x: nextX, y: nextY } : candidate,
    );
    this.#bus?.emit('SPATIAL_OBJECT_MOVED', { objectId: id, position: [nextX, nextY, 0] });
    this.#notify();
  }

  /**
   * Any size. Done by hand, that is what it is from then on, and what is said next is
   * counted from there. `base` is given when it was said.
   */
  setScale(id: string, scale: number, base: number = scale): void {
    const object = this.get(id);
    if (!object) return;
    const next = fits(scale);
    if (object.scale === next) return;

    // Made smaller, what had been pushed mostly off the edge has to come back.
    const sized = { ...object, scale: next };
    this.#change(id, { scale: next, base, x: this.#keep(sized, object.x, 'width'), y: this.#keep(sized, object.y, 'height') });
    this.#bus?.emit('SPATIAL_OBJECT_SCALED', { objectId: id, scale: next });
    this.#notify();
  }

  /** How large it is beside what it is counted from. */
  ratio(id: string): number {
    const object = this.get(id);
    return object === undefined ? 1 : object.scale / (object.base ?? object.scale);
  }
  /** One step smaller or bigger than it was. The ratio it came to, or null where there are no more. */
  step(id: string, way: 1 | -1): number | null {
    const next = nextRung(this.ratio(id), way);
    return next === null ? null : this.sizeTo(id, next);
  }
  /** So many times what it is counted from. */
  sizeTo(id: string, ratio: number): number | null {
    const object = this.get(id);
    if (object === undefined) return null;
    const base = object.base ?? object.scale;
    this.setScale(id, base * ratio, base);
    return ratio;
  }
  /** As it was when it was put there. */
  resetSize(id: string): void {
    const object = this.get(id);
    if (object === undefined) return;
    this.setScale(id, object.natural ?? 1);
    if (object.turn !== undefined || object.tilt !== undefined) this.#change(id, { turn: 0, tilt: 0 });
    this.setRotation(id, 0);
  }

  setRotation(id: string, rotation: number): void {
    const object = this.get(id);
    if (!object) return;
    this.#objects = this.#objects.map((candidate) =>
      candidate.id === id ? { ...candidate, rotation } : candidate,
    );
    this.#bus?.emit('SPATIAL_OBJECT_ROTATED', { objectId: id, rotation: [0, 0, rotation] });
    this.#notify();
  }

  /** How far each that goes round by itself has got. Not told to anybody, since it is different thirty times a second. */
  readonly gone = new Map<string, number>();
  /** Round and over, for what is in 3D. */
  turnBy(id: string, round: number, over = 0): void {
    const object = this.get(id);
    if (!object || object.live === undefined) return;
    this.#change(id, { turn: (object.turn ?? 0) + round, tilt: Math.max(-1.5, Math.min(1.5, (object.tilt ?? 0) + over)) });
    this.#notify();
  }
  /** The same thing in another form, where it stands and as large and as turned as it is. */
  renew(id: string, live: Live): void {
    if (this.get(id)?.live === undefined) return;
    this.#change(id, { live });
    this.#notify();
  }
  spin(id: string, on: boolean): void {
    if (this.get(id) === undefined) return;
    this.#change(id, { spinning: on });
    this.#notify();
  }
  hold(id: string, on: boolean): void {
    if (this.get(id) === undefined) return;
    this.#change(id, { held: on });
    this.#notify();
  }
  #change(id: string, to: Partial<SpatialObject>): void {
    this.#objects = this.#objects.map((one) => (one.id === id ? { ...one, ...to } : one));
  }
  /** Some of it is always left on the stage to take hold of, however large it is. */
  #keep(object: { scale: number; wide?: number }, at: number, along: 'width' | 'height'): number {
    const half = (this.#layout.object * object.scale * (along === 'width' ? object.wide ?? 1 : 1)) / 2 / this.#layout[along];
    const least = Math.min(-0.05, 0.1 - half);
    return Math.min(1 - least, Math.max(least, at));
  }

  /** Copy an object, offset slightly so the duplicate is visibly distinct. */
  duplicate(id: string): SpatialObject | null {
    const object = this.get(id);
    if (!object) return null;

    const copy = this.add({
      ...object,
      id: newId(),
      label: object.label,
      x: object.x + 0.06,
      y: object.y + 0.06,
    });
    this.select(copy.id);
    return copy;
  }

  remove(id: string): boolean {
    const before = this.#objects.length;
    this.#objects = this.#objects.filter((object) => object.id !== id);
    if (this.#objects.length === before) return false;

    if (this.#selectedId === id) {
      this.#selectedId = null;
      this.#bus?.emit('SPATIAL_OBJECT_SELECTED', { objectId: null });
    }
    this.#notify();
    return true;
  }

  clear(): void {
    this.#objects = [];
    this.#selectedId = null;
    this.#notify();
  }

  /* ---- layers: the last in the list is drawn over all the others ---- */

  /** Those sent to the back are behind the rest, and those sent to the front before them. */
  #settle(): void {
    const of = (pin: SpatialObject['pin']) => this.#objects.filter((one) => one.pin === pin);
    this.#objects = [...of('back'), ...of(undefined), ...of('front')];
  }
  /** Which it is, counted from the front. */
  layer(id: string): number {
    const at = this.#objects.findIndex((one) => one.id === id);
    return at === -1 ? 0 : this.#objects.length - at;
  }
  /**
   * Picked up, so over the others, or what is in the hand would be hidden. What was sent to
   * the back or the front stays there, since that was asked for.
   */
  lift(id: string): void {
    const object = this.get(id);
    if (!object || object.pin !== undefined || this.#objects.at(-1) === object) return;
    this.#objects = [...this.#objects.filter((one) => one.id !== id), object];
    this.#settle();
    this.#notify();
  }
  /** Over everything, and it stays there. */
  bringToFront(id: string): void {
    this.#pin(id, 'front');
  }
  /** Behind everything, all the way, and it stays there. */
  sendToBack(id: string): void {
    this.#pin(id, 'back');
  }
  #pin(id: string, pin: 'back' | 'front'): void {
    const object = this.get(id);
    if (!object) return;
    const others = this.#objects.filter((one) => one.id !== id);
    const mine = { ...object, pin };
    this.#objects = pin === 'front' ? [...others, mine] : [mine, ...others];
    this.#notify();
  }
  /** One layer. False where there is none that way. */
  shift(id: string, way: 1 | -1): boolean {
    const at = this.#objects.findIndex((one) => one.id === id);
    const other = this.#objects[at + way];
    if (at === -1 || other === undefined) return false;
    return this.beside(id, other.id, way);
  }
  /** Just over another, or just under it. */
  beside(id: string, other: string, way: 1 | -1): boolean {
    const [object, near] = [this.get(id), this.get(other)];
    if (!object || !near || id === other) return false;
    const { pin: _pin, ...rest } = object;
    const mine: SpatialObject = near.pin === undefined ? rest : { ...rest, pin: near.pin };
    const others = this.#objects.filter((one) => one.id !== id);
    const at = others.findIndex((one) => one.id === other);
    this.#objects = [...others.slice(0, way > 0 ? at + 1 : at), mine, ...others.slice(way > 0 ? at + 1 : at)];
    this.#notify();
    return true;
  }
}
