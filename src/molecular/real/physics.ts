import type { Conditions, Grain, Mixing } from './conditions.js';

/**
 * The slow, large things that the atoms cannot be followed long enough to show.
 *
 * One second is a trillion picoseconds. So these are not simulated from atoms:
 * they are worked out from the laws of how things sink, spread and wear away,
 * with numbers that were measured. SI units throughout.
 */
const G = 9.81;
const kelvin = (celsius: number) => celsius + 273.15;
/** Pascal seconds, for water. Half as thick at 50 degrees as at 20. */
export const thickness = (celsius: number): number => 2.414e-5 * 10 ** (247.8 / (kelvin(celsius) - 140));
/** Stokes and Einstein: what spreads, spreads faster in thin warm water. From its value at 25 degrees. */
export const spreading = (at25: number, celsius: number): number => (at25 * (kelvin(celsius) / 298.15) * thickness(25)) / thickness(celsius);
/** Metres across. */
const GRAINS: Readonly<Record<Grain, number>> = { fine: 5e-5, grains: 4e-4, lumps: 1.5e-2 };
export const grainOf = (grain: Grain): number => GRAINS[grain];
/** A glass about as tall as it is wide. */
export const glass = (ml: number) => { const radius = Math.cbrt((ml * 1e-6) / (2 * Math.PI)); return { floor: Math.PI * radius ** 2, deep: 2 * radius }; };
/** How fast a grain falls or a drop rises. Schiller and Naumann's drag, by trying until it agrees. */
export function falling(across: number, heavier: number, celsius: number, density = 1_000): number {
  const mu = thickness(celsius);
  let v = (G * Math.abs(heavier) * across ** 2) / (18 * mu);
  for (let i = 0; i < 60; i += 1) { const re = (density * v * across) / mu; const drag = re < 1_000 ? 1 + 0.15 * re ** 0.687 : (0.44 * re) / 24; v = 0.5 * v + 0.5 * ((G * Math.abs(heavier) * across ** 2) / (18 * mu * drag)); }
  return v;
}
/** Metres a second that the outside of a grain is carried off at, by Ranz and Marshall. */
export function carried(across: number, slip: number, spread: number, celsius: number): number {
  const nu = thickness(celsius) / 1_000;
  return (spread * (2 + 0.6 * Math.sqrt((slip * across) / nu) * Math.cbrt(nu / spread))) / across;
}

export interface Solid {
  /** Grams that 100 g of water takes up, at each temperature. */
  readonly holds: ReadonlyArray<readonly [number, number]>;
  /** Grams in a cubic centimetre. */
  readonly density: number;
  /** Square metres a second in water at 25 degrees. */
  readonly spread: number;
  /** Its strong solution is thick, like syrup, and slows it by so much. */
  readonly syrup?: number;
}
export function holdsAt({ holds }: Pick<Solid, 'holds'>, celsius: number): number {
  const [first, last] = [holds[0]!, holds.at(-1)!];
  if (celsius <= first[0]) return first[1];
  if (celsius >= last[0]) return last[1];
  const i = holds.findIndex(([t]) => t >= celsius);
  const [[a, x], [b, y]] = [holds[i - 1]!, holds[i]!];
  // Nearly straight as a logarithm, where it is anything but straight.
  return Math.exp(Math.log(x) + ((Math.log(y) - Math.log(x)) * (celsius - a)) / (b - a));
}
export interface Course { /** 0 to 1 of what will ever happen, at so many seconds. */ readonly part: (seconds: number) => number; /** Seconds until it is as good as over. */ readonly over: number }
/** Grams in a cubic metre of a full solution, times a thousand is not needed: kilograms. */
const full = (one: Solid, celsius: number) => { const s = holdsAt(one, celsius); return (s / (100 + s / one.density)) * 1_000; };

/**
 * A grain that wears away from the outside, faster the smaller it is, and slower
 * as the water fills up. Noyes and Whitney's law, followed step by step.
 */
