/** Rows that are drawn at a time. Phones limit how large a canvas may be, so the whole picture never goes on one. */
const ROWS = 1024;

/** A decoded picture that hands out its rows, scaled to a given size. */
export class Picture {
  readonly width: number;
  readonly height: number;
  private readonly bitmap: ImageBitmap;
  private readonly context: OffscreenCanvasRenderingContext2D;

  constructor(bitmap: ImageBitmap, width: number, height: number) {
    this.bitmap = bitmap;
    this.width = width;
    this.height = height;
    this.context = new OffscreenCanvas(width, Math.min(ROWS, height)).getContext('2d', { willReadFrequently: true })!;
    this.context.imageSmoothingQuality = 'high';
  }

  /** RGBA pixels of rows `from` up to `to`. */
  read(from: number, to: number): Uint8ClampedArray {
    const { width, height, bitmap, context } = this;
    const out = new Uint8ClampedArray(width * (to - from) * 4);
    const scale = bitmap.height / height;
    for (let y = from; y < to; y += ROWS) {
      const rows = Math.min(ROWS, to - y);
      // Window screenshots can have transparent corners.
      context.fillStyle = '#fff';
      context.fillRect(0, 0, width, rows);
      context.drawImage(bitmap, 0, y * scale, bitmap.width, rows * scale, 0, 0, width, rows);
      out.set(context.getImageData(0, 0, width, rows).data, (y - from) * width * 4);
    }
    return out;
  }

  close(): void {
    this.bitmap.close();
    this.context.canvas.width = 0;
  }
}

/**
 * Some browsers answer with false pixels to make visitors harder to recognise. A little noise does
 * no harm, but with invented pixels nothing here can work.
 */
export function canReadPixels(): boolean {
  const context = new OffscreenCanvas(64, 4).getContext('2d', { willReadFrequently: true });
  if (!context) return false;
  for (let x = 0; x < 64; x++) {
    context.fillStyle = `rgb(${x * 4} ${255 - x * 4} ${(x * 37) % 256})`;
    context.fillRect(x, 0, 1, 4);
  }
  const { data } = context.getImageData(0, 0, 64, 4);
  let wrong = 0;
  for (let i = 0; i < data.length; i += 4) {
    const x = (i / 4) % 64;
    const error = Math.abs(data[i] - x * 4) + Math.abs(data[i + 1] - (255 - x * 4)) + Math.abs(data[i + 2] - ((x * 37) % 256));
    if (error > 24) wrong++;
  }
  return wrong < 26;
}
