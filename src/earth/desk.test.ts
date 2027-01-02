import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../core/EventBus.js';
import { Atlas, shapesOf } from './Atlas.js';
import { askedEarth, between, EarthDesk, FLAT } from './EarthDesk.js';
import { distanceMetres } from './geo.js';
import { Finder, quakes, skyOf, weather, type Ask } from './live.js';
import { Squares } from './Squares.js';
import { light, overhead, sunUp } from './sun.js';
import { flatOf, zoomOf } from '../ui/earth/flatMap.js';
import { camOf, placeAt, seenAt } from '../ui/earth/Globe.js';

const read = (file: string) => readFileSync(`public/earth/${file}`, 'utf8');
const atlas = new Atlas(read('cities.txt'), JSON.parse(read('countries.json')), JSON.parse(read('borders.json')));
const at = (name: string) => atlas.find(name)!;
const desk = (ask: Ask | null = null, photos = [] as Array<{ id: string; name: string; latitude: number; longitude: number }>) => { const opened: string[] = []; const bus = new EventBus(); bus.on('WORKSPACE_REQUESTED', ({ workspace }) => opened.push(workspace)); return { it: new EarthDesk({ bus, ask, photos: () => photos, load: async () => atlas }), opened }; };

describe('the list of places', () => {
  it('finds towns, countries, and the right one of two', () => {
    expect(at('Tokyo').city).toMatchObject({ country: 'JP', capital: true, zone: 'Asia/Tokyo' });
    expect(at('paris').country?.name).toBe('France');
    expect(at('Paris, Texas').city).toMatchObject({ country: 'US', state: 'TX' });
    expect(at('London in Canada').city?.country).toBe('CA');
    expect(at('Cambridge MA').city?.state).toBe('MA');
    expect(at('the UK')).toMatchObject({ what: 'country', name: 'United Kingdom' });
    expect(at('NYC').city).toMatchObject({ name: 'New York City' });
    expect(at('São Paulo').name).toBe('São Paulo');
    expect(at('sao paulo').name).toBe('São Paulo');
    expect(at('Georgia').what).toBe('country');
    expect(at('Singapore').name).toBe('Singapore');
  });
  it('does not take an ordinary word for a town', () => { for (const word of ['my passport', 'home', 'the file', 'phone', 'keys', 'bed', 'xqzt']) expect(atlas.find(word), word).toBeNull(); });
  it('knows which country a place is in, and the sea', () => {
    for (const [lat, lon, name] of [[48.85, 2.35, 'France'], [-1.29, 36.82, 'Kenya'], [64.15, -21.9, 'Iceland'], [-33.9, 151.2, 'Australia'], [62.03, 129.73, 'Russia'], [66.5, 176, 'Russia']] as const) expect(atlas.over({ latitude: lat, longitude: lon })?.name, name).toBe(name);
    expect(atlas.over({ latitude: 30, longitude: -40 })).toBeNull();
  });
  it('has every capital within its own country, give or take an island', () => {
    const wrong = atlas.cities.filter((one) => one.capital && one.people > 300_000).filter((one) => { const in_ = atlas.over(one); return in_ !== null && in_.id !== one.country; }).map((one) => one.name);
    expect(wrong.length, wrong.join()).toBeLessThan(4);
  });
  it('closes every ring of a border', () => { const { shapes } = shapesOf(JSON.parse(read('borders.json'))); for (const one of shapes) for (const ring of one.rings) { expect(Math.abs(ring[0]! - ring.at(-2)!)).toBeLessThan(0.01); expect(Math.abs(ring[1]! - ring.at(-1)!)).toBeLessThan(0.01); } });
  it('offers the largest that begins so', () => { expect(atlas.like('jap')[0]!.what).toBe('country'); expect(atlas.like('tok')[0]!.name).toBe('Tokyo'); expect(atlas.like('new y').map((one) => one.name)).toContain('New York City'); expect(atlas.like('a')).toEqual([]); });
});

