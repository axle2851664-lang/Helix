import type { EventBus } from '../core/EventBus.js';
import { Told } from '../molecular/outdoors/Trial.js';
import { Atlas, type Spot } from './Atlas.js';
import { distanceMetres, formatLatLong, type LatLong } from './geo.js';
import { inStreet } from './camera.js';
import { Finder, quakes, weather, type Ask, type Quake, type Weather } from './live.js';
import { light } from './sun.js';

export type MapKind = 'ground' | 'streets' | 'today' | 'marble' | 'night' | 'plain';
export const MAPS: Readonly<Record<MapKind, { readonly name: string; readonly most: number; readonly from: string; readonly says: string }>> = {
  ground: { name: 'Ground', most: 14, from: 'Sentinel-2 cloudless, s2maps.eu, by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2020) \u00b7 Heights: Mapzen Terrain Tiles \u00b7 OpenFreeMap \u00a9 OpenMapTiles, data from OpenStreetMap', says: 'The land as it is, with its hills. Close to, the houses and the streets stand on it.' },
  plain: { name: 'Plain', most: 22, from: 'Natural Earth', says: 'Borders and towns only. It is on this computer and asks nobody.' },
  streets: { name: 'Streets', most: 19, from: '\u00a9 OpenStreetMap contributors', says: 'Streets and buildings, from OpenStreetMap.' },
  today: { name: 'Satellite today', most: 9, from: 'NASA GIBS, VIIRS on Suomi NPP', says: 'What a satellite saw yesterday, clouds and all. It can tell a town from a field, and not a street.' },
  marble: { name: 'Without clouds', most: 8, from: 'NASA, Blue Marble', says: 'The land and the sea floor with no clouds over them, put together by NASA.' },
  night: { name: 'City lights', most: 8, from: 'NASA, VIIRS City Lights 2012', says: 'The lights of 2012 at night.' },
};
export interface View extends LatLong { /** Kilometres of ground from the bottom of the picture to the top. */ readonly tall: number }
export const WIDEST = 21_000;
/** As close as a map is of any use, and as close as the ground is: from there one stands on it. */
export const CLOSEST = 0.25;
export const STANDING = 0.014;
/** How far off each way of seeing it is: all of it, the land with its hills, and one's own feet. */
export const AWAY = { globe: 16_500, land: 9, street: STANDING } as const;
export type Way = keyof typeof AWAY;
/** Nearer than this there is a map to be seen, and further off it is a globe. */
export const FLAT = 2_600;
export type EarthAsked =
  | { readonly do: 'open' } | { readonly do: 'go'; readonly where: string; readonly plainly: boolean; /** Asked where it is, and not only to be shown it. */ readonly tell: boolean; readonly kind?: MapKind }
  | { readonly do: 'far'; readonly from: string; readonly to: string } | { readonly do: 'weather'; readonly where: string } | { readonly do: 'time'; readonly where: string }
  | { readonly do: 'home'; readonly where: string } | { readonly do: 'quakes'; readonly span: 'day' | 'week' } | { readonly do: 'photos' } | { readonly do: 'map'; readonly kind: MapKind } | { readonly do: 'zoom'; readonly by: number } | { readonly do: 'spin'; readonly on: boolean } | { readonly do: 'clear' }
  | { readonly do: 'see'; readonly as: Way | 'above'; /** Where. Nothing for where it is now. */ readonly where: string } | { readonly do: 'light'; readonly day: boolean } | { readonly do: 'turn'; readonly to: number | null; /** Degrees, from where it looks now. */ readonly by?: number };

