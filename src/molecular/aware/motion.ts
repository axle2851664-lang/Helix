import { eigen } from '../quantum/scf.js';

/**
 * How something got from one place to another: carried, turned, or bent.
 *
 * A picture of a molecule tumbling looks as busy as one coming apart. So the
 * later one is laid over the earlier as well as it can be (Horn's way, by
 * quaternions). What it took to do that is moving and turning. What is left when
 * it is done is a real change of shape, and is the only part that is.
 */
export interface Motion {
  /** Angstroms, by the shorter way round the box. */
  readonly moved: number;
  /** Degrees. */
  readonly turned: number;
  /** Angstroms, on average over its atoms, that no moving or turning explains. */
  readonly bend: number;
}
export function motionOf(before: ArrayLike<number>, now: ArrayLike<number>, from: number, to: number, box = Infinity): Motion {
  const n = to - from;
  const middle = (at: ArrayLike<number>) => [0, 1, 2].map((k) => { let sum = 0; for (let i = from; i < to; i += 1) sum += at[i * 3 + k] as number; return sum / n; });
  const [a, b] = [middle(before), middle(now)];
  const step = a.map((v, k) => { const d = b[k]! - v; return Number.isFinite(box) ? d - box * Math.round(d / box) : d; });
  const moved = Math.hypot(...step);
  if (n < 2) return { moved, turned: 0, bend: 0 };
  const s = Array.from({ length: 3 }, () => [0, 0, 0]);
  let size = 0;
  for (let i = from; i < to; i += 1) {
    const p = [0, 1, 2].map((k) => (before[i * 3 + k] as number) - a[k]!);
    const q = [0, 1, 2].map((k) => (now[i * 3 + k] as number) - b[k]!);
    for (let r = 0; r < 3; r += 1) { size += p[r]! ** 2 + q[r]! ** 2; for (let c = 0; c < 3; c += 1) s[r]![c] = s[r]![c]! + p[r]! * q[c]!; }
  }
  if (n === 2) {
    const along = (at: ArrayLike<number>) => [0, 1, 2].map((k) => (at[(from + 1) * 3 + k] as number) - (at[from * 3 + k] as number));
    const [p, q] = [along(before), along(now)];
    const [lp, lq] = [Math.hypot(...p), Math.hypot(...q)];
    return { moved, turned: (Math.acos(Math.max(-1, Math.min(1, p.reduce((sum, v, k) => sum + v * q[k]!, 0) / (lp * lq || 1)))) * 180) / Math.PI, bend: Math.abs(lp - lq) / 2 };
  }
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = s as [[number, number, number], [number, number, number], [number, number, number]];
  const { values, vectors } = eigen(Float64Array.from([xx + yy + zz, yz - zy, zx - xz, xy - yx, yz - zy, xx - yy - zz, xy + yx, zx + xz, zx - xz, xy + yx, yy - xx - zz, yz + zy, xy - yx, zx + xz, yz + zy, zz - xx - yy]), 4);
  return { moved, turned: (2 * Math.acos(Math.min(1, Math.abs(vectors[3] as number))) * 180) / Math.PI, bend: Math.sqrt(Math.max(0, size - 2 * (values[3] as number)) / n) };
}
