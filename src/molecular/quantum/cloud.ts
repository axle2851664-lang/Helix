import { BOHR, type Basis } from './basis.js';
import { COUNT, hermite, shellPair } from './integrals.js';
import type { Solved } from './scf.js';

/** A surface to be drawn, in angstroms. Each corner has a place, which way is out, and a colour. */
export interface Skin { readonly corners: Float32Array<ArrayBuffer>; readonly faces: Uint32Array<ArrayBuffer> }
/** The usual two levels: where a molecule seems to end, and where an orbital is worth drawing. Atomic units. */
export const EDGE = 0.002;
export const LOBE = 0.045;
/** Between points of the grid, in bohr. Finer where there is less to cover, since it is then seen from closer. */
const stepFor = (atoms: number) => (atoms <= 6 ? 0.22 : atoms <= 14 ? 0.28 : 0.36);
const MARGIN = 6.4;

export interface Grid { readonly from: readonly [number, number, number]; readonly size: readonly [number, number, number]; readonly step: number }
export function gridFor(basis: Basis, step = stepFor(basis.nuclei.length)): Grid {
  const ends = [0, 1, 2].map((k) => { const all = basis.nuclei.map((one) => one.at[k]!); return [Math.min(...all) - MARGIN, Math.max(...all) + MARGIN] as const; });
  return { from: ends.map(([a]) => a) as [number, number, number], size: ends.map(([a, b]) => Math.ceil((b - a) / step) + 1) as [number, number, number], step };
}
/** At every point of it, the orbital given, or how thick the electrons are where none is. */
export function onGrid(basis: Basis, solved: Pick<Solved, 'orbitals' | 'filled'>, grid: Grid, orbital: number | null): Float32Array {
  const n = basis.size;
  const [nx, ny, nz] = grid.size;
  const out = new Float32Array(nx * ny * nz);
  const value = new Float64Array(n);
  const live = new Int32Array(n);
  // Past this the widest of its Gaussians has come to nothing.
  const reach = basis.shells.map((one) => 15 / Math.min(...one.a));
  for (let k = 0, i = 0; k < nz; k += 1) for (let j = 0; j < ny; j += 1) for (let h = 0; h < nx; h += 1, i += 1) {
    const p = [grid.from[0] + h * grid.step, grid.from[1] + j * grid.step, grid.from[2] + k * grid.step] as const;
    let many = 0;
    basis.shells.forEach((shell, s) => {
      const [x, y, z] = [p[0] - shell.at[0], p[1] - shell.at[1], p[2] - shell.at[2]];
      const d = x * x + y * y + z * z;
      if (d > reach[s]!) return;
      let [round, lobed] = [0, 0];
      for (let g = 0; g < 3; g += 1) { const e = Math.exp(-shell.a[g]! * d); round += shell.s[g]! * e; if (shell.width === 4) lobed += shell.p[g]! * e; }
      value[shell.from] = round;
      live[many++] = shell.from;
      if (shell.width === 4) { value[shell.from + 1] = x * lobed; value[shell.from + 2] = y * lobed; value[shell.from + 3] = z * lobed; for (let w = 1; w < 4; w += 1) live[many++] = shell.from + w; }
    });
    if (many === 0) continue;
    let sum = 0;
    for (let o = orbital ?? 0; o < (orbital === null ? solved.filled : orbital + 1); o += 1) {
      let phi = 0;
      for (let m = 0; m < many; m += 1) phi += value[live[m]!]! * solved.orbitals[live[m]! * n + o]!;
      sum += orbital === null ? 2 * phi * phi : phi;
    }
    out[i] = sum;
  }
  return out;
}

/**
 * The surface where the field is just `level`: one corner in each cell that it
 * goes through, set in the middle of where it crosses the edges (surface nets).
 */
