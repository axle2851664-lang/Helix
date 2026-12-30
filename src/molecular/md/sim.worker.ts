/// <reference lib="webworker" />
import { frameOf, Watcher, type Measure } from './watch.js';
import { prepared, type World } from './world.js';
import type { Engine } from './engine.js';

/** All of the computing. Half a minute of it on the window's own thread would be half a minute of frozen window. */
export type ToSim = { readonly do: 'begin'; readonly world: World; readonly seconds: number } | { readonly do: 'more'; readonly seconds: number } | { readonly do: 'stop' } | { readonly do: 'pause' } | { readonly do: 'resume' };
export type FromSim =
  | { readonly is: 'settling'; readonly part: number }
  | { readonly is: 'frame'; readonly at: Float32Array<ArrayBuffer>; readonly box: number; readonly seen: Measure; readonly part: number }
  | { readonly is: 'paused' }
  | { readonly is: 'done'; readonly seconds: number }
  | { readonly is: 'broken'; readonly why: string };

const tell = (message: FromSim, give: Transferable[] = []) => (self as unknown as Worker).postMessage(message, give);
/** A frame this often, by the clock on the wall. */
const FRAME_MS = 80;
/** Long enough for a gas to have met everything. More would say the same. */
const ENOUGH_PS = 80;
let engine: Engine | null = null;
let world: World | null = null;
let watcher: Watcher | null = null;
let until = 0;
let began = 0;
let running = false;
/** When it was held, so that the wait is not counted as work. */
let held: number | null = null;

function step(): void {
  if (engine === null || world === null || watcher === null || !running) return;
  try {
    const from = performance.now();
    do engine.run(4); while (performance.now() - from < FRAME_MS && engine.n < 4_000 && engine.time / 1000 < ENOUGH_PS);
    const now = performance.now();
    const at = frameOf(engine, world);
    tell({ is: 'frame', at, box: engine.box, seen: watcher.look(engine), part: Math.min(1, Math.max((now - began) / (until - began), engine.time / 1000 / ENOUGH_PS)) }, [at.buffer]);
    if (now >= until || engine.time / 1000 >= ENOUGH_PS) { running = false; tell({ is: 'done', seconds: (now - began) / 1000 }); return; }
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
  if (data.do === 'stop') { if (running || held !== null) { held = null; running = false; tell({ is: 'done', seconds: (performance.now() - began) / 1000 }); } return; }
  if (data.do === 'more') { until = performance.now() + data.seconds * 1000; began = performance.now(); running = true; step(); return; }
  try {
    world = data.world;
    watcher = new Watcher(world);
    const steps = prepared(world);
    let next = steps.next();
    while (next.done !== true) { tell({ is: 'settling', part: next.value }); next = steps.next(); }
    engine = next.value;
    began = performance.now();
    until = began + data.seconds * 1000;
    running = true;
    step();
  } catch (error) {
    tell({ is: 'broken', why: error instanceof Error ? error.message : String(error) });
  }
};