describe('the sun', () => {
  it('is where the almanac has it', () => {
    // The June solstice of 2026, 08:24 UTC, and the equinox of March, 14:46.
    expect(overhead(new Date('2026-06-21T08:24:00Z')).latitude).toBeCloseTo(23.44, 1);
    expect(Math.abs(overhead(new Date('2026-03-20T14:46:00Z')).latitude)).toBeLessThan(0.05);
    // Overhead at Greenwich a little after noon in February, when the sun is slow, and before it in November.
    expect(overhead(new Date('2026-02-11T12:00:00Z')).longitude).toBeCloseTo(3.55, 0);
    expect(overhead(new Date('2026-11-03T12:00:00Z')).longitude).toBeCloseTo(-4.1, 0);
  });
  it('knows day from night', () => { const noon = new Date('2026-07-01T12:00:00Z'); expect(light(at('London'), noon)).toBe('day'); expect(light(at('Auckland'), noon)).toBe('night'); expect(sunUp({ latitude: 90, longitude: 0 }, noon)).toBeGreaterThan(20); });
});

describe('what was asked', () => {
  it.each([
    ['show me the earth', { do: 'open' }], ['open the globe', { do: 'open' }], ['show me tokyo on the map', { do: 'go', where: 'tokyo', plainly: true }], ['where is Nairobi?', { do: 'go', where: 'Nairobi', tell: true }], ['take me to Rome', { do: 'go', where: 'Rome' }], ['show me a map of Cairo', { do: 'go', where: 'Cairo' }],
    ['how far is it from London to New York', { do: 'far', from: 'London', to: 'New York' }], ['distance between Paris and Berlin in km', { do: 'far', from: 'Paris', to: 'Berlin' }], ["what's the weather like in Madrid today", { do: 'weather', where: 'Madrid' }], ['is it raining in Oslo', { do: 'weather', where: 'Oslo' }], ['what time is it in Sydney', { do: 'time', where: 'Sydney' }],
    ['show me earthquakes this week', { do: 'quakes', span: 'week' }], ['were there any earthquakes today', { do: 'quakes', span: 'day' }], ['show my photos on the map', { do: 'photos' }], ['where were my photos taken', { do: 'photos' }],
  ] as const)('%s', (said, wanted) => { expect(askedEarth(said)).toMatchObject(wanted); });
  it.each(['zoom in', 'satellite', 'clear it', 'go to my files', 'what causes earthquakes', 'what is an earthquake', 'show me pictures of Paris', 'what time is it', 'how far is it', 'open settings', 'take me home'])('leaves %s to others', (said) => { const it_ = askedEarth(said); expect(it_ === null || (it_.do === 'go' && atlas.find(it_.where) === null), JSON.stringify(it_)).toBe(true); });
  it('hears more while its screen is open', () => { expect(askedEarth('zoom in', true)).toMatchObject({ do: 'zoom' }); expect(askedEarth('satellite view', true)).toEqual({ do: 'map', kind: 'today' }); expect(askedEarth('what about Lima', true)).toMatchObject({ do: 'go', where: 'Lima' }); expect(askedEarth('street map', true)).toEqual({ do: 'map', kind: 'streets' }); });
});

