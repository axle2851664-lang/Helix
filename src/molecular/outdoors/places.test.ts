import { describe, expect, it } from 'vitest';
import { askedOutside, weatherIn } from './asking.js';
import { sayHang } from './hang.js';
import { materialNamed } from './materials.js';
import { PLACE_IDS, PLACES } from './places.js';
import { Bob, PIECES, Rope } from './rope.js';
import { airOf, inWeather, windOf } from './say.js';
import { Trial } from './Trial.js';
import { CALM, falls, outlook, push, strung, sunned, weathered } from './weather.js';

const nylon = materialNamed('nylon')!;
describe('the same line, somewhere else', () => {
  it('has air as heavy as it has been measured to be', () => {
    expect(PLACES.earth.air(20).density).toBeCloseTo(1.204, 2);
    // Mars at -60: about 0.015. Venus at the ground: 65.
    expect(PLACES.mars.air(-60).density).toBeGreaterThan(0.013);
    expect(PLACES.mars.air(-60).density).toBeLessThan(0.017);
    expect(PLACES.venus.air(464).density).toBeGreaterThan(62);
    expect(PLACES.venus.air(464).density).toBeLessThan(68);
    expect(PLACES.jupiter.air(-108).density).toBeCloseTo(0.16, 1);
  });
  it('holds six times the kilograms on the Moon, and only there', () => {
    const on = (place: 'earth' | 'moon' | 'jupiter') => { const trial = new Trial(nylon, { ...CALM, place, celsius: 20 }); return trial.hanging.most; };
    expect(on('moon') / on('earth')).toBeCloseTo(9.81 / 1.62, 3);
    expect(on('jupiter') / on('earth')).toBeCloseTo(9.81 / 24.79, 3);
  });
  it('feels no wind where there is no air, and a storm in a slow current', () => {
    expect(push(2, 50, 20, PLACES.moon)).toBe(0);
    // 3 km/h of water against 86 of air: about the same push.
    expect(push(2, 3 / 3.6, 12, PLACES.sea) / push(2, 86 / 3.6, 20)).toBeGreaterThan(0.5);
    expect(push(2, 3 / 3.6, 12, PLACES.sea) / push(2, 86 / 3.6, 20)).toBeLessThan(2);
    expect(push(2, 100 / 3.6, -60, PLACES.mars)).toBeLessThan(push(2, 20 / 3.6, 20));
  });
  it('falls for ever faster with nothing to hold it up, and the words say so', () => {
    expect(falls(2, 1.14, 20, PLACES.moon)).toBe(Infinity);
    const how = weathered({ ...CALM, place: 'moon' });
    expect(airOf(how, outlook(nylon, how))).toMatch(/no air here/);
    expect(windOf(how, outlook(nylon, how))).toMatch(/no wind on it/);
    expect(windOf(how, outlook(nylon, how))).not.toMatch(/Earth|NaN|Infinity/);
  });
  it('gives figures and not nonsense, in every one of them', () => {
    for (const id of PLACE_IDS) for (const name of ['nylon', 'steel', 'spider silk', 'raw rubber']) {
      const trial = new Trial(materialNamed(name)!);
      trial.move(id);
      const { out } = trial;
      for (const one of [out.strung.tension, out.strung.out, out.holds, out.safe, out.skin, sunned(2, trial.how.wind, trial.how.celsius, PLACES[id])]) expect(Number.isFinite(one), `${name} ${id}`).toBe(true);
      expect(`${inWeather(trial.material, trial.how)} ${sayHang(trial)} ${windOf(trial.how, out)}`).not.toMatch(/NaN|undefined|Infinity/);
      trial.end();
    }
  });
  it('is always wet in the sea and never on Mars', () => {
    const trial = new Trial(nylon);
    trial.move('sea'); expect(trial.how.wet).toBe(true);
    trial.change({ wet: false }); expect(trial.how.wet).toBe(true);
    trial.move('mars'); expect(trial.how).toMatchObject({ wet: false, celsius: -60, place: 'mars' });
    trial.move('earth'); expect(trial.how.place).toBeUndefined();
  });
  it('is understood when it is said', () => {
    expect(weatherIn('nylon on the moon').given).toMatchObject({ place: 'moon', celsius: 110, wind: 0 });
    expect(weatherIn('nylon on the moon').rest).toBe('nylon');
    expect(weatherIn('2 mm nylon on Mars at 10 degrees in a 90 km/h wind').given).toMatchObject({ place: 'mars', celsius: 10, wind: 90, thick: 2 });
    expect(weatherIn('silk under the sea').given).toMatchObject({ place: 'sea', wet: true });
    expect(weatherIn('silk in a storm').given.place).toBeUndefined();
  });
  it('is tested there when that is asked for', () => {
    for (const [said, place] of [['test nylon on the moon', 'moon'], ['how strong is spider silk on mars?', 'mars'], ['what happens to steel in the sea', 'sea'], ['would kevlar hold on jupiter', 'jupiter'], ['test 2 mm nylon on venus', 'venus']] as const) { const it_ = askedOutside(said, false, false); expect(it_, said).toMatchObject({ do: 'tell', given: { place } }); expect(materialNamed((it_ as { name: string }).name), said).not.toBeNull(); }
    for (const said of ['now on the moon', 'put it on mars', 'what about on the moon?', 'what if it was on jupiter', 'take it back to earth', 'move it to mars']) expect(askedOutside(said, true, true), said).toMatchObject({ do: 'tell', name: null });
    expect(askedOutside('hang 50 kg on it on the moon', true, true)).toMatchObject({ do: 'tell', given: { load: 50, place: 'moon' } });
    for (const said of ['what is the temperature on mars', 'who walked on the moon', 'how far is it to the moon', 'put it on the moon', 'show me pictures of fish in the sea', 'is there life on mars']) expect(askedOutside(said, false, false), said).toBeNull();
    expect(askedOutside('test petrol outside', false, false)).toEqual({ do: 'test', words: 'petrol outside' });
    expect(askedOutside('test petrol on the moon', false, false)).toMatchObject({ do: 'test', place: 'moon' });
    for (const said of ['who walked on the moon', 'is there water on mars', 'what is the weather on mars', 'play the song man on the moon']) expect(askedOutside(said, true, true), said).toBeNull();
  });
});

