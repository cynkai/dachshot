import type { Rect, Span } from '../core/plan.ts';
import type { Opened, Picture, Platform } from './platform.ts';

/** Rows that are drawn at a time. Phones limit how large a canvas may be, so the whole picture never goes on one. */
const ROWS = 1024;

/** A decoded picture that is drawn on a canvas, a few rows at a time. */
class CanvasPicture implements Picture {
  readonly width: number;
  readonly height: number;
  private readonly bitmap: ImageBitmap;
  private readonly turned: boolean;
  private readonly area: Rect;
  private readonly color: string;
  private readonly context: OffscreenCanvasRenderingContext2D;

  constructor(bitmap: ImageBitmap, width: number, height: number, turned = false, area: Rect = { x: 0, y: 0, w: width, h: height }, color: Span['color'] = [255, 255, 255]) {
    this.bitmap = bitmap;
    this.width = width;
    this.height = height;
    this.turned = turned;
    this.area = area;
    this.color = `rgb(${color.join(' ')})`;
    this.context = new OffscreenCanvas(width, Math.min(ROWS, height)).getContext('2d', { willReadFrequently: true })!;
    this.context.imageSmoothingQuality = 'high';
    // Swaps right and down for everything that is drawn.
    if (turned) this.context.setTransform(0, 1, 1, 0, 0, 0);
  }

  read(from: number, to: number): Uint8ClampedArray {
    const { width, turned, bitmap, context, area, color } = this;
    const out = new Uint8ClampedArray(width * (to - from) * 4);
    const scale = (turned ? bitmap.width : bitmap.height) / area.h;
    const paint = (style: string, x: number, y: number, w: number, h: number): void => {
      context.fillStyle = style;
      if (turned) context.fillRect(y, x, h, w);
      else context.fillRect(x, y, w, h);
    };
    for (let y = from; y < to; y += ROWS) {
      const rows = Math.min(ROWS, to - y);
      const [first, last] = [Math.max(y, area.y), Math.min(y + rows, area.y + area.h)];
      if (area.x > 0 || area.x + area.w < width || last - first < rows) paint(color, 0, 0, width, rows);
      if (last > first) {
        const [at, count] = [(first - area.y) * scale, (last - first) * scale];
        // Window screenshots can have transparent corners.
        paint('#fff', area.x, first - y, area.w, last - first);
        if (turned) context.drawImage(bitmap, at, 0, count, bitmap.height, first - y, area.x, last - first, area.w);
        else context.drawImage(bitmap, 0, at, bitmap.width, count, area.x, first - y, area.w, last - first);
      }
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
function canReadPixels(): boolean {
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

async function open(blob: Blob): Promise<Opened> {
  const bitmap = await createImageBitmap(blob);
  return { width: bitmap.width, height: bitmap.height, lay: (width, height, turned, area, color) => new CanvasPicture(bitmap, width, height, turned, area, color) };
}

const channel = new MessageChannel();
channel.port1.start();

/** In a browser, a canvas opens pictures. */
export const browser: Platform = {
  canRead: canReadPixels,
  open,
  pause: () =>
    new Promise((resolve) => {
      channel.port1.addEventListener('message', () => resolve(), { once: true });
      channel.port2.postMessage(0);
    }),
};
