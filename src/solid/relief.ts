import { facing, STILL, type Solid } from './solid.js';
/** How light each point of a picture is, 0 to 1. */
export interface Lights { readonly wide: number; readonly high: number; readonly light: Float32Array }
export interface ReliefHow { /** Millimetres across, how high the highest stands over the lowest, and how thick what is under it is. */ readonly across: number; readonly deep: number; readonly base: number; /** What is dark stands out, as for a light to be held behind. */ readonly dark: boolean }
export const RELIEF: ReliefHow = { across: 100, deep: 4, base: 1.6, dark: false };
/** A picture stood up out of a slab: what is light is high. It is not what the thing in it looks like from the side, which no one picture shows. */
export function relief(name: string, { wide, high, light }: Lights, { across, deep, base, dark }: ReliefHow = RELIEF): Solid {
  const step = across / (wide - 1);
  const at: number[] = [];
  const put = (i: number, j: number, z: number) => at.push((i - (wide - 1) / 2) * step, ((high - 1) - j) * step, z);
  for (let j = 0; j < high; j += 1) for (let i = 0; i < wide; i += 1) { const v = Math.max(0, Math.min(1, light[j * wide + i] ?? 0)); put(i, j, base + (dark ? 1 - v : v) * deep); }
  const back = at.length / 3;
  for (let j = 0; j < high; j += 1) for (let i = 0; i < wide; i += 1) if (i === 0 || j === 0 || i === wide - 1 || j === high - 1) put(i, j, 0);
  const rim = new Map<number, number>();
  { let n = back; for (let j = 0; j < high; j += 1) for (let i = 0; i < wide; i += 1) if (i === 0 || j === 0 || i === wide - 1 || j === high - 1) { rim.set(j * wide + i, n); n += 1; } }
  const faces: number[] = [];
  for (let j = 0; j + 1 < high; j += 1) for (let i = 0; i + 1 < wide; i += 1) { const a = j * wide + i; faces.push(a, a + wide, a + 1, a + 1, a + wide, a + wide + 1); }
  // Round the edge, once about, down to the back.
  const round: number[] = [];
  for (let i = 0; i < wide; i += 1) round.push(i);
  for (let j = 1; j < high; j += 1) round.push(j * wide + wide - 1);
  for (let i = wide - 2; i >= 0; i -= 1) round.push((high - 1) * wide + i);
  for (let j = high - 2; j > 0; j -= 1) round.push(j * wide);
  const middle = at.length / 3;
  at.push(0, ((high - 1) * step) / 2, 0);
  round.forEach((a, k) => { const b = round[(k + 1) % round.length]!; const [p, q] = [rim.get(a)!, rim.get(b)!]; faces.push(a, b, p, b, q, p, p, q, middle); });
  const it = facing(Float32Array.from(at), Uint32Array.from(faces), 50);
  return { name, pieces: [{ name, at: it.at, out: it.out, wrap: null, faces: it.faces, node: 0, skin: { name: 'Plain', tint: [0.72, 0.69, 0.66], metal: 0, rough: 0.55, through: 0 } }], nodes: [STILL], motions: [], mm: 1, notes: ['A picture stood up by how light it is, and not by how far off things in it were. One picture does not say that.'] };
}
