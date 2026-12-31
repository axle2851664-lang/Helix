import { VictorError } from '../core/VictorError.js';

/** Longer than this is made smaller by those who receive it, so it would only be slower. */
export const LONGEST = 1_540;
const MOST_BYTES = 40 * 1024 * 1024;
export const fitted = (width: number, height: number, longest = LONGEST): { width: number; height: number } => {
  const by = Math.min(1, longest / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)) };
};
/** Drawn afresh, so that nothing goes with it but what can be seen. */
export async function prepare(file: Blob): Promise<{ address: string; width: number; height: number; bytes: number }> {
  if (file.size > MOST_BYTES) throw new VictorError('VALIDATION_FAILED', 'That picture is over 40 MB, which is more than I can take.', { technical: `${file.size} bytes` });
  let drawn: ImageBitmap;
  try {
    // The way up that the camera meant is kept, and then forgotten with the rest.
    drawn = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new VictorError('VALIDATION_FAILED', /hei[cf]/i.test(file.type) ? 'That is an iPhone picture (HEIC), which I cannot open. Save it as a JPEG and give me that.' : 'I cannot open that as a picture. JPEG, PNG, WebP and GIF all work.', { technical: `createImageBitmap refused ${file.type}` });
  }
  const { width, height } = fitted(drawn.width, drawn.height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const on = canvas.getContext('2d');
  if (on === null) throw new VictorError('INTERNAL', 'The picture could not be drawn.', { technical: 'no 2d context' });
  // JPEG has no see-through, and would have it black.
  on.fillStyle = '#ffffff';
  on.fillRect(0, 0, width, height);
  on.imageSmoothingQuality = 'high';
  on.drawImage(drawn, 0, 0, width, height);
  drawn.close();
  const address = canvas.toDataURL('image/jpeg', 0.88);
  return { address, width, height, bytes: Math.round((address.length - address.indexOf(',') - 1) * 0.75) };
}
