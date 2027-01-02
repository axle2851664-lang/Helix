import { likely, pullsBack, type Material } from './materials.js';
import { placeOf, pullOn, WEIGHTS } from './places.js';
import { left, push, type Weather } from './weather.js';

/** As in `strung`: how slack it is hung, and how much of a cord is fibre. */
const SLACK = (8 / 3) * 0.03 ** 2;
const CORD = 0.55;
/** So many pieces. Enough for the wind to run along it. */
export const PIECES = 24;

/**
 * A line as it moves, and not only where it comes to rest.
 *
 * Small weights joined by springs as stiff as the stuff is, pulled down by what it
 * weighs and blown along by the wind against each piece of it, which is not the same
 * from one moment to the next nor from one end to the other. Each step is solved for where
 * it ends and not from where it began (Baraff and Witkin 1998), so it takes any stiffness.
 *
 * Metres, kilograms and seconds.
 */
export class Rope {
  readonly at: Float64Array;
  readonly #speed: Float64Array;
  readonly #was: Float64Array;
  #cut: number | null = null;
  #gust = 0;
  #time = 0;
  #seed = 11;
  constructor(public long: number) {
    this.at = new Float64Array((PIECES + 1) * 3);
    this.#speed = new Float64Array(this.at.length);
    this.#was = new Float64Array(this.at.length);
    for (let i = 0; i <= PIECES; i += 1) { const t = i / PIECES; this.at[i * 3] = (t - 0.5) * long; this.at[i * 3 + 1] = -4 * t * (1 - t) * 0.03 * long; }
  }
  /** Which piece it has parted at. Null while it holds. */
  get cut(): number | null { return this.#cut; }
  #random(): number { this.#seed = (this.#seed * 16_807) % 2_147_483_647; return this.#seed / 2_147_483_647 - 0.5; }
  mend(): void { this.#cut = null; this.#speed.fill(0); for (let i = 0; i <= PIECES; i += 1) { const t = i / PIECES; this.at[i * 3] = (t - 0.5) * this.long; this.at[i * 3 + 1] = -4 * t * (1 - t) * 0.03 * this.long; this.at[i * 3 + 2] = 0; } }
  part(where = PIECES / 2): void { if (this.#cut === null) this.#cut = Math.round(where); }
  /** A little further on. `floor` is how far down the ground is. */
  step(seconds: number, it: Material, how: Weather, { floor = 1e3 }: { floor?: number } = {}): void {
    const { at } = this;
    const [speed, was] = [this.#speed, this.#was];
    const fill = it.form === 'fibre' && how.thick > 0.15 ? CORD : 1;
    const area = ((Math.PI * how.thick ** 2) / 4) * fill;
    const piece = (this.long * (1 + SLACK)) / PIECES;
    const place = placeOf(how);
    const [own, hung] = [pullOn(place, how.celsius, it.density), pullOn(place, how.celsius, WEIGHTS)];
    const mass = Math.max(1e-9, it.density * 1e-3 * area * piece);
    const share = left(it, how);
    const back = pullsBack(likely(it.strength), likely(it.stretch), likely(it.stiff));
    const middle = PIECES / 2;
    const of = (i: number) => mass + (i === middle && how.load > 0 && this.#cut === null ? how.load : 0);
    /** Newtons that a piece pulls back with when it is so much longer than it was, and how fast that grows. */
    const pulls = (longer: number): readonly [number, number] => {
      const at = (d: number) => back(d / piece) * area * Math.max(0.05, share.heat * share.wet);
      const by = Math.max(longer * 1e-3, piece * 1e-7);
      return [at(longer), Math.max(0, (at(longer + by) - at(longer)) / by)];
    };
    const steps = Math.max(1, Math.min(16, Math.ceil(seconds / 0.005)));
    const dt = seconds / steps;
    for (let s = 0; s < steps; s += 1) {
      this.#time += dt;
      // The wind comes and goes over a second or two, by about a sixth of what it is.
      this.#gust += -this.#gust * dt * 0.7 + this.#random() * Math.sqrt(dt) * 0.62;
      was.set(at);
      for (let i = 0; i <= PIECES; i += 1) {
        if (i === 0 || i === PIECES) continue;
        const k = i * 3;
        const along = Math.sin(this.#time * 2.1 - i * 0.5) * 0.06 + Math.sin(this.#time * 5.3 + i * 0.9) * 0.03;
        const wind = Math.max(0, (how.wind / 3.6) * (1 + 0.16 * Math.max(-2, Math.min(2, this.#gust)) + along));
        const [u, w] = [wind * 0.34, -wind * 0.94];
        // Only what blows across it pushes it. Along it there is next to nothing to push on.
        const [tx, ty, tz] = [0, 1, 2].map((n) => (at[Math.min(PIECES, i + 1) * 3 + n] as number) - (at[(i - 1) * 3 + n] as number)) as [number, number, number];
        const size = Math.hypot(tx, ty, tz) || 1;
        const [rx, ry, rz] = [u - (speed[k] as number), -(speed[k + 1] as number), w - (speed[k + 2] as number)];
        const on = (rx * tx + ry * ty + rz * tz) / (size * size);
        const fast = Math.hypot(rx - on * tx, ry - on * ty, rz - on * tz);
        const drag = fast < 1e-6 ? 0 : (push(how.thick, fast, how.celsius, place) * piece) / fast;
        const by = (drag / of(i)) * dt;
        // Taken up into the step itself, so that a thread that weighs nothing is not thrown about by it.
        speed[k] = ((speed[k] as number) + by * (u - on * tx)) / (1 + by);
        speed[k + 1] = ((speed[k + 1] as number) + by * (-on * ty) - ((own * mass + hung * (of(i) - mass)) / of(i)) * dt) / (1 + by);
        speed[k + 2] = ((speed[k + 2] as number) + by * (w - on * tz)) / (1 + by);
        for (let n = 0; n < 3; n += 1) at[k + n] = (at[k + n] as number) + (speed[k + n] as number) * dt;
      }
      this.#solve(dt, of, pulls, piece);
      for (let i = 1; i < PIECES; i += 1) {
        const k = i * 3;
        const landed = (at[k + 1] as number) < -floor;
        if (landed) at[k + 1] = -floor;
        for (let n = 0; n < 3; n += 1) speed[k + n] = (((at[k + n] as number) - (was[k + n] as number)) / dt) * (landed ? 0.6 : 0.9995);
      }
    }
  }
  /**
   * Where every joint has to be at the end of this step, for what pulls on it to be just
   * what moves it there. Each is held only by the two beside it, so it is solved in one
   * sweep along the line and back, a few times over as the pull changes with the stretch.
   * It is right however stiff the stuff is and however heavy the weight.
   */
  #solve(dt: number, massOf: (i: number) => number, pulls: (longer: number) => readonly [number, number], piece: number): void {
    const { at } = this;
    const aim = Float64Array.from(at);
    const n = PIECES - 1;
    const [own, next, force, move, here] = [new Float64Array(n * 9), new Float64Array(n * 9), new Float64Array(n * 3), new Float64Array(n * 3), new Float64Array(n * 3)];
    /** What is left over on each joint, put where `force` is. */
    const left_ = (): void => {
      for (let i = 0; i < n; i += 1) { const m = massOf(i + 1) / (dt * dt); for (let k = 0; k < 3; k += 1) force[i * 3 + k] = m * ((aim[(i + 1) * 3 + k] as number) - (at[(i + 1) * 3 + k] as number)); }
      for (let i = 0; i < PIECES; i += 1) {
        if (i === this.#cut) continue;
        const d = [0, 1, 2].map((k) => (at[(i + 1) * 3 + k] as number) - (at[i * 3 + k] as number));
        const now = Math.hypot(d[0]!, d[1]!, d[2]!);
        if (now <= piece) continue;
        const t = pulls(now - piece)[0] / now;
        for (let a = 0; a < 3; a += 1) { if (i > 0) force[(i - 1) * 3 + a] = (force[(i - 1) * 3 + a] as number) + t * d[a]!; if (i < n) force[i * 3 + a] = (force[i * 3 + a] as number) - t * d[a]!; }
      }
    };
    for (let turn = 0; turn < 12; turn += 1) {
      own.fill(0); next.fill(0);
      left_();
      const pushed = Float64Array.from(force);
      for (let i = 0; i < n; i += 1) { const m = massOf(i + 1) / (dt * dt); for (let k = 0; k < 3; k += 1) own[i * 9 + k * 4] = m; }
      for (let i = 0; i < PIECES; i += 1) {
        if (i === this.#cut) continue;
        const d = [0, 1, 2].map((k) => (at[(i + 1) * 3 + k] as number) - (at[i * 3 + k] as number));
        const now = Math.hypot(d[0]!, d[1]!, d[2]!);
        // It can be pulled, and not pushed.
        if (now <= piece) continue;
        const [t, grows] = pulls(now - piece);
        const [low, high] = [i - 1, i];
        for (let a = 0; a < 3; a += 1) {
          const u = d[a]! / now;
          for (let b = 0; b < 3; b += 1) {
            const stiff = grows * u * (d[b]! / now) + (t / now) * ((a === b ? 1 : 0) - u * (d[b]! / now));
            if (low >= 0) own[low * 9 + a * 3 + b] = (own[low * 9 + a * 3 + b] as number) + stiff;
            if (high < n) own[high * 9 + a * 3 + b] = (own[high * 9 + a * 3 + b] as number) + stiff;
            if (low >= 0 && high < n) next[low * 9 + a * 3 + b] = -stiff;
          }
        }
      }
      for (let i = 1; i < n; i += 1) {
        // What the one before it does to this one, taken out. The blocks are the same both ways about.
        const by = over(own, (i - 1) * 9);
        const link = new Float64Array(9);
        for (let a = 0; a < 3; a += 1) for (let b = 0; b < 3; b += 1) { let sum = 0; for (let c = 0; c < 3; c += 1) sum += (next[(i - 1) * 9 + c * 3 + a] as number) * (by[c * 3 + b] as number); link[a * 3 + b] = sum; }
        for (let a = 0; a < 3; a += 1) {
          for (let b = 0; b < 3; b += 1) { let sum = 0; for (let c = 0; c < 3; c += 1) sum += (link[a * 3 + c] as number) * (next[(i - 1) * 9 + c * 3 + b] as number); own[i * 9 + a * 3 + b] = (own[i * 9 + a * 3 + b] as number) - sum; }
          let sum = 0; for (let c = 0; c < 3; c += 1) sum += (link[a * 3 + c] as number) * (force[(i - 1) * 3 + c] as number);
          force[i * 3 + a] = (force[i * 3 + a] as number) - sum;
        }
      }
      for (let i = n - 1; i >= 0; i -= 1) {
        const rest = [0, 1, 2].map((a) => { let sum = force[i * 3 + a] as number; if (i + 1 < n) for (let c = 0; c < 3; c += 1) sum -= (next[i * 9 + a * 3 + c] as number) * (move[(i + 1) * 3 + c] as number); return sum; });
        const by = over(own, i * 9);
        for (let a = 0; a < 3; a += 1) move[i * 3 + a] = (by[a * 3] as number) * rest[0]! + (by[a * 3 + 1] as number) * rest[1]! + (by[a * 3 + 2] as number) * rest[2]!;
      }
      // All of the way, unless that is past where it would come to rest: then half of it, and half again.
      here.set(at.subarray(3, 3 + n * 3));
      const along = (of: Float64Array) => { let sum = 0; for (let k = 0; k < n * 3; k += 1) sum += (of[k] as number) * (move[k] as number); return sum; };
      const first = along(pushed);
      let share = 1;
      for (let tries = 0; tries < 10; tries += 1) { for (let k = 0; k < n * 3; k += 1) at[3 + k] = (here[k] as number) + share * (move[k] as number); left_(); if (along(force) > -0.5 * first) break; share /= 2; }
      let most = 0;
      for (let k = 0; k < n * 3; k += 1) most = Math.max(most, share * Math.abs(move[k] as number));
      if (most < piece * 1e-7) break;
    }
  }
  /** How far the middle of it is out of line. */
  get out(): number { const k = (PIECES / 2) * 3; return Math.hypot(this.at[k + 1] as number, this.at[k + 2] as number); }
}

/** Three by three, turned over. */
function over(m: Float64Array, o: number): Float64Array {
  const [a, b, c, d, e, f, g, h, i] = m.subarray(o, o + 9) as unknown as [number, number, number, number, number, number, number, number, number];
  const [x, y, z] = [e * i - f * h, f * g - d * i, d * h - e * g];
  const det = a * x + b * y + c * z;
  return Float64Array.of(x / det, (c * h - b * i) / det, (b * f - c * e) / det, y / det, (a * i - c * g) / det, (c * d - a * f) / det, z / det, (b * g - a * h) / det, (a * e - b * d) / det);
}

/** A weight on the end of something that gives: it bobs, and it swings. Lengths are of whatever they are given in. */
export class Bob {
  long: number;
  #fast = 0;
  swing = 0;
  #swinging = 0.0;
  constructor(long: number) { this.long = long; }
  /** Towards how long it is to be. The more that hangs there and the softer it is, the slower it bobs. */
  step(seconds: number, to: number, { beat, loss = 1.6, pull = 9.81 }: { /** How hard the world that it is on pulls. */ pull?: number; /** Times that it bobs in a second. */ beat: number; loss?: number }): void {
    const steps = Math.max(1, Math.ceil(seconds / 0.004));
    const dt = seconds / steps;
    const w = 2 * Math.PI * Math.max(0.4, Math.min(9, beat));
    for (let s = 0; s < steps; s += 1) {
      this.#fast += (-(w * w) * (this.long - to) - 2 * loss * this.#fast) * dt;
      this.long += this.#fast * dt;
      this.#swinging += (-(pull / 1.4) * Math.sin(this.swing) - 0.55 * this.#swinging) * dt;
      this.swing += this.#swinging * dt;
    }
  }
  /** Knocked a little, as it is when something is hung on it. */
  knock(by: number): void { this.#swinging += by; }
}