describe('what he answers', () => {
  it('says where somewhere is, and goes there', async () => {
    const { it: one, opened } = desk();
    const said = await one.answer('where is Nairobi?');
    expect(said).toMatch(/\*\*Nairobi\*\* is the capital of Kenya, with about .* million people/);
    expect(opened).toEqual(['earth']);
    expect(one.aim!.latitude).toBeCloseTo(-1.28, 1);
    expect(one.aim!.tall).toBeLessThan(FLAT);
  });
  it('gives distances as they are measured', async () => {
    const { it: one } = desk();
    // By great circle: 5,570 km.
    expect(await one.answer('how far is it from London to New York')).toMatch(/5,5[67]\d km \(3,4[56]\d miles\)/);
    expect(one.route!.metres / 1_000).toBeGreaterThan(5_550);
  });
  it('keeps out of what is not about a place', async () => { const { it: one } = desk(); await one.ready(); for (const said of ['where is my passport', 'where are my keys', 'how far is it from my house to work']) { expect(await one.answer(said), said).toBeNull(); } expect(one.matches('where is my passport')).toBe(false); });
  it('says the time there by its own clocks', async () => { vi.useFakeTimers({ now: new Date('2026-07-01T12:00:00Z') }); const { it: one } = desk(); expect(await one.answer('what time is it in Tokyo')).toMatch(/Wednesday.* 21:00.*dark/); expect(await one.answer('what time is it in India')).toMatch(/17:30/); vi.useRealTimers(); });
  it('puts their own pictures on it, and asks nobody', async () => { const ask = vi.fn(); const { it: one } = desk(ask as never, [{ id: 'a', name: 'a.jpg', latitude: 41.4, longitude: 2.2 }]); expect(await one.answer('show my photos on the map')).toMatch(/One of your pictures says where it was taken/); expect(ask).not.toHaveBeenCalled(); expect(await desk().it.answer('show my photos on the map')).toMatch(/None of the pictures/); });
  it('looks for a street only when it is asked for in so many words', async () => {
    const asked: string[] = [];
    const ask: Ask = async (url) => { asked.push(url); return { status: 200, body: JSON.stringify([{ lat: '51.5034', lon: '-0.1276', display_name: '10 Downing Street, Westminster, London, England', boundingbox: ['51.503', '51.504', '-0.128', '-0.127'] }]) }; };
    const { it: one } = desk(ask);
    expect(await one.answer('where is 10 downing street')).toBeNull();
    expect(asked).toEqual([]);
    expect(await one.answer('show me 10 downing street on the map')).toMatch(/10 Downing Street, Westminster, London/);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('nominatim.openstreetmap.org/search?format=jsonv2');
  });
  it('knows their town once it has been told, and asks for it where it has not', async () => {
    const urls: string[] = [];
    const { it: one } = desk(async (url) => { urls.push(url); return { status: 200, body: JSON.stringify({ current: { temperature_2m: 9, weather_code: 61 } }) }; });
    expect(await one.atHome()).toMatch(/Tell me your town once/);
    expect(urls).toEqual([]);
    expect(await one.answer('my town is Leeds')).toMatch(/I have Leeds as your town.*In Leeds it is 9 \u00b0C .* raining/);
    expect(await one.atHome()).toMatch(/^In Leeds/);
    expect(await one.answer('I live in a flat')).toBeNull();
    expect(one.home.get()).toBe('Leeds');
  });
  it('tells them plainly when it did not work', async () => { const { it: one } = desk(async () => { throw new Error('Could not reach it.'); }); expect(await one.answer('weather in Madrid')).toBe('Could not reach it.'); expect(one.busy).toBeNull(); });
});

describe('from outside', () => {
  const good = { timezone: 'Europe/Madrid', current: { temperature_2m: 31.4, apparent_temperature: 34, relative_humidity_2m: 20, precipitation: 0, weather_code: 1, wind_speed_10m: 12, is_day: 1 }, daily: { time: ['2026-07-01', '2026-07-02'], weather_code: [1, 95], temperature_2m_max: [35, 30], temperature_2m_min: [20, 19], precipitation_probability_max: [0, 70] } };
  it('reads the weather, and sends only about where', async () => {
    let url = '';
    const it_ = await weather(async (to) => { url = to; return { status: 200, body: JSON.stringify(good) }; }, { latitude: 40.416775, longitude: -3.70379 });
    expect(it_).toMatchObject({ celsius: 31.4, sky: 'mostly clear', wind: 12 });
    expect(it_.days[1]).toMatchObject({ sky: 'stormy, with thunder', rain: 70 });
    expect(url).toContain('latitude=40.42&longitude=-3.70');
    const { it: one } = desk(async () => ({ status: 200, body: JSON.stringify(good) }));
    expect(await one.answer('what is the weather in Spain')).toMatch(/In Madrid it is 31 \u00b0C \(89 \u00b0F\) and mostly clear, and feels like 34\. .*Tomorrow: 19 to 30/);
  });
  it('makes nothing up when there is no answer', async () => { await expect(weather(async () => ({ status: 200, body: '{}' }), at('Madrid'))).rejects.toThrow(/no temperature/); await expect(weather(async () => ({ status: 429, body: '' }), at('Madrid'))).rejects.toThrow(/too often/); expect(skyOf(0)).toBe('clear'); });
  it('reads earthquakes, the largest first, and drops what is broken', async () => {
    const body = JSON.stringify({ features: [{ properties: { mag: 4.6, place: 'A', time: 1, url: 'https://earthquake.usgs.gov/a' }, geometry: { coordinates: [10, 20, 30] } }, { properties: { mag: 6.1, place: 'B', time: 2, url: 'javascript:alert(1)', tsunami: 1 }, geometry: { coordinates: [11, 21, 5] } }, { properties: { mag: null }, geometry: { coordinates: [1, 2] } }, {}] });
    const all = await quakes(async () => ({ status: 200, body }));
    expect(all.map((one) => one.where)).toEqual(['B', 'A']);
    expect(all[0]).toMatchObject({ wave: true, url: '', deep: 5 });
  });
  it('asks OpenStreetMap once a second at most, and never the same thing twice', async () => {
    let [clock, asked] = [10_000, 0];
    const finder = new Finder(async () => { asked += 1; return { status: 200, body: '[]' }; });
    const waits: number[] = [];
    const wait = async (ms: number) => { waits.push(ms); clock += ms; };
    await finder.find('a', () => clock, wait); await finder.find('b', () => clock, wait); await finder.find('A ', () => clock, wait);
    expect(asked).toBe(2);
    expect(waits).toEqual([1_100]);
  });
});

