import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { between, FLAT, MAPS, sayWeather, timeIn, type MapKind } from '../../earth/EarthDesk.js';
import type { Spot } from '../../earth/Atlas.js';
import { formatLatLong, type LatLong } from '../../earth/geo.js';
import { lastDay, Squares } from '../../earth/Squares.js';
import { light } from '../../earth/sun.js';
import { useVictor } from '../VictorProvider.js';
import { keepDrawing } from '../graphics/keepDrawing.js';
import { drawFlat, flatOf } from './flatMap.js';
import { camOf, Globe, pairs, placeAt, seenAt } from './Globe.js';
import { drawOver, type Where } from './overlay.js';

const SIDE = 372;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
/** Made darker as it comes, so that a white map is not a lamp in a dark room. */
async function dimmed(blob: Blob, kind: string, dark: boolean): Promise<ImageBitmap> {
  const plain = await createImageBitmap(blob);
  if (kind !== 'streets' || !dark) return plain;
  const on = new OffscreenCanvas(plain.width, plain.height);
  const it = on.getContext('2d')!;
  it.filter = 'invert(1) hue-rotate(180deg) brightness(0.92) contrast(0.88) saturate(0.75)';
  it.drawImage(plain, 0, 0);
  plain.close();
  return on.transferToImageBitmap();
}
/** The globe, and the ground once it is near enough, in the same place and under the same marks. */
function World({ dark, names, still, onSaid, onView }: { dark: boolean; names: boolean; still: boolean; onSaid: (why: string | null) => void; /** Told where it is, a few times a second while it moves. */ onView: (at: { near: boolean; text: string }) => void }) {
  const { earthDesk: desk, mapSquares } = useVictor();
  const holder = useRef<HTMLDivElement>(null);
  const latest = useRef({ dark, names, still, onSaid, onView });
  latest.current = { dark, names, still, onSaid, onView };
  const told = useRef({ at: 0, text: '' });
  const [measuring] = useState(() => ({ at: null as LatLong | null }));
  const [flatOnly, setFlatOnly] = useState(false);
  useEffect(() => {
    const at = holder.current!;
    const ground = at.querySelector<HTMLCanvasElement>('canvas[data-ground]')!;
    const over = at.querySelector<HTMLCanvasElement>('canvas[data-over]')!;
    const [low, high] = [ground.getContext('2d', { alpha: false })!, over.getContext('2d')!];
    let globe: Globe | null = null;
    let [request, dirty, before, size, chosen, bordered, shown] = [0, true, performance.now(), '', '', false, -1];
    let squares: Squares<ImageBitmap> | null = null;
    let drawnDark = latest.current.dark;
    let arrivedAt = 0;
    const wake = () => { dirty = true; };
    const fresh = () => { drawnDark = latest.current.dark; squares = mapSquares === null ? null : new Squares<ImageBitmap>(mapSquares, (blob, kind) => dimmed(blob, kind, latest.current.dark), () => { wake(); latest.current.onSaid(squares?.why ?? null); }); };
    fresh();
    let flight: { from: { latitude: number; longitude: number; tall: number }; turn: number; start: number; long: number } | null = null;
    const glide = { lon: 0, lat: 0 };
    const held = { on: false, x: 0, y: 0, moved: 0, at: 0 };
    const frameOf = () => { const [w, h] = [at.clientWidth, at.clientHeight]; const left = w > 900 ? SIDE : 0; return { wide: w, high: h, middle: left + (w - left) / 2, up: h / 2 + 20, half: h / 2 }; };
    const stop = keepDrawing<Globe>({
      canvas: () => { const it = document.createElement('canvas'); it.className = 'hx-galaxy__canvas'; it.setAttribute('aria-hidden', 'true'); at.prepend(it); return it; },
      make: (canvas) => new Globe(canvas, wake),
      gone: () => { globe = null; },
      // The ground needs no graphics card, so there is still a map of the whole world.
      failed: () => setFlatOnly(true),
      ready: (made, canvas) => { globe = made; bordered = false; chosen = ''; shown = -1; size = ''; canvas.dataset['globe'] = 'yes'; wake(); },
    });
    const paint = (now: number) => {
      request = requestAnimationFrame(paint);
      const passed = Math.min(0.06, (now - before) / 1_000);
      before = now;
      if (document.hidden || at.clientWidth === 0) return;
      const { aim } = desk;
      if (aim !== null) {
        if (flight === null || flight.turn !== aim.turn) { const d = Math.hypot(aim.latitude - desk.view.latitude, ((((aim.longitude - desk.view.longitude) % 360) + 540) % 360) - 180); flight = { from: { ...desk.view }, turn: aim.turn, start: now, long: latest.current.still ? 1 : 900 + Math.min(1_500, d * 16) + Math.abs(Math.log(aim.tall / desk.view.tall)) * 180 }; }
        const t = Math.min(1, (now - flight.start) / flight.long);
        const e = ease(t);
        const p = between(flight.from, aim, e);
        const gap = Math.hypot(aim.latitude - flight.from.latitude, ((((aim.longitude - flight.from.longitude) % 360) + 540) % 360) - 180);
        // Up, over and down again, when it is far.
        const lift = Math.sin(Math.PI * t) * Math.max(0, Math.log((gap * 150) / Math.max(flight.from.tall, aim.tall)));
        desk.look({ ...p, tall: Math.min(19_000, Math.exp(Math.log(flight.from.tall) * (1 - e) + Math.log(aim.tall) * e + lift)) });
        if (t >= 1) { desk.look(aim); flight = null; desk.arrived(); }
        dirty = true;
        arrivedAt = now;
      } else if (!held.on && (Math.abs(glide.lon) > 0.002 || Math.abs(glide.lat) > 0.002)) { const keep = Math.exp(-passed * 3.4); desk.look({ longitude: desk.view.longitude + glide.lon * passed, latitude: desk.view.latitude + glide.lat * passed }); glide.lon *= keep; glide.lat *= keep; if (Math.hypot(glide.lon, glide.lat) < (desk.view.tall / 16_000) * 0.4) { glide.lon = 0; glide.lat = 0; } dirty = true; }
      if (desk.spinning && !latest.current.still && !held.on && desk.aim === null) { desk.look({ longitude: desk.view.longitude + passed * 6 }); dirty = true; }
      const beats = desk.spot !== null || (desk.shakes !== null && desk.shakes.all.some((one) => one.size >= 5));
      if (!dirty && !(beats && !latest.current.still && now - shown > 40)) return;
      if (drawnDark !== latest.current.dark) fresh();
      const all = dirty || now - arrivedAt < 120;
      dirty = false;
      shown = now;
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      const frame = frameOf();
      const key = `${frame.wide}x${frame.high}@${sharp}`;
      const canvas = at.querySelector<HTMLCanvasElement>('canvas[data-globe]');
      if (size !== key) { size = key; for (const one of [ground, over, ...(canvas === null ? [] : [canvas])]) { one.width = Math.round(frame.wide * sharp); one.height = Math.round(frame.high * sharp); } }
      const { view, atlas } = desk;
      const flat = globe === null || view.tall <= FLAT;
      if (globe !== null && atlas !== null && !bordered) { bordered = true; globe.lines(0, pairs(atlas.lines)); }
      const pick = desk.spot?.country?.id ?? '';
      if (globe !== null && atlas !== null && pick !== chosen) { chosen = pick; const shape = desk.spot?.country === undefined ? null : atlas.shapeOf(desk.spot.country); globe.lines(1, pairs(shape?.rings ?? [])); }
      ground.style.visibility = flat ? 'visible' : 'hidden';
      let where: Where;
      if (flat) {
        const map = flatOf(view, frame);
        if (all) { low.setTransform(sharp, 0, 0, sharp, 0, 0); drawFlat(low, desk, frame, squares, lastDay(), atlas, sharp, desk.aim === null); }
        where = (lat, lon) => map.to(lat, lon);
      } else {
        const cam = camOf(view);
        if (all) globe!.paint(view, { wide: canvas!.width, high: canvas!.height, middle: frame.middle * sharp, up: frame.up * sharp, half: frame.half * sharp }, new Date(), { clouds: desk.clouds, borders: latest.current.names });
        where = (lat, lon, up) => { const p = seenAt(cam, lat, lon, up); return p === null ? null : [frame.middle + p[0] * frame.half, frame.up - p[1] * frame.half]; };
      }
      high.setTransform(sharp, 0, 0, sharp, 0, 0);
      high.clearRect(0, 0, frame.wide, frame.high);
      // A street map has its own names on it.
      drawOver(high, desk, atlas, where, [0, 60, frame.wide, frame.high - 60], { names: latest.current.names && !(flat && desk.kind === 'streets' && squares !== null), flat, time: now / 1_000 });
      const near = view.tall <= FLAT;
      const text = formatLatLong(view, near ? 3 : 1);
      if (text !== told.current.text) { if (now - told.current.at > 160 || (desk.aim === null && !held.on)) { told.current = { at: now, text }; latest.current.onView({ near, text }); } else dirty = true; }
      over.dataset['view'] = `${view.latitude.toFixed(3)} ${view.longitude.toFixed(3)} ${view.tall.toFixed(1)} ${flat ? 'flat' : 'globe'}`;
    };
    request = requestAnimationFrame(paint);
    const off = desk.subscribe(wake);
    const resized = new ResizeObserver(wake);
    resized.observe(at);
    const clock = setInterval(wake, 30_000);
    const placeOf = (x: number, y: number): LatLong | null => { const frame = frameOf(); if (globe === null || desk.view.tall <= FLAT) return flatOf(desk.view, frame).from(x, y); return placeAt(camOf(desk.view), (x - frame.middle) / frame.half, (frame.up - y) / frame.half); };
    const local = (event: MouseEvent) => { const box = over.getBoundingClientRect(); return [event.clientX - box.left, event.clientY - box.top] as const; };
    const down = (event: PointerEvent) => { held.on = true; held.moved = 0; held.x = event.clientX; held.y = event.clientY; held.at = performance.now(); glide.lon = 0; glide.lat = 0; desk.arrived(); flight = null; over.setPointerCapture(event.pointerId); };
    const move = (event: PointerEvent) => {
      if (!held.on) return;
      const [dx, dy] = [event.clientX - held.x, event.clientY - held.y];
      held.moved += Math.hypot(dx, dy);
      if (held.moved < 4) return;
      const now = performance.now();
      // As much ground goes by as is under the hand, so what was taken hold of stays under it.
      const each = desk.view.tall / 111.2 / at.clientHeight;
      const turned = { lon: (-dx * each) / Math.max(0.25, Math.cos((desk.view.latitude * Math.PI) / 180)), lat: dy * each };
      desk.spinning = false;
      desk.look({ longitude: desk.view.longitude + turned.lon, latitude: desk.view.latitude + turned.lat });
      const since = Math.max(0.008, (now - held.at) / 1_000);
      glide.lon = glide.lon * 0.5 + (turned.lon / since) * 0.5; glide.lat = glide.lat * 0.5 + (turned.lat / since) * 0.5;
      held.x = event.clientX; held.y = event.clientY; held.at = now;
      wake();
    };
    const up = (event: PointerEvent) => {
      if (!held.on) return;
      held.on = false;
      if (performance.now() - held.at > 90) { glide.lon = 0; glide.lat = 0; }
      if (held.moved >= 4 || event.type !== 'pointerup') return;
      const place = placeOf(...local(event));
      if (place === null) return;
      if (desk.measuring) { if (measuring.at === null) { measuring.at = place; desk.choose({ ...place, name: 'From here', what: 'point', wide: desk.view.tall }, false); } else { desk.measure(measuring.at, place); measuring.at = null; } } else desk.press(place);
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      desk.arrived(); flight = null;
      const [x, y] = local(event);
      const was = placeOf(x, y);
      desk.look({ tall: desk.view.tall * Math.exp(Math.max(-120, Math.min(120, event.deltaY)) * 0.0022) });
      // What is under the pointer stays there.
      const now = placeOf(x, y);
      if (was !== null && now !== null && desk.view.tall < 9_000) desk.look({ latitude: desk.view.latitude + (was.latitude - now.latitude), longitude: desk.view.longitude + ((((was.longitude - now.longitude) % 360) + 540) % 360) - 180 });
      wake();
    };
    const twice = (event: MouseEvent) => { const place = placeOf(...local(event)); if (place !== null) desk.fly(place, desk.view.tall * 0.35); };
    const keys = (event: KeyboardEvent) => { const step = desk.view.tall / 900; const by: Readonly<Record<string, () => void>> = { ArrowLeft: () => desk.look({ longitude: desk.view.longitude - step }), ArrowRight: () => desk.look({ longitude: desk.view.longitude + step }), ArrowUp: () => desk.look({ latitude: desk.view.latitude + step }), ArrowDown: () => desk.look({ latitude: desk.view.latitude - step }), '+': () => desk.fly(desk.view, desk.view.tall * 0.55), '=': () => desk.fly(desk.view, desk.view.tall * 0.55), '-': () => desk.fly(desk.view, desk.view.tall * 1.8) }; const it = by[event.key]; if (it !== undefined) { event.preventDefault(); it(); wake(); } };
    over.addEventListener('pointerdown', down); over.addEventListener('pointermove', move); over.addEventListener('pointerup', up); over.addEventListener('pointercancel', up); over.addEventListener('wheel', wheel, { passive: false }); over.addEventListener('dblclick', twice); over.addEventListener('keydown', keys);
    return () => { cancelAnimationFrame(request); clearInterval(clock); off(); resized.disconnect(); stop(); over.removeEventListener('pointerdown', down); over.removeEventListener('pointermove', move); over.removeEventListener('pointerup', up); over.removeEventListener('pointercancel', up); over.removeEventListener('wheel', wheel); over.removeEventListener('dblclick', twice); over.removeEventListener('keydown', keys); };
  }, [desk, mapSquares, measuring]);
  useEffect(() => { desk.look({}); desk.nudge(); }, [dark, names, desk]);
  return (
    <div ref={holder} className="hx-earth__world" data-flat={flatOnly || undefined}>
      <canvas data-ground className="hx-galaxy__canvas" aria-hidden="true" />
      <canvas data-over className="hx-galaxy__canvas" tabIndex={0} role="img" aria-label="The Earth. Drag to turn it, scroll to come closer, press a place to see what it is. The arrow keys, plus and minus do the same." />
    </div>
  );
}

