import type { Points } from '../../images/edit.js';
/** Larger than this, and every change to it would be waited for. */
const MOST = 2_048;
export async function pointsOf(picture: Blob): Promise<Points> {
  const url = URL.createObjectURL(picture);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw new Error('I could not open that as a picture.'); });
    const [w, h] = [image.naturalWidth || 1_024, image.naturalHeight || 1_024];
    const by = Math.min(1, MOST / Math.max(w, h));
    const [wide, high] = [Math.max(1, Math.round(w * by)), Math.max(1, Math.round(h * by))];
    const on = new OffscreenCanvas(wide, high).getContext('2d', { willReadFrequently: true })!;
    on.imageSmoothingQuality = 'high';
    on.drawImage(image, 0, 0, wide, high);
    return { wide, high, data: on.getImageData(0, 0, wide, high).data };
  } finally { URL.revokeObjectURL(url); }
}
export async function pngOf({ wide, high, data }: Points): Promise<Blob> { const canvas = new OffscreenCanvas(wide, high); canvas.getContext('2d')!.putImageData(new ImageData(data, wide, high), 0, 0); return canvas.convertToBlob({ type: 'image/png' }); }
