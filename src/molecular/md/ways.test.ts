import { describe, expect, it } from 'vitest';
import { toSimulate } from '../ask.js';
import { askedMix } from '../mix/asking.js';
import { askedFor, soundly } from '../mix/Mix.js';
import { boilsAt, howOf, sayHow, soundWays, waysIn, waysOf } from './ways.js';
import { USUAL } from './world.js';

describe('how a simulation is to be run', () => {
  it('reads it out of what was said, and leaves what it is of', () => {
    for (const [said, rest, ways] of [
      ['simulate salt in water at 80 degrees', 'simulate salt in water', { celsius: 80 }],
      ['simulate methane in water at 500 atm', 'simulate methane in water', { atm: 500 }],
      ['simulate caffeine in water at 176 f and 200 bar', 'simulate caffeine in water', { celsius: 80, atm: 197.4 }],
      ['simulate salt in water at the bottom of the ocean', 'simulate salt in water', { atm: 1_100 }],
      ['simulate oil in water 300 m under water', 'simulate oil in water', { atm: 31 }],
      ['simulate salt in water in a strong electric field', 'simulate salt in water', { field: 0.2 }],
      ['simulate lots of ethanol in water as accurately as possible', 'simulate ethanol in water', { much: 'lots', care: 'best' }],
      ['simulate one molecule of caffeine in water', 'simulate caffeine in water', { much: 'one' }],
      ['simulate sugar in hot water', 'simulate sugar in water', { celsius: 70 }],
      ['simulate salt in water', 'simulate salt in water', {}],
    ] as const) { const got = waysIn(said); expect(got.rest, said).toBe(rest); for (const [key, value] of Object.entries(ways)) { const mine = got.ways[key as 'celsius']; if (typeof value === 'number') expect(mine, said).toBeCloseTo(value, 1); else expect(mine, said).toBe(value); } expect(Object.keys(got.ways).sort(), said).toEqual(Object.keys(ways).sort()); }
  });
  it('gets to the simulation with it', () => {
    expect(toSimulate('simulate caffeine in water at 80 degrees at 300 atm')).toMatchObject({ put: 'caffeine', into: 'water', ways: { celsius: 80, atm: 300 } });
    expect(toSimulate('simulate caffeine in water')?.ways).toEqual({});
  });
  it('goes with a mix too, and stays with it when it is kept', () => {
    const asked = askedMix('mix 20 g gelatin and 200 g water at 60 degrees')!;
    expect(asked.how).toEqual({ celsius: 60 });
    expect(soundly(asked)).toMatchObject({ how: { celsius: 60 } });
    expect(soundly(askedFor(['salt', 'water']))).not.toHaveProperty('how');
    expect(soundly({ ...asked, how: { celsius: Number.NaN, care: 'endless' } as never })).not.toHaveProperty('how');
  });
  it('is held to what can be run', () => {
    expect(soundWays({ celsius: 9_000, atm: 1e9, field: -1 })).toEqual({ celsius: 400, atm: 20_000, field: 0 });
    expect(howOf()).toEqual(USUAL);
    expect(howOf({ care: 'best' })).toMatchObject({ seconds: 165, beside: 3, celsius: 25 });
    expect(howOf(waysOf(howOf({ care: 'quick', celsius: 60, atm: 200, much: 'one', field: 0.1 })))).toEqual(howOf({ care: 'quick', celsius: 60, atm: 200, much: 'one', field: 0.1 }));
  });
  it('says only what is not as usual', () => {
    expect(sayHow(howOf())).toBe('');
    expect(sayHow(howOf({ celsius: 60, atm: 1_100 }))).toBe('60 \u00b0C, 1,100 atmospheres');
  });
  it('knows that what is pressed on boils later', () => {
    expect(boilsAt(100, 1)).toBeCloseTo(100, 5);
    // Measured: 121 at two atmospheres, and 180 at ten.
    expect(Math.abs(boilsAt(100, 2) - 121)).toBeLessThan(6);
    expect(Math.abs(boilsAt(100, 10) - 180)).toBeLessThan(25);
  });
});