export function surface(field: Float32Array, grid: Grid, level: number): { at: number[]; out: number[]; faces: number[] } {
  const [nx, ny, nz] = grid.size;
  const step = [1, nx, nx * ny] as const;
  const side = level < 0 ? -1 : 1;
  const over = (i: number) => side * field[i]! - Math.abs(level);
  const place = new Int32Array(field.length).fill(-1);
  const at: number[] = [];
  const out: number[] = [];
  const faces: number[] = [];
  for (let k = 0; k < nz - 1; k += 1) for (let j = 0; j < ny - 1; j += 1) for (let h = 0; h < nx - 1; h += 1) {
    const i = h + j * nx + k * step[2];
    const v = Array<number>(8);
    let inside = 0;
    for (let c = 0; c < 8; c += 1) { v[c] = over(i + (c & 1) + ((c >> 1) & 1) * nx + (c >> 2) * step[2]); if (v[c]! > 0) inside += 1; }
    if (inside === 0 || inside === 8) continue;
    const p = [0, 0, 0];
    let many = 0;
    for (let c = 0; c < 8; c += 1) for (let w = 0; w < 3; w += 1) {
      const d = c | (1 << w);
      if (d === c || v[c]! > 0 === v[d]! > 0) continue;
      const t = v[c]! / (v[c]! - v[d]!);
      for (let q = 0; q < 3; q += 1) p[q] = p[q]! + ((c >> q) & 1) + (q === w ? t : 0);
      many += 1;
    }
    const f = p.map((one) => one / many);
    // Downhill is outwards. From the eight corners, as they are on every side of it.
    const slope = [0, 1, 2].map((w) => { let sum = 0; for (let c = 0; c < 8; c += 1) { const weight = [0, 1, 2].reduce((all, q) => (q === w ? all : all * (((c >> q) & 1) === 1 ? f[q]! : 1 - f[q]!)), 1); sum += (((c >> w) & 1) === 1 ? 1 : -1) * weight * v[c]!; } return -sum; });
    const long = Math.hypot(...slope) || 1;
    place[i] = at.length / 3;
    [h, j, k].forEach((one, q) => at.push((grid.from[q]! + (one + f[q]!) * grid.step) / BOHR));
    slope.forEach((one) => out.push(one / long));
  }
  // Each edge that it crosses has four cells round it, and those are a face.
  for (let k = 1; k < nz - 1; k += 1) for (let j = 1; j < ny - 1; j += 1) for (let h = 1; h < nx - 1; h += 1) {
    const i = h + j * nx + k * step[2];
    const here = over(i) > 0;
    for (let w = 0; w < 3; w += 1) {
      if (over(i + step[w]!) > 0 === here) continue;
      const [u, v] = [step[(w + 1) % 3]!, step[(w + 2) % 3]!];
      const [a, b, c, d] = [place[i]!, place[i - u]!, place[i - u - v]!, place[i - v]!];
      if (Math.min(a, b, c, d) < 0) continue;
      faces.push(...(here ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
    }
  }
  // Each corner's slope came from one cell. Shared with its neighbours, the light falls smoothly.
  for (let pass = 0; pass < 2; pass += 1) {
    const sum = out.slice();
    for (let f = 0; f < faces.length; f += 3) for (let a = 0; a < 3; a += 1) for (let q = 0; q < 3; q += 1) sum[faces[f + a]! * 3 + q] = sum[faces[f + a]! * 3 + q]! + 0.5 * out[faces[f + ((a + 1) % 3)]! * 3 + q]!;
    for (let i = 0; i < sum.length; i += 3) { const long = Math.hypot(sum[i]!, sum[i + 1]!, sum[i + 2]!) || 1; for (let q = 0; q < 3; q += 1) out[i + q] = sum[i + q]! / long; }
  }
  return { at, out, faces };
}

/** What a small positive charge would feel at each place (in bohr): nuclei and electrons both, exactly. Atomic units. */
export function potential(basis: Basis, density: Float64Array, places: ArrayLike<number>): Float64Array {
  const n = basis.size;
  const parts: Array<{ p: number; x: number; y: number; z: number; quanta: number; c: Float64Array }> = [];
  basis.shells.forEach((a, s) => basis.shells.slice(0, s + 1).forEach((b) => {
    const pair = shellPair(a, b);
    const many = COUNT[pair.quanta];
    for (const one of pair.pairs) {
      const c = new Float64Array(many);
      let most = 0;
      for (let h = 0; h < many; h += 1) {
        for (let i = 0; i < a.width; i += 1) for (let j = 0; j < b.width; j += 1) c[h] = c[h]! + density[(a.from + i) * n + b.from + j]! * one.d[(i * b.width + j) * many + h]!;
        c[h] = (c[h]! * (a === b ? 1 : 2) * 2 * Math.PI) / one.p;
        most = Math.max(most, Math.abs(c[h]!));
      }
      if (most > 1e-7) parts.push({ p: one.p, x: one.x, y: one.y, z: one.z, quanta: pair.quanta, c });
    }
  }));
  const out = new Float64Array(places.length / 3);
  for (let i = 0; i < out.length; i += 1) {
    const [x, y, z] = [places[i * 3]!, places[i * 3 + 1]!, places[i * 3 + 2]!];
    let sum = 0;
    for (const { z: charge, at } of basis.nuclei) sum += charge / Math.hypot(x - at[0], y - at[1], z - at[2]);
    for (const one of parts) { const r = hermite(one.quanta, one.p, one.x - x, one.y - y, one.z - z); for (let h = 0; h < one.c.length; h += 1) sum -= one.c[h]! * r[h]!; }
    out[i] = sum;
  }
  return out;
}

type Rgb = readonly [number, number, number];
/** Chemistry's own colours: red where electrons gather, blue where they are thin. */
export const RICH: Rgb = [0.92, 0.1, 0.18];
export const EVEN: Rgb = [0.86, 0.84, 0.86];
export const POOR: Rgb = [0.16, 0.38, 0.95];
const between = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const colourAt = (v: number, most: number): Rgb => { const t = Math.max(-1, Math.min(1, v / most)); return t < 0 ? between(EVEN, RICH, Math.abs(t) ** 0.8) : between(EVEN, POOR, t ** 0.8); };
function skinOf(sides: ReadonlyArray<{ made: ReturnType<typeof surface>; colour: (i: number) => Rgb }>): Skin {
  const corners: number[] = [];
  const faces: number[] = [];
  for (const { made, colour } of sides) {
    const from = corners.length / 9;
    for (let i = 0; i < made.at.length / 3; i += 1) corners.push(made.at[i * 3]!, made.at[i * 3 + 1]!, made.at[i * 3 + 2]!, made.out[i * 3]!, made.out[i * 3 + 1]!, made.out[i * 3 + 2]!, ...colour(i));
    for (const one of made.faces) faces.push(from + one);
  }
  return { corners: Float32Array.from(corners), faces: Uint32Array.from(faces) };
}
/** All of the electrons, coloured by the pull and push that is felt there. */
export function chargeSkin(basis: Basis, solved: Solved): { skin: Skin; most: number; range: readonly [number, number]; /** The atoms next to the most negative place on it, and the most positive. */ by: readonly [number, number] } {
  const grid = gridFor(basis);
  // Electrons thin out by halves, so it is their logarithm that is straight between two points.
  const made = surface(onGrid(basis, solved, grid, null).map((v) => Math.log(Math.max(v, 1e-14) / EDGE) + 1), grid, 1);
  const felt = potential(basis, solved.density, made.at.map((one) => one * BOHR));
  const range = felt.reduce<[number, number]>(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity]);
  const nearest = (v: number) => { const i = Math.max(0, felt.indexOf(v)); const far = basis.nuclei.map(({ at }) => Math.hypot(...at.map((one, k) => one - made.at[i * 3 + k]! * BOHR))); return far.indexOf(Math.min(...far)); };
  // Hardly any is not to be painted as though it were a lot.
  const most = Math.max(0.02, Math.min(0.12, Math.max(-range[0], range[1]) * 0.9));
  return { skin: skinOf([{ made, colour: (i) => colourAt(felt[i]!, most) }]), most, range, by: [nearest(range[0]), nearest(range[1])] };
}
/** One orbital, its two signs in two colours. */
export function orbitalSkin(basis: Basis, solved: Solved, orbital: number): Skin {
  const grid = gridFor(basis);
  const field = onGrid(basis, solved, grid, orbital);
  return skinOf([{ made: surface(field, grid, LOBE), colour: () => RICH }, { made: surface(field, grid, -LOBE), colour: () => [0.55, 0.68, 0.98] }]);
}
