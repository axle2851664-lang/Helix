import { build, type Recipe } from './recipe.js';
import type { Solid } from './solid.js';

/** Putting a thing together takes a second or two of hard work, and the window is not to stand still for it. */
export type Built = { readonly id: number; readonly solid: Solid } | { readonly id: number; readonly why: string };
self.onmessage = ({ data }: MessageEvent<{ readonly id: number; readonly recipe: Recipe; readonly fine?: number }>) => {
  let said: Built;
  try { said = { id: data.id, solid: build(data.recipe, data.fine) }; } catch (error) { said = { id: data.id, why: error instanceof Error ? error.message : String(error) }; }
  self.postMessage(said);
};
