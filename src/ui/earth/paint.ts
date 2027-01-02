import { LOOKS, type Look, type Stroke } from '../../earth/city.js';
import { latOf, RADIUS, type Square } from '../../earth/camera.js';

/** The ground of a town from above, as it would be by day. What lies where is the map's; what it looks like is from here. */
export interface Painted { readonly colour: ImageBitmap; /** Red for water, green for lamps, and blue for how much of what is under it is hidden. */ readonly what: ImageBitmap }
interface Ink { readonly colour: readonly [number, number, number]; readonly hides: number; readonly lamps?: number; readonly wet?: number; /** Metres of pavement to each side. */ readonly beside?: number; readonly least?: number }
const INKS: Readonly<Record<Look, Ink>> = {
  grass: { colour: [103, 126, 70], hides: 0.5 }, wood: { colour: [58, 82, 46], hides: 0.55 }, park: { colour: [96, 122, 66], hides: 0.5 }, sand: { colour: [214, 198, 156], hides: 0.6 }, rock: { colour: [150, 145, 138], hides: 0.35 }, ice: { colour: [236, 242, 247], hides: 0.7 }, farm: { colour: [140, 138, 86], hides: 0.06 }, wet: { colour: [84, 106, 80], hides: 0.4 },
  yard: { colour: [150, 146, 140], hides: 0.3 }, pitch: { colour: [88, 130, 78], hides: 0.8 }, grave: { colour: [120, 134, 98], hides: 0.5 }, parking: { colour: [118, 118, 120], hides: 0.85 },
  water: { colour: [34, 60, 72], hides: 0.94, wet: 1 }, stream: { colour: [38, 64, 74], hides: 0.9, wet: 1, least: 0.8 }, foot: { colour: [92, 88, 84], hides: 0.96 },
  motorway: { colour: [84, 85, 89], hides: 1, lamps: 0.9, beside: 0.8, least: 1.7 }, major: { colour: [90, 91, 94], hides: 1, lamps: 1, beside: 2.6, least: 1.4 }, street: { colour: [98, 98, 101], hides: 1, lamps: 0.75, beside: 1.9, least: 0.9 }, service: { colour: [120, 118, 114], hides: 0.94, lamps: 0.25, least: 0.5 }, track: { colour: [150, 132, 104], hides: 0.75, least: 0.5 }, path: { colour: [182, 172, 154], hides: 0.85, lamps: 0.12 },
  plaza: { colour: [180, 172, 160], hides: 0.9, lamps: 0.5 }, rail: { colour: [112, 103, 94], hides: 0.92, least: 0.7 }, runway: { colour: [112, 113, 116], hides: 1, lamps: 0.3, least: 1.4 }, pier: { colour: [154, 140, 118], hides: 1, lamps: 0.2 }, paved: { colour: [156, 151, 143], hides: 0.82 },
};
const css = ([r, g, b]: readonly [number, number, number], a = 1) => `rgba(${r}, ${g}, ${b}, ${a})`;
/** One square of it, as fine as is asked for: out of the larger one that the town came in. */
export function paintGround(strokes: readonly Stroke[], square: Square, size = 512): Painted {
  const by = 2 ** (square.z - 14);
  const [left, top] = [square.x - Math.floor(square.x / by) * by, square.y - Math.floor(square.y / by) * by];
  const scale = (by / 4_096) * size;
  const metre = size / ((2 * Math.PI * RADIUS * 1_000 * Math.cos((latOf(square.y + 0.5, square.z) * Math.PI) / 180)) / 2 ** square.z);
  const [one, two] = [new OffscreenCanvas(size, size), new OffscreenCanvas(size, size)];
  const [on, what] = [one.getContext('2d', { alpha: false })!, two.getContext('2d', { alpha: false })!];
  on.fillStyle = 'rgb(126, 122, 112)'; on.fillRect(0, 0, size, size);
  what.fillStyle = '#000'; what.fillRect(0, 0, size, size);
  const both = [on, what] as const;
  for (const it of both) { it.lineJoin = 'round'; it.lineCap = 'round'; }
  /** In the town's own units: what of it can be seen here, and a little round it. */
  const room = (wide: number) => { const more = 40 + (wide * metre) / scale; return [(left / by) * 4_096 - more, (top / by) * 4_096 - more, ((left + 1) / by) * 4_096 + more, ((top + 1) / by) * 4_096 + more] as const; };
  const here = strokes.filter(({ box, wide }) => { const r = room(wide + 8); return box[2] >= r[0] && box[0] <= r[2] && box[3] >= r[1] && box[1] <= r[3]; });
  const trace = (stroke: Stroke): Path2D => {
    const path = new Path2D();
    const r = room(stroke.wide + 8);
    for (const part of stroke.parts) {
      // A town's houses are all one stroke, and most of them are not in this square.
      if (stroke.parts.length > 8) { let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]; for (let i = 0; i < part.length; i += 2) { x0 = Math.min(x0, part[i]!); x1 = Math.max(x1, part[i]!); y0 = Math.min(y0, part[i + 1]!); y1 = Math.max(y1, part[i + 1]!); } if (x1 < r[0] || x0 > r[2] || y1 < r[1] || y0 > r[3]) continue; }
      for (let i = 0; i < part.length; i += 2) { const [x, y] = [part[i]! * scale - left * size, part[i + 1]! * scale - top * size]; if (i === 0) path.moveTo(x, y); else path.lineTo(x, y); }
      if (stroke.wide === 0) path.closePath();
    }
    return path;
  };
  /** Round each of them, and so wide that what is between two of them is covered. */
  const closed = (stroke: Stroke): Path2D => { const path = new Path2D(); const r = room(stroke.wide + 8); for (const part of stroke.parts) { let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]; for (let i = 0; i < part.length; i += 2) { x0 = Math.min(x0, part[i]!); x1 = Math.max(x1, part[i]!); y0 = Math.min(y0, part[i + 1]!); y1 = Math.max(y1, part[i + 1]!); } if (x1 < r[0] || x0 > r[2] || y1 < r[1] || y0 > r[3]) continue; for (let i = 0; i < part.length; i += 2) { const [x, y] = [part[i]! * scale - left * size, part[i + 1]! * scale - top * size]; if (i === 0) path.moveTo(x, y); else path.lineTo(x, y); } path.closePath(); } return path; };
  const kept = new Map<Stroke, Path2D>();
  const pathOf = (stroke: Stroke) => { let it = kept.get(stroke); if (it === undefined) { it = trace(stroke); kept.set(stroke, it); } return it; };
  const line = (path: Path2D, wide: number, colour: string, hides: string) => { for (const it of both) { it.lineWidth = wide; it.strokeStyle = it === on ? colour : hides; it.stroke(path); } };
  for (let i = 0; i < here.length;) {
    // All that lies at one height together: first what is beside the streets, so that one does not run over the next.
    const level = Math.floor(here[i]!.over / 20);
    let j = i;
    while (j < here.length && Math.floor(here[j]!.over / 20) === level) j += 1;
    const group = here.slice(i, j).filter((stroke) => { if (LOOKS[stroke.look] !== 'paved') return true; const path = closed(stroke); line(path, stroke.wide * metre, css(INKS.paved.colour), `rgb(0, 0, ${Math.round(INKS.paved.hides * 255)})`); for (const it of both) { it.fillStyle = it === on ? css(INKS.paved.colour) : `rgb(0, 0, ${Math.round(INKS.paved.hides * 255)})`; it.fill(path); } return false; });
    i = j;
    for (const stroke of group) {
      if (stroke.wide !== 0) continue;
      const name = LOOKS[stroke.look]!;
      const ink = INKS[name];
      const path = pathOf(stroke);
      if (name === 'foot') {
        // It is darker close to a wall, where less of the sky is seen.
        on.filter = `blur(${Math.max(1, metre * 1.6).toFixed(1)}px)`;
        what.filter = on.filter;
        on.fillStyle = 'rgba(40, 38, 40, 0.55)'; what.fillStyle = 'rgba(0, 0, 150, 0.5)';
        for (const it of both) { it.fill(path, 'nonzero'); it.filter = 'none'; }
      }
      on.fillStyle = css(ink.colour, name === 'water' || name === 'foot' ? 1 : 0.92);
      what.fillStyle = `rgba(${Math.round((ink.wet ?? 0) * 255)}, ${Math.round((ink.lamps ?? 0) * 90)}, ${Math.round(ink.hides * 255)}, 1)`;
      for (const it of both) it.fill(path, 'nonzero');
      if (name === 'pitch' && metre > 1.2) { on.strokeStyle = 'rgba(240, 244, 236, 0.5)'; on.lineWidth = Math.max(0.8, metre * 0.14); on.stroke(path); }
    }
    const lines = group.filter((stroke) => stroke.wide !== 0 && !(metre < 0.55 && (LOOKS[stroke.look] === 'path' || LOOKS[stroke.look] === 'service')));
    for (const stroke of lines) { const ink = INKS[LOOKS[stroke.look]!]; if (ink.beside === undefined || metre < 0.6) continue; line(pathOf(stroke), (stroke.wide + ink.beside * 2) * metre, 'rgb(164, 158, 148)', 'rgb(0, 40, 225)'); line(pathOf(stroke), (stroke.wide + 0.36) * metre, 'rgb(188, 184, 176)', 'rgb(0, 60, 240)'); }
    for (const stroke of lines) {
      const ink = INKS[LOOKS[stroke.look]!];
      line(pathOf(stroke), Math.max(ink.least ?? 0.7, stroke.wide * metre), css(ink.colour), `rgb(${Math.round((ink.wet ?? 0) * 255)}, ${Math.round((ink.lamps ?? 0) * 150)}, ${Math.round(ink.hides * 255)})`);
    }
    for (const stroke of lines) {
      const name = LOOKS[stroke.look]!;
      const path = pathOf(stroke);
      if (name === 'rail' && metre > 1.6) { on.setLineDash([metre * 0.26, metre * 0.36]); on.lineCap = 'butt'; on.lineWidth = metre * 2.5; on.strokeStyle = 'rgba(84, 74, 66, 0.9)'; on.stroke(path); on.setLineDash([]); on.lineCap = 'round'; on.lineWidth = metre * 1.56; on.strokeStyle = 'rgb(176, 176, 178)'; on.stroke(path); on.lineWidth = metre * 1.42; on.strokeStyle = 'rgba(104, 95, 86, 1)'; on.stroke(path); }
      if (metre > 1.6 && (name === 'major' || name === 'motorway' || (name === 'street' && stroke.wide > 5))) {
        on.lineCap = 'butt';
        if (name === 'motorway') { on.lineWidth = (stroke.wide - 1) * metre; on.strokeStyle = 'rgba(226, 226, 222, 0.75)'; on.stroke(path); on.lineWidth = (stroke.wide - 1.36) * metre; on.strokeStyle = css(INKS.motorway.colour); on.stroke(path); }
        on.setLineDash(name === 'motorway' ? [metre * 4, metre * 8] : name === 'major' ? [metre * 3, metre * 3] : [metre * 1.5, metre * 4]);
        on.lineWidth = metre * (name === 'street' ? 0.1 : 0.15);
        on.strokeStyle = `rgba(232, 230, 222, ${name === 'street' ? 0.42 : 0.72})`;
        on.stroke(path);
        on.setLineDash([]); on.lineCap = 'round';
      }
    }
  }
  // Lamps light more than the street they stand in. From far off it is one line of light, and close to there is a pool under each.
  what.globalCompositeOperation = 'lighter';
  what.filter = `blur(${Math.max(1.2, metre * 5).toFixed(1)}px)`;
  const pools = metre > 0.45;
  for (const stroke of here) { const ink = INKS[LOOKS[stroke.look]!]; if (stroke.wide === 0 || (ink.lamps ?? 0) < 0.3) continue; what.lineWidth = Math.max(1.5, (stroke.wide + 7) * metre); what.strokeStyle = `rgba(0, ${Math.round(ink.lamps! * (pools ? 26 : 120))}, 0, 1)`; what.stroke(pathOf(stroke)); }
  what.filter = 'none';
  if (pools) {
    const r = 14 * metre;
    const pool = new OffscreenCanvas(Math.ceil(r * 2), Math.ceil(r * 2));
    const it = pool.getContext('2d')!;
    const light = it.createRadialGradient(r, r, 0, r, r, r);
    for (const [at, much] of [[0, 0.62], [0.25, 0.44], [0.55, 0.17], [1, 0]] as const) light.addColorStop(at, `rgba(0, 255, 0, ${much})`);
    it.fillStyle = light; it.fillRect(0, 0, r * 2, r * 2);
    for (const stroke of here) {
      const ink = INKS[LOOKS[stroke.look]!];
      if (stroke.wide === 0 || (ink.lamps ?? 0) < 0.5) continue;
      for (const part of stroke.parts) {
        let [left_, side] = [11, 1];
        for (let i = 2; i < part.length; i += 2) {
          const [ax, ay, bx, by_] = [part[i - 2]! * scale - left * size, part[i - 1]! * scale - top * size, part[i]! * scale - left * size, part[i + 1]! * scale - top * size];
          const long = Math.hypot(bx - ax, by_ - ay) / metre;
          while (left_ < long) { const t = left_ / long; const [nx, ny] = [-(by_ - ay) / (long * metre), (bx - ax) / (long * metre)]; const off = (stroke.wide / 2 + 0.8) * metre * side; what.drawImage(pool, ax + (bx - ax) * t + nx * off - r, ay + (by_ - ay) * t + ny * off - r); side = -side; left_ += 24; }
          left_ -= long;
        }
      }
    }
  }
  return { colour: one.transferToImageBitmap(), what: two.transferToImageBitmap() };
}
