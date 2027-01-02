import type { Atlas, City } from '../../earth/Atlas.js';
import type { Name } from '../../earth/city.js';
import { between, type EarthDesk } from '../../earth/EarthDesk.js';

export type Where = (lat: number, lon: number, high?: number) => readonly [number, number] | null;
const FONT = 'Inter, system-ui, sans-serif';
/** So many of the largest as there is room for, and none over another. */
export function labels(atlas: Atlas, where: Where, room: readonly [left: number, top: number, wide: number, high: number], most: number, least: number, wide: (text: string) => number): ReadonlyArray<{ readonly city: City; readonly x: number; readonly y: number }> {
  const out: Array<{ city: City; x: number; y: number }> = [];
  const taken: Array<readonly [number, number, number, number]> = [];
  for (const city of atlas.cities) {
    if (out.length >= most) break;
    if (city.people < least) break;
    const at = where(city.latitude, city.longitude);
    if (at === null || at[0] < room[0] || at[1] < room[1] + 8 || at[0] > room[0] + room[2] - 30 || at[1] > room[1] + room[3] - 8) continue;
    const box = [at[0] - 6, at[1] - 9, at[0] + 10 + wide(city.name), at[1] + 9] as const;
    if (taken.some((one) => box[0] < one[2] && box[2] > one[0] && box[1] < one[3] && box[3] > one[1])) continue;
    taken.push(box);
    out.push({ city, x: at[0], y: at[1] });
  }
  return out;
}
const SIZES: ReadonlyArray<readonly [number, string]> = [[7, '#ff2f45'], [6, '#ff5a3c'], [5, '#ff9a3c'], [0, '#ffd166']];
/** What is written and marked on top of the ground. */
export function drawOver(on: CanvasRenderingContext2D, desk: EarthDesk, atlas: Atlas | null, where: Where, room: readonly [number, number, number, number], { names, flat, time }: { readonly names: boolean; readonly flat: boolean; readonly time: number }): void {
  const write = (text: string, x: number, y: number, colour = '#f4eef0', size = 12, weight = 500) => { on.font = `${weight} ${size}px ${FONT}`; on.lineWidth = 3.2; on.strokeStyle = 'rgba(4, 3, 5, 0.85)'; on.lineJoin = 'round'; on.strokeText(text, x, y); on.fillStyle = colour; on.fillText(text, x, y); };
  on.textAlign = 'left';
  on.textBaseline = 'middle';
  if (names && atlas !== null) {
    on.font = `500 12px ${FONT}`;
    const tall = desk.view.tall;
    const named = new Set([desk.spot, desk.route?.from, desk.route?.to].map((one) => one?.name));
    for (const { city, x, y } of labels(atlas, where, room, flat ? 60 : 34, tall > 9_000 ? 3e6 : tall > 4_000 ? 1e6 : tall > 1_200 ? 2e5 : tall > 300 ? 4e4 : 0, (text) => on.measureText(text).width)) {
      on.beginPath(); on.arc(x, y, city.capital ? 3 : 2.1, 0, 7); on.fillStyle = city.capital ? '#ff5468' : '#ffffff'; on.fill();
      if (!named.has(city.name)) write(city.name, x + 7, y, '#f4eef0', city.people > 5e6 ? 13 : 12);
    }
  }
  if (desk.shakes !== null) for (const one of [...desk.shakes.all].reverse()) {
    const at = where(one.latitude, one.longitude);
    if (at === null) continue;
    const r = 2.5 + Math.max(0, one.size - 2) ** 1.55 * 1.6;
    const colour = SIZES.find(([least]) => one.size >= least)![1];
    on.globalAlpha = 0.3; on.beginPath(); on.arc(at[0], at[1], r, 0, 7); on.fillStyle = colour; on.fill();
    on.globalAlpha = 1; on.beginPath(); on.arc(at[0], at[1], Math.max(1.8, r * 0.28), 0, 7); on.fill();
    if (one.size >= 5 && Date.now() - one.at < 2 * 8.64e7) { const go = (time * 0.6 + one.at / 977) % 1; on.globalAlpha = (1 - go) * 0.7; on.strokeStyle = colour; on.lineWidth = 1.5; on.beginPath(); on.arc(at[0], at[1], r * (0.5 + go * 1.4), 0, 7); on.stroke(); on.globalAlpha = 1; }
    if (one.size >= 6) write(one.size.toFixed(1), at[0] + r + 4, at[1], colour, 12, 700);
  }
  if (desk.route !== null) {
    const { from, to } = desk.route;
    let last: readonly [number, number] | null = null;
    on.strokeStyle = '#ff3b50'; on.lineWidth = 2.4; on.lineCap = 'round';
    on.beginPath();
    for (let i = 0; i <= 96; i += 1) { const p = between(from, to, i / 96); const at = where(p.latitude, p.longitude, flat ? 1 : 1 + 0.03 * Math.sin((Math.PI * i) / 96) * Math.min(1, desk.route.metres / 5e6)); if (at !== null && (last === null || Math.abs(at[0] - last[0]) > room[2])) on.moveTo(...at); else if (at !== null) on.lineTo(...at); last = at; }
    on.stroke();
    for (const one of [from, to]) { const at = where(one.latitude, one.longitude); if (at !== null) { on.beginPath(); on.arc(at[0], at[1], 4.5, 0, 7); on.fillStyle = '#ff3b50'; on.fill(); on.strokeStyle = '#fff'; on.lineWidth = 1.5; on.stroke(); write(one.name, at[0] + 10, at[1], '#fff', 13, 700); } }
  }
  if (desk.pins !== null) for (const one of desk.pins) { const at = where(one.latitude, one.longitude); if (at === null) continue; on.beginPath(); on.arc(at[0], at[1], 4, 0, 7); on.fillStyle = '#4fc3ff'; on.fill(); on.strokeStyle = '#03121b'; on.lineWidth = 1.3; on.stroke(); }
  if (desk.spot !== null) {
    const at = where(desk.spot.latitude, desk.spot.longitude);
    if (at !== null) {
      const beat = 9 + 3 * Math.sin(time * 3.2);
      on.beginPath(); on.arc(at[0], at[1], beat, 0, 7); on.strokeStyle = 'rgba(255, 70, 90, 0.8)'; on.lineWidth = 1.8; on.stroke();
      on.beginPath(); on.arc(at[0], at[1], 4, 0, 7); on.fillStyle = '#ff3b50'; on.fill(); on.strokeStyle = '#fff'; on.lineWidth = 1.4; on.stroke();
      if (desk.spot.what !== 'country' || !names) write(desk.spot.name.split(', ')[0]!, at[0] + 15, at[1], '#fff', 14, 700);
    }
  }
}
/** The names of a town's streets and of what stands in it: the ones that matter most, none over another, and fewer the further off. */
export function drawNames(on: CanvasRenderingContext2D, all: Iterable<Name>, where: (one: Name) => readonly [number, number] | null, room: readonly [number, number, number, number], { tall, latitude, longitude, standing, behind }: { readonly tall: number; readonly latitude: number; readonly longitude: number; readonly standing: boolean; /** Whether something is in the way of it. */ readonly behind?: (one: Name) => boolean }): number {
  const reach = standing ? 0.32 : Math.max(0.5, Math.min(4.5, tall * 1.5));
  const cos = Math.cos((latitude * Math.PI) / 180);
  const found: Array<{ readonly one: Name; readonly far: number }> = [];
  for (const one of all) {
    if (one.what === 'street' ? tall > 1.5 : one.what === 'sight' ? tall > 2.6 || (tall > 1.1 && one.rank > 16) : one.what === 'water' ? tall > 3.5 : standing) continue;
    const far = Math.hypot(one.latitude - latitude, (one.longitude - longitude) * cos) * 111.2;
    if (far < reach) found.push({ one, far });
  }
  found.sort((a, b) => a.one.rank + (a.far / reach) * 16 - b.one.rank - (b.far / reach) * 16);
  const taken: Array<readonly [number, number, number, number]> = [];
  const said = new Set<string>();
  let many = 0;
  on.textBaseline = 'middle';
  on.textAlign = 'center';
  on.lineJoin = 'round';
  for (const { one, far } of found) {
    if (many >= (standing ? 14 : 46)) break;
    if (said.has(one.text)) continue;
    const at = where(one);
    if (at === null || at[0] < room[0] + 20 || at[1] < room[1] + 10 || at[0] > room[0] + room[2] - 20 || at[1] > room[1] + room[3] - 10) continue;
    if (standing && far > 0.02 && behind?.(one) === true) continue;
    const size = one.what === 'place' ? 14 : one.what === 'sight' ? 12 : 11.5;
    on.font = `${one.what === 'place' ? 650 : 500} ${size}px ${FONT}`;
    const half = on.measureText(one.text).width / 2;
    const y = at[1] - (one.what === 'sight' ? 9 : 0);
    const box = [at[0] - half - 6, y - size * 0.8, at[0] + half + 6, y + size * 0.8 + (one.what === 'sight' ? 9 : 0)] as const;
    if (taken.some((other) => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1])) continue;
    taken.push(box); said.add(one.text); many += 1;
    on.globalAlpha = Math.max(0.25, 1 - (far / reach) ** 2 * 0.75);
    if (one.what === 'sight') { on.beginPath(); on.arc(at[0], at[1], 2.6, 0, 7); on.fillStyle = '#ff5468'; on.fill(); on.lineWidth = 1.2; on.strokeStyle = 'rgba(0, 0, 0, 0.7)'; on.stroke(); }
    on.lineWidth = 3.4; on.strokeStyle = 'rgba(6, 5, 8, 0.78)'; on.strokeText(one.text, at[0], y);
    on.fillStyle = one.what === 'water' ? '#9fd4ff' : one.what === 'street' ? '#e9e2dc' : '#ffffff'; on.fillText(one.text, at[0], y);
  }
  on.globalAlpha = 1;
  on.textAlign = 'left';
  return many;
}