describe('a line that moves', () => {
  const settled = (how: Parameters<typeof weathered>[0], seconds = 12) => { const rope = new Rope(how.long); for (let t = 0; t < seconds; t += 0.02) rope.step(0.02, nylon, how); let sum = 0; for (let i = 0; i < 100; i += 1) { rope.step(0.02, nylon, how); sum += rope.out; } return { rope, out: sum / 100 }; };
  it('comes to rest where it is worked out to', () => {
    for (const given of [{ wind: 0, load: 1 }, { wind: 0, load: 20 }, { wind: 0, load: 0 }]) {
      const how = weathered({ ...CALM, thick: 4, ...given });
      const worked = strung(nylon, how).out;
      expect(settled(how).out / worked, JSON.stringify(given)).toBeGreaterThan(0.9);
      expect(settled(how).out / worked, JSON.stringify(given)).toBeLessThan(1.1);
    }
  }, 30_000);
  it('is blown to one side, and stays tied at both ends', () => {
    const { rope } = settled(weathered({ ...CALM, thick: 2, wind: 90 }));
    const middle = (PIECES / 2) * 3;
    expect(Math.abs(rope.at[middle + 2]!)).toBeGreaterThan(Math.abs(rope.at[middle + 1]!));
    expect([...rope.at.slice(0, 3)].map(Math.abs)).toEqual([5, 0, 0]);
    expect(rope.at.every(Number.isFinite)).toBe(true);
  });
  it('falls once it is cut, and stays above the ground', () => {
    const how = weathered({ ...CALM, thick: 4, wind: 10 });
    const { rope } = settled(how, 4);
    const was = rope.at[(PIECES / 2) * 3 + 1]!;
    rope.part();
    for (let t = 0; t < 3; t += 0.02) rope.step(0.02, nylon, how, { floor: 2.5 });
    expect(rope.at[(PIECES / 2) * 3 + 1]!).toBeLessThan(was - 1);
    expect(Math.min(...Array.from({ length: PIECES + 1 }, (_, i) => rope.at[i * 3 + 1]!))).toBeGreaterThanOrEqual(-2.5001);
  });
  it('bobs, and then hangs still', () => {
    const bob = new Bob(1);
    let most = 0;
    for (let t = 0; t < 8; t += 0.02) { bob.step(0.02, 1.5, { beat: 1.5 }); most = Math.max(most, bob.long); }
    expect(most).toBeGreaterThan(1.55);
    expect(bob.long).toBeCloseTo(1.5, 3);
  });
});
