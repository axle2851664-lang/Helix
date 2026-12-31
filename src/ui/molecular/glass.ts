import type { Kind, Look } from '../../molecular/real/estimate.js';

/** A glass on a table, drawn from how far along it is. A drawing, and not to scale. */
const MANY = 190;
const noise = (i: number, k: number) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
const GRAIN: Partial<Record<Kind, string>> = { rusting: '#aeb4bd', plating: '#aeb4bd' };
const CRUST: Partial<Record<Kind, string>> = { rusting: '#c4622a', plating: '#c8763c' };

export interface GlassFrame { readonly look: Look; readonly kind: Kind; /** What it gives the water, as red, green and blue. */ readonly colour: string | null; /** And its own. */ readonly grains: string | null; /** Seconds on the wall, for what swirls. */ readonly wall: number; readonly stirred: number; readonly still: boolean }
export function drawGlass(on: CanvasRenderingContext2D, middle: number, top: number, high: number, { look, kind, colour, grains, wall, stirred, still }: GlassFrame): void {
  const wide = high * 0.78;
  const [left, right, floor] = [middle - wide / 2, middle + wide / 2, top + high];
  const water = top + high * 0.2;
  const deep = floor - water;
  const time = still ? 0 : wall * stirred * (1 - look.thick * 0.75);
  const inside = () => { on.beginPath(); on.moveTo(left, top); on.lineTo(left + wide * 0.03, floor - 18); on.quadraticCurveTo(left + wide * 0.03, floor, left + wide * 0.03 + 18, floor); on.lineTo(right - wide * 0.03 - 18, floor); on.quadraticCurveTo(right - wide * 0.03, floor, right - wide * 0.03, floor - 18); on.lineTo(right, top); on.closePath(); };
  on.save();
  inside();
  on.clip();
  const liquid = on.createLinearGradient(0, water, 0, floor);
  liquid.addColorStop(0, `rgba(96,150,190,${0.2 + look.thick * 0.1})`);
  liquid.addColorStop(1, `rgba(60,108,152,${0.36 + look.thick * 0.12})`);
  on.fillStyle = liquid;
  on.fillRect(left, water, wide, deep);
  if (look.stain > 0) { on.fillStyle = `rgba(${colour ?? '180,150,110'},${Math.min(0.92, look.stain)})`; on.fillRect(left, water, wide, deep); }
  // What is heavy lies below, and shows by bending the light.
  if (look.layer > 0) { const thick = deep * look.layer; const heavy = on.createLinearGradient(0, floor - thick, 0, floor); heavy.addColorStop(0, 'rgba(210,228,245,0.02)'); heavy.addColorStop(1, 'rgba(210,228,245,0.3)'); on.fillStyle = heavy; on.fillRect(left, floor - thick, wide, thick); }
  if (look.layer < 0) { on.fillStyle = 'rgba(232,190,84,0.62)'; on.fillRect(left, water, wide, -deep * look.layer); on.strokeStyle = 'rgba(255,226,150,0.8)'; on.lineWidth = 1.5; on.beginPath(); on.moveTo(left, water - deep * look.layer); on.lineTo(right, water - deep * look.layer); on.stroke(); }
  if (look.haze > 0) { on.fillStyle = `rgba(232,230,232,${Math.min(0.85, look.haze)})`; on.fillRect(left, water, wide, deep); }

  if (look.crust > 0 || kind === 'rusting' || kind === 'plating') {
    // One piece of metal, standing in it.
    on.save();
    on.translate(middle, water + deep * 0.5);
    on.rotate(0.32);
    const [w, h] = [wide * 0.11, deep * 0.86];
    const body = on.createLinearGradient(-w / 2, 0, w / 2, 0);
    body.addColorStop(0, '#6f757e'); body.addColorStop(0.35, GRAIN[kind] ?? '#aeb4bd'); body.addColorStop(1, '#5a6068');
    on.fillStyle = body;
    on.beginPath(); on.roundRect(-w / 2, -h / 2, w, h, 5); on.fill();
    on.clip();
    for (let i = 0; i < 150; i += 1) if (noise(i, 1) < look.crust * 1.15) { on.fillStyle = CRUST[kind] ?? '#c4622a'; on.globalAlpha = 0.45 + 0.5 * noise(i, 4); on.beginPath(); on.arc((noise(i, 2) - 0.5) * w * 1.1, (noise(i, 3) - 0.5) * h * 1.04, 3 + noise(i, 5) * 10 * (0.4 + look.crust), 0, Math.PI * 2); on.fill(); }
    on.globalAlpha = 1;
    on.restore();
  } else if (look.solid > 0) {
    const lumps = look.grain > 0.8;
    const many = lumps ? 14 : MANY;
    const size = lumps ? high * 0.05 : Math.max(1.3, high * 0.0135 * Math.min(1, look.grain * 1.9));
    // Each wears away, the small ones first.
    for (let i = 0; i < many; i += 1) {
      const mine = Math.cbrt(Math.max(0, Math.min(1, look.solid * 1.6 - noise(i, 9) * 0.6)));
      const r = size * (0.65 + 0.6 * noise(i, 2)) * mine;
      if (r < 0.45) continue;
      const pile = [left + wide * (0.12 + 0.76 * ((noise(i, 3) + noise(i, 4)) / 2)), floor - 4 - r - noise(i, 5) * high * 0.05 * Math.min(1, look.solid * 2) * (1 - Math.abs(noise(i, 3) + noise(i, 4) - 1))] as const;
      const by = time * (0.9 + noise(i, 6) * 0.9) + i;
      const swirl = [middle + Math.cos(by) * wide * 0.42 * (0.25 + 0.75 * noise(i, 7)), water + deep * (0.12 + 0.8 * noise(i, 8)) + Math.sin(by * 1.7) * deep * 0.07] as const;
      const s = look.spread;
      on.fillStyle = grains !== null ? `rgba(${grains},${0.8 + 0.2 * noise(i, 1)})` : lumps ? '#e9e6e8' : `rgba(240,238,241,${0.7 + 0.3 * noise(i, 1)})`;
      on.beginPath();
      if (lumps) on.roundRect(pile[0] * (1 - s) + swirl[0] * s - r, pile[1] * (1 - s) + swirl[1] * s - r, r * 2, r * 2, r * 0.25); else on.arc(pile[0] * (1 - s) + swirl[0] * s, pile[1] * (1 - s) + swirl[1] * s, r, 0, Math.PI * 2);
      on.fill();
    }
  }
  if (look.drops > 0) for (let i = 0; i < 120; i += 1) {
    if (noise(i, 1) > look.drops) continue;
    const by = time * (0.8 + noise(i, 2)) + i;
    // They gather upwards as they go.
    const y = water + deep * (0.06 + 0.88 * noise(i, 3) * (0.3 + 0.7 * look.drops)) + Math.sin(by) * 6;
    on.fillStyle = 'rgba(236,196,92,0.75)';
    on.beginPath(); on.arc(middle + Math.cos(by) * wide * 0.44 * noise(i, 4), y, 2 + noise(i, 5) * high * 0.013, 0, Math.PI * 2); on.fill();
  }
  if (look.egg > 0) {
    // It swells as the shell goes, and then the light comes through it.
    const r = high * (0.15 + 0.03 * (1 - look.egg));
    const [x, y] = [middle, floor - r - 6];
    const inner = on.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r * 1.3);
    inner.addColorStop(0, 'rgba(255,236,190,0.9)'); inner.addColorStop(0.45, 'rgba(240,180,80,0.75)'); inner.addColorStop(1, 'rgba(236,214,180,0.55)');
    on.fillStyle = inner;
    on.beginPath(); on.ellipse(x, y, r * 1.28, r, 0.06, 0, Math.PI * 2); on.fill();
    on.save(); on.clip();
    on.fillStyle = `rgba(${grains ?? '226,196,166'},1)`;
    const shell = Math.max(0, (look.egg - 0.25) / 0.75);
    if (shell > 0.8) { on.globalAlpha = 1; on.fillRect(x - r * 1.4, y - r * 1.1, r * 2.8, r * 2.2); on.fillStyle = 'rgba(255,255,255,0.16)'; on.beginPath(); on.ellipse(x - r * 0.4, y - r * 0.42, r * 0.5, r * 0.26, -0.3, 0, Math.PI * 2); on.fill(); }
    else for (let i = 0; i < 130; i += 1) if (noise(i, 41) < shell * 1.2) { on.beginPath(); on.arc(x + (noise(i, 42) - 0.5) * r * 2.6, y + (noise(i, 43) - 0.5) * r * 2, r * 0.2, 0, Math.PI * 2); on.fill(); }
    on.restore();
  }
  if (look.ice > 0.01) {
    const many = look.grain > 0.8 ? 1 : 16;
    const side = high * (many === 1 ? 0.2 : 0.075) * Math.cbrt(look.ice);
    for (let i = 0; i < many; i += 1) {
      const x = many === 1 ? middle : left + wide * (0.12 + 0.76 * noise(i, 31));
      on.save();
      on.translate(x + Math.sin(time * 0.5 + i) * 4, water + side * 0.41 + (many === 1 ? 0 : noise(i, 32) * side));
      on.rotate(Math.sin(time * 0.4 + i * 2) * 0.12 + (many === 1 ? 0.12 : noise(i, 33)));
      const cold = on.createLinearGradient(-side / 2, -side / 2, side / 2, side / 2);
      cold.addColorStop(0, 'rgba(240,250,255,0.85)'); cold.addColorStop(1, 'rgba(170,210,235,0.45)');
      on.fillStyle = cold; on.strokeStyle = 'rgba(255,255,255,0.8)'; on.lineWidth = 1.4;
      on.beginPath(); on.roundRect(-side / 2, -side / 2, side, side, side * (0.12 + 0.3 * (1 - look.ice))); on.fill(); on.stroke();
      on.restore();
    }
  }
  if (look.skates > 0.01) {
    const r = high * 0.045 * Math.cbrt(look.skates);
    const by = still ? 0.6 : wall * 2.6;
    const [x, y] = [middle + Math.sin(by) * wide * 0.34 + Math.sin(by * 2.7) * wide * 0.06, water - r * 0.45];
    const ball = on.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    ball.addColorStop(0, '#ffffff'); ball.addColorStop(0.5, '#c4c9d0'); ball.addColorStop(1, '#777d86');
    on.fillStyle = ball;
    on.beginPath(); on.arc(x, y, r, 0, Math.PI * 2); on.fill();
    for (let i = 0; i < 16; i += 1) { const away = still ? noise(i, 21) : (noise(i, 21) + wall * 1.4) % 1; on.fillStyle = `rgba(255,255,255,${0.35 * (1 - away)})`; on.beginPath(); on.arc(x - Math.cos(by) * r * (1 + away * 4) + (noise(i, 22) - 0.5) * r, y - away * r * 2.4, r * (0.18 + 0.35 * away), 0, Math.PI * 2); on.fill(); }
  }
  if (look.bubbles > 0) {
    for (let i = 0; i < 150; i += 1) {
      if (noise(i, 1) > look.bubbles) continue;
      const up = still ? noise(i, 2) : (noise(i, 2) + wall * (0.35 + 0.5 * noise(i, 3))) % 1;
      on.strokeStyle = `rgba(255,255,255,${0.35 + 0.4 * noise(i, 4)})`;
      on.lineWidth = 1.2;
      on.beginPath(); on.arc(left + wide * (0.08 + 0.84 * noise(i, 5)) + Math.sin(up * 9 + i) * 4, floor - 8 - up * (deep - 8), 1.6 + noise(i, 6) * high * 0.011, 0, Math.PI * 2); on.stroke();
    }
    const foam = high * 0.17 * look.bubbles;
    on.fillStyle = 'rgba(244,242,245,0.82)';
    for (let i = 0; i < 90; i += 1) { on.beginPath(); on.arc(left + wide * noise(i, 11), water - foam * noise(i, 12), 4 + 7 * noise(i, 13) * look.bubbles, 0, Math.PI * 2); on.fill(); }
  }
  on.restore();
  // The glass over it, and the top of the water as an edge seen from a little above.
  on.strokeStyle = 'rgba(214,230,245,0.55)';
  on.lineWidth = 1.2;
  on.beginPath(); on.ellipse(middle, water, wide * 0.487, high * 0.022, 0, 0, Math.PI * 2); on.stroke();
  on.strokeStyle = 'rgba(255,255,255,0.72)';
  on.lineWidth = 2.4;
  inside();
  on.stroke();
  const shine = on.createLinearGradient(left, 0, left + wide * 0.16, 0);
  shine.addColorStop(0, 'rgba(255,255,255,0.16)'); shine.addColorStop(1, 'rgba(255,255,255,0)');
  on.fillStyle = shine;
  on.fillRect(left + 3, top + 6, wide * 0.15, high - 26);
}
