import { groupsIn } from './groups.js';
import { neighbours, type Atom, type Molecule } from './molecule.js';

/**
 * What two molecules have in common, found by laying one over the other.
 *
 * It grows a matching part atom by atom and keeps the largest. For big molecules
 * there is no end to the ways of doing that, so it stops after so many steps and
 * says whether it had finished.
 */
export interface Shared {
  /** Atom of the first to atom of the second. Hydrogens are not among them. */
  readonly pairs: ReadonlyMap<number, number>;
  readonly heavy: readonly [number, number];
  /** What each has that the other has not, with the hydrogens. */
  readonly only: readonly [ReadonlySet<number>, ReadonlySet<number>];
  /** False when it gave up, and a larger part may be shared. */
  readonly certain: boolean;
}
const STEPS = 60_000;

interface Graph { readonly atoms: readonly Atom[]; readonly heavy: readonly number[]; readonly near: ReadonlyArray<ReadonlyMap<number, number>>; readonly all: readonly number[][] }
function graphOf(molecule: Molecule): Graph {
  // Round an aromatic ring the double bonds are drawn in one of two ways, which are the same thing.
  const rings = groupsIn(molecule).filter((one) => one.name === 'aromatic ring').map((one) => new Set(one.atoms));
  const near = molecule.atoms.map(() => new Map<number, number>());
  for (const { a, b, order } of molecule.bonds) {
    if (molecule.atoms[a]?.symbol === 'H' || molecule.atoms[b]?.symbol === 'H') continue;
    const kind = rings.some((ring) => ring.has(a) && ring.has(b)) ? 9 : order;
    near[a]?.set(b, kind);
    near[b]?.set(a, kind);
  }
  return { atoms: molecule.atoms, heavy: molecule.atoms.flatMap((one, i) => (one.symbol === 'H' ? [] : [i])), near, all: neighbours(molecule) };
}

export function sharedPart(one: Molecule, two: Molecule): Shared | null {
  if ([one, two].some((it) => it.lattice !== undefined || it.protein === true || it.atoms.length > 160)) return null;
  const [a, b] = [graphOf(one), graphOf(two)];
  if (a.heavy.length === 0 || b.heavy.length === 0) return null;
  const symbol = (graph: Graph, i: number) => graph.atoms[i]?.symbol;
  const most = Math.min(a.heavy.length, b.heavy.length);
  let best = new Map<number, number>();
  let steps = 0;

  const grow = (map: Map<number, number>, taken: Set<number>, left: ReadonlySet<number>): void => {
    if (map.size > best.size) best = new Map(map);
    steps += 1;
    if (steps > STEPS || best.size === most) return;
    // The next atom that touches what is matched already.
    let next = -1;
    let open = 0;
    for (const i of a.heavy) if (!map.has(i) && !left.has(i)) { open += 1; if (next === -1 && [...(a.near[i]?.keys() ?? [])].some((k) => map.has(k))) next = i; }
    if (next === -1 || map.size + Math.min(open, b.heavy.length - taken.size) <= best.size) return;
    const touching = [...(a.near[next] ?? [])].filter(([k]) => map.has(k));
    const [first] = touching;
    const about = map.get(first?.[0] ?? -1);
    for (const j of b.near[about ?? -1]?.keys() ?? []) {
      if (taken.has(j) || symbol(a, next) !== symbol(b, j)) continue;
      if (!touching.every(([k, kind]) => b.near[j]?.get(map.get(k) ?? -1) === kind)) continue;
      const back = [...(b.near[j]?.keys() ?? [])].filter((k) => taken.has(k)).length;
      if (back !== touching.length) continue;
      map.set(next, j);
      taken.add(j);
      grow(map, taken, left);
      map.delete(next);
      taken.delete(j);
      if (steps > STEPS || best.size === most) return;
    }
    grow(map, taken, new Set([...left, next]));
  };
  // Beginning from what there is least of, which soonest rules a match out.
  const many = (i: number) => a.heavy.filter((k) => symbol(a, k) === symbol(a, i)).length;
  const done = new Set<number>();
  for (const i of [...a.heavy].sort((p, q) => many(p) - many(q) || p - q)) {
    if (a.heavy.length - done.size <= best.size) break;
    for (const j of b.heavy) {
      if (symbol(a, i) !== symbol(b, j)) continue;
      grow(new Map([[i, j]]), new Set([j]), done);
      if (steps > STEPS || best.size === most) break;
    }
    if (steps > STEPS || best.size === most) break;
    done.add(i);
  }
  const hydrogens = (graph: Graph, i: number) => (graph.all[i] ?? []).filter((k) => symbol(graph, k) === 'H');
  const back = new Map([...best].map(([p, q]) => [q, p]));
  const only = (graph: Graph, other: Graph, map: ReadonlyMap<number, number>) => {
    const out = new Set<number>();
    for (const i of graph.heavy) {
      const to = map.get(i);
      const mine = hydrogens(graph, i);
      if (to === undefined) { out.add(i); mine.forEach((k) => out.add(k)); } else mine.slice(hydrogens(other, to).length).forEach((k) => out.add(k));
    }
    return out;
  };
  return { pairs: best, heavy: [a.heavy.length, b.heavy.length], only: [only(a, b, best), only(b, a, back)], certain: steps <= STEPS };
}

