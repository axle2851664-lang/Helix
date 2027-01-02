import type { LatLong } from './geo.js';

/** Something from outside, in words. Given as it came. */
export type Ask = (url: string) => Promise<{ readonly status: number; readonly body: string }>;
export interface Quake extends LatLong { readonly size: number; readonly where: string; readonly at: number; readonly deep: number; readonly wave: boolean; readonly url: string }
export interface Weather { readonly celsius: number; readonly feels: number; readonly damp: number; readonly wind: number; readonly rain: number; readonly sky: string; readonly day: boolean; readonly zone: string | null; readonly days: ReadonlyArray<{ readonly date: string; readonly high: number; readonly low: number; readonly sky: string; readonly rain: number | null }> }
const json = async (ask: Ask, url: string, who: string): Promise<Record<string, unknown>> => {
  const { status, body } = await ask(url);
  if (status !== 200) throw new Error(status === 429 ? `${who} has been asked too often just now. Try again in a few minutes.` : `${who} did not answer as it should (${status}).`);
  try { return JSON.parse(body) as Record<string, unknown>; } catch { throw new Error(`I could not read what ${who} said.`); }
};
const number = (it: unknown): number | null => (typeof it === 'number' && Number.isFinite(it) ? it : null);

/** Measured by the United States Geological Survey, all over the world, and a few minutes old at most. */
export async function quakes(ask: Ask, span: 'day' | 'week' = 'day'): Promise<readonly Quake[]> {
  const got = await json(ask, `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/${span === 'day' ? '2.5_day' : '4.5_week'}.geojson`, 'The earthquake service');
  const all = Array.isArray(got['features']) ? got['features'] as Array<{ properties?: Record<string, unknown>; geometry?: { coordinates?: unknown[] } }> : [];
  return all.flatMap((one) => {
    const [lon, lat, deep] = (one.geometry?.coordinates ?? []).map(number);
    const [size, at] = [number(one.properties?.['mag']), number(one.properties?.['time'])];
    const url = String(one.properties?.['url'] ?? '');
    return lon == null || lat == null || size === null || at === null || Math.abs(lat) > 90 || Math.abs(lon) > 180 ? [] : [{ longitude: lon, latitude: lat, deep: deep ?? 0, size, at, where: String(one.properties?.['place'] ?? 'an unnamed place').slice(0, 120), wave: one.properties?.['tsunami'] === 1, url: /^https:\/\/earthquake\.usgs\.gov\//.test(url) ? url : '' }];
  }).sort((a, b) => b.size - a.size);
}
/** The World Meteorological Organization's numbers for what the sky is doing. */
const SKY: ReadonlyArray<readonly [most: number, says: string]> = [[0, 'clear'], [1, 'mostly clear'], [2, 'partly cloudy'], [3, 'overcast'], [48, 'foggy'], [57, 'drizzling'], [67, 'raining'], [77, 'snowing'], [82, 'raining in showers'], [86, 'snowing in showers'], [99, 'stormy, with thunder']];
export const skyOf = (code: number): string => SKY.find(([most]) => code <= most)?.[1] ?? 'unsettled';
/** From Open-Meteo, which takes no key and is free for a person's own use. It is told where, and nothing else. */
export async function weather(ask: Ask, at: LatLong): Promise<Weather> {
  const got = await json(ask, `https://api.open-meteo.com/v1/forecast?latitude=${at.latitude.toFixed(2)}&longitude=${at.longitude.toFixed(2)}&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=4`, 'The weather service');
  const now = (got['current'] ?? {}) as Record<string, unknown>;
  const celsius = number(now['temperature_2m']);
  if (celsius === null) throw new Error('The weather service gave no temperature for there.');
  const daily = (got['daily'] ?? {}) as Record<string, unknown[]>;
  const list = (key: string) => (Array.isArray(daily[key]) ? daily[key]! : []);
  return {
    celsius, feels: number(now['apparent_temperature']) ?? celsius, damp: number(now['relative_humidity_2m']) ?? 0, wind: number(now['wind_speed_10m']) ?? 0, rain: number(now['precipitation']) ?? 0, sky: skyOf(number(now['weather_code']) ?? 0), day: now['is_day'] !== 0, zone: typeof got['timezone'] === 'string' ? got['timezone'] as string : null,
    days: list('time').flatMap((date, i) => { const [high, low] = [number(list('temperature_2m_max')[i]), number(list('temperature_2m_min')[i])]; return high === null || low === null ? [] : [{ date: String(date), high, low, sky: skyOf(number(list('weather_code')[i]) ?? 0), rain: number(list('precipitation_probability_max')[i]) }]; }),
  };
}
/**
 * Somewhere that is not on Victor's own list, such as a street. Asked of OpenStreetMap's
 * Nominatim, whose rules are: only when a person asks, not as they type, no more than
 * once a second, and what was found is kept and not asked again.
 */
export class Finder {
  readonly #ask: Ask;
  readonly #had = new Map<string, ReadonlyArray<LatLong & { readonly name: string; readonly wide: number }>>();
  #last = 0;
  constructor(ask: Ask) { this.#ask = ask; }
  async find(words: string, now: () => number = () => Date.now(), wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => { setTimeout(done, ms); })): Promise<ReadonlyArray<LatLong & { readonly name: string; readonly wide: number }>> {
    const key = words.trim().toLowerCase();
    const had = this.#had.get(key);
    if (had !== undefined) return had;
    const due = this.#last + 1_100 - now();
    this.#last = Math.max(now(), this.#last + 1_100);
    if (due > 0) await wait(due);
    const { status, body } = await this.#ask(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(words.trim().slice(0, 200))}`);
    if (status !== 200) throw new Error('OpenStreetMap did not answer just now.');
    let all: unknown;
    try { all = JSON.parse(body); } catch { throw new Error('I could not read what OpenStreetMap said.'); }
    const found = (Array.isArray(all) ? all as Array<Record<string, unknown>> : []).flatMap((one) => {
      const [latitude, longitude] = [Number(one['lat']), Number(one['lon'])];
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
      const box = Array.isArray(one['boundingbox']) ? one['boundingbox'].map(Number) : [];
      return [{ latitude, longitude, name: String(one['display_name'] ?? words).slice(0, 160), wide: box.length === 4 && box.every(Number.isFinite) ? Math.max(0.4, Math.abs(box[1]! - box[0]!) * 111 * 1.5) : 2 }];
    });
    this.#had.set(key, found);
    return found;
  }
}
