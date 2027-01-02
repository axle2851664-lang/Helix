export type Fetch = (kind: string, z: number, x: number, y: number, date: string) => Promise<Blob>;
/** As many as are asked for at once. OpenStreetMap asks for no more than a browser would. */
const AT_ONCE = 6;
const MOST = 320;
export interface Limits { /** Asked for at the same time. */ readonly atOnce?: number; /** Kept, before the one that was looked at longest ago is given up. */ readonly most?: number }
/** Yesterday, as it is counted at Greenwich: the last day that a satellite has been all the way round. */
export const lastDay = (now = new Date()): string => new Date(now.getTime() - 30 * 3.6e6).toISOString().slice(0, 10);

/** The pieces of a map: what there is at once, and the rest when it has come. Only what is looked at is ever asked for. */
export class Squares<Picture extends { close?: () => void }> {
  readonly #fetch: Fetch;
  readonly #make: (blob: Blob, kind: string, z: number, x: number, y: number) => Promise<Picture>;
  readonly #limits: Required<Limits>;
  #over = false;
  readonly #told: () => void;
  readonly #have = new Map<string, Picture>();
  readonly #failed = new Map<string, number>();
  readonly #asked = new Set<string>();
  #wanted: Array<readonly [key: string, kind: string, z: number, x: number, y: number, date: string]> = [];
  why: string | null = null;
  constructor(fetch: Fetch, make: (blob: Blob, kind: string, z: number, x: number, y: number) => Promise<Picture>, told: () => void, { atOnce = AT_ONCE, most = MOST }: Limits = {}) { this.#fetch = fetch; this.#make = make; this.#told = told; this.#limits = { atOnce, most }; }
  /** Begins a picture. What the last one still waited for is forgotten, since nobody is looking at it. */
  begin(): void { this.#wanted = []; }
  get(kind: string, z: number, x: number, y: number, date: string, ask = true): Picture | null {
    const key = `${kind} ${date} ${z} ${x} ${y}`;
    const had = this.#have.get(key);
    if (had !== undefined) { this.#have.delete(key); this.#have.set(key, had); return had; }
    if (ask && !this.#asked.has(key) && (this.#failed.get(key) ?? 0) < Date.now()) this.#wanted.push([key, kind, z, x, y, date]);
    return null;
  }
  /** Whether it was asked for and did not come, so that nobody waits for it. */
  failed(kind: string, z: number, x: number, y: number, date: string): boolean { return (this.#failed.get(`${kind} ${date} ${z} ${x} ${y}`) ?? 0) > Date.now(); }
  /** All of one kind are given up, and will be asked for again. */
  forget(kind: string): void { for (const [key, one] of this.#have) if (key.startsWith(`${kind} `)) { one.close?.(); this.#have.delete(key); } }
  /** All of it is given up. What is still on its way is thrown away when it comes. */
  dispose(): void { this.#over = true; this.#wanted = []; for (const one of this.#have.values()) one.close?.(); this.#have.clear(); }
  /** Ends it: those that were missing are asked for, the middle of the picture first. */
  end(): void { this.#next(); }
  get coming(): number { return this.#asked.size + this.#wanted.length; }
  #next(): void {
    while (this.#asked.size < this.#limits.atOnce) {
      const one = this.#wanted.shift();
      if (one === undefined) return;
      const [key, kind, z, x, y, date] = one;
      if (this.#asked.has(key) || this.#have.has(key)) continue;
      this.#asked.add(key);
      void this.#fetch(kind, z, x, y, date).then((blob) => this.#make(blob, kind, z, x, y)).then((made) => {
        if (this.#over) { made.close?.(); return; }
        this.#have.set(key, made);
        this.why = null;
        if (this.#have.size > this.#limits.most) { const [old] = this.#have.keys(); if (old !== undefined) { this.#have.get(old)?.close?.(); this.#have.delete(old); } }
      }, (error: unknown) => { this.#failed.set(key, Date.now() + 30_000); this.why = error instanceof Error ? error.message : String(error); }).finally(() => { this.#asked.delete(key); this.#told(); this.#next(); });
    }
  }
}
