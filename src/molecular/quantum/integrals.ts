import type { Basis, Shell } from './basis.js';

/**
 * How orbitals overlap, move, and feel the nuclei and each other.
 *
 * McMurchie and Davidson's way: two Gaussians on two atoms are rewritten as a
 * few Hermite Gaussians between them, and then only one kind of integral is
 * left, which Boys's function gives.
 */
/* ---- Boys's function, from a table and a short Taylor series ---- */
const MOST_M = 10;
const STEP = 0.05;
const FAR = 36;
const TABLE = (() => {
  const many = Math.ceil(FAR / STEP) + 2;
  const table = new Float64Array(many * (MOST_M + 1));
  for (let i = 0; i < many; i += 1) {
    const t = i * STEP;
    let term = 1 / (2 * MOST_M + 1);
    let sum = term;
    for (let k = 1; k < 300 && term > 1e-17 * sum; k += 1) { term *= (2 * t) / (2 * MOST_M + 2 * k + 1); sum += term; }
    let f = Math.exp(-t) * sum;
    table[i * (MOST_M + 1) + MOST_M] = f;
    for (let m = MOST_M - 1; m >= 0; m -= 1) { f = (2 * t * f + Math.exp(-t)) / (2 * m + 1); table[i * (MOST_M + 1) + m] = f; }
  }
  return table;
})();
export function boys(most: number, t: number, out: Float64Array): void {
  if (t >= FAR) {
    let f = 0.5 * Math.sqrt(Math.PI / t);
    out[0] = f;
    for (let m = 1; m <= most; m += 1) { f *= (2 * m - 1) / (2 * t); out[m] = f; }
    return;
  }
  const i = Math.round(t / STEP);
  const d = i * STEP - t;
  const row = i * (MOST_M + 1) + most;
  let f = TABLE[row]! + d * (TABLE[row + 1]! + (d / 2) * (TABLE[row + 2]! + (d / 3) * (TABLE[row + 3]! + (d / 4) * (TABLE[row + 4]! + (d / 5) * TABLE[row + 5]!))));
  out[most] = f;
  if (most === 0) return;
  const e = Math.exp(-t);
  for (let m = most - 1; m >= 0; m -= 1) { f = (2 * t * f + e) / (2 * m + 1); out[m] = f; }
}

/* ---- Hermite Gaussians, up to four quanta in all ---- */
const LIST: Array<readonly [number, number, number]> = [];
for (let l = 0; l <= 4; l += 1) for (let t = l; t >= 0; t -= 1) for (let u = l - t; u >= 0; u -= 1) LIST.push([t, u, l - t - u]);
const PLACE = new Map(LIST.map((one, i) => [one.join(), i]));
const place = (t: number, u: number, v: number) => PLACE.get(`${t},${u},${v}`) ?? -1;
/** How many there are up to so many quanta. */
export const COUNT = [1, 4, 10, 20, 35] as const;
/** Each from the ones below it: along which way, the one below, the one below that, and how many times. */
const RECIPE = LIST.map(([t, u, v]) => {
  if (t > 0) return [0, place(t - 1, u, v), t > 1 ? place(t - 2, u, v) : -1, t - 1];
  if (u > 0) return [1, place(t, u - 1, v), u > 1 ? place(t, u - 2, v) : -1, u - 1];
  return [2, place(t, u, v - 1), v > 1 ? place(t, u, v - 2) : -1, v - 1];
});
/** Two of up to two quanta, added. */
const SUM = Array.from({ length: 10 }, (_, a) => Array.from({ length: 10 }, (__, b) => place(LIST[a]![0] + LIST[b]![0], LIST[a]![1] + LIST[b]![1], LIST[a]![2] + LIST[b]![2])));
const SIGN = LIST.slice(0, 10).map(([t, u, v]) => ((t + u + v) % 2 === 0 ? 1 : -1));
const F = new Float64Array(MOST_M + 1);
const WORK = Array.from({ length: 5 }, () => new Float64Array(35));
/** The Coulomb integral of every Hermite Gaussian up to `most` quanta. */
export function hermite(most: number, alpha: number, x: number, y: number, z: number): Float64Array {
  boys(most, alpha * (x * x + y * y + z * z), F);
  let power = 1;
  for (let n = 0; n <= most; n += 1) { WORK[n]![0] = power * F[n]!; power *= -2 * alpha; }
  for (let l = 1; l <= most; l += 1) for (let n = 0; n <= most - l; n += 1) {
    const [to, from] = [WORK[n]!, WORK[n + 1]!];
    for (let i = COUNT[l - 1]!; i < COUNT[l]!; i += 1) {
      const [way, one, two, times] = RECIPE[i]!;
      to[i] = (way === 0 ? x : way === 1 ? y : z) * from[one!]! + (two! < 0 ? 0 : times! * from[two!]!);
    }
  }
  return WORK[0]!;
}

