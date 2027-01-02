import { distanceMetres, type LatLong } from './geo.js';

export interface City extends LatLong { readonly name: string; readonly country: string; readonly people: number; readonly zone: string | null; readonly state: string; readonly capital: boolean }
export interface Country {
  readonly id: string; readonly n: string; readonly name: string; readonly also: readonly string[]; readonly capital: string | null; readonly area: number; readonly at: readonly [number, number];
  readonly speaks: readonly string[]; readonly money: readonly string[]; readonly region: string; /** How many, and in which year that was so. */ readonly people: readonly [number, number] | null; readonly a3: string; readonly next: readonly string[];
}
/** Rings of longitude and latitude, one after another. */
export interface Shape { readonly n: string; readonly rings: readonly Float32Array[]; readonly box: readonly [west: number, south: number, east: number, north: number] }
export interface Spot extends LatLong { readonly name: string; readonly what: 'city' | 'country' | 'found' | 'point'; readonly city?: City; readonly country?: Country; /** Kilometres across, to see all of it. */ readonly wide: number }

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2019'`.]/g, '').replace(/[-_]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const STATES = 'AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming|DC District of Columbia'.split('|').map((one) => [one.slice(0, 2), one.slice(3)] as const);
/** As people say them, where the list has another name. */
const CALLED: Readonly<Record<string, string>> = { nyc: 'new york city', 'new york': 'new york city', la: 'los angeles', sf: 'san francisco', bombay: 'mumbai', peking: 'beijing', saigon: 'ho chi minh city', uk: 'united kingdom', britain: 'united kingdom', 'great britain': 'united kingdom', england: 'united kingdom', usa: 'united states', us: 'united states', america: 'united states', 'the states': 'united states', uae: 'united arab emirates', holland: 'netherlands', drc: 'dr congo', korea: 'south korea', turkiye: 'turkey', 'czech republic': 'czechia', burma: 'myanmar', washington: 'washington dc', kiev: 'kyiv' };
/** Words that are the names of small towns and nearly always mean something else. */
const ORDINARY = new Set('of is best nice bath reading mobile orange hull sale bar most much many along split police male home book paper phone keys wallet file note mail help date time day open see march man van bed rugby battle deal date eye hope love sandwich wells street rich moody flat normal surprise why santa truth gas'.split(' '));

interface Topology { readonly transform: { readonly scale: readonly [number, number]; readonly translate: readonly [number, number] }; readonly arcs: ReadonlyArray<ReadonlyArray<readonly [number, number]>>; readonly objects: { readonly countries: { readonly geometries: ReadonlyArray<{ readonly id?: string; readonly type: string; readonly arcs?: unknown; readonly properties?: { readonly name?: string } }> } } }
/** The arcs of a border, each shared by the two that it lies between, put back into rings. */
export function shapesOf(it: Topology): { readonly shapes: readonly Shape[]; /** Each border once, for drawing. */ readonly lines: readonly Float32Array[] } {
  const { scale, translate } = it.transform;
  const lines = it.arcs.map((arc) => { let [x, y] = [0, 0]; const out = new Float32Array(arc.length * 2); arc.forEach(([dx, dy], i) => { x += dx; y += dy; out[i * 2] = x * scale[0] + translate[0]; out[i * 2 + 1] = y * scale[1] + translate[1]; }); return out; });
  const ring = (arcs: readonly number[]) => {
    const out: number[] = [];
    for (const one of arcs) {
      const line = lines[one < 0 ? ~one : one]!;
      const many = line.length / 2;
      // Each begins where the last one ended.
      for (let i = out.length === 0 ? 0 : 1; i < many; i += 1) { const k = one < 0 ? many - 1 - i : i; out.push(line[k * 2]!, line[k * 2 + 1]!); }
    }
    // Gone on from where it was, and not jumped round the world at the date line.
    let turn = 0;
    let last = out[0] ?? 0;
    for (let i = 0; i < out.length; i += 2) { const lon = out[i]!; if (lon - last > 180) turn -= 360; else if (last - lon > 180) turn += 360; last = lon; out[i] = lon + turn; }
    // All the way round is Antarctica: it is closed by way of the pole.
    if (turn !== 0) { const pole = (out[1] ?? 0) < 0 ? -90 : 90; out.push(out.at(-2)!, pole, out[0]!, pole, out[0]!, out[1]!); }
    return Float32Array.from(out);
  };
  const shapes = it.objects.countries.geometries.flatMap((one) => {
    if (one.arcs === undefined) return [];
    const rings = (one.type === 'Polygon' ? [one.arcs as number[][]] : (one.arcs as number[][][])).flat().map(ring);
    const box: [number, number, number, number] = [Infinity, 90, -Infinity, -90];
    for (const each of rings) for (let i = 0; i < each.length; i += 2) { box[0] = Math.min(box[0], each[i]!); box[2] = Math.max(box[2], each[i]!); box[1] = Math.min(box[1], each[i + 1]!); box[3] = Math.max(box[3], each[i + 1]!); }
    return [{ n: one.id ?? '', rings, box }];
  });
  return { shapes, lines };
}
export function inside(shape: Shape, lon: number, lat: number): boolean { return [lon, lon - 360, lon + 360].some((one) => within(shape, one, lat)); }
function within({ rings, box }: Shape, lon: number, lat: number): boolean {
  if (lon < box[0] || lon > box[2] || lat < box[1] || lat > box[3]) return false;
  let is = false;
  for (const ring of rings) for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) { const [xi, yi, xj, yj] = [ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!]; if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) is = !is; }
  return is;
}

