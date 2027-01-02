import { describe, expect, it } from 'vitest';
import { skyAt, skyLight, sunThrough } from './light.js';

describe('the light and the air', () => {
  it('the sky is blue overhead by day, and paler low down', () => { const [up, low] = [skyAt(0, 1, 0.8, 0.8), skyAt(0, 0.03, 0.8, 0)]; expect(up[2]).toBeGreaterThan(up[0] * 2.5); expect(low[2] / low[0]).toBeLessThan(up[2] / up[0]); });
  it('a low sun is red, and one below the horizon gives nothing', () => { const low = sunThrough(0, 0.01); expect(low[0]).toBeGreaterThan(low[2] * 8); const high = sunThrough(0, 0.9); expect(high[2]).toBeGreaterThan(0.6); expect(sunThrough(0, -0.2)[0]).toBeLessThan(1e-6); });
  it('high up the sun is seen longer', () => expect(sunThrough(12, -0.03)[0]).toBeGreaterThan(sunThrough(0, -0.03)[0]));
  it('there is hardly any sky in space', () => { expect(skyAt(84, 1, 0.8, 0.8)[2]).toBeLessThan(0.001); });
  it('it gets dark by itself, and not all at once', () => { const all = [0.5, 0.2, 0, -0.05, -0.1, -0.2].map((c) => skyLight(c)[2]); for (let i = 1; i < all.length; i += 1) expect(all[i]).toBeLessThanOrEqual(all[i - 1]!); expect(all.at(-1)).toBeLessThan(0.04); });
});
