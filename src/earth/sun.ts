import type { LatLong } from './geo.js';
const RAD = Math.PI / 180;
/** Where the sun is straight overhead, to about a hundredth of a degree (the Astronomical Almanac's short formula). */
export function overhead(when: Date): LatLong {
  const days = when.getTime() / 86_400_000 - 10_957.5;
  const mean = (280.46 + 0.9856474 * days) % 360;
  const far = ((357.528 + 0.9856003 * days) % 360) * RAD;
  const along = (mean + 1.915 * Math.sin(far) + 0.02 * Math.sin(2 * far)) * RAD;
  const tilt = (23.439 - 4e-7 * days) * RAD;
  const up = Math.asin(Math.sin(tilt) * Math.sin(along)) / RAD;
  const right = Math.atan2(Math.cos(tilt) * Math.sin(along), Math.cos(along)) / RAD;
  const stars = (280.46061837 + 360.98564736629 * days) % 360;
  return { latitude: up, longitude: ((((right - stars) % 360) + 540) % 360) - 180 };
}
/** Degrees that the sun is above the horizon there. Under nought it has set. */
export function sunUp(at: LatLong, when: Date): number { const sun = overhead(when); return Math.asin(Math.sin(at.latitude * RAD) * Math.sin(sun.latitude * RAD) + Math.cos(at.latitude * RAD) * Math.cos(sun.latitude * RAD) * Math.cos((at.longitude - sun.longitude) * RAD)) / RAD; }
export const light = (at: LatLong, when: Date): 'day' | 'twilight' | 'night' => { const up = sunUp(at, when); return up > -0.83 ? 'day' : up > -12 ? 'twilight' : 'night'; };
