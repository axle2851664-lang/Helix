import type { Material } from '../../molecular/outdoors/materials.js';
import type { Trial } from '../../molecular/outdoors/Trial.js';
import { likely, pullsBack } from '../../molecular/outdoors/materials.js';
import { onIt } from '../../molecular/outdoors/hang.js';
import { weigh } from '../../molecular/outdoors/say.js';
import type { Outlook, Weather } from '../../molecular/outdoors/weather.js';

/** As each is to look at, new. */
const COLOUR: Readonly<Record<Material['form'], readonly [number, number, number]>> = { fibre: [232, 226, 214], wire: [176, 184, 196], solid: [206, 212, 220], film: [222, 206, 158] };
const RUST = [150, 78, 40] as const;
export const noise = (i: number, k: number) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
type Point = readonly [number, number];
export type Room = readonly [left: number, top: number, wide: number, high: number];

export function drawSky(on: CanvasRenderingContext2D, [left, top, wide, high]: Room, { wind, wet, sunny, celsius }: { wind: number; wet: boolean; sunny: boolean; celsius: number }, time: number, still: boolean): void {
  const ground = top + high;
  /* ---- the sky, the sun, and the ground ---- */
  const sun: Point = [left + wide * 0.86, top + high * 0.16];
  // No further than to the nearest edge, or it would be seen to be cut off there.
  const round_ = Math.min(wide * 0.14, high * 0.22);
  const glow = on.createRadialGradient(...sun, 4, ...sun, round_);
  glow.addColorStop(0, !sunny ? 'rgba(190,196,210,0.35)' : 'rgba(255,214,130,0.75)'); glow.addColorStop(0.3, !sunny ? 'rgba(160,168,186,0.14)' : 'rgba(255,170,90,0.22)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
  on.fillStyle = glow; on.fillRect(sun[0] - round_, sun[1] - round_, round_ * 2, round_ * 2);
  if (sunny) { on.fillStyle = '#ffe2a6'; on.beginPath(); on.arc(...sun, Math.max(9, high * 0.034), 0, Math.PI * 2); on.fill(); }
  on.strokeStyle = 'rgba(255,255,255,0.16)'; on.lineWidth = 1;
  on.beginPath(); on.moveTo(left, ground); on.lineTo(left + wide, ground); on.stroke();

  drawAir(on, [left, top, wide, high], { wind, wet, celsius }, time, still);
}
/** What is in the air, which is also drawn over a picture that has a sky of its own. */
export function drawAir(on: CanvasRenderingContext2D, [left, top, wide, high]: Room, { wind, wet, celsius }: { wind: number; wet: boolean; celsius: number }, time: number, still: boolean): void {
  const ground = top + high;
  const speed = wind / 3.6;
  /* ---- the wind, as fast as it is against how wide this is ---- */
  const streaks = wind < 1 ? 0 : Math.min(46, 8 + Math.round(wind / 4));
  on.lineCap = 'round';
  for (let i = 0; i < streaks; i += 1) {
    const long = Math.min(wide * 0.3, 16 + speed * 3.4) * (0.6 + 0.8 * noise(i, 1));
    const x = left + (((noise(i, 2) * (wide + long) + (still ? 0 : time * (30 + speed * 22) * (0.7 + 0.6 * noise(i, 3)))) % (wide + long)) - long * 0.5);
    const y = top + high * (0.06 + 0.86 * noise(i, 4));
    on.strokeStyle = `rgba(200,214,236,${0.05 + Math.min(0.2, wind / 700) * (0.4 + noise(i, 5))})`;
    on.lineWidth = 1.2;
    on.beginPath(); on.moveTo(Math.max(left, x), y); on.quadraticCurveTo(x + long / 2, y - 4, Math.min(left + wide, x + long), y); on.stroke();
  }
  if (wet && celsius < 0) {
    on.fillStyle = 'rgba(236,242,255,0.8)';
    for (let i = 0; i < 120; i += 1) { const fall = ((noise(i, 6) + (still ? 0 : time * (0.12 + 0.08 * noise(i, 7)))) % 1) * high; const x = left + ((noise(i, 8) * wide + fall * Math.min(2.4, speed / 4) + Math.sin(time + i) * 6 + wide) % wide); on.beginPath(); on.arc(x, top + fall, 1 + noise(i, 9) * 1.4, 0, Math.PI * 2); on.fill(); }
  } else if (wet) {
    on.strokeStyle = 'rgba(160,190,230,0.34)'; on.lineWidth = 1;
    const slant = Math.min(2.4, speed / 9);
    for (let i = 0; i < 110; i += 1) { const fall = ((noise(i, 6) + (still ? 0 : time * (0.9 + 0.4 * noise(i, 7)))) % 1) * high; const x = left + ((noise(i, 8) * wide + fall * slant) % wide); on.beginPath(); on.moveTo(x, top + fall); on.lineTo(Math.min(left + wide, x + 11 * slant), Math.min(ground, top + fall + 11)); on.stroke(); }
  }
}

/**
 * A line between two posts, in its weather. How far it hangs, swings and
 * stretches is as it was worked out and to the scale of its length. How thick it
 * is drawn is not, or nobody would see it.
 */
export function drawOutside(on: CanvasRenderingContext2D, [left, top, wide, high]: readonly [number, number, number, number], { material, how, out }: { material: Material; how: Weather; out: Outlook }, time: number, still: boolean): void {
  const ground = top + high;
  const speed = how.wind / 3.6;
  const gone = out.strung.used >= 1;
  on.save();
  on.beginPath(); on.rect(left, top - high * 0.06, wide, high * 1.06 + 22); on.clip();

  drawSky(on, [left, top, wide, high], { wind: how.wind, wet: how.wet, sunny: !how.wet, celsius: how.celsius }, time, still);

  /* ---- the posts ---- */
  const [a, b] = [left + wide * 0.13, left + wide * 0.75];
  const held = top + high * 0.24;
  for (const x of [a, b]) { const wood = on.createLinearGradient(x - 5, 0, x + 5, 0); wood.addColorStop(0, '#5b4a44'); wood.addColorStop(0.4, '#8d766c'); wood.addColorStop(1, '#45372f'); on.fillStyle = wood; on.fillRect(x - 5, held - 12, 10, ground - held + 12); }

  /* ---- and the line ---- */
  const dark = material.rusts !== undefined ? 1 - out.left.rust : 1 - out.left.sun;
  const to = material.rusts !== undefined ? RUST : ([168, 150, 112] as const);
  const base = COLOUR[material.form].map((one, i) => one + ((to[i] as number) - one) * Math.min(1, dark * 1.1));
  // It reddens as it nears what it can take.
  const near = gone ? 0 : Math.max(0, Math.min(1, (out.strung.used - 0.25) / 0.75));
  const [r, g, z] = base.map((one, i) => Math.round(one + (([255, 62, 74][i] as number) - one) * near * 0.85));
  on.strokeStyle = `rgb(${r},${g},${z})`;
  on.lineWidth = Math.max(1.4, Math.min(11, 1.6 + 2.1 * Math.log10(1 + how.thick * 4)));
  on.lineJoin = 'round';
  const span = b - a;
  const gust = still || how.wind < 1 ? 0 : Math.sin(time * 1.7) * 0.05 + Math.sin(time * 4.3 + 1) * 0.025;
  const round = ((out.strung.swing * Math.PI) / 180) * (1 + gust);
  // Blown away from whoever is looking, which is drawn up and to the right.
  const aside = (far: number, turn: number): Point => [Math.sin(turn) * far * 0.42, Math.cos(turn) * far - Math.sin(turn) * far * 0.3];
  const middle: Point = [(a + b) / 2, held];
  if (!gone) {
    const far = Math.min(high * 0.62, Math.max(5, (out.strung.out / how.long) * span));
    const [dx, dy] = aside(far, round);
    const corner = how.load > 0 ? Math.min(1, (how.load * 9.81) / (how.load * 9.81 + Math.hypot(out.strung.wind, out.strung.weight) * how.long * 0.5)) : 0;
    on.beginPath();
    for (let i = 0; i <= 60; i += 1) {
      const t = i / 60;
      const shape = (1 - corner) * 4 * t * (1 - t) + corner * (1 - Math.abs(2 * t - 1));
      const ripple = still ? 0 : Math.sin(t * Math.PI * 7 - time * 9) * Math.min(2.4, speed / 16) * 4 * t * (1 - t);
      const [x, y] = [a + span * t + dx * shape, held + dy * shape + ripple];
      if (i === 0) on.moveTo(x, y); else on.lineTo(x, y);
    }
    on.stroke();
    if (how.load > 0) weight(on, [middle[0] + dx, held + dy], how.load, high);
  } else {
    // Each half hangs from its own post, as far round as the wind holds it.
    const half = Math.min(ground - held - 14, span * 0.5);
    for (const [x, side] of [[a, 1], [b, -1]] as const) {
      const turn = Math.min(1.35, Math.atan2(out.strung.wind, Math.max(1e-9, out.strung.weight))) * (1 + gust * 1.5);
      on.beginPath(); on.moveTo(x, held);
      for (let i = 1; i <= 24; i += 1) { const t = i / 24; const [dx, dy] = [Math.sin(turn) * half * t * 0.85, Math.cos(turn) * half * t]; const flap = still ? 0 : Math.sin(t * 6 - time * 7) * Math.min(7, speed / 5) * t; on.lineTo(x + dx + side * 5 * t * (1 - t), Math.min(ground - 3, held + dy + flap)); }
      on.stroke();
    }
    if (how.load > 0) weight(on, [middle[0], ground - Math.max(13, Math.min(high * 0.13, 11 + 7 * Math.log10(1 + how.load * 3))) * 1.2], how.load, high, true);
  }
  on.restore();
}
function weight(on: CanvasRenderingContext2D, [x, y]: Point, load: number, high: number, down = false): void {
  const size = Math.max(13, Math.min(high * 0.13, 11 + 7 * Math.log10(1 + load * 3)));
  if (!down) { on.save(); on.lineWidth = 1.5; on.beginPath(); on.moveTo(x, y); on.lineTo(x, y + 12); on.stroke(); on.restore(); }
  const top = down ? y : y + 12;
  const iron = on.createLinearGradient(x - size, 0, x + size, 0);
  iron.addColorStop(0, '#2c2f36'); iron.addColorStop(0.35, '#767c88'); iron.addColorStop(1, '#23252b');
  on.fillStyle = iron; on.beginPath(); on.roundRect(x - size * 0.8, top, size * 1.6, size * 1.2, 4); on.fill();
  on.fillStyle = '#f2eef0'; on.font = '600 11px Inter, system-ui, sans-serif'; on.textAlign = 'center';
  on.fillText(load >= 1 ? `${Math.round(load)} kg` : `${Math.round(load * 1_000)} g`, x, top + size * 1.2 + 14);
}

/**
 * A piece of it between two grips, pulled. How much longer it gets is to scale, as
 * far as there is room for it, and beside it is how hard it pulls back.
 */
export function drawStretch(on: CanvasRenderingContext2D, [left, top, wide, high]: Room, trial: Trial, time: number, still: boolean, bare = false): void {
  const { material, pulled } = trial;
  const now = trial.reading;
  const [most, end, stiff] = [likely(material.strength), likely(material.stretch), likely(material.stiff)];
  const middle = left + wide * 0.27;
  // So that what gets ten times as long is still on the screen at the end.
  const rest = Math.min(high * 0.4, (high * 0.8) / (1 + end / 100));
  const long = rest * (1 + (Math.min(1, pulled) * end) / 100);
  const head = top + high * 0.03;
  if (!bare) {
  const grip = (y: number, up: boolean) => {
    const steel = on.createLinearGradient(middle - 46, 0, middle + 46, 0);
    steel.addColorStop(0, '#3b4048'); steel.addColorStop(0.4, '#a7afba'); steel.addColorStop(1, '#2e3238');
    on.fillStyle = steel; on.beginPath(); on.roundRect(middle - 44, up ? y - 24 : y, 88, 24, 5); on.fill();
    on.fillStyle = 'rgba(0,0,0,0.35)'; for (let i = 0; i < 9; i += 1) on.fillRect(middle - 36 + i * 9, up ? y - 6 : y, 4, 6);
  };
  const base = COLOUR[material.form];
  const near = now.snapped ? 0 : Math.max(0, pulled - 0.35) / 0.65;
  const [r, g, b] = base.map((one, i) => Math.round(one + (([255, 62, 74][i] as number) - one) * near * 0.85));
  const thin = 1 / Math.sqrt(1 + (Math.min(1, pulled) * end) / 100);
  const width = Math.max(3, 24 * thin);
  const shake = still || now.snapped || pulled < 0.85 ? 0 : Math.sin(time * 60) * 0.7;
  on.fillStyle = `rgb(${r},${g},${b})`;
  if (!now.snapped) { on.beginPath(); on.moveTo(middle - 20 + shake, head + 24); on.bezierCurveTo(middle - width / 2 + shake, head + 24 + long * 0.2, middle - width / 2 + shake, head + 24 + long * 0.8, middle - 20 + shake, head + 24 + long); on.lineTo(middle + 20 + shake, head + 24 + long); on.bezierCurveTo(middle + width / 2 + shake, head + 24 + long * 0.8, middle + width / 2 + shake, head + 24 + long * 0.2, middle + 20 + shake, head + 24); on.fill(); }
  else {
    // Each half springs back toward its own grip, the more the more it had been stretched.
    const back = Math.min(1, (pulled - 1) / 0.05);
    const half = (long / 2) * (1 - back * (end / (100 + end)) * 0.8);
    for (const way of [1, -1] as const) { const from = way === 1 ? head + 24 : head + 24 + long; on.beginPath(); on.moveTo(middle - 20, from); on.quadraticCurveTo(middle - 9, from + way * half * 0.5, middle - 5 + noise(way + 2, 1) * 6, from + way * half); on.lineTo(middle + 7, from + way * half * 0.93); on.quadraticCurveTo(middle + 9, from + way * half * 0.5, middle + 20, from); on.fill(); }
  }
  grip(head + 24, true); grip(head + 24 + long, false);
  }

  /* ---- and how hard it pulls back, by how far it is stretched ---- */
  const [x0, y0, w, h] = [left + wide * 0.58, top + high * 0.78, wide * 0.36, high * 0.62];
  const back = pullsBack(most, end, stiff);
  const at = (part: number): Point => [x0 + part * w * 0.9, y0 - (back((part * end) / 100) / most) * h * 0.86];
  on.strokeStyle = 'rgba(255,255,255,0.25)'; on.lineWidth = 1; on.beginPath(); on.moveTo(x0, y0 - h); on.lineTo(x0, y0); on.lineTo(x0 + w, y0); on.stroke();
  on.setLineDash([4, 5]); on.strokeStyle = 'rgba(255,255,255,0.2)'; on.beginPath(); for (let i = 0; i <= 50; i += 1) { const [x, y] = at(i / 50); if (i === 0) on.moveTo(x, y); else on.lineTo(x, y); } on.stroke(); on.setLineDash([]);
  on.strokeStyle = '#ff5a6c'; on.lineWidth = 2.5; on.beginPath(); for (let i = 0; i <= 50; i += 1) { const [x, y] = at((i / 50) * Math.min(1, pulled)); if (i === 0) on.moveTo(x, y); else on.lineTo(x, y); } on.stroke();
  const [px, py] = at(Math.min(1, pulled)); on.fillStyle = now.snapped ? '#ff5a6c' : '#ffd0d6'; on.beginPath(); on.arc(px, py, 5, 0, Math.PI * 2); on.fill();
  on.fillStyle = 'rgba(240,232,235,0.75)'; on.font = '12px Inter, system-ui, sans-serif'; on.textAlign = 'left'; on.fillText('Pulls back with (MPa)', x0, y0 - h - 10); on.textAlign = 'right'; on.fillText('Stretched (%)', x0 + w, y0 + 34);
  on.fillText(most >= 10 ? String(Math.round(most)) : most.toFixed(1), x0 - 7, at(1)[1] + 4); on.textAlign = 'center'; on.fillText(end >= 10 ? String(Math.round(end)) : end.toFixed(1), at(1)[0], y0 + 16);
}

/**
 * A piece of it that hangs from a beam, with the weight on its end. Beside it is how
 * much it takes: what to trust it with, and what a weak, a usual and the best piece go at.
 */
export function drawHang(on: CanvasRenderingContext2D, [left, top, wide, high]: Room, trial: Trial, time: number, still: boolean, /** Where the middle of the weight is, when it is drawn in 3D under this. */ bare: readonly [number, number] | null = null): void {
  const { material, how, hanging: it } = trial;
  const middle = left + wide * 0.27;
  const floor = top + high;
  const end = likely(material.stretch);
  const rest = Math.min(high * 0.4, (high * 0.66) / (1 + end / 100));
  const long = rest * (1 + it.stretch / 100);
  const size = it.kilos <= 0 ? 0 : 13 + 23 * Math.sqrt(Math.min(1.2, it.used));
  const gone = still ? 9 : (performance.now() - trial.since) / 1_000;
  if (bare !== null) {
    if (it.kilos > 0) { on.fillStyle = '#f2eef0'; on.font = '600 14px Inter, system-ui, sans-serif'; on.textAlign = 'left'; on.textBaseline = 'middle'; on.fillText(onIt(trial), bare[0], bare[1]); on.textBaseline = 'alphabetic'; }
  } else {
  const steel = on.createLinearGradient(0, top - 12, 0, top + 6);
  steel.addColorStop(0, '#a7afba'); steel.addColorStop(1, '#2e3238');
  on.fillStyle = steel; on.beginPath(); on.roundRect(middle - 90, top - 12, 180, 16, 4); on.fill();
  on.fillStyle = 'rgba(255,255,255,0.1)'; on.fillRect(middle - 110, floor, 220, 2);
  const near = it.snapped ? 0 : Math.max(0, it.used - 0.35) / 0.65;
  const [r, g, b] = COLOUR[material.form].map((one, i) => Math.round(one + (([255, 62, 74][i] as number) - one) * near * 0.85));
  const width = Math.max(1.6, Math.min(15, 3 + 3 * Math.log2(1 + how.thick)) / Math.sqrt(1 + it.stretch / 100));
  const sway = still || it.snapped ? 0 : Math.sin(time * 1.5) * Math.min(6, long * 0.05);
  const head = top + 4;
  on.strokeStyle = `rgb(${r},${g},${b})`; on.lineWidth = width; on.lineCap = 'round';
  const iron = (y: number) => {
    const x = middle + (it.snapped ? 0 : sway);
    on.strokeStyle = '#8b929e'; on.lineWidth = 2; on.beginPath(); on.arc(x, y + 5, 5, 0, Math.PI * 2); on.stroke();
    if (size === 0) return;
    const metal = on.createLinearGradient(x - size, 0, x + size, 0);
    metal.addColorStop(0, '#2c2f36'); metal.addColorStop(0.35, '#7d8490'); metal.addColorStop(1, '#23252b');
    on.fillStyle = metal; on.beginPath(); on.roundRect(x - size, y + 10, size * 2, size * 1.5, 5); on.fill();
    on.fillStyle = '#f2eef0'; on.font = '600 13px Inter, system-ui, sans-serif'; on.textAlign = 'left'; on.textBaseline = 'middle';
    on.fillText(onIt(trial), x + size + 10, y + 10 + size * 0.75); on.textBaseline = 'alphabetic';
  };
  if (it.gone) { on.fillStyle = 'rgba(240,232,235,0.6)'; on.font = '13px Inter, system-ui, sans-serif'; on.textAlign = 'center'; on.fillText('Nothing is left of it', middle, head + 40); }
  else if (!it.snapped) {
    on.beginPath(); on.moveTo(middle, head); on.quadraticCurveTo(middle + sway * 0.3, head + long * 0.5, middle + sway, head + long); on.stroke();
    iron(head + long);
  } else {
    // The half at the top springs back, and the other goes down with the weight.
    const back = Math.min(1, gone / 0.12);
    const half = (long / 2) * (1 - back * (end / (100 + end)) * 0.8);
    const wave = back < 1 ? 0 : Math.sin(Math.min(gone, 1.4) * 22) * 9 * Math.max(0, 1 - gone / 1.4);
    on.beginPath(); on.moveTo(middle, head); on.quadraticCurveTo(middle + wave, head + half * 0.6, middle - wave * 0.6, head + half); on.stroke();
    const down = Math.min(floor - 10 - size * 1.5, head + long + 1_500 * gone * gone);
    on.beginPath(); on.moveTo(middle, down); on.quadraticCurveTo(middle + 16, down - half * 0.25, middle + 24 + wave * 0.3, Math.min(down + 8, down - half * 0.3 + gone * 60)); on.stroke();
    iron(down);
  }

  }

  /* ---- how much it takes ---- */
  const [x, foot, tall] = [left + wide * 0.62, floor - 6, high - 26];
  const all = Math.max(it.best * 1.12, Math.min(it.kilos * 1.05, it.best * 1.8), 1e-12);
  const at = (kg: number) => foot - (Math.min(kg, all) / all) * tall;
  const band = (from: number, to: number, ink: string) => { on.fillStyle = ink; on.fillRect(x, at(to), 20, Math.max(0, at(from) - at(to))); };
  on.fillStyle = 'rgba(255,255,255,0.06)'; on.fillRect(x, foot - tall, 20, tall);
  band(0, it.safe, '#3fae78'); band(it.safe, it.weak, '#8d8a52'); band(it.weak, it.most, '#d9822b'); band(it.most, all, '#a81f33');
  on.font = '12px Inter, system-ui, sans-serif'; on.textAlign = 'left'; on.fillStyle = 'rgba(240,232,235,0.75)'; on.fillText('How much it holds', x - 2, foot - tall - 12);
  // Kept apart from each other, however near they are.
  let under = foot + 17;
  for (const [kg, says] of [[it.safe, 'trust it with this'], [it.weak, 'a weak piece snaps'], [it.most, 'a usual piece snaps'], [it.best, 'the best snaps']] as const) {
    const y = Math.min(at(kg), under - 17);
    under = y;
    on.strokeStyle = 'rgba(255,255,255,0.35)'; on.lineWidth = 1; on.beginPath(); on.moveTo(x + 20, at(kg)); on.lineTo(x + 30, y); on.stroke();
    on.fillStyle = 'rgba(240,232,235,0.9)'; on.fillText(`${weigh(kg)}: ${says}`, x + 35, y + 4);
  }
  if (it.kilos > 0) { const y = at(it.kilos); on.fillStyle = '#fff'; on.beginPath(); on.moveTo(x - 3, y); on.lineTo(x - 14, y - 7); on.lineTo(x - 14, y + 7); on.fill(); on.fillRect(x, y - 1, 20, 2); }
}
