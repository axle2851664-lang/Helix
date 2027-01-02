export type Fetch = (kind: string, z: number, x: number, y: number, date: string) => Promise<Blob>;
/** As many as are asked for at once. OpenStreetMap asks for no more than a browser would. */
const AT_ONCE = 6;
const MOST = 320;
/** Yesterday, as it is counted at Greenwich: the last day that a satellite has been all the way round. */
export const lastDay = (now = new Date()): string => new Date(now.getTime() - 30 * 3.6e6).toISOString().slice(0, 10);

/** The pieces of a map: what there is at once, and the rest when it has come. Only what is looked at is ever asked for. */
export class Squares<Picture extends { close?: () => void }> {
  readonly #fetch: Fetch;
  readonly #make: (blob: Blob, kind: string) => Promise<Picture>;
  readonly #told: () => void;
  readonly #have = new Map<string, Picture>();
  readonly #failed = new Map<string, number>();
  readonly #asked = new Set<string>();
  #wanted: Array<readonly [key: string, kind: string, z: number, x: number, y: number, date: string]> = [];
  why: string | null = null;
  constructor(fetch: Fetch, make: (blob: Blob, kind: string) => Promise<Picture>, told: () => void) { this.#fetch = fetch; this.#make = make; this.#told = told; }
  /** Begins a picture. What the last one still waited for is forgotten, since nobody is looking at it. */
  begin(): void { this.#wanted = []; }
  get(kind: string, z: number, x: number, y: number, date: string, ask = true): Picture | null {
    const key = `${kind} ${date} ${z} ${x} ${y}`;
    const had = this.#have.get(key);
    if (had !== undefined) { this.#have.delete(key); this.#have.set(key, had); return had; }
    if (ask && !this.#asked.has(key) && (this.#failed.get(key) ?? 0) < Date.now()) this.#wanted.push([key, kind, z, x, y, date]);
    return null;
  }
  /** Ends it: those that were missing are asked for, the middle of the picture first. */
  end(): void { this.#next(); }
  get coming(): number { return this.#asked.size + this.#wanted.length; }
  #next(): void {
    while (this.#asked.size < AT_ONCE) {
      const one = this.#wanted.shift();
      if (one === undefined) return;
      const [key, kind, z, x, y, date] = one;
      if (this.#asked.has(key) || this.#have.has(key)) continue;
      this.#asked.add(key);
      void this.#fetch(kind, z, x, y, date).then((blob) => this.#make(blob, kind)).then((made) => {
        this.#have.set(key, made);
        this.why = null;
        if (this.#have.size > MOST) { const [old] = this.#have.keys(); if (old !== undefined) { this.#have.get(old)?.close?.(); this.#have.delete(old); } }
      }, (error: unknown) => { this.#failed.set(key, Date.now() + 30_000); this.why = error instanceof Error ? error.message : String(error); }).finally(() => { this.#asked.delete(key); this.#told(); this.#next(); });
    }
  }
}
