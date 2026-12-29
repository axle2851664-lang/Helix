import type { Basis } from './basis.js';
import { oneElectron, twoElectron, type OneElectron } from './integrals.js';

/**
 * Hartree and Fock: every electron in the average of all the others, gone round
 * again until nothing changes. For molecules whose electrons are all in pairs.
 */
export interface Solved {
  /** Hartrees, all of it. */
  readonly energy: number;
  /** Of each orbital, lowest first, in hartrees. */
  readonly levels: Float64Array;
  /** Orbital `i` is column `i`. */
  readonly orbitals: Float64Array;
  /** Where the electrons are, as a matrix. */
  readonly density: Float64Array;
  readonly filled: number;
  readonly rounds: number;
  /** In debye. */
  readonly dipole: readonly [number, number, number];
  /** Mulliken's, for each atom. */
  readonly charges: readonly number[];
}
type M = Float64Array;
const times = (a: M, b: M, n: number): M => { const out = new Float64Array(n * n); for (let i = 0; i < n; i += 1) for (let k = 0; k < n; k += 1) { const v = a[i * n + k]!; if (v !== 0) for (let j = 0; j < n; j += 1) out[i * n + j] = out[i * n + j]! + v * b[k * n + j]!; } return out; };
const flip = (a: M, n: number): M => { const out = new Float64Array(n * n); for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) out[j * n + i] = a[i * n + j]!; return out; };

/** Jacobi's way with a symmetric matrix. Values from the lowest, and the vectors as columns. */
export function eigen(matrix: M, n: number): { values: Float64Array; vectors: M } {
  const a = Float64Array.from(matrix);
  const v = new Float64Array(n * n);
  for (let i = 0; i < n; i += 1) v[i * n + i] = 1;
  for (let sweep = 0; sweep < 60; sweep += 1) {
    let off = 0;
    for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) off += a[i * n + j]! ** 2;
    if (off < 1e-20) break;
    for (let p = 0; p < n; p += 1) for (let q = p + 1; q < n; q += 1) {
      const g = a[p * n + q]!;
      if (Math.abs(g) < 1e-15) continue;
      const theta = (a[q * n + q]! - a[p * n + p]!) / (2 * g);
      const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let k = 0; k < n; k += 1) { const [x, y] = [a[k * n + p]!, a[k * n + q]!]; a[k * n + p] = c * x - s * y; a[k * n + q] = s * x + c * y; }
      for (let k = 0; k < n; k += 1) { const [x, y] = [a[p * n + k]!, a[q * n + k]!]; a[p * n + k] = c * x - s * y; a[q * n + k] = s * x + c * y; }
      for (let k = 0; k < n; k += 1) { const [x, y] = [v[k * n + p]!, v[k * n + q]!]; v[k * n + p] = c * x - s * y; v[k * n + q] = s * x + c * y; }
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((x, y) => a[x * n + x]! - a[y * n + y]!);
  const vectors = new Float64Array(n * n);
  order.forEach((from, to) => { for (let k = 0; k < n; k += 1) vectors[k * n + to] = v[k * n + from]!; });
  return { values: Float64Array.from(order, (i) => a[i * n + i]!), vectors };
}

