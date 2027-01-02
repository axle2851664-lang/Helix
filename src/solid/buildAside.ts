import type { Built } from './build.worker.js';
import { build, type Recipe } from './recipe.js';
import { CannotOpen, type Solid } from './solid.js';

/** Put together on a thread of its own, which is kept no longer than it takes. Here, where there can be no other. */
export function buildAside(recipe: Recipe, fine?: number): Promise<Solid> {
  if (typeof Worker === 'undefined') return Promise.resolve(build(recipe, fine));
  return new Promise((done, failed) => {
    const worker = new Worker(new URL('./build.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Built>) => { worker.terminate(); if ('solid' in data) done(data.solid); else failed(new CannotOpen(data.why)); };
    // It would not start. Then it is done here, and the window waits for it.
    worker.onerror = () => { worker.terminate(); try { done(build(recipe, fine)); } catch (error) { failed(error instanceof Error ? error : new Error(String(error))); } };
    worker.postMessage({ id: 1, recipe, ...(fine === undefined ? {} : { fine }) });
  });
}
