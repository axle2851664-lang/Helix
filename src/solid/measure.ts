import { posed, through, welded, type Mat, type Piece, type Solid } from './solid.js';

export interface Measured {
  /** From one side to the other, in its own units: across, up, and through. */
  readonly low: readonly [number, number, number]; readonly high: readonly [number, number, number];
  readonly skin: number;
  /** What it would hold if it were filled. Only where it is closed. */
  readonly holds: number | null;
  readonly faces: number;
  /** Edges that only one face has: it has a hole there. */
  readonly open: number;
  /** Edges that three or more have: two things are joined along a line. */
  readonly joined: number;
  readonly middle: readonly [number, number, number];
}
/** Where its corners are once its parts are where they go. */
export function standing(piece: Piece, mats: readonly Mat[]): Float32Array<ArrayBuffer> {
  const m = mats[piece.node];
  if (m === undefined) return piece.at;
  const out = new Float32Array(piece.at.length);
  for (let i = 0; i < out.length; i += 3) out.set(through(m, piece.at[i]!, piece.at[i + 1]!, piece.at[i + 2]!), i);
  return out;
}
export function measure(solid: Solid): Measured {
  const mats = posed(solid, null, 0);
  const low: [number, number, number] = [Infinity, Infinity, Infinity];
  const high: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let [skin, holds, faces, open, joined] = [0, 0, 0, 0, 0];
  const middle: [number, number, number] = [0, 0, 0];
  for (const piece of solid.pieces) {
    const at = standing(piece, mats);
    for (let i = 0; i < at.length; i += 3) for (let k = 0; k < 3; k += 1) { low[k] = Math.min(low[k]!, at[i + k]!); high[k] = Math.max(high[k]!, at[i + k]!); }
    const { of } = welded(at);
    const edges = new Map<number, number>();
    const edge = (a: number, b: number) => { if (a === b) return; const key = a < b ? a * 67_108_864 + b : b * 67_108_864 + a; edges.set(key, (edges.get(key) ?? 0) + 1); };
    for (let f = 0; f < piece.faces.length; f += 3) {
      const [a, b, c] = [piece.faces[f]! * 3, piece.faces[f + 1]! * 3, piece.faces[f + 2]! * 3];
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = [at[a]!, at[a + 1]!, at[a + 2]!, at[b]!, at[b + 1]!, at[b + 2]!, at[c]!, at[c + 1]!, at[c + 2]!];
      const [nx, ny, nz] = [(by - ay) * (cz - az) - (bz - az) * (cy - ay), (bz - az) * (cx - ax) - (bx - ax) * (cz - az), (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)];
      skin += Math.hypot(nx, ny, nz) / 2;
      const part = (ax * nx + ay * ny + az * nz) / 6;
      holds += part;
      middle[0] += (part * (ax + bx + cx)) / 4; middle[1] += (part * (ay + by + cy)) / 4; middle[2] += (part * (az + bz + cz)) / 4;
      faces += 1;
      const [p, q, r] = [of[piece.faces[f]!]!, of[piece.faces[f + 1]!]!, of[piece.faces[f + 2]!]!];
      // A face that is only a line is no face, and its edges are nobody's.
      if (p === q || q === r || p === r) continue;
      edge(p, q); edge(q, r); edge(r, p);
    }
    for (const n of edges.values()) { if (n === 1) open += 1; else if (n > 2) joined += 1; }
  }
  const closed = open === 0 && Math.abs(holds) > 0;
  return { low, high, skin, holds: closed ? Math.abs(holds) : null, faces, open, joined, middle: closed ? [middle[0] / holds, middle[1] / holds, middle[2] / holds] : [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2] };
}
/** Which face a line first goes through, and where. For picking with a pointer. */
export function struck(solid: Solid, mats: readonly Mat[], from: readonly number[], way: readonly number[], keep: (x: number, y: number, z: number) => boolean = () => true): { readonly at: readonly [number, number, number]; readonly piece: Piece } | null {
  let best = Infinity;
  let hit: Piece | null = null;
  for (const piece of solid.pieces) {
    const at = standing(piece, mats);
    for (let f = 0; f < piece.faces.length; f += 3) {
      const [a, b, c] = [piece.faces[f]! * 3, piece.faces[f + 1]! * 3, piece.faces[f + 2]! * 3];
      const e = [at[b]! - at[a]!, at[b + 1]! - at[a + 1]!, at[b + 2]! - at[a + 2]!] as const;
      const g = [at[c]! - at[a]!, at[c + 1]! - at[a + 1]!, at[c + 2]! - at[a + 2]!] as const;
      const p = [way[1]! * g[2] - way[2]! * g[1], way[2]! * g[0] - way[0]! * g[2], way[0]! * g[1] - way[1]! * g[0]] as const;
      const det = e[0] * p[0] + e[1] * p[1] + e[2] * p[2];
      if (Math.abs(det) < 1e-14) continue;
      const s = [from[0]! - at[a]!, from[1]! - at[a + 1]!, from[2]! - at[a + 2]!] as const;
      const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
      if (u < 0 || u > 1) continue;
      const q = [s[1] * e[2] - s[2] * e[1], s[2] * e[0] - s[0] * e[2], s[0] * e[1] - s[1] * e[0]] as const;
      const v = (way[0]! * q[0] + way[1]! * q[1] + way[2]! * q[2]) / det;
      if (v < 0 || u + v > 1) continue;
      const t = (g[0] * q[0] + g[1] * q[1] + g[2] * q[2]) / det;
      if (t > 1e-9 && t < best && keep(from[0]! + way[0]! * t, from[1]! + way[1]! * t, from[2]! + way[2]! * t)) { best = t; hit = piece; }
    }
  }
  return hit === null ? null : { at: [from[0]! + way[0]! * best, from[1]! + way[1]! * best, from[2]! + way[2]! * best], piece: hit };
}
