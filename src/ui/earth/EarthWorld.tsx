import { useEffect, useRef, useState } from 'react';
import { camOf, flightOf, placeAt, pitchOf, RADIUS, seenAt, type Cam, type Flight, type Pose } from '../../earth/camera.js';
import { between, FLAT, STANDING } from '../../earth/EarthDesk.js';
import { formatLatLong, type LatLong } from '../../earth/geo.js';
import { lastDay, Squares } from '../../earth/Squares.js';
import { useVictor } from '../VictorProvider.js';
import { keepDrawing } from '../graphics/keepDrawing.js';
import { drawFlat, flatOf } from './flatMap.js';
import { pairs } from './gl.js';
import { drawNames, drawOver, type Where } from './overlay.js';
import { plainSquare } from './plain.js';
import { World, type Frame } from './World.js';

const SIDE = 372;
const ease = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
/** Where to look at, for one who is to stand there: a few steps ahead, along the street. */
const ahead = <T extends LatLong>(at: T, heading: number, km = STANDING * 1.366): { readonly latitude: number; readonly longitude: number; readonly heading: number } => { const h = (heading * Math.PI) / 180; return { latitude: at.latitude + (Math.cos(h) * km) / 111.2, longitude: at.longitude + (Math.sin(h) * km) / 111.2 / Math.max(0.05, Math.cos((at.latitude * Math.PI) / 180)), heading: ((heading % 360) + 360) % 360 }; };
/** The shorter way from one direction to another. */
const turned = (from: number, to: number): number => ((((to - from) % 360) + 540) % 360) - 180;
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
interface Going { readonly turn: number; readonly from: { readonly latitude: number; readonly longitude: number; readonly tall: number; readonly lean: number; readonly heading: number }; readonly way: Flight; t: number; /** It waits over the roofs until the street is there to come down in. */ speed: number; waited: number; street: { readonly latitude: number; readonly longitude: number; readonly heading: number } | null; since: number }

