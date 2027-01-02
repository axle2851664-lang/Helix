import type { V3 } from './camera.js';

/** The same light and the same air as on the graphics card, for what is the same all over a picture: the sky that windows and water show. */
const [R, TOP, E] = [6_371, 85, 20];
const RAY = [0.005802, 0.013558, 0.0331] as const;
const OZONE = [0.00065, 0.00188, 0.000085] as const;
export const smoothly = (from: number, to: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - from) / (to - from))); return t * t * (3 - 2 * t); };
function chap(x: number, h: number, c: number): number {
  const k = Math.sqrt(x + h);
  if (c >= 0) return (k / (k * c + 1)) * Math.exp(-h);
  const low = Math.sqrt(Math.max(0, 1 - c * c)) * (x + h);
  return 2 * Math.sqrt(low) * Math.exp(Math.max(-60, Math.min(60, x - low))) - (k / (1 - k * c)) * Math.exp(-h);
}
const each = (of: (i: 0 | 1 | 2) => number): V3 => [of(0), of(1), of(2)];
/** How much of the sun's light comes through to so many kilometres up, when it stands so high: one straight above, nothing at the horizon. */
export function sunThrough(high: number, c: number, damp = 1): V3 { const [r, m] = [chap(R / 8, high / 8, c) * 8, chap(R / 1.2, high / 1.2, c) * 1.2]; return each((i) => Math.exp(-Math.min(80, (RAY[i] + OZONE[i] * 1.9) * r + 0.0044 * damp * m))); }
export const skyLight = (c: number): V3 => { const [a, b] = [[0.052, 0.076, 0.12], [0.016, 0.008, 0.008]]; return each((i) => E * (a[i]! * smoothly(-0.16, 0.42, c) + b[i]! * Math.exp(-55 * (c + 0.03) ** 2))); };
/** What is seen of the sky in one direction. `up` and `sun` are how high they are, and `apart` how near the one is to the other. */
export function skyAt(high: number, up: number, sun: number, apart: number, damp = 1): V3 {
  const a = R + high;
  const b = a * up;
  const far = Math.sqrt(Math.max(0, b * b - (high - TOP) * (a + R + TOP))) - b;
  const sums = [[0, 0, 0], [0, 0, 0]];
  let [ro, mo] = [0, 0];
  const many = 12;
  for (let i = 0; i < many; i += 1) {
    const [f0, f1] = [(i / many) ** 1.9, ((i + 1) / many) ** 1.9];
    const [t, dt] = [(far * (f0 + f1)) / 2, (f1 - f0) * far];
    const r = Math.sqrt(a * a + 2 * b * t + t * t);
    const h = Math.max(0, r - R);
    const [dr, dm] = [Math.exp(-h / 8) * dt, Math.exp(-h / 1.2) * dt * damp];
    const through = sunThrough(h, (sun * a + t * apart) / r, damp);
    for (const k of [0, 1, 2] as const) { const it = through[k] * Math.exp(-((RAY[k] + OZONE[k] * 1.9) * (ro + dr / 2) + 0.0044 * (mo + dm / 2))); sums[0]![k] = sums[0]![k]! + dr * it; sums[1]![k] = sums[1]![k]! + dm * it; }
    ro += dr; mo += dm;
  }
  const g = 0.76;
  const [pr, pm] = [0.0596831 * (1 + apart * apart), (0.0795775 * (1 - g * g)) / (1 + g * g - 2 * g * apart) ** 1.5];
  return each((i) => E * (RAY[i] * sums[0]![i]! * (pr + 0.034) + 0.004 * sums[1]![i]! * (pm + 0.03)));
}
