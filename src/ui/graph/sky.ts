import { hashUnit } from '../../vault/layout.js';

/**
 * The pictures the galaxy is painted with, each made once and used thousands
 * of times. Blurring a glow every time it is drawn is what makes a page of
 * stars slow; copying one that is already made costs nothing.
 */
export type Picture = HTMLCanvasElement;

function canvas(width: number, height: number): [Picture, CanvasRenderingContext2D] {
  const made = document.createElement('canvas');
  made.width = Math.max(1, Math.round(width));
  made.height = Math.max(1, Math.round(height));
  return [made, made.getContext('2d') as CanvasRenderingContext2D];
}

export function rgb(hex: string): readonly [number, number, number] {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}
export const rgba = (hex: string, alpha: number): string => `rgba(${rgb(hex).join(',')},${alpha})`;

const glows = new Map<string, Picture>();
/** A point of light: white in the middle, and its colour round it. */
export function glow(colour: string, size: 24 | 96 = 96): Picture {
  const id = `${colour}|${size}`;
  const made = glows.get(id);
  if (made !== undefined) return made;
  const [picture, context] = canvas(size, size);
  const light = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  light.addColorStop(0, 'rgba(255,255,255,1)');
  light.addColorStop(0.13, 'rgba(255,255,255,0.95)');
  light.addColorStop(0.2, rgba(colour, 0.95));
  light.addColorStop(0.34, rgba(colour, 0.32));
  light.addColorStop(0.62, rgba(colour, 0.08));
  light.addColorStop(1, rgba(colour, 0));
  context.fillStyle = light;
  context.fillRect(0, 0, size, size);
  glows.set(id, picture);
  return picture;
}

const tiles = new Map<string, Picture>();
/** A round tile, with a site's own picture on it, or a letter or three. */
export function tile(key: string, colour: string, letter: string, icon: HTMLImageElement | null): Picture {
  const id = `${key}|${icon === null ? letter : 'icon'}`;
  const made = tiles.get(id);
  if (made !== undefined) return made;
  const size = 96;
  const [picture, context] = canvas(size, size);
  const middle = size / 2;
  const body = context.createRadialGradient(middle * 0.72, middle * 0.6, 2, middle, middle, middle);
  if (icon === null) {
    const [r, g, b] = rgb(colour);
    body.addColorStop(0, `rgb(${Math.min(255, r + 70)},${Math.min(255, g + 70)},${Math.min(255, b + 70)})`);
    body.addColorStop(0.6, colour);
    body.addColorStop(1, `rgb(${Math.round(r * 0.45)},${Math.round(g * 0.45)},${Math.round(b * 0.45)})`);
  } else {
    body.addColorStop(0, '#ffffff');
    body.addColorStop(1, '#d9dce4');
  }
  context.beginPath();
  context.arc(middle, middle, middle - 3, 0, Math.PI * 2);
  context.fillStyle = body;
  context.fill();
  context.lineWidth = 4;
  context.strokeStyle = rgba(icon === null ? '#ffffff' : colour, icon === null ? 0.35 : 0.9);
  context.stroke();
  if (icon === null) {
    context.fillStyle = '#ffffff';
    context.font = `600 ${letter.length < 2 ? 48 : letter.length < 4 ? 30 : 23}px Inter, system-ui, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.shadowColor = 'rgba(0,0,0,0.45)';
    context.shadowBlur = 6;
    context.fillText(letter.toUpperCase(), middle, middle + 3);
  } else {
    context.imageSmoothingQuality = 'high';
    context.drawImage(icon, middle - 25, middle - 25, 50, 50);
  }
  tiles.set(id, picture);
  return picture;
}

const suns = new Map<string, Picture>();
/** A folder: a small sun of its own, lit from one side. */
export function orb(colour: string): Picture {
  const made = suns.get(colour);
  if (made !== undefined) return made;
  const size = 128;
  const [picture, context] = canvas(size, size);
  const middle = size / 2;
  const body = context.createRadialGradient(middle * 0.78, middle * 0.72, 2, middle, middle, middle * 0.62);
  body.addColorStop(0, '#ffffff');
  body.addColorStop(0.28, rgba(colour, 1));
  body.addColorStop(1, rgba(colour, 0.35));
  const halo = context.createRadialGradient(middle, middle, middle * 0.45, middle, middle, middle);
  halo.addColorStop(0, rgba(colour, 0.5));
  halo.addColorStop(1, rgba(colour, 0));
  context.fillStyle = halo;
  context.fillRect(0, 0, size, size);
  context.beginPath();
  context.arc(middle, middle, middle * 0.6, 0, Math.PI * 2);
  context.fillStyle = body;
  context.fill();
  suns.set(colour, picture);
  return picture;
}

/** Far stars, in three depths. The near ones move more as the view is moved. */
export function farStars(depth: number): Picture {
  const size = 640;
  const [picture, context] = canvas(size, size);
  const many = [260, 120, 40][depth] ?? 40;
  for (let i = 0; i < many; i += 1) {
    const at = (salt: number) => hashUnit(`far:${depth}:${i}`, salt);
    const r = (0.45 + at(3) * 0.75) * (1 + depth * 0.45);
    context.fillStyle = at(4) > 0.86 ? '#ffc2b8' : at(4) > 0.72 ? '#bcd4ff' : '#ffffff';
    context.globalAlpha = 0.18 + at(5) * (0.25 + depth * 0.2);
    context.beginPath();
    context.arc(at(1) * size, at(2) * size, r, 0, Math.PI * 2);
    context.fill();
  }
  return picture;
}

export interface Cloud {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly colour: string;
  readonly strength: number;
}

/** Coloured gas and dust over the whole of it, painted once at a low resolution. */
export function nebula(bounds: { minX: number; minY: number; maxX: number; maxY: number }, clouds: readonly Cloud[], dust: ReadonlyArray<{ x: number; y: number; r: number; colour: string; alpha: number }>): { picture: Picture; x: number; y: number; width: number; height: number } {
  const around = 420;
  const [x, y] = [bounds.minX - around, bounds.minY - around];
  const [width, height] = [bounds.maxX - bounds.minX + around * 2, bounds.maxY - bounds.minY + around * 2];
  const scale = Math.min(1, 1800 / Math.max(width, height));
  const [picture, context] = canvas(width * scale, height * scale);
  context.scale(scale, scale);
  context.translate(-x, -y);
  context.globalCompositeOperation = 'lighter';
  for (const cloud of clouds) {
    // Several puffs and not one round one, or it looks like a spotlight.
    for (let i = 0; i < 6; i += 1) {
      const at = (salt: number) => hashUnit(`${cloud.x.toFixed(0)}:${cloud.y.toFixed(0)}:${i}`, salt);
      const [cx, cy] = [cloud.x + (at(1) - 0.5) * cloud.r * 1.3, cloud.y + (at(2) - 0.5) * cloud.r * 1.1];
      const r = cloud.r * (0.55 + at(3) * 0.75);
      const gas = context.createRadialGradient(cx, cy, 0, cx, cy, r);
      gas.addColorStop(0, rgba(cloud.colour, cloud.strength));
      gas.addColorStop(0.5, rgba(cloud.colour, cloud.strength * 0.35));
      gas.addColorStop(1, rgba(cloud.colour, 0));
      context.fillStyle = gas;
      context.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
  }
  for (const speck of dust) {
    context.globalAlpha = speck.alpha;
    context.fillStyle = speck.colour;
    context.beginPath();
    context.arc(speck.x, speck.y, speck.r, 0, Math.PI * 2);
    context.fill();
  }
  return { picture, x, y, width, height };
}
