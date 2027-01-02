import type { Value } from './vector.js';

/** Writes a piece of a map as a map service would. Only the tests do. */
export interface ToWrite { readonly name: string; readonly features: ReadonlyArray<{ readonly type: 1 | 2 | 3; readonly about: Readonly<Record<string, Value>>; readonly parts: ReadonlyArray<readonly number[]> }> }
const whole = (n: number): number[] => { const out: number[] = []; let left = n; while (left >= 128) { out.push((left % 128) | 128); left = Math.floor(left / 128); } out.push(left); return out; };
const zig = (n: number): number => (n < 0 ? -n * 2 - 1 : n * 2);
const part = (key: number, bytes: readonly number[]): number[] => [...whole(key), ...whole(bytes.length), ...bytes];
const text = (it: string): number[] => [...new TextEncoder().encode(it)];
function value(it: Value): number[] {
  if (typeof it === 'string') return part(10, text(it));
  if (typeof it === 'boolean') return [56, it ? 1 : 0];
  if (Number.isInteger(it)) return it < 0 ? [48, ...whole(zig(it))] : [40, ...whole(it)];
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, it, true);
  return [25, ...new Uint8Array(view.buffer)];
}
export function written(layers: readonly ToWrite[]): Uint8Array {
  const out: number[] = [];
  for (const { name, features } of layers) {
    const [keys, values] = [[] as string[], [] as Value[]];
    const index = <T,>(all: T[], one: T): number => { const at = all.indexOf(one); if (at >= 0) return at; all.push(one); return all.length - 1; };
    const body: number[] = [];
    for (const { type, about, parts } of features) {
      const tags = Object.entries(about).flatMap(([k, v]) => [...whole(index(keys, k)), ...whole(index(values, v))]);
      const shape: number[] = [];
      let [x, y] = [0, 0];
      for (const line of parts) { for (let i = 0; i < line.length; i += 2) { if (i === 0) shape.push(...whole(1 | (1 << 3))); else if (i === 2) shape.push(...whole(2 | ((line.length / 2 - 1) << 3))); shape.push(...whole(zig(line[i]! - x)), ...whole(zig(line[i + 1]! - y))); x = line[i]!; y = line[i + 1]!; } if (type === 3) shape.push(7 | (1 << 3)); }
      body.push(...part(18, [...part(18, tags), 24, type, ...part(34, shape)]));
    }
    out.push(...part(26, [...part(10, text(name)), ...body, ...keys.flatMap((one) => part(26, text(one))), ...values.flatMap((one) => part(34, value(one))), 40, ...whole(4_096), 120, 2]));
  }
  return Uint8Array.from(out);
}