/** One Gaussian of one shell with one of another, as Hermite Gaussians between them. */
export interface Pair { readonly p: number; readonly x: number; readonly y: number; readonly z: number; /** For each pair of orbitals, how much of each Hermite. */ readonly d: Float64Array; readonly most: number }
export interface ShellPair { readonly a: Shell; readonly b: Shell; readonly quanta: 0 | 1 | 2; readonly pairs: readonly Pair[] }
/** One dimension of it: i quanta on one, j on the other, t in between. */
function along(p: number, pa: number, pb: number, start: number): number[][][] {
  const e: number[][][] = Array.from({ length: 2 }, () => Array.from({ length: 4 }, () => [0, 0, 0, 0, 0, 0]));
  e[0]![0]![0] = start;
  const get = (i: number, j: number, t: number) => (t < 0 ? 0 : e[i]![j]![t] ?? 0);
  const half = 1 / (2 * p);
  for (let j = 1; j < 4; j += 1) for (let t = 0; t <= j; t += 1) e[0]![j]![t] = half * get(0, j - 1, t - 1) + pb * get(0, j - 1, t) + (t + 1) * get(0, j - 1, t + 1);
  for (let j = 0; j < 4; j += 1) for (let t = 0; t <= j + 1; t += 1) e[1]![j]![t] = half * get(0, j, t - 1) + pa * get(0, j, t) + (t + 1) * get(0, j, t + 1);
  return e;
}
const POWERS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]] as const;
export function shellPair(a: Shell, b: Shell): ShellPair {
  const pairs: Pair[] = [];
  const gap = (a.at[0] - b.at[0]) ** 2 + (a.at[1] - b.at[1]) ** 2 + (a.at[2] - b.at[2]) ** 2;
  const quanta = ((a.width > 1 ? 1 : 0) + (b.width > 1 ? 1 : 0)) as 0 | 1 | 2;
  a.a.forEach((ea, i) => b.a.forEach((eb, j) => {
    const p = ea + eb;
    const squash = Math.exp((-ea * eb * gap) / p);
    if (squash < 1e-14) return;
    const at = [0, 1, 2].map((k) => (ea * a.at[k]! + eb * b.at[k]!) / p);
    const e = [0, 1, 2].map((k) => along(p, at[k]! - a.at[k]!, at[k]! - b.at[k]!, k === 0 ? squash : 1));
    const d = new Float64Array(a.width * b.width * COUNT[quanta]);
    let most = 0;
    for (let m = 0; m < a.width; m += 1) for (let n = 0; n < b.width; n += 1) {
      const c = (m === 0 ? a.s[i]! : a.p[i]!) * (n === 0 ? b.s[j]! : b.p[j]!);
      for (let h = 0; h < COUNT[quanta]; h += 1) {
        const v = c * [0, 1, 2].reduce((all, k) => all * e[k]![POWERS[m]![k]!]![POWERS[n]![k]!]![LIST[h]![k]!]!, 1);
        d[(m * b.width + n) * COUNT[quanta] + h] = v;
        most = Math.max(most, Math.abs(v));
      }
    }
    pairs.push({ p, x: at[0]!, y: at[1]!, z: at[2]!, d, most: most / p });
  }));
  return { a, b, quanta, pairs };
}

export interface OneElectron { readonly overlap: Float64Array; readonly kinetic: Float64Array; readonly nuclear: Float64Array; /** Where they are, for the dipole. */ readonly place: readonly [Float64Array, Float64Array, Float64Array] }
export function oneElectron(basis: Basis): OneElectron {
  const n = basis.size;
  const make = () => new Float64Array(n * n);
  const out = { overlap: make(), kinetic: make(), nuclear: make(), place: [make(), make(), make()] as [Float64Array, Float64Array, Float64Array] };
  const both = (into: Float64Array, i: number, j: number, v: number) => { into[i * n + j] = v; into[j * n + i] = v; };
  basis.shells.forEach((a, s) => basis.shells.slice(0, s + 1).forEach((b) => {
    const pair = shellPair(a, b);
    for (let m = 0; m < a.width; m += 1) for (let k = 0; k < b.width; k += 1) {
      const [i, j] = [a.from + m, b.from + k];
      let [overlap, kinetic, nuclear] = [0, 0, 0];
      const where = [0, 0, 0];
      a.a.forEach((ea, pi) => b.a.forEach((eb, pj) => {
        const p = ea + eb;
        const c = (m === 0 ? a.s[pi]! : a.p[pi]!) * (k === 0 ? b.s[pj]! : b.p[pj]!);
        const gap = [0, 1, 2].map((w) => a.at[w]! - b.at[w]!);
        const at = [0, 1, 2].map((w) => (ea * a.at[w]! + eb * b.at[w]!) / p);
        const e = [0, 1, 2].map((w) => along(p, at[w]! - a.at[w]!, at[w]! - b.at[w]!, Math.exp((-ea * eb * gap[w]! ** 2) / p)));
        const root = Math.sqrt(Math.PI / p);
        const [x, y] = [POWERS[m]!, POWERS[k]!];
        const S = (w: number, l: number) => (l < 0 ? 0 : e[w]![x[w]!]![l]![0]! * root);
        const s = [0, 1, 2].map((w) => S(w, y[w]!));
        const t = [0, 1, 2].map((w) => -2 * eb * eb * S(w, y[w]! + 2) + eb * (2 * y[w]! + 1) * S(w, y[w]!));
        overlap += c * s[0]! * s[1]! * s[2]!;
        kinetic += c * (t[0]! * s[1]! * s[2]! + s[0]! * t[1]! * s[2]! + s[0]! * s[1]! * t[2]!);
        for (let w = 0; w < 3; w += 1) {
          const moment = (e[w]![x[w]!]![y[w]!]![1]! + at[w]! * e[w]![x[w]!]![y[w]!]![0]!) * root;
          where[w] = where[w]! + c * [0, 1, 2].reduce((all, v) => all * (v === w ? moment : s[v]!), 1);
        }
      }));
      for (const one of pair.pairs) for (const nucleus of basis.nuclei) {
        const r = hermite(pair.quanta, one.p, one.x - nucleus.at[0], one.y - nucleus.at[1], one.z - nucleus.at[2]);
        let sum = 0;
        for (let h = 0; h < COUNT[pair.quanta]; h += 1) sum += one.d[(m * b.width + k) * COUNT[pair.quanta] + h]! * r[h]!;
        nuclear -= ((nucleus.z * 2 * Math.PI) / one.p) * sum;
      }
      both(out.overlap, i, j, overlap);
      both(out.kinetic, i, j, kinetic);
      both(out.nuclear, i, j, nuclear);
      for (let w = 0; w < 3; w += 1) both(out.place[w]!, i, j, where[w]!);
    }
  }));
  return out;
}

