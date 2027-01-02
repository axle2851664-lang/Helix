/** A tree, one high: a trunk, and a crown that is rounder or has fewer sides. East, north, up, and whether it is leaves. */
export function treeShape(fine: number): { readonly corners: Float32Array<ArrayBuffer>; readonly order: Uint16Array<ArrayBuffer> } {
  const g = (1 + Math.sqrt(5)) / 2;
  const points: Array<readonly [number, number, number]> = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]].map(([x, y, z]) => { const n = Math.hypot(x!, y!, z!); return [x! / n, y! / n, z! / n]; });
  let faces: Array<readonly [number, number, number]> = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let step = 0; step < fine; step += 1) {
    const between = new Map<string, number>();
    const half = (a: number, b: number): number => { const key = a < b ? `${a} ${b}` : `${b} ${a}`; const had = between.get(key); if (had !== undefined) return had; const [p, q] = [points[a]!, points[b]!]; const m = [p[0] + q[0], p[1] + q[1], p[2] + q[2]] as const; const n = Math.hypot(...m); points.push([m[0] / n, m[1] / n, m[2] / n]); between.set(key, points.length - 1); return points.length - 1; };
    faces = faces.flatMap(([a, b, c]) => { const [ab, bc, ca] = [half(a, b), half(b, c), half(c, a)]; return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]] as const; });
  }
  // Rounder above than below, and not quite down to the ground.
  const corners: number[] = points.flatMap(([x, y, z]) => [x, y, 0.62 + z * (z > 0 ? 0.38 : 0.30), 1]);
  const order: number[] = faces.flat();
  const sides = fine > 0 ? 6 : 4;
  const from = points.length;
  for (let i = 0; i < sides; i += 1) { const a = (i / sides) * 2 * Math.PI; for (const [z, r] of [[-0.06, 0.16], [0.46, 0.10]] as const) corners.push(Math.cos(a) * r, Math.sin(a) * r, z, 0); }
  for (let i = 0; i < sides; i += 1) { const [a, b] = [from + i * 2, from + ((i + 1) % sides) * 2]; order.push(a, b, a + 1, a + 1, b, b + 1); }
  return { corners: Float32Array.from(corners), order: Uint16Array.from(order) };
}
