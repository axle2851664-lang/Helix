import type { Topology } from './field.js';

/**
 * Atoms moving.
 *
 * Every atom feels every other within reach, and is moved a femtosecond and
 * three quarters along; then again, tens of thousands of times. The box joins up
 * with itself, so nothing meets a wall. A gentle rubbing and jostling keeps it at
 * the temperature it is meant to be at, as the rest of the world would.
 *
 * Lengths are in angstroms, times in femtoseconds, energies in kcal/mol.
 */
const FORCE = 4.184e-4;
const BOLTZMANN = 0.0019872041;
const COULOMB = 332.0637;
export const REACH = 8;
const SKIN = 1.2;
/** Damped, and brought to nothing at the edge of reach (Fennell and Gezelter). */
const DAMP = 0.2;
const FINE = 100;

function erfc(x: number): number {
  const t = 1 / (1 + 0.3275911 * x);
  return t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-x * x);
}
/** By the square of the distance, so there is no root to take: energy, and force over distance. */
const TABLE = (() => {
  const many = Math.ceil(REACH * REACH * FINE) + 2;
  const [energy, force] = [new Float64Array(many), new Float64Array(many)];
  const slope = (r: number) => erfc(DAMP * r) / (r * r) + ((2 * DAMP) / Math.sqrt(Math.PI)) * Math.exp(-((DAMP * r) ** 2)) / r;
  const [edge, edgeSlope] = [erfc(DAMP * REACH) / REACH, slope(REACH)];
  for (let i = 0; i < many; i += 1) {
    const r = Math.sqrt(Math.max(i, 20) / FINE);
    if (r >= REACH) continue;
    energy[i] = COULOMB * (erfc(DAMP * r) / r - edge + edgeSlope * (r - REACH));
    force[i] = (COULOMB * (slope(r) - edgeSlope)) / r;
  }
  return { energy, force };
})();

/** A number like any other, but the same every time it is begun from the same one. */
export function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Options { readonly box: number; readonly kelvin?: number; readonly step?: number; readonly rub?: number; readonly seed?: number }
export class Engine {
  readonly n: number;
  readonly at: Float64Array;
  readonly speed: Float64Array;
  readonly #push: Float64Array;
  readonly #of: Topology;
  readonly #kelvin: number;
  readonly #step: number;
  readonly #rub: number;
  readonly #random: () => number;
  box: number;
  /** Femtoseconds since it began. */
  time = 0;
  energy = 0;
  #list = new Int32Array(0);
  #ends: Int32Array;
  readonly #listedAt: Float64Array;
  /** Which copy of the box each is in, and where it is within the one. Kept until they are listed again. */
  readonly #copy: Float64Array;
  readonly #within: Float64Array;
  readonly #skip: ReadonlyArray<ReadonlySet<number> | undefined>;
  #stale = true;
  #spare: number | null = null;
  /** Two atoms held by springs, so far from each other, for pulling a chain by its ends. */
  grip: { readonly a: number; readonly b: number; apart: number; readonly k: number } | null = null;
  /** How hard the two springs are pulling (kcal/mol for an angstrom). */
  tension = 0;

  constructor(of: Topology, at: Float64Array, { box, kelvin = 298, step = 1.75, rub = 0.001, seed = 7 }: Options) {
    this.#of = of;
    this.n = of.symbols.length;
    this.at = Float64Array.from(at);
    this.speed = new Float64Array(this.n * 3);
    this.#push = new Float64Array(this.n * 3);
    this.#listedAt = new Float64Array(this.n * 3);
    this.#copy = new Float64Array(this.n * 3);
    this.#within = new Float64Array(this.n * 3);
    this.#ends = new Int32Array(this.n);
    this.box = box;
    this.#kelvin = kelvin;
    this.#step = step;
    this.#rub = rub;
    this.#random = dice(seed);
    const skip: Array<Set<number> | undefined> = Array.from({ length: this.n });
    for (const [i, j] of [...of.apart, ...of.near]) (skip[Math.min(i, j)] ??= new Set()).add(Math.max(i, j));
    this.#skip = skip;
    if (box < 2 * (REACH + SKIN)) throw new Error('The box is too small for how far they reach.');
    this.#forces();
  }