export const index2 = (i: number, j: number): number => (i > j ? (i * (i + 1)) / 2 + j : (j * (j + 1)) / 2 + i);
const HALF = Array.from({ length: 16 }, () => new Float64Array(10));
const BLOCK = new Float64Array(256);
/** Every pair of electrons with every other, each once. Told how far on it is, 0 to 1. */
export function* twoElectron(basis: Basis): Generator<number, Float64Array> {
  const pairs = basis.shells.flatMap((a, s) => basis.shells.slice(0, s + 1).map((b) => shellPair(a, b)));
  const many = (basis.size * (basis.size + 1)) / 2;
  const out = new Float64Array((many * (many + 1)) / 2);
  // No integral is larger than the two halves of it with themselves (Schwarz).
  const bound = pairs.map((one) => { block(one, one); let most = 0; const n = one.a.width * one.b.width; for (let i = 0; i < n; i += 1) most = Math.max(most, Math.abs(BLOCK[i * n + i]!)); return Math.sqrt(most); });
  let since = 0;
  for (let i = 0; i < pairs.length; i += 1) {
    const bra = pairs[i]!;
    for (let j = 0; j <= i; j += 1) {
      const ket = pairs[j]!;
      if (bound[i]! * bound[j]! < 1e-9) continue;
      block(bra, ket);
      since += bra.pairs.length * ket.pairs.length;
      const width = ket.a.width * ket.b.width;
      for (let m = 0; m < bra.a.width; m += 1) for (let n = 0; n < bra.b.width; n += 1) for (let k = 0; k < ket.a.width; k += 1) for (let l = 0; l < ket.b.width; l += 1) {
        out[index2(index2(bra.a.from + m, bra.b.from + n), index2(ket.a.from + k, ket.b.from + l))] = BLOCK[(m * bra.b.width + n) * width + k * ket.b.width + l]!;
      }
      if (since > 12_000) { since = 0; yield (i * (i + 1) / 2 + j) / ((pairs.length * (pairs.length + 1)) / 2); }
    }
  }
  return out;
}
function block(bra: ShellPair, ket: ShellPair): void {
  const [wide, tall] = [bra.a.width * bra.b.width, ket.a.width * ket.b.width];
  const [hb, hk] = [COUNT[bra.quanta], COUNT[ket.quanta]];
  BLOCK.fill(0, 0, wide * tall);
  const quanta = bra.quanta + ket.quanta;
  for (const one of bra.pairs) for (const two of ket.pairs) {
    if (one.most * two.most < 1e-12) continue;
    const [p, q] = [one.p, two.p];
    const r = hermite(quanta, (p * q) / (p + q), one.x - two.x, one.y - two.y, one.z - two.z);
    const scale = (2 * Math.PI ** 2.5) / (p * q * Math.sqrt(p + q));
    for (let n = 0; n < tall; n += 1) {
      const half = HALF[n]!;
      for (let h = 0; h < hb; h += 1) {
        const row = SUM[h]!;
        let sum = 0;
        for (let g = 0; g < hk; g += 1) sum += two.d[n * hk + g]! * SIGN[g]! * r[row[g]!]!;
        half[h] = sum * scale;
      }
      for (let m = 0; m < wide; m += 1) { let sum = 0; for (let h = 0; h < hb; h += 1) sum += one.d[m * hb + h]! * half[h]!; BLOCK[m * tall + n] = BLOCK[m * tall + n]! + sum; }
    }
  }
}