/** Everywhere that Victor knows without asking anybody: 24,000 towns, every country, and its borders. */
export class Atlas {
  readonly cities: readonly City[];
  readonly countries: readonly Country[];
  readonly shapes: readonly Shape[];
  readonly lines: readonly Float32Array[];
  readonly #named = new Map<string, City[]>();
  readonly #lands = new Map<string, Country>();
  readonly #byId = new Map<string, Country>();
  constructor(cities: string, countries: readonly Country[], borders: Topology | null) {
    const [zones = '', ...rows] = cities.split('\n');
    const zone = zones.split('|');
    this.cities = rows.map((row) => { const [name = '', lat, lon, country = '', people, at = '', state = '', capital] = row.split('|'); return { name, latitude: Number(lat), longitude: Number(lon), country, people: Number(people ?? 0), zone: at === '' ? null : zone[Number(at)] ?? null, state, capital: capital === '1' }; });
    for (const one of this.cities) { const key = plain(one.name); const had = this.#named.get(key); if (had === undefined) this.#named.set(key, [one]); else had.push(one); }
    this.countries = countries;
    for (const one of countries) { this.#byId.set(one.id, one); for (const name of [one.name, ...one.also]) if (!this.#lands.has(plain(name))) this.#lands.set(plain(name), one); }
    const made = borders === null ? { shapes: [], lines: [] } : shapesOf(borders);
    this.shapes = made.shapes;
    this.lines = made.lines;
  }
  static async load(get: (file: string) => Promise<Response> = (file) => fetch(`./earth/${file}`)): Promise<Atlas> {
    const [cities, countries, borders] = await Promise.all([get('cities.txt').then((it) => it.text()), get('countries.json').then((it) => it.json() as Promise<Country[]>), get('borders.json').then((it) => it.json() as Promise<Topology>)]);
    return new Atlas(cities, countries, borders);
  }
  country(id: string): Country | null { return this.#byId.get(id) ?? null; }
  /** Somewhere by its name, and "Paris, Texas" too. Null where there is no such place, or where the word hardly ever means one. */
  find(words: string): Spot | null {
    const said = plain(words).replace(/^(?:the |city of |country of |town of )+/, '').replace(/[?!,]+$/, '');
    if (said === '' || said.length > 60) return null;
    const name = CALLED[said] ?? said;
    const land = this.#lands.get(name) ?? this.#lands.get(said);
    const cities = this.#named.get(name) ?? this.#named.get(said);
    // Monaco and Singapore are both. So are Georgia and a town in it, and the larger is meant.
    if (land !== undefined && (cities === undefined || cities[0]!.people < 3e6 || land.area < 3_000 || land.name.toLowerCase() === name)) return this.#ofCountry(land);
    if (cities !== undefined) { if (ORDINARY.has(said) && cities[0]!.people < 1e6) return null; return this.#ofCity(cities[0]!); }
    // "Paris, Texas", "Cambridge MA", "London in Canada".
    const parts = /^(.+?)(?:, ?| in )(.+)$/.exec(plain(words.replace(/,/g, ', '))) ?? /^(.+) ([a-z]{2}|[a-z ]{4,})$/.exec(said);
    if (parts === null) return null;
    const [, town = '', where = ''] = parts;
    const all = this.#named.get(CALLED[town.trim()] ?? town.trim()) ?? this.#named.get(town.trim());
    if (all === undefined) return null;
    const state = STATES.find(([short, long]) => short.toLowerCase() === where.trim() || long.toLowerCase() === where.trim())?.[0];
    const inLand = this.#lands.get(CALLED[where.trim()] ?? where.trim())?.id;
    const one = all.find((city) => (state !== undefined && city.country === 'US' && city.state === state) || city.country === inLand);
    return one === undefined ? null : this.#ofCity(one);
  }
  #ofCity(city: City): Spot { return { latitude: city.latitude, longitude: city.longitude, name: city.name, what: 'city', city, wide: Math.max(18, Math.min(90, Math.sqrt(city.people / 1_800))), ...(this.country(city.country) === null ? {} : { country: this.country(city.country)! }) }; }
  #ofCountry(country: Country): Spot { return { latitude: country.at[0], longitude: country.at[1], name: country.name, what: 'country', country, wide: Math.max(40, Math.sqrt(Math.max(1, country.area)) * 1.9) }; }
  /** Names that begin so, the largest first. */
  like(words: string, most = 6): Spot[] {
    const said = plain(words);
    if (said.length < 2) return [];
    const lands = this.countries.filter((one) => plain(one.name).startsWith(said)).sort((a, b) => b.area - a.area).slice(0, 2);
    const towns: City[] = [];
    for (const one of this.cities) { if (towns.length >= most) break; if (plain(one.name).startsWith(said)) towns.push(one); }
    // Japan before its towns, and Tokyo before Tokelau.
    return [...lands.map((one) => [one.area > 20_000 || plain(one.name) === said ? 1e9 : one.area * 20, this.#ofCountry(one)] as const), ...towns.map((one) => [one.people, this.#ofCity(one)] as const)].sort((a, b) => b[0] - a[0]).slice(0, most).map(([, one]) => one);
  }
  /** What country that is in. Null at sea. */
  over(at: LatLong): Country | null { const shape = this.shapes.find((one) => inside(one, at.longitude, at.latitude)); return shape === undefined ? null : this.countries.find((one) => one.n === shape.n) ?? null; }
  shapeOf(country: Country): Shape | null { return this.shapes.find((one) => one.n === country.n) ?? null; }
  /** The nearest town, and how far. */
  nearest(at: LatLong, least = 0): { readonly city: City; readonly km: number } | null {
    let best: City | null = null;
    let far = Infinity;
    for (const one of this.cities) { if (one.people < least || Math.abs(one.latitude - at.latitude) > 12) continue; const d = distanceMetres(at, one) / 1_000; if (d < far) { far = d; best = one; } }
    return best === null ? null : { city: best, km: far };
  }
}
