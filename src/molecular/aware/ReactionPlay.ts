import type { Molecule } from '../molecule.js';
import type { Reaction } from '../reactions.js';
import { between, NEW_BONDS, OLD_BONDS, type Scene } from '../scene.js';
import type { SimEvent } from './events.js';

const TAKES_MS = 2_800;
const TICK_MS = 16;
export interface BondChange { readonly a: number; readonly b: number; readonly symbols: readonly [string, string]; readonly was: number; readonly now: number }
/** Which pairs are joined at the end and were not at the start, and the other way about, atom by atom. */
export function bondChanges({ before, after }: Scene): BondChange[] {
  const read = (one: Molecule) => new Map(one.bonds.filter((bond) => bond.pull !== true).map(({ a, b, order }) => [`${Math.min(a, b)},${Math.max(a, b)}`, order] as const));
  const [had, has] = [read(before), read(after)];
  return [...new Set([...had.keys(), ...has.keys()])].flatMap((key) => {
    const [was, now] = [had.get(key) ?? 0, has.get(key) ?? 0];
    if (was === now) return [];
    const [a, b] = key.split(',').map(Number) as [number, number];
    return [{ a, b, symbols: [before.atoms[a]!.symbol, before.atoms[b]!.symbol] as const, was, now }];
  });
}

/**
 * Where the picture of a reaction has got to. The screen draws from it and
 * Victor explains from it, so neither can be at another moment than the other.
 */
export class ReactionPlay {
  readonly reaction: Reaction;
  readonly scene: Scene | null;
  readonly changes: readonly BondChange[];
  at = 0;
  playing = false;
  version = 0;
  readonly #heard = new Set<() => void>();
  #timer: ReturnType<typeof setInterval> | undefined;
  constructor(reaction: Reaction, scene: Scene | null) {
    this.reaction = reaction;
    this.scene = scene;
    this.changes = scene === null ? [] : bondChanges(scene);
  }
  readonly subscribe = (hear: () => void): (() => void) => { this.#heard.add(hear); return () => { this.#heard.delete(hear); }; };
  #tell(): void { this.version += 1; for (const hear of this.#heard) hear(); }
  get frame(): Molecule | null { return this.scene === null ? null : between(this.scene, this.at); }
  /** Which bonds are drawn now: the old, none of those that change, or the new. */
  get stage(): 'before' | 'between' | 'after' { return this.at < OLD_BONDS ? 'before' : this.at > NEW_BONDS ? 'after' : 'between'; }
  get events(): SimEvent[] {
    if (this.scene === null) return [];
    const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
    const [broken, made] = [this.changes.filter((one) => one.now < one.was), this.changes.filter((one) => one.now > one.was)];
    return [
      { at: 0, what: 'It begins with the starting substances, whole.', kind: null },
      { at: OLD_BONDS, what: broken.length === 0 ? 'The atoms come together. No shared pair is broken.' : `The old bonds are taken away: ${count(broken.length, 'bond')} that will not be there at the end.`, kind: 'chemical transformation' },
      { at: NEW_BONDS, what: made.length === 0 ? 'What is formed is held by the pull between ions, so no shared pair is drawn.' : `The new bonds are drawn in: ${count(made.length, 'bond')} that were not there at the start.`, kind: 'chemical transformation' },
      { at: 1, what: 'It ends with what the reaction makes.', kind: null },
    ];
  }
  seek(at: number): void { this.pause(); this.at = Math.max(0, Math.min(1, at)); this.#tell(); }
  play(): void {
    if (this.scene === null || this.playing) return;
    if (this.at >= 1) this.at = 0;
    this.playing = true;
    const [from, start] = [this.at, performance.now()];
    this.#timer = setInterval(() => { this.at = Math.min(1, from + (performance.now() - start) / TAKES_MS); if (this.at >= 1) this.pause(); else this.#tell(); }, TICK_MS);
    this.#tell();
  }
  pause(): void { clearInterval(this.#timer); if (!this.playing) return; this.playing = false; this.#tell(); }
  end(): void { clearInterval(this.#timer); this.playing = false; }
}