/** The second turned and moved to lie over the first as nearly as it can. */
export function laidOver(one: Molecule, two: Molecule, pairs: ReadonlyMap<number, number>): Molecule {
  if (pairs.size < 2 || one.flat === true || two.flat === true) return two;
  const from = [...pairs.values()].map((i) => two.atoms[i] as Atom);
  const to = [...pairs.keys()].map((i) => one.atoms[i] as Atom);
  const middle = (all: readonly Atom[]) => all.reduce((sum, at) => [sum[0] + at.x / all.length, sum[1] + at.y / all.length, sum[2] + at.z / all.length] as const, [0, 0, 0] as readonly [number, number, number]);
  const [p, q] = [middle(from), middle(to)];
  const s = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  from.forEach((at, n) => { const other = to[n] as Atom; [at.x - p[0], at.y - p[1], at.z - p[2]].forEach((u, i) => [other.x - q[0], other.y - q[1], other.z - q[2]].forEach((v, k) => { s[i * 3 + k] = (s[i * 3 + k] ?? 0) + u * v; })); });
  const [xx = 0, xy = 0, xz = 0, yx = 0, yy = 0, yz = 0, zx = 0, zy = 0, zz = 0] = s;
  // Horn's way: the best turn is the largest eigenvector of this, found by asking again and again.
  const m = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, -xx + yy - zz, yz + zy], [xy - yx, zx + xz, yz + zy, -xx - yy + zz]];
  const lift = Math.max(...m.map((row) => row.reduce((sum, value) => sum + Math.abs(value), 0)));
  let turn = [1, 0.13, 0.07, 0.03];
  for (let i = 0; i < 400; i += 1) {
    const next = m.map((row, r) => row.reduce((sum, value, k) => sum + value * (turn[k] ?? 0), 0) + lift * (turn[r] ?? 0));
    const size = Math.hypot(...next) || 1;
    turn = next.map((value) => value / size);
  }
  const [w = 1, x = 0, y = 0, z = 0] = turn;
  const r = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
  return { ...two, atoms: two.atoms.map((at) => { const v = [at.x - p[0], at.y - p[1], at.z - p[2]]; const on = (i: number) => (r[i * 3] ?? 0) * (v[0] ?? 0) + (r[i * 3 + 1] ?? 0) * (v[1] ?? 0) + (r[i * 3 + 2] ?? 0) * (v[2] ?? 0); return { ...at, x: on(0) + q[0], y: on(1) + q[1], z: on(2) + q[2] }; }) };
}
