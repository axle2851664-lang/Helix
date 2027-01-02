import type { Atlas } from '../../earth/Atlas.js';
import { MAPS, type EarthDesk, type View } from '../../earth/EarthDesk.js';
import { clampToMercator, MERCATOR_RADIUS_METRES } from '../../earth/geo.js';
import type { Squares } from '../../earth/Squares.js';

const RAD = Math.PI / 180;
export interface Frame { readonly wide: number; readonly high: number; readonly middle: number; readonly up: number; readonly half: number }
const across = (lon: number) => lon / 360 + 0.5;
const down = (lat: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (clampToMercator(lat) * RAD) / 2)) / (2 * Math.PI);
const back = (y: number) => (2 * Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) - Math.PI / 2) / RAD;
/** How many pixels wide the whole world would be, drawn so. */
export const worldOf = (view: View, frame: Frame): number => (2 * Math.PI * MERCATOR_RADIUS_METRES * Math.cos(clampToMercator(view.latitude) * RAD)) / ((view.tall * 1_000) / (frame.half * 2));
export interface Flat { readonly to: (lat: number, lon: number) => readonly [number, number]; readonly from: (x: number, y: number) => { readonly latitude: number; readonly longitude: number }; readonly world: number }
export function flatOf(view: View, frame: Frame): Flat {
  const world = worldOf(view, frame);
  const [cx, cy] = [across(view.longitude), down(view.latitude)];
  return {
    world,
    // By the shorter way round, or a place just over the date line would be a world away.
    to: (lat, lon) => { let dx = across(lon) - cx; if (dx > 0.5) dx -= 1; else if (dx < -0.5) dx += 1; return [frame.middle + dx * world, frame.up + (down(lat) - cy) * world]; },
    from: (x, y) => ({ longitude: ((((cx + (x - frame.middle) / world) % 1) + 1) % 1 - 0.5) * 360, latitude: back(Math.max(0, Math.min(1, cy + (y - frame.up) / world))) }),
  };
}
export const zoomOf = (world: number, sharp: number, most: number): number => Math.max(0, Math.min(most, Math.round(Math.log2(world / 256 / Math.max(1, sharp)) + 0.15)));

/** The ground from above: pieces of somebody's map, or borders alone where there is none. */
/** `ask` is false while it is flying past, since nobody can look at that, and whoever draws the map should not be asked for it. */
export function drawFlat(on: CanvasRenderingContext2D, desk: EarthDesk, frame: Frame, squares: Squares<ImageBitmap> | null, date: string, atlas: Atlas | null, sharp: number, ask = true): void {
  const { view, kind } = desk;
  const flat = flatOf(view, frame);
  const { world } = flat;
  const [left, top] = [across(view.longitude) * world - frame.middle, down(view.latitude) * world - frame.up];
  on.fillStyle = '#0b0f14';
  on.fillRect(0, 0, frame.wide, frame.high);
  if (kind === 'plain' || squares === null) { if (atlas !== null) land(on, atlas, frame, flat, view); return; }
  const { most } = MAPS[kind];
  const z = zoomOf(world, sharp, most);
  const side = world / 2 ** z;
  const many = 2 ** z;
  const spots: Array<readonly [x: number, y: number, far: number]> = [];
  for (let y = Math.max(0, Math.floor(top / side)); y <= Math.min(many - 1, Math.floor((top + frame.high) / side)); y += 1) for (let x = Math.floor(left / side); x <= Math.floor((left + frame.wide) / side); x += 1) spots.push([x, y, Math.hypot((x + 0.5) * side - left - frame.middle, (y + 0.5) * side - top - frame.up)]);
  spots.sort((a, b) => a[2] - b[2]);
  squares.begin();
  on.imageSmoothingEnabled = true;
  on.imageSmoothingQuality = 'high';
  for (const [x, y] of spots) {
    const wrapped = ((x % many) + many) % many;
    const [px, py, size] = [x * side - left, y * side - top, side + 0.6];
    const had = squares.get(kind, z, wrapped, y, date, ask);
    if (had !== null) { on.drawImage(had, px, py, size, size); continue; }
    // Until it comes, the one that it is a part of, if that is here.
    for (let up = 1; up <= Math.min(5, z); up += 1) {
      const over = squares.get(kind, z - up, wrapped >> up, y >> up, date, false);
      if (over === null) continue;
      const part = over.width / 2 ** up;
      on.drawImage(over, (wrapped % 2 ** up) * part, (y % 2 ** up) * part, part, part, px, py, size, size);
      break;
    }
  }
  squares.end();
}
function land(on: CanvasRenderingContext2D, atlas: Atlas, frame: Frame, flat: Flat, view: View): void {
  const [a, b] = [flat.from(0, 0), flat.from(frame.wide, frame.high)];
  const half = (360 * frame.wide) / flat.world / 2 + 1;
  on.lineJoin = 'round';
  for (const shape of atlas.shapes) {
    const [west, south, east, north] = shape.box;
    if (south > a.latitude || north < b.latitude) continue;
    for (const turn of [-360, 0, 360]) {
    if (west + turn > view.longitude + half || east + turn < view.longitude - half) continue;
    on.beginPath();
    for (const ring of shape.rings) {
      for (let i = 0; i < ring.length; i += 2) { const x = frame.middle + ((ring[i]! + turn - view.longitude) / 360) * flat.world; const [, y] = flat.to(ring[i + 1]!, 0); if (i === 0) on.moveTo(x, y); else on.lineTo(x, y); }
      on.closePath();
    }
    on.fillStyle = '#1d1619'; on.fill('evenodd');
    on.strokeStyle = 'rgba(255, 120, 130, 0.42)'; on.lineWidth = 1; on.stroke();
    }
  }
}
