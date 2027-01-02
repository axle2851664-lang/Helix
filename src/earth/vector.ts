/**
 * A square of a map as shapes and not as a picture: streets as lines, houses as outlines
 * with a height. It is written the way that everybody writes them (Mapbox Vector Tile 2.1,
 * which is a Protocol Buffer), and read here without anybody else's code.
 *
 * What comes in is from outside, so nothing in it is believed: every length is checked
 * against what there is, and a square that is broken is no square.
 */
export type Value = string | number | boolean;
export interface Feature {
  /** Points, lines or areas. */
  readonly type: 1 | 2 | 3;
  readonly about: Readonly<Record<string, Value>>;
  /** Each a run of x, y, x, y, in the square's own units. An area's are not closed by repeating the first point. */
  readonly parts: readonly Float32Array[];
}
export interface Layer { readonly name: string; /** How many units across a square is. */ readonly extent: number; readonly features: readonly Feature[] }
export class BrokenSquare extends Error { constructor(why: string) { super(`That piece of the map cannot be read: ${why}.`); this.name = 'BrokenSquare'; } }

/** More than any real one has. */
const MOST_POINTS = 2_000_000;
const utf8 = new TextDecoder('utf-8');
class Reader {
  at: number;
  constructor(readonly bytes: Uint8Array, from = 0, readonly end = bytes.length) { this.at = from; }
  get more(): boolean { return this.at < this.end; }
  whole(): number {
    let [out, by] = [0, 1];
    for (let i = 0; i < 10; i += 1) {
      if (this.at >= this.end) throw new BrokenSquare('it stops halfway');
      const byte = this.bytes[this.at]!;
      this.at += 1;
      out += (byte & 0x7f) * by;
      if (byte < 0x80) return out;
      by *= 128;
    }
    throw new BrokenSquare('a number in it has no end');
  }
  /** The rest of something that says how long it is. */
  part(): Reader { const long = this.whole(); const from = this.at; if (long > this.end - from) throw new BrokenSquare('it stops halfway'); this.at = from + long; return new Reader(this.bytes, from, this.at); }
  text(): string { const it = this.part(); return utf8.decode(it.bytes.subarray(it.at, it.end)); }
  skip(how: number): void {
    if (how === 0) this.whole();
    else if (how === 1) this.at += 8;
    else if (how === 2) this.part();
    else if (how === 5) this.at += 4;
    else throw new BrokenSquare('it is not written as maps are');
    if (this.at > this.end) throw new BrokenSquare('it stops halfway');
  }
}
const zigzag = (n: number): number => (n % 2 === 0 ? n / 2 : -(n + 1) / 2);
function valueOf(it: Reader): Value {
  let out: Value = '';
  const view = new DataView(it.bytes.buffer, it.bytes.byteOffset, it.bytes.byteLength);
  while (it.more) {
    const key = it.whole();
    const from = it.at;
    switch (key) {
      case 10: out = it.text(); break;
      case 21: it.skip(5); out = view.getFloat32(from, true); break;
      case 25: it.skip(1); out = view.getFloat64(from, true); break;
      case 32: case 40: { const n = it.whole(); out = n > 2 ** 63 ? n - 2 ** 64 : n; break; }
      case 48: out = zigzag(it.whole()); break;
      case 56: out = it.whole() !== 0; break;
      default: it.skip(key & 7);
    }
  }
  return out;
}
function partsOf(it: Reader, type: number, room: { left: number }): Float32Array[] {
  const out: Float32Array[] = [];
  let [x, y] = [0, 0];
  let line: number[] = [];
  const close = () => { if (line.length >= (type === 1 ? 2 : type === 2 ? 4 : 6)) out.push(Float32Array.from(line)); line = []; };
  while (it.more) {
    const word = it.whole();
    const [what, many] = [word & 7, Math.floor(word / 8)];
    if (what === 7) { if (type === 3) close(); continue; }
    if (what !== 1 && what !== 2) throw new BrokenSquare('a shape in it is drawn in a way that there is not');
    room.left -= many;
    if (room.left < 0) throw new BrokenSquare('there is more in it than there can be');
    for (let i = 0; i < many; i += 1) {
      if (what === 1 && type !== 1) close();
      x += zigzag(it.whole());
      y += zigzag(it.whole());
      line.push(x, y);
    }
  }
  close();
  return out;
}
/** The layers that are wanted, and in them what `keep` keeps. The rest is passed over unread. */
export function layersOf(bytes: Uint8Array, wanted: ReadonlySet<string>): ReadonlyMap<string, Layer> {
  const out = new Map<string, Layer>();
  const tile = new Reader(bytes);
  const room = { left: MOST_POINTS };
  while (tile.more) {
    const key = tile.whole();
    if (key !== 26) { tile.skip(key & 7); continue; }
    const it = tile.part();
    let [name, extent] = ['', 4_096];
    const keys: string[] = [];
    const values: Value[] = [];
    const raw: Reader[] = [];
    // The name comes first when it is written in order, and then the rest need not be read.
    let passed = false;
    while (it.more) {
      const what = it.whole();
      if (what === 10) { name = it.text(); if (!wanted.has(name)) { passed = true; break; } } else if (what === 18) raw.push(it.part()); else if (what === 26) keys.push(it.text()); else if (what === 34) values.push(valueOf(it.part())); else if (what === 40) extent = it.whole(); else it.skip(what & 7);
    }
    if (passed || !wanted.has(name) || extent < 1) continue;
    const features: Feature[] = [];
    for (const one of raw) {
      let [type, shape] = [0, null as Reader | null];
      const about: Record<string, Value> = {};
      while (one.more) {
        const what = one.whole();
        if (what === 18) { const tags = one.part(); while (tags.more) { const [k, v] = [tags.whole(), tags.whole()]; const [named, value] = [keys[k], values[v]]; if (named === undefined || value === undefined) throw new BrokenSquare('something in it has no name'); about[named] = value; } } else if (what === 24) type = one.whole(); else if (what === 34) shape = one.part(); else one.skip(what & 7);
      }
      if (shape === null || (type !== 1 && type !== 2 && type !== 3)) continue;
      const parts = partsOf(shape, type, room);
      if (parts.length > 0) features.push({ type, about, parts });
    }
    out.set(name, { name, extent, features });
  }
  return out;
}
/** Whether it goes round one way or the other: more than nothing for an outline, less for a hole in it. */
export function turnOf(ring: ArrayLike<number>): number { let sum = 0; for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) sum += ring[j]! * ring[i + 1]! - ring[i]! * ring[j + 1]!; return sum / 2; }
/** An outline, and the holes that are in it. They are written one after another, and told apart by which way they go round. */
export function outlines(parts: readonly Float32Array[]): ReadonlyArray<readonly Float32Array[]> {
  const out: Float32Array[][] = [];
  for (const ring of parts) { const turn = turnOf(ring); if (turn === 0) continue; if (turn > 0 || out.length === 0) out.push([ring]); else out.at(-1)!.push(ring); }
  return out;
}
/** It may come packed. */
export async function unpacked(given: ArrayBuffer): Promise<Uint8Array> {
  const bytes = new Uint8Array(given);
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const stream = new Blob([given]).stream().pipeThrough(new DecompressionStream('gzip'));
  const parts: Uint8Array[] = [];
  let long = 0;
  for (const reader = stream.getReader(); ;) { const { done, value } = await reader.read(); if (done) break; long += value.length; if (long > 24_000_000) throw new BrokenSquare('it is too big'); parts.push(value); }
  const out = new Uint8Array(long);
  let at = 0;
  for (const one of parts) { out.set(one, at); at += one.length; }
  return out;
}
