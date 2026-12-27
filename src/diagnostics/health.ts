import type { LogRecord } from '../core/Logger.js';
import { readRedacted } from '../core/readRedacted.js';

/**
 * What it is like on the computer it is running on.
 *
 * "It is glitchy" was all there was to go on, about a computer nobody working
 * on Victor can see. This notes when the window stopped, and puts that beside
 * what the voice and the machine are, for the person to copy and send if they
 * choose. Nothing is sent by it.
 */
interface Stop {
  readonly at: number;
  readonly ms: number;
}
const LONG_MS = 120;
const stops: Stop[] = [];
let watching = false;

export function watchForStops(): void {
  if (watching || typeof PerformanceObserver === 'undefined') return;
  watching = true;
  try {
    new PerformanceObserver((list) => {
      for (const one of list.getEntries()) if (one.duration >= LONG_MS) stops.push({ at: one.startTime, ms: Math.round(one.duration) });
      if (stops.length > 400) stops.splice(0, stops.length - 400);
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    // A browser without it. The report says that none were counted.
  }
}

function graphics(): string {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl === null) return 'none';
    const named = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(named === null ? gl.RENDERER : named.UNMASKED_RENDERER_WEBGL));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return 'unknown';
  }
}

const framesASecond = (): Promise<number> =>
  new Promise((resolve) => {
    let count = 0;
    const from = performance.now();
    const tick = (now: number) => {
      count += 1;
      if (now - from >= 1000) resolve(Math.round((count * 1000) / (now - from)));
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    // A window that is not shown draws nothing, and would never answer.
    setTimeout(() => resolve(count), 2_000);
  });

export async function report(facts: Readonly<Record<string, string>>, logs: readonly LogRecord[]): Promise<string> {
  const frames = await framesASecond();
  const long = [...stops].sort((a, b) => b.ms - a.ms);
  const machine: Record<string, string> = {
    cores: `${navigator.hardwareConcurrency}, shared between threads: ${typeof crossOriginIsolated === 'boolean' && crossOriginIsolated ? 'yes' : 'no'}`,
    graphics: graphics(),
    window: `${window.innerWidth} x ${window.innerHeight} at ${window.devicePixelRatio}`,
    'frames a second now': String(frames),
    'times the window stopped': `${stops.length} in ${Math.round(performance.now() / 60_000)} min${long.length === 0 ? '' : `, longest ${long.slice(0, 5).map((one) => `${one.ms}ms`).join(', ')}`}`,
  };
  const troubles = logs.filter((one) => one.level === 'WARN' || one.level === 'ERROR').slice(-25).map((one) => `${new Date(one.timestamp).toLocaleTimeString()} ${one.level} ${one.scope}: ${one.message}${one.detail === undefined ? '' : ` ${one.detail instanceof Error ? one.detail.message : (JSON.stringify(one.detail) ?? '').slice(0, 300)}`}`);
  return readRedacted(['VICTOR REPORT', ...Object.entries({ ...machine, ...facts }).map(([name, value]) => `${name}: ${value}`), '', 'Recent trouble:', ...(troubles.length === 0 ? ['none'] : troubles)].join('\n')).text;
}
