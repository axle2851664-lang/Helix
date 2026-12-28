import type { Molecule } from '../../molecular/molecule.js';
import { FOCAL, radiusOf, type Build, type Eye } from './painter.js';

/** Turning things, and finding what is under a pointer. Nothing here draws. */
export const STILL: readonly number[] = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export function times(a: readonly number[], b: readonly number[]): number[] {
  return Array.from({ length: 9 }, (_, i) => [0, 1, 2].reduce((sum, k) => sum + (a[Math.floor(i / 3) * 3 + k] ?? 0) * (b[k * 3 + (i % 3)] ?? 0), 0));
}
/** About an axis on the screen: right, up, or towards the eye. */
export function spin(axis: 0 | 1 | 2, by: number): number[] {
  const [c, s] = [Math.cos(by), Math.sin(by)];
  return axis === 0 ? [1, 0, 0, 0, c, -s, 0, s, c] : axis === 1 ? [c, 0, s, 0, 1, 0, -s, 0, c] : [c, -s, 0, s, c, 0, 0, 0, 1];
}
/** Square again, after many small turns have each been a little out. */
export function trued(m: readonly number[]): number[] {
  const row = (i: number) => [m[i * 3] ?? 0, m[i * 3 + 1] ?? 0, m[i * 3 + 2] ?? 0];
  const unit = (v: number[]) => { const l = Math.hypot(...v) || 1; return v.map((one) => one / l); };
  const x = unit(row(0));
  const y0 = row(1);
  const along = x.reduce((sum, one, i) => sum + one * (y0[i] ?? 0), 0);
  const y = unit(y0.map((one, i) => one - along * (x[i] ?? 0)));
  const [a = 0, b = 0, c = 0] = x;
  const [d = 0, e = 0, f = 0] = y;
  return [...x, ...y, b * f - c * e, c * d - a * f, a * e - b * d];
}
/** Part of the way from one to the other, the short way round. */
export const towards = (a: readonly number[], b: readonly number[], by: number): number[] => (by >= 1 ? [...b] : trued(a.map((one, i) => one + ((b[i] ?? 0) - one) * by)));

export interface Extent { readonly middle: readonly [number, number, number]; readonly reach: number }
export function extentOf(molecule: Molecule): Extent {
  const n = molecule.atoms.length || 1;
  const sum = molecule.atoms.reduce((all, one) => [all[0] + one.x / n, all[1] + one.y / n, all[2] + one.z / n] as const, [0, 0, 0] as readonly [number, number, number]);
  return { middle: sum, reach: Math.max(1.6, ...molecule.atoms.map((one) => Math.hypot(one.x - sum[0], one.y - sum[1], one.z - sum[2]) + radiusOf(one) * 0.6)) };
}
/** From where the widest side of it faces the eye, which is how a flat molecule is best seen. */
export function facing(molecule: Molecule, { middle }: Extent): number[] {
  const points = molecule.atoms.map((one) => [one.x - middle[0], one.y - middle[1], one.z - middle[2]] as const);
  if (molecule.lattice !== undefined) return times(spin(0, 0.32), spin(1, -0.5));
  const spread = (v: readonly number[], from: readonly number[] | null) => {
    // The longest way through it, found by asking the points again and again.
    let now = v;
    for (let i = 0; i < 40; i += 1) {
      const next = [0, 0, 0];
      for (const p of points) {
        const away = from === null ? 0 : p[0] * (from[0] ?? 0) + p[1] * (from[1] ?? 0) + p[2] * (from[2] ?? 0);
        const q = from === null ? p : p.map((one, k) => one - away * (from[k] ?? 0));
        const along = (q[0] ?? 0) * (now[0] ?? 0) + (q[1] ?? 0) * (now[1] ?? 0) + (q[2] ?? 0) * (now[2] ?? 0);
        for (let k = 0; k < 3; k += 1) next[k] = (next[k] ?? 0) + (q[k] ?? 0) * along;
      }
      const size = Math.hypot(...next);
      if (size < 1e-6) return now;
      now = next.map((one) => one / size);
    }
    return now;
  };
  const x = spread([0.8, 0.5, 0.33], null);
  const y = spread([-0.4, 0.85, 0.3], x);
  return times(spin(0, molecule.flat === true ? 0 : 0.28), trued([...x, ...y, 0, 0, 0]));
}
export const farEnough = ({ reach }: Extent, width: number, height: number): number => (reach * FOCAL * 1.12) / Math.min(1, width / height) + reach * 0.4;

/** On the screen, from its middle, in pixels; with how far off and how large an angstrom is. */
export function seenAt(p: { x: number; y: number; z: number }, eye: Eye, height: number): { x: number; y: number; deep: number; scale: number } | null {
  const q = [p.x - eye.target[0], p.y - eye.target[1], p.z - eye.target[2]];
  const on = (i: number) => (q[0] ?? 0) * (eye.turn[i * 3] ?? 0) + (q[1] ?? 0) * (eye.turn[i * 3 + 1] ?? 0) + (q[2] ?? 0) * (eye.turn[i * 3 + 2] ?? 0);
  const deep = eye.away - on(2);
  if (deep < 0.3) return null;
  const scale = (FOCAL * height) / 2 / deep;
  return { x: on(0) * scale, y: -on(1) * scale, deep, scale };
}

export type Hit = { readonly atom: number } | { readonly bond: number } | null;
/** The nearest to the eye of what the pointer is on. An atom goes before the bond it ends. */
export function hitAt(molecule: Molecule, eye: Eye, build: Build, height: number, x: number, y: number): Hit {
  let best: Hit = null;
  let near = Infinity;
  const spots = molecule.atoms.map((atom) => seenAt(atom, eye, height));
  molecule.atoms.forEach((atom, i) => {
    const at = spots[i];
    if (at === null || at === undefined) return;
    const radius = radiusOf(atom) * build[0] + build[1];
    const away = Math.hypot(at.x - x, at.y - y);
    if (away > Math.max(radius * at.scale, 7)) return;
    const bulge = Math.sqrt(Math.max(0, radius ** 2 - (away / at.scale) ** 2));
    if (at.deep - bulge < near) [best, near] = [{ atom: i }, at.deep - bulge];
  });
  molecule.bonds.forEach((bond, i) => {
    const [a, b] = [spots[bond.a], spots[bond.b]];
    if (a === null || b === null || a === undefined || b === undefined) return;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const along = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const deep = a.deep + (b.deep - a.deep) * along;
    const wide = Math.max(6, (build[2] + (bond.order > 1 ? build[3] : 0)) * a.scale);
    if (Math.hypot(a.x + dx * along - x, a.y + dy * along - y) < wide && deep < near - 0.05) [best, near] = [{ bond: i }, deep];
  });
  return best;
}