const tidy = (text: string) => text.trim().replace(/\u2019/g, "'").replace(/[?.!]+$/, '').replace(/^(?:hey |ok(?:ay)? )?victor[, ]+/i, '').replace(/^(?:please |can you |could you |will you |now |and |so |ok |okay |tell me |i want to |i'd like to |let's )+/i, '').replace(/,? (?:please|for me|right now|now|victor)$/i, '').replace(/\s+/g, ' ').trim();
const EARTH = '(?:the |a |my |victor )?(?:(?:3d |world |whole )?(?:earth|globe|world ?map|map(?: of the world)?|planet earth))';
/** What was asked about the world. Whether there is such a place is found out afterwards, so a null from that is not for here. */
export function askedEarth(text: string, open = false): EarthAsked | null {
  const said = tidy(text);
  if (said.length > 160) return null;
  const is = (form: string) => new RegExp(`^${form}$`, 'i').exec(said);
  // With it open already, the globe is a way of seeing it.
  if (open && is('(?:(?:show(?: me)?|go (?:back )?to|back to|see|give me) )?(?:the )?(?:whole )?(?:globe|earth|planet)(?: again)?') !== null) return { do: 'see', as: 'globe', where: '' };
  if (is(`(?:open|show(?: me)?|go to|bring up|pull up|launch|start|let me see|see) ${EARTH}(?: screen| page| view)?`) !== null) return { do: 'open' };
  if (/\b(?:earthquakes?|quakes?)\b/i.test(said) && is('(?:(?:show|find|list|get|see|were there|are there|have there been|any|what|where|did)\\b.*|(?:(?:recent|latest|new|big|biggest|todays?) )*(?:earth)?quakes?\\b.{0,40})') !== null && !/\b(?:why|how do|causes?|explain|what is an?|happen when|prepare|survive)\b/i.test(said)) return { do: 'quakes', span: /week|recent(?!ly)|biggest|days/i.test(said) ? 'week' : 'day' };
  if (is(`(?:(?:show|see|put|pin|open)(?: me)? )?(?:where )?(?:all )?(?:of )?my (?:photos?|pictures?)(?: (?:were|was))? (?:(?:on|onto|in) ${EARTH}|taken on ${EARTH}|by place)`) !== null || is('(?:show me )?where (?:were )?(?:all )?my (?:photos?|pictures?) (?:were |are )?(?:taken|from)') !== null) return { do: 'photos' };
  const home = is("(?:my (?:home ?)?(?:town|city)(?: is|'s)|(?:set|change|make) my (?:home|home ?town|town|city)(?: to| as)?|(?:remember (?:that )?)?i live in) (?:in )?(.+)");
  if (home !== null) return { do: 'home', where: home[1]! };
  const far = is("(?:how far(?: away)?(?: is| are)?(?: it)?|what(?:'s| is) the distance|distance)(?: from| between)? (.+?) (?:from|to|and) (.+?)(?: (?:in (?:km|kilometres|kilometers|miles)|by air|as the crow flies|away))?");
  if (far !== null) return { do: 'far', from: far[1]!, to: far[2]! };
  const sky = is("(?:what(?:'s| is| will)|how(?:'s| is| will)|show(?: me)?|get|check)?(?: the)? ?(?:current |today'?s? )?(?:weather|temperature|forecast)(?: be)?(?: (?:like|today|tomorrow|now))*(?: (?:in|at|for|over|on)) (.+?)(?: (?:today|tomorrow|now|like|this week))?") ?? is("(?:is|will) it (?:be )?(?:raining|rain|snowing|snow|sunny|hot|cold|warm|windy|cloudy|going to rain) (?:in|at|on) (.+?)(?: (?:today|tomorrow|now))?") ?? is("how (?:hot|cold|warm) is it in (.+)");
  if (sky !== null) return { do: 'weather', where: sky[1]! };
  const hour = is("(?:what(?:'s| is)?(?: the)? time(?: is it| now)?|what time is it)(?: now| right now)? (?:in|over in) (.+?)") ?? is('is it (?:day|night|daytime|nighttime|dark|light|morning|evening) (?:in|over in) (.+?)');
  if (hour !== null) return { do: 'time', where: hour[1]! };
  const SEE = '(?:(?:show(?: me)?|open|bring up|pull up|get(?: me)?|give me|go to|switch to|i want|see) )?';
  const street = is(`${SEE}(?:the |a )?street ?view (?:of|in|at|for) (.+)`) ?? is(`${SEE}(.+?) (?:in|on|from|with|as) (?:the )?street ?view`) ?? is('(?:stand|walk around|walk about|walk|put me|let me (?:stand|walk)(?: around)?) (?:on the streets? of|in the streets? of|down|in|on|at|around) (.+)');
  if (street !== null && !/^(?:it|this|that|here|there|the (?:street|road)|me|circles?|line|my .*)$/i.test(street[1]!)) return { do: 'see', as: 'street', where: street[1]! };
  const land = is(`${SEE}(?:the |a )?3d (?:map|view|land|landscape) (?:of|in|at|for) (.+)`) ?? is(`${SEE}(.+?) (?:in|on) (?:the |a )?3d (?:map|view)`) ?? (open ? is(`${SEE}(.+?) in 3d`) : null);
  if (land !== null && !/^(?:it|this|that|here|there|me)$/i.test(land[1]!)) return { do: 'see', as: 'land', where: land[1]! };
  const roads = is(`${SEE}(?:the |a )?(?:street|road) ?map of (.+)`);
  if (roads !== null) return { do: 'go', where: roads[1]!, plainly: true, tell: false, kind: 'streets' };
  const on = is(`(?:show(?: me)?|find|put|see|look up|look at|where is|where's|pin|locate) (.+?) (?:on|in) ${EARTH}`) ?? is(`(?:show(?: me)?|open|bring up|pull up|get)(?: me)? (?:a |the )?(?:street |satellite )?map of (.+)`) ?? is(`(?:fly|travel|zoom|take me|bring me|move ${EARTH}) (?:over |in |on )*(?:to|on|in on|onto|over) (.+?)(?: on ${EARTH})?`);
  if (on !== null && !/^(?:me|it|this|that|them|my .*)$/i.test(on[1]!)) return { do: 'go', where: on[1]!, plainly: true, tell: false };
  const where = is("where(?: in the world)?(?:'s| is| are|s) (.+?)(?: located| situated| exactly)?") ?? is('(?:which|what) (?:country|continent) is (.+?) in');
  if (where !== null) return { do: 'go', where: where[1]!, plainly: false, tell: true };
  if (!open) return null;
  if (is(`${SEE}(?:the )?street ?view(?: here| of (?:it|this|here))?`) !== null || is('(?:go|come|take me|bring me|zoom|drop|put me)(?: all the way| right)? down (?:to|into|on|onto|in) the (?:streets?|roads?|ground)') !== null || is('(?:stand|walk)(?: around)?(?: (?:here|there|in the street|on the (?:street|ground)))?') !== null) return { do: 'see', as: 'street', where: '' };
  if (is(`${SEE}(?:it |this |that |here )?(?:in )?(?:the )?3d(?: view| map| land)?`) !== null || is(`${SEE}(?:the )?(?:hills|mountains|landscape|houses|buildings)(?: in 3d)?`) !== null || is('(?:tilt|lean)(?: it| over| the (?:map|earth|view))*') !== null) return { do: 'see', as: 'land', where: '' };
  if (is(`${SEE}(?:it |this )?(?:straight |right )?from above`) !== null || is('(?:look )?straight down|(?:top|bird\'?s?.?eye)(?:.down)? view|(?:make it )?flat') !== null) return { do: 'see', as: 'above', where: '' };
  if (is(`${SEE}(?:me )?(?:the )?(?:whole )?(?:globe|earth|world|planet)(?: again)?`) !== null || is('(?:zoom|go|pull) (?:all the way |right )?(?:back )?(?:out )?to (?:the )?(?:globe|space)') !== null) return { do: 'see', as: 'globe', where: '' };
  if (is('(?:make it|turn it|set it to|switch to|show(?: me)?(?: it)?(?: (?:in|by|at))?|put on|turn on)? ?(?:the )?(?:day|daytime|day ?light|day time|sun|sunlight|light)') !== null) return { do: 'light', day: true };
  if (is('(?:make it|turn it|set it to|switch to|show(?: me)?(?: it)?(?: (?:in|by|at))?|put on)? ?(?:the )?(?:night|nighttime|night time|dark|real (?:light|time)|as it is(?: now)?)') !== null || is('(?:turn|switch) off (?:the )?(?:day ?light|sun|light)') !== null) return { do: 'light', day: false };
  const way = is('(?:look|face|turn|point)(?: (?:to|towards?|the))* (north|east|south|west)(?: up)?') ?? is('(north)(?: is)? up');
  if (way !== null) return { do: 'turn', to: { north: 0, east: 90, south: 180, west: 270 }[way[1]!.toLowerCase() as 'north'] };
  const side = is('(?:look|turn|face|go)(?: (?:to the|to|a (?:bit|little)))* (left|right|around|round|back)(?: a (?:bit|little))?');
  if (side !== null) return { do: 'turn', to: null, by: { left: -60, right: 60, around: 180, round: 180, back: 180 }[side[1]!.toLowerCase() as 'left'] };
  if (is('zoom (?:right |way |all the way )?(in|out)(?: more| a bit| a little| again)?') !== null) return { do: 'zoom', by: /in/i.test(is('zoom (?:right |way |all the way )?(in|out).*')![1]!) ? (/way/i.test(said) ? 0.1 : 0.4) : /way/i.test(said) ? 12 : 2.5 };
  for (const [form, kind] of [['(?:show(?: me)?|use|switch to|put on|turn on|open|give me)?(?: the)? ?(?:streets?|roads?|street map|road map)(?: view| map)?', 'streets'], ["(?:show(?: me)?|use|switch to|put on|turn on|open|give me)?(?: the)? ?(?:today's satellite|satellite today|satellite (?:picture|image) of today|clouds)(?: view| map| picture| image)?", 'today'], ["(?:show(?: me)?|use|switch to|put on|turn on|open|give me)?(?: the)? ?(?:satellite|ground|land|real)(?: view| map| picture| image)?", 'ground'], ['(?:show(?: me)?|use|switch to|put on|turn on|give me)?(?: the)? ?(?:without clouds|no clouds|blue marble|cloudless)(?: view| map)?', 'marble'], ['(?:show(?: me)?|use|switch to|put on|turn on|give me)?(?: the)? ?(?:city |night )?lights(?: view| map)?', 'night'], ['(?:show(?: me)?|use|switch to|put on|give me)?(?: the)? ?(?:plain|simple|offline)(?: view| map)', 'plain']] as const) if (is(form) !== null) return { do: 'map', kind };
  if (is('(?:spin|rotate|turn)(?: (?:it|the (?:earth|globe)))?(?: round| around)?|start spinning') !== null) return { do: 'spin', on: true };
  if (is("(?:stop|stop spinning|stop (?:it|the (?:earth|globe))|hold still|don't spin)") !== null) return { do: 'spin', on: false };
  if (is('(?:clear|remove|take off|hide)(?: (?:it|everything|the (?:pins?|line|route|earthquakes|photos)|all))?') !== null) return { do: 'clear' };
  const bare = is('(?:go to|show(?: me)?|find|now|and|what about|how about) (.+)');
  return bare === null ? null : { do: 'go', where: bare[1]!, plainly: false, tell: false };
}