/** The Earth, from all of it down to a street, in one picture that never changes over to another. */
export function EarthWorld({ dark, names, still, onSaid, onView }: { dark: boolean; names: boolean; still: boolean; onSaid: (why: string | null) => void; /** Told where it is, a few times a second while it moves. */ onView: (at: { near: boolean; text: string; guessed: number; /** Only from above, since the graphics cannot do more. */ flat: boolean }) => void }) {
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
    let world: World | null = null;
    let squares: Squares<ImageBitmap> | null = null;
    let [request, dirty, before, size, chosen, bordered, shown] = [0, true, performance.now(), '', '', false, -1];
    let drawnDark = latest.current.dark;
    /** How fine it is drawn while it moves. A computer that cannot keep up draws fewer points, and all of them once it stands still. */
    let [fine, slow, quick, movedAt] = [1, 0, 0, 0];
    const wake = () => { dirty = true; };
    const report = () => { latest.current.onSaid(world?.why ?? squares?.why ?? null); };
    const arrived = () => { wake(); report(); };
    let going: Going | null = null;
    const glide = { lon: 0, lat: 0 };
    const held = { on: false, button: 0, x: 0, y: 0, moved: 0, at: 0, place: null as LatLong | null };
    /** Where the wheel has asked it to be, and what stays under the pointer on the way there. */
    const pulled = { tall: 0, x: 0, y: 0, place: null as LatLong | null, on: false, last: 0 };
    const keys_ = new Set<string>();
    const frameOf = () => { const [w, h] = [at.clientWidth, at.clientHeight]; const left = w > 900 ? SIDE : 0; return { wide: w, high: h, middle: left + (w - left) / 2, up: h / 2 + 20, half: h / 2 }; };
    const poseOf = (): Pose => ({ ...desk.view, lean: desk.lean, heading: desk.heading, gaze: desk.gaze });
    const stop = keepDrawing<World>({
      canvas: () => { const it = document.createElement('canvas'); it.className = 'hx-galaxy__canvas'; it.setAttribute('aria-hidden', 'true'); at.prepend(it); return it; },
      make: (canvas, light) => new World(canvas, { fetch: mapSquares, told: arrived, light, dimmed: (blob, kind) => dimmed(blob, kind, latest.current.dark), plain: (square) => plainSquare(desk.atlas, square) }),
      gone: () => { world = null; },
      // A map from above needs no graphics card, so there is still one of the whole world.
      failed: () => { setFlatOnly(true); squares = mapSquares === null ? null : new Squares<ImageBitmap>(mapSquares, (blob, kind) => dimmed(blob, kind, latest.current.dark), arrived); wake(); },
      ready: (made, canvas) => { world = made; bordered = false; chosen = ''; shown = -1; size = ''; canvas.dataset['globe'] = 'yes'; wake(); },
    });
    /** The place on the ground that is under a point of the picture, hills and all. */
    const placeOf = (x: number, y: number, cam?: Cam): LatLong | null => {
      const frame = frameOf();
      if (world === null) return flatOf(desk.view, frame).from(x, y);
      const eye = cam ?? world.cam;
      const [px, py] = [(x - frame.middle) / frame.half, (frame.up - y) / frame.half];
      let place = placeAt(eye, px, py, 1 + (desk.view.tall < 900 ? world.heightAt(desk.view.latitude, desk.view.longitude) * world.rise : 0) / RADIUS);
      if (desk.view.tall < 900) for (let i = 0; i < 4 && place !== null; i += 1) place = placeAt(eye, px, py, 1 + (world.heightAt(place.latitude, place.longitude) * world.rise) / RADIUS) ?? place;
      return place;
    };
    const camNow = (): Cam => camOf({ ...poseOf(), ground: world === null ? 0 : world.heightAt(desk.view.latitude, desk.view.longitude) * world.rise });
    /** Moved so that a place is under a point again. Never further than what is on the picture. */
    const keepUnder = (place: LatLong, x: number, y: number): void => {
      for (let i = 0; i < 3; i += 1) {
        const now = placeOf(x, y, world === null ? undefined : camNow());
        if (now === null) return;
        const most = Math.max(0.00002, desk.view.tall / 70);
        const [dLat, dLon] = [place.latitude - now.latitude, turned(now.longitude, place.longitude)];
        const far = Math.hypot(dLat, dLon * Math.cos((place.latitude * Math.PI) / 180));
        const by = far > most ? most / far : 1;
        desk.look({ latitude: desk.view.latitude + dLat * by, longitude: desk.view.longitude + dLon * by });
        if (far < desk.view.tall * 1e-6) return;
      }
    };
    const stand = () => { if (desk.kind !== 'ground' || world === null || desk.view.tall > 0.05 || desk.lean < 0.4) return; const street = world.street(desk.view.latitude, desk.view.longitude, desk.heading); if (street === null) return; const to = ahead(street, street.heading); desk.fly(to, STANDING, { heading: to.heading }); };
    const step = (passed: number, took: number): boolean => {
      const { aim } = desk;
      if (aim !== null) {
        pulled.on = false;
        if (going === null || going.turn !== aim.turn) {
          const gap = Math.hypot(aim.latitude - desk.view.latitude, turned(desk.view.longitude, aim.longitude) * Math.cos((((aim.latitude + desk.view.latitude) / 2) * Math.PI) / 180)) * 111.2;
          going = { turn: aim.turn, from: { ...desk.view, lean: desk.lean, heading: desk.heading }, way: flightOf(desk.view.tall, aim.tall, gap), t: 0, speed: 1, waited: 0, street: null, since: 0 };
        }
        const it = going;
        if (aim.stand && it.street === null && it.waited < 9) { const street = world?.street(aim.latitude, aim.longitude) ?? null; if (street !== null) { it.street = ahead(street, street.heading); it.since = it.t; } }
        const waits = aim.stand && it.street === null && it.waited < 9 && desk.view.tall < 0.3 && world?.knows(aim.latitude, aim.longitude) === false;
        if (waits) it.waited += Math.min(0.5, took);
        it.speed += ((waits ? 0 : 1) - it.speed) * Math.min(1, took * 6);
        // On a computer that draws slowly it takes as long as on any other, in fewer pictures.
        it.t = Math.min(1, it.t + (latest.current.still ? 1 : (Math.min(0.25, took) / it.way.seconds) * it.speed));
        const { part, tall } = it.way.at(it.t);
        const e = ease(it.t);
        const snap = it.street === null ? 0 : ease(Math.min(1, (it.t - it.since) / Math.max(0.05, 0.94 - it.since)));
        const to = it.street === null ? aim : { latitude: aim.latitude + (it.street.latitude - aim.latitude) * snap, longitude: aim.longitude + turned(aim.longitude, it.street.longitude) * snap };
        const heading = it.street === null ? aim.heading : aim.heading + turned(aim.heading, it.street.heading) * snap;
        desk.lean = it.from.lean + (aim.lean - it.from.lean) * e;
        desk.heading = it.from.heading + turned(it.from.heading, heading) * e;
        desk.look({ ...between(it.from, to, part), tall });
        if (it.t >= 1) { desk.lean = aim.lean; desk.heading = (((it.street?.heading ?? aim.heading) % 360) + 360) % 360; desk.look({ latitude: to.latitude, longitude: to.longitude, tall: aim.tall }); going = null; desk.arrived(); desk.nudge(); }
        return true;
      }
      going = null;
      let moved = false;
      if (pulled.on) {
        const [a, b] = [Math.log(desk.view.tall), Math.log(pulled.tall)];
        const next = Math.abs(b - a) < 0.004 ? b : a + (b - a) * (latest.current.still ? 1 : 1 - Math.exp(-passed * 9));
        desk.look({ tall: Math.exp(next) });
        if (pulled.place !== null && desk.view.tall < 12_000) keepUnder(pulled.place, pulled.x, pulled.y);
        if (next === b) { pulled.on = false; if (performance.now() - pulled.last > 120) stand(); else setTimeout(() => { if (!pulled.on && desk.aim === null) stand(); }, 260); }
        moved = true;
      }
      if (!held.on && (Math.abs(glide.lon) > desk.view.tall * 2e-6 || Math.abs(glide.lat) > desk.view.tall * 2e-6)) { const keep = Math.exp(-passed * 3.8); desk.look({ longitude: desk.view.longitude + glide.lon * passed, latitude: desk.view.latitude + glide.lat * passed }); glide.lon *= keep; glide.lat *= keep; moved = true; }
      if (desk.spinning && !latest.current.still && !held.on) { desk.look({ longitude: desk.view.longitude + passed * 6 }); moved = true; }
      if (keys_.size > 0) {
        // In a street one walks, and over it one is carried along.
        const pace = desk.standing ? 0.011 : desk.view.tall * 0.75;
        const [ahead, aside] = [Number(keys_.has('ArrowUp')) - Number(keys_.has('ArrowDown')), desk.standing ? 0 : Number(keys_.has('ArrowRight')) - Number(keys_.has('ArrowLeft'))];
        if (desk.standing) desk.heading = (desk.heading + (Number(keys_.has('ArrowRight')) - Number(keys_.has('ArrowLeft'))) * passed * 80 + 360) % 360;
        desk.heading = (desk.heading + (Number(keys_.has('e')) - Number(keys_.has('q'))) * passed * 70 + 360) % 360;
        const h = (desk.heading * Math.PI) / 180;
        const [north, east] = [ahead * Math.cos(h) - aside * Math.sin(h), ahead * Math.sin(h) + aside * Math.cos(h)];
        desk.look({ latitude: desk.view.latitude + (north * pace * passed) / 111.2, longitude: desk.view.longitude + (east * pace * passed) / 111.2 / Math.max(0.1, Math.cos((desk.view.latitude * Math.PI) / 180)) });
        moved = true;
      }
      return moved;
    };
    const paint = (now: number) => {
      request = requestAnimationFrame(paint);
      const took = now - before;
      const passed = Math.min(0.06, took / 1_000);
      before = now;
      if (document.hidden || at.clientWidth === 0) return;
      const moving = step(passed, took / 1_000) || held.on;
      if (moving) { dirty = true; movedAt = now; }
      const beats = desk.spot !== null || (desk.shakes !== null && desk.shakes.all.some((one) => one.size >= 5));
      const rested = now - movedAt > 220;
      if (!dirty && !(world?.more === true) && !(rested && fine < 1 && size.endsWith('m')) && !(beats && !latest.current.still && now - shown > 40)) return;
      if (drawnDark !== latest.current.dark) { drawnDark = latest.current.dark; world?.dim(); squares?.dispose(); squares = squares === null || mapSquares === null ? null : new Squares<ImageBitmap>(mapSquares, (blob, kind) => dimmed(blob, kind, latest.current.dark), arrived); }
      const all = dirty || world?.more === true || (rested && fine < 1 && size.endsWith('m'));
      dirty = false;
      if (moving && took < 400) { if (took > 42) { slow += 1; quick = 0; } else if (took < 22) { quick += 1; slow = 0; } if (slow > 7 && fine > 0.42) { fine *= 0.78; slow = 0; } if (quick > 260 && fine < 1) { fine = Math.min(1, fine / 0.78); quick = 0; } }
      shown = now;
      const most = Math.min(2, window.devicePixelRatio || 1);
      const sharp = most * (rested ? 1 : fine);
      const frame = frameOf();
      const key = `${frame.wide}x${frame.high}@${sharp.toFixed(2)}${rested ? 's' : 'm'}`;
      const canvas = at.querySelector<HTMLCanvasElement>('canvas[data-globe]');
      if (size !== key) {
        size = key;
        for (const one of [ground, over]) { const [w, h] = [Math.round(frame.wide * most), Math.round(frame.high * most)]; if (one.width !== w || one.height !== h) { one.width = w; one.height = h; } }
        if (canvas !== null) { const [w, h] = [Math.round(frame.wide * sharp), Math.round(frame.high * sharp)]; if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } }
      }
      const { view, atlas } = desk;
      if (world !== null && atlas !== null && !bordered) { bordered = true; world.lines(0, pairs(atlas.lines)); }
      const pick = desk.spot?.country?.id ?? '';
      if (world !== null && atlas !== null && pick !== chosen) { chosen = pick; const shape = desk.spot?.country === undefined ? null : atlas.shapeOf(desk.spot.country); world.lines(1, pairs(shape?.rings ?? [])); }
      ground.style.visibility = world === null ? 'visible' : 'hidden';
      let where: Where;
      const near = view.tall <= FLAT;
      if (world === null) {
        const map = flatOf(view, frame);
        if (all) { low.setTransform(most, 0, 0, most, 0, 0); drawFlat(low, desk, frame, squares, lastDay(), atlas, most, desk.aim === null); }
        where = (lat, lon) => map.to(lat, lon);
      } else {
        const it = world;
        const points: Frame = { wide: canvas!.width, high: canvas!.height, middle: frame.middle * sharp, up: frame.up * sharp, half: frame.half * sharp };
        if (all) {
          // On the way to somewhere nothing is asked for but what will be seen from where it comes down, and a little of the way there.
          const flight = going;
          const { aim } = desk;
          const coming = aim === null || flight === null ? null : flight.t > 0.93 ? null : [0.5, 0.64, 0.76, 0.87, 1].filter((t) => t > flight.t).map((t): Pose => { const { part, tall } = flight.way.at(t); return { ...between(flight.from, aim, part), tall: Math.max(tall, aim.tall), lean: aim.lean, heading: aim.heading }; });
          it.paint({ pose: poseOf(), kind: desk.kind, frame: points, when: new Date(), daylight: desk.daylight, clouds: desk.clouds, borders: latest.current.names, coming, passed: Math.min(0.06, Math.max(0.001, passed)) });
        }
        const { cam } = it;
        where = (lat, lon, up = 1) => { const p = seenAt(cam, lat, lon, up + (view.tall < 900 ? (it.heightAt(lat, lon) * it.rise) / RADIUS : 0)); return p === null ? null : [frame.middle + p[0] * frame.half, frame.up - p[1] * frame.half]; };
      }
      high.setTransform(most, 0, 0, most, 0, 0);
      high.clearRect(0, 0, frame.wide, frame.high);
      const room = [0, 60, frame.wide, frame.high - 60] as const;
      // A street map has its own names on it.
      const written = latest.current.names && !(near && desk.kind === 'streets' && mapSquares !== null);
      const taken = world !== null && latest.current.names && desk.kind === 'ground' && view.tall < 5.5 ? drawNames(high, world.names(), (one) => { const p = seenAt(world!.cam, one.latitude, one.longitude, 1 + (one.high * world!.rise + 0.004) / RADIUS); return p === null ? null : [frame.middle + p[0] * frame.half, frame.up - p[1] * frame.half]; }, room, { tall: view.tall, latitude: view.latitude, longitude: view.longitude, standing: desk.standing, behind: (one) => world!.behind(one, view.latitude, view.longitude) }) : 0;
      drawOver(high, desk, atlas, where, room, { names: written && taken < 6 && (view.tall > 2.5 || world === null), flat: near, time: now / 1_000 });
      const text = formatLatLong(view, view.tall < 2 ? 5 : near ? 3 : 1);
      if (text !== told.current.text) { if (now - told.current.at > 160 || (desk.aim === null && !held.on)) { told.current = { at: now, text }; latest.current.onView({ near, text, guessed: world === null || view.tall > 4 ? 0 : world.houses.guessed, flat: world === null && shown > 0 && at.dataset['flat'] !== undefined }); } else dirty = true; }
      over.dataset['view'] = `${view.latitude.toFixed(5)} ${view.longitude.toFixed(5)} ${view.tall.toFixed(view.tall < 10 ? 3 : 1)} ${near ? 'ground' : 'globe'} ${pitchOf(view.tall, desk.lean).toFixed(0)} ${desk.heading.toFixed(0)} ${world?.coming ?? squares?.coming ?? 0} ${world?.houses.all ?? 0}`;
    };
    request = requestAnimationFrame(paint);
    const off = desk.subscribe(wake);
    const resized = new ResizeObserver(wake);
    resized.observe(at);
    const clock = setInterval(wake, 30_000);
    const local = (event: MouseEvent) => { const box = over.getBoundingClientRect(); return [event.clientX - box.left, event.clientY - box.top] as const; };
    const halt = () => { desk.arrived(); going = null; glide.lon = 0; glide.lat = 0; pulled.on = false; };
    const down = (event: PointerEvent) => { halt(); held.on = true; held.button = event.button !== 0 || event.ctrlKey || event.shiftKey ? 2 : 0; held.moved = 0; held.x = event.clientX; held.y = event.clientY; held.at = performance.now(); held.place = placeOf(...local(event)); over.setPointerCapture(event.pointerId); };
    const move = (event: PointerEvent) => {
      if (!held.on) return;
      const [dx, dy] = [event.clientX - held.x, event.clientY - held.y];
      held.moved += Math.hypot(dx, dy);
      if (held.moved < 4) return;
      const now = performance.now();
      desk.spinning = false;
      held.x = event.clientX; held.y = event.clientY;
      if (held.button === 2 || desk.standing) {
        // Turned and tilted, or, for one who stands there, looked round.
        const by = desk.standing ? -0.13 : 0.28;
        desk.heading = (((desk.heading + dx * by) % 360) + 360) % 360;
        if (desk.standing) desk.gaze = Math.max(-30, Math.min(62, desk.gaze + dy * 0.1)); else if (desk.view.tall < FLAT) desk.lean = Math.max(0, Math.min(1.34, desk.lean - dy * 0.005));
        wake();
        return;
      }
      const was = { ...desk.view };
      if (held.place !== null && desk.view.tall < 9_000) keepUnder(held.place, ...local(event));
      else {
        // As much ground goes by as is under the hand.
        const each = desk.view.tall / 111.2 / at.clientHeight;
        desk.look({ longitude: desk.view.longitude - (dx * each) / Math.max(0.25, Math.cos((desk.view.latitude * Math.PI) / 180)), latitude: desk.view.latitude + dy * each });
      }
      const since = Math.max(0.008, (now - held.at) / 1_000);
      glide.lon = glide.lon * 0.5 + (turned(was.longitude, desk.view.longitude) / since) * 0.5; glide.lat = glide.lat * 0.5 + ((desk.view.latitude - was.latitude) / since) * 0.5;
      held.at = now;
      wake();
    };
    const up = (event: PointerEvent) => {
      if (!held.on) return;
      held.on = false;
      if (performance.now() - held.at > 90 || held.button === 2 || desk.standing) { glide.lon = 0; glide.lat = 0; }
      if (held.moved >= 4 || event.type !== 'pointerup' || held.button === 2) { desk.nudge(); return; }
      const place = placeOf(...local(event));
      if (place === null) return;
      if (desk.measuring) { if (measuring.at === null) { measuring.at = place; desk.choose({ ...place, name: 'From here', what: 'point', wide: desk.view.tall }, false); } else { desk.measure(measuring.at, place); measuring.at = null; } return; }
      // In a street, where one presses is where one goes.
      if (desk.standing) { const gap = Math.hypot(place.latitude - desk.view.latitude, turned(desk.view.longitude, place.longitude) * Math.cos((place.latitude * Math.PI) / 180)) * 111.2; if (gap < 0.6) { const street = world?.street(place.latitude, place.longitude); const to = street != null && street.off < 14 ? street : place; desk.fly(ahead(to, desk.heading), STANDING); } return; }
      desk.press(place);
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      desk.arrived(); going = null; glide.lon = 0; glide.lat = 0;
      const [x, y] = local(event);
      const now = performance.now();
      const by = Math.max(-160, Math.min(160, event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY)) * 0.0026;
      if (!pulled.on || Math.hypot(x - pulled.x, y - pulled.y) > 3) { pulled.place = placeOf(x, y); pulled.x = x; pulled.y = y; if (!pulled.on) pulled.tall = desk.view.tall; }
      // As near as can be, and nearer is asked for: then it is along the street.
      if (by < 0 && desk.standing && desk.view.tall <= STANDING * 1.02) { const h = (desk.heading * Math.PI) / 180; desk.look({ latitude: desk.view.latitude + (Math.cos(h) * -by * 0.02) / 111.2, longitude: desk.view.longitude + (Math.sin(h) * -by * 0.02) / 111.2 / Math.cos((desk.view.latitude * Math.PI) / 180) }); wake(); return; }
      // Out of the street again, and up from where one stands.
      if (by > 0 && desk.view.tall < 0.4) { pulled.place = null; desk.gaze *= 0.6; }
      pulled.tall = Math.max(desk.nearest, Math.min(21_000, pulled.tall * Math.exp(by)));
      pulled.on = true; pulled.last = now;
      wake();
    };
    const twice = (event: MouseEvent) => { if (desk.standing) return; const place = placeOf(...local(event)); if (place !== null) desk.fly(place, desk.view.tall * 0.35); };
    const press = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const held_ = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'q', 'e'];
      if (held_.includes(event.key)) { event.preventDefault(); desk.arrived(); going = null; desk.spinning = false; keys_.add(event.key); wake(); return; }
      const by: Readonly<Record<string, () => void>> = { '+': () => desk.fly(desk.view, desk.view.tall * 0.5), '=': () => desk.fly(desk.view, desk.view.tall * 0.5), '-': () => desk.fly(desk.view, desk.view.tall * 2), PageUp: () => { desk.lean = Math.min(1.34, desk.lean + 0.12); }, PageDown: () => { desk.lean = Math.max(0, desk.lean - 0.12); }, n: () => desk.fly(desk.view, desk.view.tall, { heading: 0 }), Home: () => desk.see('globe') };
      const what = by[event.key];
      if (what === undefined) return;
      event.preventDefault();
      what();
      desk.nudge();
    };
    const release = (event: KeyboardEvent) => { keys_.delete(event.key); if (keys_.size === 0) desk.nudge(); };
    const blur = () => { keys_.clear(); };
    const menu = (event: Event) => event.preventDefault();
    const all = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['dblclick', twice], ['keydown', press], ['keyup', release], ['blur', blur], ['contextmenu', menu]] as unknown as ReadonlyArray<readonly [string, EventListener]>;
    for (const [name, what] of all) over.addEventListener(name, what);
    over.addEventListener('wheel', wheel, { passive: false });
    return () => { cancelAnimationFrame(request); clearInterval(clock); off(); resized.disconnect(); stop(); squares?.dispose(); for (const [name, what] of all) over.removeEventListener(name, what); over.removeEventListener('wheel', wheel); };
  }, [desk, mapSquares, measuring]);
  useEffect(() => { desk.look({}); desk.nudge(); }, [dark, names, desk]);
  return (
    <div ref={holder} className="hx-earth__world" data-flat={flatOnly || undefined}>
      <canvas data-ground className="hx-galaxy__canvas" aria-hidden="true" />
      <canvas data-over className="hx-galaxy__canvas" tabIndex={0} role="img" aria-label="The Earth. Drag to move it, drag with the right button to turn and tilt it, and scroll to come closer, all the way down to the street. Press a place to see what it is. The arrow keys, plus and minus do the same." />
    </div>
  );
}