export class NotPaired extends Error {}
/** Told how far on it is, 0 to 1. Nearly all of the time goes on the electrons with each other. */
export function* solve(basis: Basis): Generator<number, Solved> {
  const n = basis.size;
  if (basis.electrons % 2 !== 0) throw new NotPaired('It has an electron with no partner, and this only does molecules whose electrons are all in pairs.');
  const filled = basis.electrons / 2;
  const one: OneElectron = oneElectron(basis);
  const core = one.kinetic.map((v, i) => v + one.nuclear[i]!);
  const steps = twoElectron(basis);
  let next = steps.next();
  while (next.done !== true) { yield next.value * 0.9; next = steps.next(); }
  const repel = next.value;

  const s = eigen(one.overlap, n);
  const X = new Float64Array(n * n);
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) { let sum = 0; for (let k = 0; k < n; k += 1) sum += (s.vectors[i * n + k]! * s.vectors[j * n + k]!) / Math.sqrt(s.values[k]!); X[i * n + j] = sum; }
  const orbitalsOf = (f: M) => { const e = eigen(times(times(X, f, n), X, n), n); return { levels: e.values, orbitals: times(X, e.vectors, n) }; };
  const densityOf = (c: M) => { const d = new Float64Array(n * n); for (let i = 0; i < n; i += 1) for (let j = 0; j <= i; j += 1) { let sum = 0; for (let k = 0; k < filled; k += 1) sum += c[i * n + k]! * c[j * n + k]!; d[i * n + j] = 2 * sum; d[j * n + i] = 2 * sum; } return d; };
  /*
    Each integral stands for up to eight, since either pair can be turned round
    and the two exchanged. So each is taken once, in the order it is kept in, and
    put in all the places that it belongs.
  */
  const fock = (d: M) => {
    const g = new Float64Array(n * n);
    let at = 0;
    for (let i = 0; i < n; i += 1) for (let j = 0; j <= i; j += 1) for (let k = 0; k <= i; k += 1) for (let l = 0, last = k === i ? j : k; l <= last; l += 1) {
      const kept = repel[at++]!;
      if (kept < 1e-11 && kept > -1e-11) continue;
      const v = kept * (i === j ? 1 : 2) * (k === l ? 1 : 2) * (i === k && j === l ? 1 : 2);
      const ij = i * n + j;
      const kl = k * n + l;
      const ik = i * n + k;
      const jl = j * n + l;
      const il = i * n + l;
      const jk = j * n + k;
      g[ij]! += d[kl]! * v; g[kl]! += d[ij]! * v;
      g[ik]! -= 0.25 * d[jl]! * v; g[jl]! -= 0.25 * d[ik]! * v;
      g[il]! -= 0.25 * d[jk]! * v; g[jk]! -= 0.25 * d[il]! * v;
    }
    const f = Float64Array.from(core);
    for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) f[i * n + j]! += 0.25 * (g[i * n + j]! + g[j * n + i]!);
    return f;
  };
  // To begin with, orbitals next to each other mix by how much they overlap (Wolfsberg and Helmholz).
  const guess = new Float64Array(n * n);
  for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) guess[i * n + j] = i === j ? core[i * n + i]! : 0.875 * one.overlap[i * n + j]! * (core[i * n + i]! + core[j * n + j]!);
  let { levels, orbitals } = orbitalsOf(guess);
  let density = densityOf(orbitals);
  let energy = 0;
  let rounds = 0;
  const kept: Array<{ f: M; e: M }> = [];
  for (; rounds < 120; rounds += 1) {
    let f: M = fock(density);
    let sum = 0;
    for (let i = 0; i < n * n; i += 1) sum += 0.5 * density[i]! * (core[i]! + f[i]!);
    // How far from settled, and Pulay's way of getting there from the last few.
    const fds = times(times(f, density, n), one.overlap, n);
    const back = flip(fds, n);
    const error = times(times(X, fds.map((v, i) => v - back[i]!), n), X, n);
    const worst = error.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
    kept.push({ f, e: error });
    if (kept.length > 7) kept.shift();
    const change = Math.abs(sum - energy);
    energy = sum;
    if (rounds > 1 && worst < 1e-6 && change < 1e-8) break;
    if (kept.length > 1) f = mixed(kept) ?? f;
    ({ levels, orbitals } = orbitalsOf(f));
    density = densityOf(orbitals);
    yield 0.9 + 0.1 * (1 - 1 / (rounds + 2));
  }
  if (rounds >= 120) throw new Error('It would not settle.');
  let nuclear = 0;
  basis.nuclei.forEach((a, i) => basis.nuclei.slice(0, i).forEach((b) => { nuclear += (a.z * b.z) / Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1], a.at[2] - b.at[2]); }));
  const ps = times(density, one.overlap, n);
  const charges = basis.nuclei.map((nucleus, a) => nucleus.z - basis.shells.filter((shell) => shell.atom === a).reduce((sum, shell) => { let all = 0; for (let k = shell.from; k < shell.from + shell.width; k += 1) all += ps[k * n + k]!; return sum + all; }, 0));
  const dipole = [0, 1, 2].map((w) => { let sum = basis.nuclei.reduce((all, nucleus) => all + nucleus.z * nucleus.at[w]!, 0); for (let i = 0; i < n * n; i += 1) sum -= density[i]! * one.place[w]![i]!; return sum * 2.541746; }) as [number, number, number];
  return { energy: energy + nuclear, levels, orbitals, density, filled, rounds, dipole, charges };
}
function mixed(kept: ReadonlyArray<{ f: M; e: M }>): M | null {
  const m = kept.length;
  const a = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: m + 2 }, (__, j) => (i === m && j === m ? 0 : j === m + 1 ? (i === m ? -1 : 0) : i === m || j === m ? -1 : kept[i]!.e.reduce((sum, v, k) => sum + v * kept[j]!.e[k]!, 0))));
  for (let c = 0; c <= m; c += 1) {
    let best = c;
    for (let r = c + 1; r <= m; r += 1) if (Math.abs(a[r]![c]!) > Math.abs(a[best]![c]!)) best = r;
    [a[c], a[best]] = [a[best]!, a[c]!];
    if (Math.abs(a[c]![c]!) < 1e-20) return null;
    for (let r = 0; r <= m; r += 1) if (r !== c) { const by = a[r]![c]! / a[c]![c]!; for (let k = c; k <= m + 1; k += 1) a[r]![k] = a[r]![k]! - by * a[c]![k]!; }
  }
  const f = new Float64Array(kept[0]!.f.length);
  for (let i = 0; i < m; i += 1) { const by = a[i]![m + 1]! / a[i]![i]!; kept[i]!.f.forEach((v, k) => { f[k] = f[k]! + by * v; }); }
  return f;
}
export function solved(basis: Basis): Solved { const steps = solve(basis); for (;;) { const next = steps.next(); if (next.done === true) return next.value; } }
