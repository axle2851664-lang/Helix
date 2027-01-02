import type { Atlas } from '../../earth/Atlas.js';
import { acrossOf, downOf, latOf, lonOf, type Square } from '../../earth/camera.js';

/** A piece of the plain map: land, sea and borders, from what is on this computer. It asks nobody. */
export function plainSquare(atlas: Atlas | null, { z, x, y }: Square, size = 512): ImageBitmap | null {
  const canvas = new OffscreenCanvas(size, size);
  const on = canvas.getContext('2d', { alpha: false })!;
  on.fillStyle = '#0a0d12';
  on.fillRect(0, 0, size, size);
  if (atlas === null) return canvas.transferToImageBitmap();
  const many = 2 ** z;
  const [west, east, north, south] = [lonOf(x, z), lonOf(x + 1, z), latOf(y, z), latOf(y + 1, z)];
  on.lineJoin = 'round';
  for (const shape of atlas.shapes) {
    const [w, s, e, n] = shape.box;
    if (s > north || n < south || e < west || w > east) continue;
    on.beginPath();
    for (const ring of shape.rings) { for (let i = 0; i < ring.length; i += 2) { const [px, py] = [(acrossOf(ring[i]!) * many - x) * size, (downOf(ring[i + 1]!) * many - y) * size]; if (i === 0) on.moveTo(px, py); else on.lineTo(px, py); } on.closePath(); }
    on.fillStyle = '#1f171b'; on.fill('evenodd');
    on.strokeStyle = 'rgba(255, 110, 124, 0.62)'; on.lineWidth = z < 4 ? 1.2 : 2; on.stroke();
  }
  return canvas.transferToImageBitmap();
}
