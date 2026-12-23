import { PngWriter } from './png.ts';

/** Rows that are read at a time. */
const BAND = 256;

/**
 * Turns what is on a canvas into a file. A browser without a graphics card, or without the memory for
 * it, sometimes hands out nothing instead. Then the file is written here, which takes a little longer.
 */
export async function packCanvas(canvas: HTMLCanvasElement | OffscreenCanvas, type: 'image/png' | 'image/jpeg' = 'image/png', quality = 0.95): Promise<Blob> {
  const blob = await ('convertToBlob' in canvas ? canvas.convertToBlob({ type, quality }).catch(() => null) : new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality)));
  if (blob && blob.size > 0) return blob;
  const { width, height } = canvas;
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  const writer = new PngWriter(width, height);
  for (let y = 0; y < height; y += BAND) await writer.write(pen.getImageData(0, y, width, Math.min(BAND, height - y)).data);
  return writer.finish();
}