export function dissolving(one: Solid, how: Conditions): Course & { readonly most: number; readonly fills: boolean } {
  const most = Math.min(how.grams, (holdsAt(one, how.celsius) * how.ml) / 100);
  const spread = spreading(one.spread, how.celsius) / (one.syrup ?? 1);
  const cs = full(one, how.celsius);
  const volume = how.ml * 1e-6;
  const across = grainOf(how.grain);
  const { floor, deep } = glass(how.ml);
  const steps: Array<readonly [number, number]> = [[0, 0]];
  if (how.mixing === 'still') {
    // It falls, losing a little on the way, and then lies under the heavy
    // brine it has made, which only spreads upwards by itself.
    const speed = falling(across, one.density * 1_000 - 1_000, how.celsius);
    const lost = Math.min(0.9, (3 * carried(across, speed, spread, how.celsius) * (cs / (one.density * 1_000)) * (deep / speed)) / (across / 2));
    const onTheWay = how.grams * lost;
    const part = (t: number) => Math.min(1, (onTheWay * Math.min(1, t / (deep / speed)) + 2 * cs * 1_000 * floor * Math.sqrt((spread * t) / Math.PI)) / most);
    const over = onTheWay >= most ? deep / speed : Math.PI / spread * ((most - onTheWay) / (2 * cs * 1_000 * floor)) ** 2;
    return { part, over: Math.max(over, deep / speed), most, fills: most < how.grams };
  }
  const speed = falling(across, one.density * 1_000 - 1_000, how.celsius) * (how.mixing === 'shaken' ? 2.5 : 1.2);
  let size = across;
  let t = 0;
  let gone = 0;
  const first = across / 2 / (carried(across, speed, spread, how.celsius) * (cs / (one.density * 1_000)));
  const dt = first / 400;
  for (let i = 0; i < 20_000 && gone < most * 0.995; i += 1) {
    const filled = gone / 1_000 / volume;
    size = Math.max(0, size - 2 * carried(Math.max(size, 1e-6), (speed * size) / across, spread, how.celsius) * (Math.max(0, cs - filled) / (one.density * 1_000)) * dt * (i > 2_000 ? 8 : 1));
    gone = Math.min(most, how.grams * (1 - (size / across) ** 3));
    t += dt * (i > 2_000 ? 8 : 1);
    if (i % 10 === 0 || gone >= most * 0.995) steps.push([t, gone / most]);
    if (size === 0) break;
  }
  const over = steps.at(-1)![0];
  return { over, most, fills: most < how.grams, part: (s) => { if (s >= over) return 1; const j = steps.findIndex(([at]) => at >= s); const [[a, x], [b, y]] = [steps[Math.max(0, j - 1)]!, steps[j]!]; return b === a ? y : x + ((y - x) * (s - a)) / (b - a); } };
}
/** Drops that come together at the top. How large they are is how hard it was mixed. */
export function rising(lighter: number, how: Conditions): Course {
  const drop: Readonly<Record<Mixing, number>> = { still: 6e-3, stirred: 1.5e-3, shaken: 1.2e-4 };
  const over = glass(how.ml).deep / falling(drop[how.mixing], lighter, how.celsius);
  return { over: Math.max(1, over), part: (t) => Math.min(1, t / Math.max(1, over)) };
}
/** Something that goes on by a steady share of what is left. Over when a twentieth is. */
export const fading = (tau: number): Course => ({ over: tau * 3, part: (t) => 1 - Math.exp(-t / tau) });
/** Two liquids that mix, by being stirred or by wandering into each other. */
export const blending = (how: Conditions, spread = 1.2e-9): Course => (how.mixing === 'still' ? fading((glass(how.ml).deep ** 2 * 4) / (Math.PI ** 2 * spreading(spread, how.celsius))) : fading(how.mixing === 'shaken' ? 0.5 : 1.5));