  #normal(): number {
    if (this.#spare !== null) { const it = this.#spare; this.#spare = null; return it; }
    const r = Math.sqrt(-2 * Math.log(1 - this.#random()));
    const by = 2 * Math.PI * this.#random();
    this.#spare = r * Math.sin(by);
    return r * Math.cos(by);
  }
  /** Set going at a temperature, and going nowhere as a whole. */
  warm(kelvin = this.#kelvin): void {
    const { mass } = this.#of;
    const drift = [0, 0, 0];
    let total = 0;
    for (let i = 0; i < this.n; i += 1) {
      const m = mass[i] as number;
      const by = Math.sqrt((BOLTZMANN * kelvin * FORCE) / m);
      total += m;
      for (let k = 0; k < 3; k += 1) { const v = by * this.#normal(); this.speed[i * 3 + k] = v; drift[k] = (drift[k] as number) + v * m; }
    }
    for (let i = 0; i < this.n * 3; i += 1) this.speed[i] = (this.speed[i] as number) - (drift[i % 3] as number) / total;
  }
  get moving(): number {
    let sum = 0;
    for (let i = 0; i < this.n; i += 1) sum += (this.#of.mass[i] as number) * ((this.speed[i * 3] as number) ** 2 + (this.speed[i * 3 + 1] as number) ** 2 + (this.speed[i * 3 + 2] as number) ** 2);
    return (0.5 * sum) / FORCE;
  }
  get kelvin(): number {
    return (2 * this.moving) / (3 * this.n * BOLTZMANN);
  }

  #relist(): void {
    const { n, box } = this;
    for (let k = 0; k < n * 3; k += 1) { this.#copy[k] = box * Math.floor((this.at[k] as number) / box); this.#within[k] = (this.at[k] as number) - (this.#copy[k] as number); }
    const at = this.#within;
    const middle = box / 2;
    const reach = (REACH + SKIN) ** 2;
    const across = Math.max(1, Math.floor(box / (REACH + SKIN)));
    const out: number[] = this.#list.length > 0 ? new Array<number>(Math.floor(this.#list.length * 1.1)) : [];
    let end = 0;
    const consider = (i: number, j: number) => {
      const [a, b] = [i * 3, j * 3];
      let x = (at[a] as number) - (at[b] as number);
      let y = (at[a + 1] as number) - (at[b + 1] as number);
      let z = (at[a + 2] as number) - (at[b + 2] as number);
      if (x > middle) x -= box; else if (x < -middle) x += box;
      if (y > middle) y -= box; else if (y < -middle) y += box;
      if (z > middle) z -= box; else if (z < -middle) z += box;
      if (x * x + y * y + z * z < reach && this.#skip[i]?.has(j) !== true) { out[end] = j; end += 1; }
    };
    if (across < 4) {
      for (let i = 0; i < n; i += 1) { for (let j = i + 1; j < n; j += 1) consider(i, j); this.#ends[i] = end; }
    } else {
      const cell = new Int32Array(n);
      const cells: number[][] = Array.from({ length: across ** 3 }, () => []);
      const place = (value: number) => { const at0 = Math.floor(((value / box) - Math.floor(value / box)) * across); return Math.min(across - 1, at0); };
      for (let i = 0; i < n; i += 1) { const c = (place(at[i * 3] as number) * across + place(at[i * 3 + 1] as number)) * across + place(at[i * 3 + 2] as number); cell[i] = c; (cells[c] as number[]).push(i); }
      for (let i = 0; i < n; i += 1) {
        const c = cell[i] as number;
        const [cx, cy, cz] = [Math.floor(c / across / across), Math.floor(c / across) % across, c % across];
        for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) for (let dz = -1; dz <= 1; dz += 1) {
          for (const j of cells[(((cx + dx + across) % across) * across + ((cy + dy + across) % across)) * across + ((cz + dz + across) % across)] as number[]) if (j > i) consider(i, j);
        }
        this.#ends[i] = end;
      }
    }
    this.#list = Int32Array.from(out.slice(0, end));
    this.#listedAt.set(this.at);
    this.#stale = false;
  }
  #moved(): boolean {
    const most = (SKIN / 2) ** 2;
    for (let i = 0; i < this.n * 3; i += 3) {
      const [x, y, z] = [(this.at[i] as number) - (this.#listedAt[i] as number), (this.at[i + 1] as number) - (this.#listedAt[i + 1] as number), (this.at[i + 2] as number) - (this.#listedAt[i + 2] as number)];
      if (x * x + y * y + z * z > most) return true;
    }
    return false;
  }

  #forces(): void {
    if (this.#stale || this.#moved()) this.#relist();
    const { n, box } = this;
    // Rounding to the nearest copy for every pair took most of the time there was.
    const at = this.#within;
    for (let k = 0; k < n * 3; k += 1) at[k] = (this.at[k] as number) - (this.#copy[k] as number);
    const middle = box / 2;
    const [energies, slopes] = [TABLE.energy, TABLE.force];
    const push = this.#push.fill(0);
    const { charge, half, deep, bonds, angles, turns, near } = this.#of;
    const list = this.#list;
    const reach = REACH * REACH;
    let energy = 0;
    let from = 0;
    for (let i = 0; i < n; i += 1) {
      const to = this.#ends[i] as number;
      const a = i * 3;
      const [xi, yi, zi, qi, hi, di] = [at[a] as number, at[a + 1] as number, at[a + 2] as number, charge[i] as number, half[i] as number, deep[i] as number];
      let fx = 0;
      let fy = 0;
      let fz = 0;
      for (let k = from; k < to; k += 1) {
        const j = list[k] as number;
        const b = j * 3;
        let x = xi - (at[b] as number);
        let y = yi - (at[b + 1] as number);
        let z = zi - (at[b + 2] as number);
        if (x > middle) x -= box; else if (x < -middle) x += box;
        if (y > middle) y -= box; else if (y < -middle) y += box;
        if (z > middle) z -= box; else if (z < -middle) z += box;
        const r2 = x * x + y * y + z * z;
        if (r2 >= reach) continue;
        const spot = r2 * FINE;
        const s = spot | 0;
        const part = spot - s;
        const qq = qi * (charge[j] as number);
        let f = qq * ((slopes[s] as number) * (1 - part) + (slopes[s + 1] as number) * part);
        energy += qq * ((energies[s] as number) * (1 - part) + (energies[s + 1] as number) * part);
        const e = di * (deep[j] as number);
        if (e !== 0) {
          const h = hi + (half[j] as number);
          const s2 = (h * h) / r2;
          const s6 = s2 * s2 * s2;
          const c2 = (h * h) / reach;
          const c6 = c2 * c2 * c2;
          energy += e * (s6 * s6 - 2 * s6 - c6 * c6 + 2 * c6);
          f += (12 * e * (s6 * s6 - s6)) / r2;
        }
        fx += f * x; fy += f * y; fz += f * z;
        push[b] = (push[b] as number) - f * x;
        push[b + 1] = (push[b + 1] as number) - f * y;
        push[b + 2] = (push[b + 2] as number) - f * z;
      }
      push[a] = (push[a] as number) + fx;
      push[a + 1] = (push[a + 1] as number) + fy;
      push[a + 2] = (push[a + 2] as number) + fz;
      from = to;
    }

    const add = (i: number, x: number, y: number, z: number) => { push[i * 3] = (push[i * 3] as number) + x; push[i * 3 + 1] = (push[i * 3 + 1] as number) + y; push[i * 3 + 2] = (push[i * 3 + 2] as number) + z; };
    for (const [i, j] of near) {
      const [x, y, z] = this.#between(i, j);
      const r2 = Math.max(0.5, x * x + y * y + z * z);
      const h = (half[i] as number) + (half[j] as number);
      const e = (deep[i] as number) * (deep[j] as number) * 0.5;
      const s6 = ((h * h) / r2) ** 3;
      const qq = ((charge[i] as number) * (charge[j] as number) * COULOMB) / 1.2 / Math.sqrt(r2);
      energy += e * (s6 * s6 - 2 * s6) + qq;
      const f = (12 * e * (s6 * s6 - s6) + qq) / r2;
      add(i, f * x, f * y, f * z);
      add(j, -f * x, -f * y, -f * z);
    }
    for (let b = 0; b < bonds.k.length; b += 1) {
      const [i, j] = [bonds.of[b * 2] as number, bonds.of[b * 2 + 1] as number];
      const [x, y, z] = this.#between(i, j);
      const r = Math.sqrt(x * x + y * y + z * z);
      const off = r - (bonds.at[b] as number);
      const part = bonds.part?.[b] ?? 0;
      let f: number;
      if (part > 0) {
        // Morse: as stiff as the spring at first, and then it gives way.
        const a = Math.sqrt((bonds.k[b] as number) / part);
        const e = Math.exp(-a * off);
        energy += part * (1 - e) * (1 - e);
        f = (-2 * part * a * (1 - e) * e) / r;
      } else {
        energy += (bonds.k[b] as number) * off * off;
        f = (-2 * (bonds.k[b] as number) * off) / r;
      }
      add(i, f * x, f * y, f * z);
      add(j, -f * x, -f * y, -f * z);
    }
    for (let a = 0; a < angles.k.length; a += 1) {
      const [i, m, k] = [angles.of[a * 3] as number, angles.of[a * 3 + 1] as number, angles.of[a * 3 + 2] as number];
      const [x1, y1, z1] = this.#between(i, m);
      const [x2, y2, z2] = this.#between(k, m);
      const [r1, r2] = [Math.hypot(x1, y1, z1), Math.hypot(x2, y2, z2)];
      const cos = (x1 * x2 + y1 * y2 + z1 * z2) / (r1 * r2);
      const off = cos - (angles.at[a] as number);
      energy += (angles.k[a] as number) * off * off;
      const f = -2 * (angles.k[a] as number) * off;
      const [p, q, s] = [f / (r1 * r2), (f * cos) / (r1 * r1), (f * cos) / (r2 * r2)];
      const [ax, ay, az] = [p * x2 - q * x1, p * y2 - q * y1, p * z2 - q * z1];
      const [bx, by, bz] = [p * x1 - s * x2, p * y1 - s * y2, p * z1 - s * z2];
      add(i, ax, ay, az);
      add(k, bx, by, bz);
      add(m, -ax - bx, -ay - by, -az - bz);
    }
    for (let t = 0; t < turns.v.length; t += 1) {
      const [i, j, k, l] = [turns.of[t * 4] as number, turns.of[t * 4 + 1] as number, turns.of[t * 4 + 2] as number, turns.of[t * 4 + 3] as number];
      const [fx, fy, fz] = this.#between(i, j);
      const [gx, gy, gz] = this.#between(j, k);
      const [hx, hy, hz] = this.#between(l, k);
      const [ax, ay, az] = [fy * gz - fz * gy, fz * gx - fx * gz, fx * gy - fy * gx];
      const [bx, by, bz] = [hy * gz - hz * gy, hz * gx - hx * gz, hx * gy - hy * gx];
      const [aa, bb, g] = [ax * ax + ay * ay + az * az, bx * bx + by * by + bz * bz, Math.hypot(gx, gy, gz)];
      if (aa < 1e-6 || bb < 1e-6) continue;
      const [cx, cy, cz] = [by * az - bz * ay, bz * ax - bx * az, bx * ay - by * ax];
      const phi = Math.atan2((cx * gx + cy * gy + cz * gz) / g, ax * bx + ay * by + az * bz);
      const [v, many, sign] = [turns.v[t] as number, turns.n[t] as number, turns.sign[t] as number];
      energy += v * (1 + sign * Math.cos(many * phi));
      const d = -v * sign * many * Math.sin(many * phi);
      // Blondel and Karplus, which has nothing in it that can blow up.
      const [fg, hg] = [fx * gx + fy * gy + fz * gz, hx * gx + hy * gy + hz * gz];
      const [ga, gb, fga, hgb] = [g / aa, g / bb, fg / (aa * g), hg / (bb * g)];
      const [ix, iy, iz] = [-ga * ax, -ga * ay, -ga * az];
      const [lx, ly, lz] = [gb * bx, gb * by, gb * bz];
      const [sx, sy, sz] = [fga * ax - hgb * bx, fga * ay - hgb * by, fga * az - hgb * bz];
      add(i, -d * ix, -d * iy, -d * iz);
      add(j, -d * (-ix + sx), -d * (-iy + sy), -d * (-iz + sz));
      add(k, -d * (-lx - sx), -d * (-ly - sy), -d * (-lz - sz));
      add(l, -d * lx, -d * ly, -d * lz);
    }
    if (this.grip !== null) {
      const { a, b, apart, k } = this.grip;
      // Not by the nearest copy: the chain is as long as it is.
      const [x, y, z] = [0, 1, 2].map((n) => (this.at[a * 3 + n] as number) - (this.at[b * 3 + n] as number)) as [number, number, number];
      const r = Math.sqrt(x * x + y * y + z * z);
      const off = r - apart;
      energy += k * off * off;
      this.tension = -2 * k * off;
      const f = this.tension / r;
      add(a, f * x, f * y, f * z);
      add(b, -f * x, -f * y, -f * z);
    }
    this.energy = energy;
  }
  #between(i: number, j: number): readonly [number, number, number] {
    const { at, box } = this;
    const [x, y, z] = [(at[i * 3] as number) - (at[j * 3] as number), (at[i * 3 + 1] as number) - (at[j * 3 + 1] as number), (at[i * 3 + 2] as number) - (at[j * 3 + 2] as number)];
    return [x - box * Math.round(x / box), y - box * Math.round(y / box), z - box * Math.round(z / box)];
  }

  /** Downhill, and never far at once, so that what overlaps is parted and not blown apart. */
  settle(steps: number): void {
    let most = 0.05;
    let last = this.energy;
    for (let s = 0; s < steps; s += 1) {
      let hardest = 1e-9;
      for (let i = 0; i < this.n * 3; i += 1) hardest = Math.max(hardest, Math.abs(this.#push[i] as number));
      const by = most / hardest;
      for (let i = 0; i < this.n * 3; i += 1) this.at[i] = (this.at[i] as number) + (this.#push[i] as number) * by;
      this.#forces();
      most = this.energy < last ? Math.min(0.2, most * 1.1) : most * 0.6;
      last = this.energy;
      if (most < 1e-5) return;
    }
  }
  /** Another size of box, with each thing in it moved and none of them squashed. */
  resize(box: number, groups: ReadonlyArray<readonly [number, number]>): void {
    const by = box / this.box;
    for (const [from, to] of groups) for (let k = 0; k < 3; k += 1) {
      let middle = 0;
      for (let i = from; i < to; i += 1) middle += (this.at[i * 3 + k] as number) / (to - from);
      for (let i = from; i < to; i += 1) this.at[i * 3 + k] = (this.at[i * 3 + k] as number) + middle * (by - 1);
    }
    this.box = box;
    this.#stale = true;
    this.#forces();
  }

  /** Langevin's equation, in the order that keeps the places right (BAOAB). */
  run(steps: number, rub = this.#rub): void {
    const { at, speed, n } = this;
    const { mass } = this.#of;
    const dt = this.#step;
    const keep = Math.exp(-rub * dt);
    const jostle = Math.sqrt(1 - keep * keep);
    const kick = () => { for (let i = 0; i < n; i += 1) { const by = (0.5 * dt * FORCE) / (mass[i] as number); for (let k = i * 3; k < i * 3 + 3; k += 1) speed[k] = (speed[k] as number) + (this.#push[k] as number) * by; } };
    const drift = () => { for (let k = 0; k < n * 3; k += 1) at[k] = (at[k] as number) + 0.5 * dt * (speed[k] as number); };
    for (let s = 0; s < steps; s += 1) {
      kick();
      drift();
      if (rub > 0) for (let i = 0; i < n; i += 1) { const by = jostle * Math.sqrt((BOLTZMANN * this.#kelvin * FORCE) / (mass[i] as number)); for (let k = i * 3; k < i * 3 + 3; k += 1) speed[k] = keep * (speed[k] as number) + by * this.#normal(); }
      drift();
      this.#forces();
      kick();
      this.time += dt;
    }
    if (!Number.isFinite(this.energy)) throw new Error('It came apart: the numbers ran away.');
  }

  /** How hard two groups pull on each other, in kcal/mol. Less than nothing is a pull. */
  between(first: (i: number) => boolean): number {
    const { charge, half, deep } = this.#of;
    let energy = 0;
    let from = 0;
    if (this.#stale || this.#moved()) this.#relist();
    for (let i = 0; i < this.n; i += 1) {
      const to = this.#ends[i] as number;
      for (let k = from; k < to; k += 1) {
        const j = this.#list[k] as number;
        if (first(i) === first(j)) continue;
        const [x, y, z] = this.#between(i, j);
        const r2 = x * x + y * y + z * z;
        if (r2 >= REACH * REACH) continue;
        const h = (half[i] as number) + (half[j] as number);
        const s6 = ((h * h) / r2) ** 3;
        energy += (charge[i] as number) * (charge[j] as number) * (TABLE.energy[(r2 * FINE) | 0] as number) + (deep[i] as number) * (deep[j] as number) * (s6 * s6 - 2 * s6);
      }
      from = to;
    }
    return energy;
  }
  /** The push on an atom, for checking against how the energy changes. */
  pushOn(i: number): readonly number[] {
    return [0, 1, 2].map((k) => this.#push[i * 3 + k] as number);
  }
  again(): number {
    this.#stale = true;
    this.#forces();
    return this.energy;
  }
}