describe('the pieces of a map', () => {
  it('asks for what is looked at, six at a time, and forgets what no longer is', async () => {
    const open: Array<() => void> = [];
    const asked: string[] = [];
    const squares = new Squares<{ n: string; close?: () => void }>((_, z, x, y) => { asked.push(`${z}/${x}/${y}`); return new Promise((done) => { open.push(() => done(new Blob(['x']))); }); }, async () => ({ n: 'x' }), () => undefined);
    squares.begin(); for (let x = 0; x < 10; x += 1) squares.get('streets', 5, x, 0, ''); squares.end();
    expect(asked).toHaveLength(6);
    squares.begin(); squares.get('streets', 5, 20, 0, ''); squares.end();
    open.splice(0).forEach((one) => one());
    await new Promise((done) => setTimeout(done, 5));
    expect(asked).toEqual([...Array.from({ length: 6 }, (_, x) => `5/${x}/0`), '5/20/0']);
    expect(squares.get('streets', 5, 3, 0, '')).toEqual({ n: 'x' });
  });
  it('does not ask again at once for one that could not be had', async () => { let asked = 0; const squares = new Squares<{ n: number; close?: () => void }>(async () => { asked += 1; throw new Error('The map could not be reached.'); }, async () => ({ n: 1 }), () => undefined); for (let i = 0; i < 3; i += 1) { squares.begin(); squares.get('streets', 1, 0, 0, ''); squares.end(); await new Promise((done) => setTimeout(done, 2)); } expect(asked).toBe(1); expect(squares.why).toMatch(/could not be reached/); });
});

describe('where things are on the picture', () => {
  const frame = { wide: 1_200, high: 800, middle: 700, up: 400, half: 400 };
  it('is the same there and back, on the globe and on the map', () => {
    const cam = camOf({ latitude: 40, longitude: 10, tall: 9_000 });
    for (const [lat, lon] of [[48, 2], [30, 31], [55, -5]] as const) { const [x, y] = seenAt(cam, lat, lon)!; const back = placeAt(cam, x, y)!; expect(back.latitude).toBeCloseTo(lat, 6); expect(back.longitude).toBeCloseTo(lon, 6); }
    expect(seenAt(cam, -40, -170)).toBeNull();
    const flat = flatOf({ latitude: 40, longitude: 179, tall: 500 }, frame);
    const [x, y] = flat.to(41, -179.5);
    expect(x).toBeGreaterThan(700);
    expect(flat.from(x, y).latitude).toBeCloseTo(41, 6);
    expect(flat.from(x, y).longitude).toBeCloseTo(-179.5, 6);
  });
  it('is as large on the map as it says', () => { const view = { latitude: 51.5, longitude: 0, tall: 100 }; const flat = flatOf(view, frame); const [, top] = flat.to(51.5 + 0.2, 0); const [, low] = flat.to(51.5 - 0.2, 0); expect((low - top) / 800).toBeCloseTo(0.4 * 111.3 / 100, 1); expect(zoomOf(flat.world, 1, 19)).toBeGreaterThanOrEqual(9); expect(zoomOf(flat.world, 1, 8)).toBe(8); });
  it('goes the short way over the ground', () => { const mid = between(at('London'), at('Tokyo'), 0.5); expect(mid.latitude).toBeGreaterThan(60); expect(distanceMetres(at('London'), mid)).toBeCloseTo(distanceMetres(mid, at('Tokyo')), -2); });
});
