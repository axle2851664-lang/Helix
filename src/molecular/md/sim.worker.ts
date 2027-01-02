/// <reference lib="webworker" />
import { frameOf, Watcher, type Measure } from './watch.js';
import { prepared, type How, type World } from './world.js';
import type { Core } from './Core.js';

/** All of the computing. Half a minute of it on the window's own thread would be half a minute of frozen window. */
export type ToSim = { readonly do: 'begin'; readonly world: World; readonly how: How; /** What it is in can find its own size. */ readonly liquid: boolean; readonly seed: number; /** Only what was counted is wanted, and at the end. */ readonly quiet?: boolean } | { readonly do: 'more'; readonly seconds: number } | { readonly do: 'stop' } | { readonly do: 'pause' } | { readonly do: 'resume' };
export type FromSim =
  | { readonly is: 'settling'; readonly part: number }
  | { readonly is: 'frame'; readonly at: Float32Array<ArrayBuffer>; readonly box: number; readonly seen: Measure; readonly part: number }
  | { readonly is: 'counted'; readonly seen: readonly Measure[] }
  | { readonly is: 'paused' }
  | { readonly is: 'done'; readonly seconds: number }
  | { readonly is: 'broken'; readonly why: string };

const tell = (message: FromSim, give: Transferable[] = []) => (self as unknown as Worker).postMessage(message, give);
/** A frame this often, by the clock on the wall. */
const FRAME_MS = 80;
/** Long enough for a gas to have met everything. More would say the same. */
const ENOUGH_PS = 300;
/** Steps between one try at another size of box and the next. */
const BREATH = 30;
let engine: Core | null = null;
let world: World | null = null;
let watcher: Watcher | null = null;
let until = 0;
let began = 0;
let running = false;
let atm: number | null = null;
let quiet = false;
let counted: Measure[] = [];
/** When it was held, so that the wait is not counted as work. */
let held: number | null = null;

function over(now: number): void { if (quiet) tell({ is: 'counted', seen: counted }); tell({ is: 'done', seconds: (now - began) / 1000 }); }
function step(): void {
  if (engine === null || world === null || watcher === null || !running) return;
  try {
    const from = performance.now();
    do { engine.run(BREATH); if (atm !== null) engine.breathe(atm); } while (performance.now() - from < (quiet ? FRAME_MS * 5 : FRAME_MS) && engine.time / 1000 < ENOUGH_PS);
    const now = performance.now();
    const seen = watcher.look(engine, atm !== null);
    if (quiet) counted.push(seen);
    else { const at = frameOf(engine, world); tell({ is: 'frame', at, box: engine.box, seen, part: Math.min(1, Math.max((now - began) / (until - began), engine.time / 1000 / ENOUGH_PS)) }, [at.buffer]); }
    if (now >= until || engine.time / 1000 >= ENOUGH_PS) { running = false; over(now); return; }
  } catch (error) {
    running = false;
    tell({ is: 'broken', why: error instanceof Error ? error.message : String(error) });
    return;
  }
  setTimeout(step, 0);
}
self.onmessage = ({ data }: MessageEvent<ToSim>) => {
  if (data.do === 'pause') { if (running) { running = false; held = performance.now(); tell({ is: 'paused' }); } return; }
  if (data.do === 'resume') { if (held !== null) { const away = performance.now() - held; until += away; began += away; held = null; running = true; step(); } return; }
  if (data.do === 'stop') { if (running || held !== null) { held = null; running = false; over(performance.now()); } return; }
  if (data.do === 'more') { until = performance.now() + data.seconds * 1000; began = performance.now(); running = true; step(); return; }
  try {
    world = data.world;
    watcher = new Watcher(world);
    atm = data.liquid ? data.how.atm : null;
    quiet = data.quiet === true;
    counted = [];
    const steps = prepared(world, { kelvin: data.how.celsius + 273.15, seed: data.seed, field: data.how.field, ...(atm === null ? {} : { atm }) });
    let next = steps.next();
    while (next.done !== true) { tell({ is: 'settling', part: next.value }); next = steps.next(); }
    engine = next.value;
    began = performance.now();
    until = began + data.how.seconds * 1000;
    running = true;
    step();
  } catch (error) {
    tell({ is: 'broken', why: error instanceof Error ? error.message : String(error) });
  }
};
