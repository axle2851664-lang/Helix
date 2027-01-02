import { cityOf, type City, type Stroke } from '../../earth/city.js';
import { highAt, partOf, reliefOf, SIDE, type Relief } from '../../earth/relief.js';
import { unpacked } from '../../earth/vector.js';
import type { Square } from '../../earth/camera.js';
import { paintGround, type Painted } from './paint.js';

/** What has to be worked out before a piece of ground can be shown. All of it takes long enough to be felt, so it is done on a thread of its own. */
export type Ask =
  | { readonly id: number; readonly do: 'height'; readonly bytes: ArrayBuffer; readonly square: Square }
  | { readonly id: number; readonly do: 'city'; readonly bytes: ArrayBuffer; readonly square: Square; readonly relief: Pick<Relief, 'square' | 'metres'> | null }
  | { readonly id: number; readonly do: 'paint'; readonly square: Square; readonly size: number }
  | { readonly id: number; readonly do: 'forget'; readonly square: Square };
export type Told = { readonly id: number; readonly relief: Relief } | { readonly id: number; readonly city: City } | { readonly id: number; readonly painted: Painted | null } | { readonly id: number; readonly why: string };
const keyOf = ({ z, x, y }: Square): string => `${z} ${x} ${y}`;

export class GroundWork {
  /** The streets of the towns that are open. They are painted from when they are seen, and nobody else needs them. */
  readonly #towns = new Map<string, readonly Stroke[]>();
  async do(ask: Ask): Promise<readonly [told: Told, given: Transferable[]]> {
    const { id } = ask;
    try {
      if (ask.do === 'height') {
        // As they are written, and not as a screen would show them.
        const picture = await createImageBitmap(new Blob([ask.bytes]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
        const on = new OffscreenCanvas(SIDE, SIDE).getContext('2d', { willReadFrequently: true })!;
        on.drawImage(picture, 0, 0, SIDE, SIDE);
        picture.close();
        const relief = reliefOf(on.getImageData(0, 0, SIDE, SIDE).data, ask.square);
        return [{ id, relief }, [relief.metres.buffer, relief.slopes.buffer]];
      }
      if (ask.do === 'city') {
        const part = ask.relief === null ? null : partOf(ask.square, ask.relief.square);
        const city = cityOf(await unpacked(ask.bytes), ask.square, part === null ? undefined : (across, down) => highAt(ask.relief!, part.across + across * part.size, part.down + down * part.size));
        this.#towns.set(keyOf(ask.square), city.strokes);
        const given = { ...city, strokes: [] };
        return [{ id, city: given }, [given.walls.buffer, given.wallInk.buffer, given.roofs.buffer, given.roofInk.buffer, given.roofOrder.buffer, given.trees.buffer, ...given.roads.map((one) => one.line.buffer)]];
      }
      if (ask.do === 'forget') { this.#towns.delete(keyOf(ask.square)); return [{ id, painted: null }, []]; }
      const by = 2 ** (ask.square.z - 14);
      const town = this.#towns.get(keyOf({ z: 14, x: Math.floor(ask.square.x / by), y: Math.floor(ask.square.y / by) }));
      const painted = town === undefined ? null : paintGround(town, ask.square, ask.size);
      return [{ id, painted }, painted === null ? [] : [painted.colour, painted.what]];
    } catch (error) { return [{ id, why: error instanceof Error ? error.message : String(error) }, []]; }
  }
}
type Without<T> = T extends unknown ? Omit<T, 'id'> : never;
/** The same from the window: asked of the other thread, or done here where there can be none. */
export class GroundAside {
  #worker: Worker | null = null;
  #here: GroundWork | null = null;
  #last = 0;
  readonly #waiting = new Map<number, { readonly ask: Ask; readonly done: (told: Told) => void }>();
  constructor() {
    if (typeof Worker === 'undefined') { this.#here = new GroundWork(); return; }
    const worker = new Worker(new URL('./ground.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Told>) => { const it = this.#waiting.get(data.id); this.#waiting.delete(data.id); it?.done(data); };
    // It would not start. Then it is done here, and the window waits for it.
    worker.onerror = () => { worker.terminate(); this.#worker = null; this.#here = new GroundWork(); for (const { ask, done } of this.#waiting.values()) void this.#here.do(ask).then(([told]) => done(told)); this.#waiting.clear(); };
    this.#worker = worker;
  }
  async #ask(what: Without<Ask>): Promise<Told> {
    this.#last += 1;
    const ask = { ...what, id: this.#last } as Ask;
    if (this.#worker === null) return (await (this.#here ??= new GroundWork()).do(ask))[0];
    return new Promise((done) => { this.#waiting.set(ask.id, { ask, done }); this.#worker!.postMessage(ask); });
  }
  async height(bytes: ArrayBuffer, square: Square): Promise<Relief> { const told = await this.#ask({ do: 'height', bytes, square }); if ('relief' in told) return told.relief; throw new Error('why' in told ? told.why : 'The heights could not be read.'); }
  async city(bytes: ArrayBuffer, square: Square, relief: Relief | null): Promise<City> { const told = await this.#ask({ do: 'city', bytes, square, relief: relief === null ? null : { square: relief.square, metres: relief.metres } }); if ('city' in told) return told.city; throw new Error('why' in told ? told.why : 'The town could not be read.'); }
  async paint(square: Square, size: number): Promise<Painted | null> { const told = await this.#ask({ do: 'paint', square, size }); return 'painted' in told ? told.painted : null; }
  forget(square: Square): void { void this.#ask({ do: 'forget', square }); }
  dispose(): void { this.#worker?.terminate(); this.#worker = null; this.#waiting.clear(); }
}
