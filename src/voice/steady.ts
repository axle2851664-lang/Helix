/**
 * A repeating tick that keeps its pace in a window nobody can see.
 *
 * A call runs in Victor's main window, which is usually put away. A browser
 * may slow the timers of a page like that to one a second, and at one a second
 * the listening misses a short "yes" and is slow to notice the end of a
 * sentence. A worker's timers are left alone.
 *
 * The page's own timer runs as well and fills in, so if there is no worker, or
 * it will not start, there is still a tick. A microphone must never be left
 * open with nothing watching for the end of the turn.
 */
export function every(ms: number, work: () => void): () => void {
  let last = 0;
  let stopped = false;
  const tick = () => {
    const now = performance.now();
    // Two clocks and one beat.
    if (stopped || now - last < ms * 0.6) return;
    last = now;
    work();
  };
  const own = setInterval(tick, ms);

  let worker: Worker | null = null;
  try {
    if (typeof Worker !== 'undefined') {
      worker = new Worker(new URL('./steady.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = tick;
      worker.postMessage(ms);
    }
  } catch {
    worker = null;
  }
  return () => {
    stopped = true;
    clearInterval(own);
    worker?.terminate();
  };
}