const AGO = (at: number) => { const h = (Date.now() - at) / 3.6e6; return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`; };
function Card({ spot, onSaid }: { spot: Spot; onSaid: (text: string | null) => void }) {
  const { earthDesk: desk } = useVictor();
  const { city, country } = spot;
  const now = city === undefined ? null : timeIn(city.zone);
  const sky = desk.sky?.name === spot.name ? desk.sky.it : null;
  return (
    <section className="hx-mol__panel" aria-label={`About ${spot.name}`}>
      <h2>{spot.name}</h2>
      <p className="hx-mol__text">{desk.tellOf(spot).replace(/\*\*/g, '')}</p>
      {now === null ? null : <p className="hx-earth__clock"><strong>{now}</strong><span>{{ day: 'It is light there', twilight: 'It is getting dark or light there', night: 'It is dark there' }[light(spot, new Date())]}</span></p>}
      {sky === null ? null : <div className="hx-earth__sky"><strong>{Math.round(sky.celsius)}{'\u00b0'}</strong><p>{sayWeather(spot.name, sky).replace(/^In .+? it is [^ ]+ \u00b0C \([^)]*\) and /, '').replace(/^./, (one) => one.toUpperCase())}</p></div>}
      <div className="hx-mol__groups">
        <button type="button" className="hx-btn hx-btn--quiet" onClick={() => desk.fly(spot, Math.min(desk.view.tall * 0.4, spot.wide * 1.3))}>Go closer</button>
        <button type="button" className="hx-btn hx-btn--quiet" disabled={desk.busy !== null} onClick={() => void desk.skyOver(spot).catch((error: unknown) => onSaid(error instanceof Error ? error.message : 'That did not work.'))}>{desk.busy === 'the weather' ? 'Asking\u2026' : 'Weather there'}</button>
        {city === undefined || country === undefined ? null : <button type="button" className="hx-btn hx-btn--quiet" onClick={() => { const it = desk.atlas?.find(country.name) ?? null; if (it !== null) desk.choose(it); }}>{country.name}</button>}
      </div>
    </section>
  );
}

export function EarthWorkspace() {
  const { earthDesk: desk, settings } = useVictor();
  useSyncExternalStore(desk.subscribe, () => desk.version);
  const [words, setWords] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [dark, setDark] = useState(true);
  const [names, setNames] = useState(true);
  const still = settings.get('reduceMotion') === true;
  useEffect(() => { desk.showing = true; void desk.ready().catch(() => undefined); return () => { desk.showing = false; }; }, [desk]);
  const like = useMemo(() => (words.trim().length < 2 ? [] : desk.atlas?.like(words) ?? []), [words, desk, desk.atlas]);
  const go = (spot: Spot) => { setWords(''); setSaid(null); desk.choose(spot); };
  const search = () => {
    const asked = words.trim();
    if (asked === '') return;
    setSaid('Looking\u2026');
    void desk.place(asked, true).then((it) => { if (it === null) setSaid(`I found no place called ${asked}.${desk.maps ? '' : ' Streets and buildings need the desktop app.'}`); else go(it); }, (error: unknown) => setSaid(error instanceof Error ? error.message : 'That did not work.'));
  };
  const quake = (span: 'day' | 'week') => { setSaid(null); if (desk.shakes?.span === span) { desk.shakes = null; desk.nudge(); return; } void desk.shake(span).catch((error: unknown) => setSaid(error instanceof Error ? error.message : 'That did not work.')); };
  const [at, setAt] = useState({ near: desk.view.tall <= FLAT, text: '' });
  const { near } = at;
  return (
    <div className="hx-mol hx-earth">
      <World dark={dark} names={names} still={still} onSaid={setTrouble} onView={setAt} />
      <div className="hx-mol__side">
        <form className="hx-galaxy__find" onSubmit={(event) => { event.preventDefault(); search(); }}>
          <input className="hx-input" value={words} maxLength={120} placeholder="A town, a country, a street" aria-label="Find a place" autoComplete="off" onChange={(event) => setWords(event.target.value)} />
          <button type="submit" className="hx-btn">Find</button>
        </form>
        {like.length === 0 ? null : <ul className="hx-mol__panel hx-earth__like" aria-label="Places">{like.map((one) => <li key={`${one.name} ${one.latitude}`}><button type="button" className="hx-btn hx-btn--quiet" onClick={() => go(one)}>{one.name}<small>{one.what === 'country' ? 'Country' : [one.city?.state, one.country?.name].filter((it) => it).join(', ')}</small></button></li>)}</ul>}
        {said === null ? null : <p className="hx-mol__status" role="status">{said}</p>}
        {desk.trouble === null ? null : <p className="hx-mol__status hx-mol__status--bad" role="alert">{desk.trouble}</p>}
        <section className="hx-mol__panel hx-earth__tools" aria-label="What is shown">
          <div className="hx-mol__groups" role="group" aria-label="Which map">{(Object.keys(MAPS) as MapKind[]).map((id) => <button key={id} type="button" className="hx-btn hx-btn--quiet" title={MAPS[id].says} aria-pressed={near && desk.kind === id} disabled={!desk.maps && id !== 'plain'} onClick={() => desk.map(id)}>{MAPS[id].name}</button>)}</div>
          {desk.maps ? null : <p className="hx-mol__note">The other maps need the desktop app. This page may not ask anybody outside.</p>}
          <div className="hx-mol__groups" role="group" aria-label="On it">
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={!near} onClick={() => desk.fly(desk.view, 16_500)}>Globe</button>
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.spinning} onClick={() => desk.spin(!desk.spinning)}>Spin</button>
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={names} onClick={() => setNames(!names)}>Names</button>
            <button type="button" className="hx-btn hx-btn--quiet" title="A picture of clouds, and not today's. Satellite today has those." aria-pressed={desk.clouds} onClick={() => { desk.clouds = !desk.clouds; desk.nudge(); }}>Clouds</button>
            {near && desk.kind === 'streets' ? <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={dark} onClick={() => setDark(!dark)}>Dark map</button> : null}
          </div>
          <div className="hx-mol__groups" role="group" aria-label="Show on it">
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.shakes?.span === 'day'} disabled={desk.busy !== null} onClick={() => quake('day')}>{desk.busy === 'the earthquakes' ? 'Asking\u2026' : 'Earthquakes today'}</button>
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.shakes?.span === 'week'} disabled={desk.busy !== null} onClick={() => quake('week')}>This week</button>
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.pins !== null} onClick={() => { if (desk.pins !== null) { desk.pins = null; desk.nudge(); return; } const n = desk.showPhotos(); setSaid(n === 0 ? 'None of your pictures says where it was taken yet. Open Photos and press Scan my pictures.' : `${n} of your pictures ${n === 1 ? 'is' : 'are'} on it.`); }}>My photos</button>
            <button type="button" className="hx-btn hx-btn--quiet" aria-pressed={desk.measuring} onClick={() => { desk.measuring = !desk.measuring; setSaid(desk.measuring ? 'Press one place, and then another.' : null); desk.nudge(); }}>Measure</button>
            <button type="button" className="hx-btn hx-btn--quiet" onClick={() => { setSaid(null); desk.measuring = false; desk.clear(); }}>Clear</button>
          </div>
        </section>
        {desk.route === null ? null : <section className="hx-mol__panel" aria-label="How far"><h2>{Math.round(desk.route.metres / 1_000).toLocaleString('en-GB')} km</h2><p className="hx-mol__text">{desk.route.from.name} to {desk.route.to.name}, straight over the ground. {Math.round(desk.route.metres / 1_609.344).toLocaleString('en-GB')} miles.</p></section>}
        {desk.shakes === null ? null : <section className="hx-mol__panel" aria-label="Earthquakes"><h2>{desk.shakes.all.length} earthquakes</h2><p className="hx-mol__note">{desk.shakes.span === 'day' ? '2.5 or more, in the last day' : '4.5 or more, in the last week'}. US Geological Survey.</p><ul className="hx-earth__quakes">{desk.shakes.all.slice(0, 30).map((one) => <li key={`${one.at} ${one.where}`}><button type="button" className="hx-btn hx-btn--quiet" onClick={() => desk.fly(one, 2_900)}><b>{one.size.toFixed(1)}</b><span>{one.where}<small>{AGO(one.at)}, {Math.round(one.deep)} km down{one.wave ? ', tsunami notice' : ''}</small></span></button></li>)}</ul></section>}
        {desk.spot === null ? null : <Card spot={desk.spot} onSaid={setSaid} />}
      </div>
      <p className="hx-earth__from">{trouble !== null && near ? <span role="status">{trouble} </span> : null}{near ? MAPS[desk.kind].from : 'Pictures: NASA Blue Marble and Black Marble. Borders: Natural Earth'}{near && desk.kind === 'today' ? `, ${lastDay()}` : ''} {'\u00b7'} {at.text}</p>
    </div>
  );
}