const long = (metres: number) => { const km = metres / 1_000; const n = (it: number) => (it >= 100 ? Math.round(it).toLocaleString('en-GB') : it.toFixed(it < 10 ? 1 : 0)); return `${n(km)} km (${n(km * 0.621371)} miles)`; };
const people = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} million` : n >= 1_000 ? `${Math.round(n / 1_000).toLocaleString('en-GB')} thousand` : String(n));
const list = (all: readonly string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
export function timeIn(zone: string | null, when = new Date()): string | null { if (zone === null) return null; try { return new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', hour: '2-digit', minute: '2-digit' }).format(when); } catch { return null; } }
const degrees = (c: number) => `${Math.round(c)} \u00b0C (${Math.round(c * 1.8 + 32)} \u00b0F)`;
export const sayWeather = (name: string, it: Weather): string => `In ${name} it is ${degrees(it.celsius)} and ${it.sky}${Math.abs(it.feels - it.celsius) >= 2 ? `, and feels like ${Math.round(it.feels)}` : ''}. The wind is ${Math.round(it.wind)} km/h and the air is ${Math.round(it.damp)}% damp.${it.days[1] === undefined ? '' : ` Tomorrow: ${Math.round(it.days[1].low)} to ${Math.round(it.days[1].high)} \u00b0C, ${it.days[1].sky}${it.days[1].rain === null ? '' : `, with a ${Math.round(it.days[1].rain)}% chance of rain`}.`}`;

export interface PhotoPin extends LatLong { readonly id: string; readonly name: string }
/** The globe, what is being looked at on it, and everything that can be asked of it. */
export class EarthDesk extends Told {
  atlas: Atlas | null = null;
  trouble: string | null = null;
  view: View = { latitude: 20, longitude: 0, tall: 16_500 };
  /** Where it is on its way to. The picture follows. */
  aim: (View & { readonly turn: number; readonly lean: number; readonly heading: number; /** Down into the street that is nearest. */ readonly stand: boolean }) | null = null;
  /** How far it leans over once it is near: nothing for straight from above, one for a landscape. */
  lean = 1;
  /** Which way is up on the picture, in degrees from north. */
  heading = 0;
  /** Degrees up or down from the street, for one who stands in it. */
  gaze = 0;
  /** Lit as by day, whatever time it is there. */
  daylight = false;
  kind: MapKind;
  spot: Spot | null = null;
  route: { readonly from: Spot; readonly to: Spot; readonly metres: number } | null = null;
  sky: { readonly name: string; readonly it: Weather } | null = null;
  shakes: { readonly span: 'day' | 'week'; readonly all: readonly Quake[]; readonly at: number } | null = null;
  pins: readonly PhotoPin[] | null = null;
  spinning = false;
  /** The next two places that are pressed are to be measured between. */
  measuring = false;
  clouds = true;
  busy: string | null = null;
  #loading: Promise<Atlas> | null = null;
  readonly #ask: Ask | null;
  readonly #bus: EventBus;
  readonly #finder: Finder | null;
  readonly #photos: () => readonly PhotoPin[];
  readonly #load: () => Promise<Atlas>;
  constructor(options: { readonly bus: EventBus; /** Null where nothing outside can be asked. */ readonly ask: Ask | null; readonly photos?: () => readonly PhotoPin[]; readonly load?: () => Promise<Atlas>; /** Whether squares of a map can be fetched. */ readonly maps?: boolean; /** The town they live in, as they said it. */ readonly home?: EarthDesk['home'] }) {
    super();
    this.#bus = options.bus;
    this.#ask = options.ask;
    this.#finder = options.ask === null ? null : new Finder(options.ask);
    this.#photos = options.photos ?? (() => []);
    this.#load = options.load ?? (() => Atlas.load());
    this.kind = options.maps === true ? 'ground' : 'plain';
    this.maps = options.maps === true;
    let said = '';
    this.home = options.home ?? { get: () => said, set: (town) => { said = town; } };
  }
  /** Maps from outside can be shown. Otherwise only the plain one, which is here. */
  readonly maps: boolean;
  readonly home: { readonly get: () => string; readonly set: (town: string) => void };
  /** The weather where they live, or how to tell him where that is. */
  async atHome(): Promise<string> {
    const town = this.home.get();
    if (town === '') return 'Tell me your town once, such as \u201cmy town is Leeds\u201d, and I will have the weather there whenever you ask.';
    try { const spot = await this.place(town, false); if (spot === null) return `I know no town called ${town}. Tell me another near you, such as \u201cmy town is Leeds\u201d.`; if (this.#ask === null) return 'Weather needs the desktop app. This page may not ask anybody outside.'; const it = await weather(this.#ask, spot); this.here = { name: spot.name, it, at: Date.now() }; this.tell(); return sayWeather(spot.name, it); } catch (error) { return error instanceof Error ? error.message : 'The weather could not be had.'; }
  }
  here: { readonly name: string; readonly it: Weather; readonly at: number } | null = null;
  ready(): Promise<Atlas> {
    return (this.#loading ??= this.#load().then((it) => {
      this.atlas = it;
      // Their own side of the world first, by the clock of this computer. Nobody is asked where they are.
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const mine = it.cities.find((one) => one.zone === zone);
      if (mine !== undefined && this.spot === null && this.aim === null) this.view = { latitude: Math.max(-45, Math.min(45, mine.latitude * 0.8)), longitude: mine.longitude, tall: 16_500 };
      this.tell();
      return it;
    }, (error: unknown) => { this.#loading = null; this.trouble = 'The list of places could not be read.'; this.tell(); throw error; }));
  }
  look(to: Partial<View>): void { const v = { ...this.view, ...to }; this.view = { latitude: Math.max(-89.9, Math.min(89.9, v.latitude)), longitude: ((((v.longitude + 180) % 360) + 360) % 360) - 180, tall: Math.max(this.nearest, Math.min(WIDEST, v.tall)) }; }
  /** A map that is only a picture is not looked at with one's nose on it. */
  get nearest(): number { return this.kind === 'ground' && this.lean > 0.3 ? STANDING : CLOSEST; }
  #turn = 0;
  fly(to: LatLong, tall: number, how: { readonly lean?: number; readonly heading?: number; readonly stand?: boolean } = {}): void { this.spinning = false; this.#turn += 1; if (how.lean !== undefined && how.lean > 0.3 && this.lean <= 0.3) this.lean = 0.31; this.gaze = 0; this.aim = { latitude: to.latitude, longitude: to.longitude, tall: Math.max(how.lean === 0 ? CLOSEST : this.nearest, Math.min(WIDEST, tall)), turn: this.#turn, lean: how.lean ?? this.lean, heading: how.heading ?? this.heading, stand: how.stand === true }; this.tell(); }
  /** All of it, the land, or a street: one movement from wherever it is to there. */
  see(as: Way | 'above', at: LatLong = this.view): void {
    if (as === 'above') { this.fly(at, Math.max(CLOSEST, this.view.tall), { lean: 0, heading: 0 }); return; }
    if (as !== 'globe' && this.kind !== 'ground' && this.maps) this.kind = 'ground';
    this.fly(at, as === 'globe' ? AWAY.globe : as === 'land' ? Math.min(AWAY.land, Math.max(1.6, this.view.tall > 40 ? AWAY.land : this.view.tall)) : AWAY.street, { lean: 1, ...(as === 'globe' ? { heading: 0 } : {}), stand: as === 'street' });
  }
  /** Whether one stands in a street. */
  get standing(): boolean { return this.kind === 'ground' && this.lean > 0.3 && inStreet(this.view.tall) > 0.55; }
  arrived(): void { this.aim = null; }
  /** Something that is shown was changed from outside. */
  nudge(): void { this.tell(); }
  measure(from: LatLong, to: LatLong): void { const name = (at: LatLong) => { const near = this.atlas?.nearest(at); return near != null && near.km < 25 ? near.city.name : formatLatLong(at, 1); }; const spot = (at: LatLong): Spot => ({ ...at, name: name(at), what: 'point', wide: 10 }); this.measuring = false; this.spot = null; this.route = { from: spot(from), to: spot(to), metres: distanceMetres(from, to) }; this.tell(); }
  choose(spot: Spot | null, go = true): void { this.spot = spot; this.sky = null; this.route = null; if (spot !== null && go) this.fly(spot, spot.wide * 1.3); this.tell(); }
  /** Whatever is where they pressed: the town, if it is near, and the country. */
  press(at: LatLong): void {
    const { atlas } = this;
    if (atlas === null) return;
    const near = atlas.nearest(at, this.view.tall > 6_000 ? 1_500_000 : this.view.tall > 1_500 ? 200_000 : 0);
    const country = atlas.over(at);
    if (near !== null && near.km < this.view.tall * 0.025) this.choose(atlas.find(`${near.city.name}, ${atlas.country(near.city.country)?.name ?? ''}`) ?? { latitude: near.city.latitude, longitude: near.city.longitude, what: 'city', city: near.city, wide: 30, name: near.city.name, ...(country === null ? {} : { country }) }, false);
    else if (country !== null && this.view.tall > FLAT) this.choose({ latitude: country.at[0], longitude: country.at[1], name: country.name, what: 'country', country, wide: Math.sqrt(Math.max(1, country.area)) * 1.9 }, false);
    else this.choose({ ...at, name: formatLatLong(at, this.view.tall > 50 ? 2 : 4), what: 'point', wide: this.view.tall, ...(country === null ? {} : { country }) }, false);
  }
  clear(): void { this.spot = null; this.route = null; this.sky = null; this.shakes = null; this.pins = null; this.tell(); }
  map(kind: MapKind): void {
    const was = this.kind;
    this.kind = this.maps ? kind : 'plain';
    // A street map is read from above, and the land is looked at from the side.
    const lean = this.kind === 'ground' ? 1 : this.kind === 'streets' || was === 'ground' ? 0 : this.lean;
    this.fly(this.view, this.view.tall > FLAT ? FLAT * 0.7 : Math.max(this.kind === 'ground' ? STANDING : CLOSEST, this.view.tall), { lean, ...(this.kind === 'ground' ? {} : { heading: 0 }) });
  }
  spin(on: boolean): void { this.spinning = on; if (on && this.view.tall < 9_000) this.fly(this.view, 15_000); if (on) this.spinning = true; this.tell(); }
  /** What is known of a place, and nothing that is not. */
  tellOf(spot: Spot): string {
    const { city, country } = spot;
    const now = city === undefined ? null : timeIn(city.zone);
    if (spot.what === 'country' && country !== undefined) return `**${country.name}** is in ${country.region}. ${country.capital === null ? '' : `Its capital is ${country.capital}. `}It covers ${Math.round(country.area).toLocaleString('en-GB')} km\u00b2${country.people === null ? '' : `, and had about ${people(country.people[0])} people in ${country.people[1]}`}. ${country.speaks.length === 0 ? '' : `People speak ${list(country.speaks.slice(0, 4))}${country.speaks.length > 4 ? ' and more' : ''}, and pay in ${list(country.money.slice(0, 2))}.`}`.replace(/\s+/g, ' ').trim();
    if (city !== undefined) return `**${city.name}** is ${city.capital ? 'the capital of' : 'in'} ${city.state !== '' ? `${city.state}, ` : ''}${country === undefined ? city.country : midland(country.name)}${city.people > 0 ? `, with about ${people(city.people)} people` : ''}. It is at ${formatLatLong(city, 2)}.${now === null ? '' : ` It is ${now} there now, and ${{ day: 'light', twilight: 'twilight', night: 'dark' }[light(city, new Date())]}.`}`;
    return `**${spot.name}** is at ${formatLatLong(spot, 3)}${country === undefined ? '' : `, in ${midland(country.name)}`}.`;
  }
  /** By its name here, or asked of OpenStreetMap where it may be a street or a building. */
  async place(words: string, outside: boolean): Promise<Spot | null> {
    const atlas = await this.ready();
    const here = atlas.find(words);
    if (here !== null || !outside || this.#finder === null) return here;
    const [one] = await this.#finder.find(words);
    if (one === undefined) return null;
    const country = atlas.over(one);
    return { ...one, name: one.name.split(', ').slice(0, 3).join(', '), what: 'found', ...(country === null ? {} : { country }) };
  }
  async skyOver(spot: Spot): Promise<Weather> {
    if (this.#ask === null) throw new Error('Weather needs the desktop app. This page may not ask anybody outside.');
    this.busy = 'the weather'; this.tell();
    try { const it = await weather(this.#ask, spot); this.sky = { name: spot.name, it }; return it; } finally { this.busy = null; this.tell(); }
  }
  async shake(span: 'day' | 'week'): Promise<readonly Quake[]> {
    if (this.#ask === null) throw new Error('Earthquakes need the desktop app. This page may not ask anybody outside.');
    this.busy = 'the earthquakes'; this.tell();
    try { const all = await quakes(this.#ask, span); this.shakes = { span, all, at: Date.now() }; if (this.view.tall < 8_000) this.fly(this.view, 15_000); return all; } finally { this.busy = null; this.tell(); }
  }
  showPhotos(): number { this.pins = this.#photos(); if (this.pins.length > 0) { const [one] = this.pins; this.fly(one!, 9_000); } this.tell(); return this.pins.length; }

  matches(text: string): boolean { const it = askedEarth(text, this.showing); if (it === null) return false; return !(it.do === 'go' && !it.plainly) || this.atlas === null || this.atlas.find(it.where) !== null; }
  /** The screen is open, so "zoom in" is about this. */
  showing = false;
  #open(): void { this.#bus.emit('WORKSPACE_REQUESTED', { workspace: 'earth' }); }
  /** Null where it turns out to be for somebody else. */
  async answer(text: string, aloud = false): Promise<string | null> { const it = askedEarth(text, this.showing); if (it === null) return null; const said = await this.does(it); return said === null || !aloud ? said : said.replace(/\*\*/g, '').replace(/km\u00b2/g, 'square kilometres').replace(/km\/h/g, 'kilometres an hour').replace(/\u00b0C/g, 'degrees').replace(/ \(-?\d+ \u00b0F\)/g, '').replace(/ \([\d,.]+ miles\)/g, '').replace(/\bkm\b/g, 'kilometres'); }
  async does(it: EarthAsked): Promise<string | null> {
    try {
      if (it.do === 'open') { this.#open(); void this.ready().catch(() => undefined); return 'Here is the Earth. Drag it round, scroll to come all the way down to a street, or tell me where to go.'; }
      if (it.do === 'zoom') { this.fly(this.view, this.view.tall * it.by); return it.by < 1 ? 'Closer.' : 'Further out.'; }
      if (it.do === 'home') { const spot = await this.place(it.where, false); if (spot === null || spot.what !== 'city') return null; this.home.set(it.where.trim()); return `I have ${spot.name} as your town, for the weather. It is kept on this computer. ${await this.atHome()}`; }
      if (it.do === 'see') {
        const spot = it.where === '' ? null : await this.place(it.where, it.as === 'street');
        if (it.where !== '' && spot === null) return it.as === 'street' ? `I found no place called ${it.where}.` : null;
        if (it.as !== 'globe' && !this.maps) return 'Streets and hills need the desktop app. This page may not ask anybody outside.';
        if (spot !== null) { this.spot = spot; this.sky = null; this.route = null; this.#open(); }
        this.see(it.as, spot ?? this.view);
        const where = spot === null ? '' : ` in ${spot.name}`;
        return { globe: 'All of it again.', land: `The land${where}, with its hills${spot === null || spot.what !== 'country' ? ' and its houses' : ''}. Drag with the right button to turn it.`, street: `Down into the street${where}. The houses are as OpenStreetMap has them, and they are drawn and not photographed. Drag to look round, and press where you want to go.`, above: 'Straight from above.' }[it.as];
      }
      if (it.do === 'light') { this.daylight = it.day; this.tell(); return it.day ? 'It is lit as by day.' : 'It is lit as it is there at this moment.'; }
      if (it.do === 'turn') { const to = ((((it.to ?? this.heading + (it.by ?? 0)) % 360) + 360) % 360); this.fly(this.view, this.view.tall, { heading: to, ...(this.lean <= 0.3 && this.kind === 'ground' ? { lean: 1 } : {}) }); return it.to === null ? 'Turned.' : `Looking ${['north', 'east', 'south', 'west'][it.to / 90]}.`; }
      if (it.do === 'spin') { this.spin(it.on); return it.on ? 'It is turning.' : 'It is still.'; }
      if (it.do === 'clear') { this.clear(); return 'It is clear.'; }
      if (it.do === 'map') { if (!this.maps && it.kind !== 'plain') return 'Maps from outside need the desktop app. The plain one is here.'; this.map(it.kind); return `${MAPS[it.kind].name}. ${MAPS[it.kind].says}`; }
      if (it.do === 'quakes') {
        const all = await this.shake(it.span);
        this.#open();
        if (all.length === 0) return 'No earthquake of any size was felt in that time.';
        const when = (at: number) => { const hours = (Date.now() - at) / 3.6e6; return hours < 1 ? `${Math.max(1, Math.round(hours * 60))} minutes ago` : hours < 36 ? `${Math.round(hours)} hours ago` : `${Math.round(hours / 24)} days ago`; };
        return `There were ${all.length} earthquakes of ${it.span === 'day' ? '2.5 or more in the last day' : '4.5 or more in the last week'}. The largest:\n${all.slice(0, 5).map((one) => `- **${one.size.toFixed(1)}**, ${one.where}, ${when(one.at)}, ${Math.round(one.deep)} km down${one.wave ? '. A tsunami notice was given for it' : ''}`).join('\n')}\n\nThey are on the globe. Measured by the US Geological Survey.`;
      }
      if (it.do === 'photos') { const n = this.showPhotos(); this.#open(); return n === 0 ? 'None of the pictures I know of says where it was taken. Ask me to scan your pictures first.' : `${n === 1 ? 'One of your pictures says' : `${n} of your pictures say`} where ${n === 1 ? 'it was' : 'they were'} taken. They are on the globe. Nothing was sent to anybody.`; }
      if (it.do === 'far') {
        const [from, to] = [await this.place(it.from, false), await this.place(it.to, false)];
        if (from === null || to === null) return null;
        const metres = distanceMetres(from, to);
        this.spot = null; this.sky = null;
        this.route = { from, to, metres };
        const mid = between(from, to, 0.5);
        this.fly(mid, Math.max(30, Math.min(17_000, (metres / 1_000) * 1.5)));
        this.#open();
        return `${from.name} to ${to.name} is **${long(metres)}** in a straight line over the ground. A plane takes about ${hours(metres / 1_000 / 850 + 0.5)}. Roads are always longer.`;
      }
      if (it.do === 'time') { const spot = await this.place(it.where, false); if (spot === null) return null; const zone = spot.city?.zone ?? this.atlas?.cities.find((one) => one.country === spot.country?.id && (one.capital || spot.country.capital === null))?.zone ?? null; const now = timeIn(zone); return now === null ? null : `It is **${now}** in ${spot.name}${spot.what === 'country' ? ', by the clocks of its capital' : ''}, and ${{ day: 'light', twilight: 'twilight', night: 'dark' }[light(spot, new Date())]}.`; }
      if (it.do === 'weather') {
        const spot = await this.place(it.where, false);
        if (spot === null || this.#ask === null) return null;
        // Of a whole country it can only be somewhere in it.
        const where = spot.what === 'country' && spot.country?.capital != null ? this.atlas?.find(`${spot.country.capital}, ${spot.country.name}`) ?? this.atlas?.find(spot.country.capital) ?? spot : spot;
        this.spot = where; this.route = null;
        const found = await this.skyOver(where);
        this.fly(where, Math.max(600, where.wide * 4));
        return `${sayWeather(where.name, found)}\n\n_From Open-Meteo. It is on the Earth screen too._`;
      }
      const spot = await this.place(it.where, it.plainly);
      if (spot === null) return it.plainly ? `I found no place called ${it.where}.` : null;
      if (it.kind !== undefined && this.maps) { this.kind = it.kind; this.lean = it.kind === 'ground' ? 1 : 0; this.heading = 0; }
      this.choose(spot);
      this.#open();
      return this.tellOf(spot);
    } catch (error) { this.busy = null; this.tell(); return error instanceof Error ? error.message : 'That did not work.'; }
  }
}
const midland = (name: string) => (/^(?:united|czech|dr |republic|central|dominican|maldives|bahamas|philippines|netherlands|gambia|comoros)/i.test(name) && !/czechia/i.test(name) ? `the ${name}` : name);
const hours = (h: number) => { const whole = Math.round(h * 2) / 2; return whole < 1 ? 'an hour' : `${whole === Math.floor(whole) ? whole : `${Math.floor(whole)}\u00bd`} hours`; };
const RAD = Math.PI / 180;
/** So far along the shortest way over the ground. */
export function between(a: LatLong, b: LatLong, t: number): LatLong {
  const v = (at: LatLong) => [Math.cos(at.latitude * RAD) * Math.cos(at.longitude * RAD), Math.cos(at.latitude * RAD) * Math.sin(at.longitude * RAD), Math.sin(at.latitude * RAD)] as const;
  const [p, q] = [v(a), v(b)];
  const w = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
  const [s, u] = w < 1e-9 ? [1 - t, t] : [Math.sin((1 - t) * w) / Math.sin(w), Math.sin(t * w) / Math.sin(w)];
  const [x, y, z] = [0, 1, 2].map((i) => p[i as 0] * s + q[i as 0] * u) as [number, number, number];
  return { latitude: Math.atan2(z, Math.hypot(x, y)) / RAD, longitude: Math.atan2(y, x) / RAD };
}
