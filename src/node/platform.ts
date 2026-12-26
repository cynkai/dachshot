import type { Rect, Span } from '../core/plan.ts';
import type { Pixels } from '../core/types.ts';
import type { Picture, Platform } from '../worker/platform.ts';
import { readJpeg } from './jpeg.ts';
import { type Decoded, readPng } from './png.ts';

/** Bytes of decoded pictures that are kept, so that they need not be decoded again and again. */
const KEPT = 600_000_000;

/** Reads a PNG or a JPEG. */
export function decode(file: Uint8Array): Decoded {
  if (file[0] === 0x89 && file[1] === 0x50) return readPng(file);
  if (file[0] === 0xff && file[1] === 0xd8) return readJpeg(file);
  throw new Error('This is neither a PNG nor a JPEG. The web page opens more: https://cynkai.github.io/dachshot/');
}

/** Pictures without a browser. */
export class Computer implements Platform {
  private readonly kept = new Map<Blob, Decoded>();
  /** Those that came without a file. */
  private readonly held = new Map<Blob, Decoded>();

  canRead(): boolean {
    return true;
  }

  async open(blob: Blob): Promise<{ width: number; height: number; lay: (width: number, height: number, turned?: boolean, area?: Rect, color?: Span['color']) => Picture }> {
    const image = await this.decoded(blob);
    return { width: image.width, height: image.height, lay: (...how) => new Laid(image, ...how) };
  }

  pause(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
  }

  /** Takes pixels as they are. What is returned stands for them. */
  hold({ width, height, data, profile = null }: Pixels & { profile?: Uint8Array | null }): Blob {
    if (data.length !== width * height * 4) throw new Error(`${width} x ${height} pixels take ${width * height * 4} bytes, but there are ${data.length}`);
    const blob = new Blob();
    this.held.set(blob, { width, height, data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), profile });
    return blob;
  }

  async decoded(blob: Blob): Promise<Decoded> {
    const held = this.held.get(blob);
    if (held) return held;
    const known = this.kept.get(blob);
    this.kept.delete(blob);
    const image = known ?? decode(new Uint8Array(await blob.arrayBuffer()));
    this.kept.set(blob, image);
    let size = [...this.kept.values()].reduce((sum, { data }) => sum + data.length, 0);
    for (const [other, { data }] of this.kept) {
      if (size <= KEPT || other === blob) break;
      this.kept.delete(other);
      size -= data.length;
    }
    return image;
  }
}

/** From which pixels a pixel of a scaled picture is mixed, and how much of each. */
interface Mix {
  first: number;
  shares: number[];
}

/** For every one of `count` pixels, which of `size` pixels lie below it. A larger picture gets soft steps, a smaller one the average. */
function mixes(count: number, size: number): Mix[] {
  const scale = size / count;
  return Array.from({ length: count }, (_, i): Mix => {
    if (scale <= 1) {
      const at = Math.max(0, Math.min(size - 1, (i + 0.5) * scale - 0.5));
      const first = Math.min(size - 1, Math.floor(at));
      return first + 1 < size && at > first ? { first, shares: [1 - (at - first), at - first] } : { first, shares: [1] };
    }
    const [from, to] = [i * scale, Math.min(size, (i + 1) * scale)];
    const first = Math.floor(from);
    const shares: number[] = [];
    for (let k = first; k < to - 1e-9; k++) shares.push((Math.min(k + 1, to) - Math.max(k, from)) / (to - from));
    return { first, shares };
  });
}

/** A decoded picture at a given size. */
class Laid implements Picture {
  readonly width: number;
  readonly height: number;
  private readonly image: Decoded;
  private readonly turned: boolean;
  private readonly area: Rect;
  private readonly color: Span['color'];
  /** How its columns and rows come about. `null` if they are those of the picture. */
  private readonly across: Mix[] | null;
  private readonly down: Mix[] | null;

  constructor(image: Decoded, width: number, height: number, turned = false, area: Rect = { x: 0, y: 0, w: width, h: height }, color: Span['color'] = [255, 255, 255]) {
    this.image = image;
    this.width = width;
    this.height = height;
    this.turned = turned;
    this.area = area;
    this.color = color;
    const [w, h] = turned ? [image.height, image.width] : [image.width, image.height];
    this.across = w === area.w ? null : mixes(area.w, w);
    this.down = h === area.h ? null : mixes(area.h, h);
  }

  read(from: number, to: number): Uint8ClampedArray {
    const { width, area, turned, image, across, down } = this;
    const out = new Uint8ClampedArray(width * (to - from) * 4);
    const [first, last] = [Math.max(from, area.y), Math.min(to, area.y + area.h)];
    if (area.x > 0 || area.x + area.w < width || last - first < to - from) {
      const [r, g, b] = this.color;
      for (let p = 0; p < out.length; p += 4) [out[p], out[p + 1], out[p + 2], out[p + 3]] = [r, g, b, 255];
    }
    for (let y = first; y < last; y++) {
      const at = ((y - from) * width + area.x) * 4;
      if (!turned && !across && !down) {
        const start = (y - area.y) * image.width * 4;
        out.set(image.data.subarray(start, start + area.w * 4), at);
      } else this.mix(y - area.y, out, at);
      this.fill(out, at);
    }
    return out;
  }

  close(): void {}

  private mix(row: number, out: Uint8ClampedArray, at: number): void {
    const { area, turned, across, down } = this;
    const { data, width } = this.image;
    const rows = down?.[row] ?? { first: row, shares: [1] };
    // How far it is to the next column and to the next row.
    const [right, below] = turned ? [width * 4, 4] : [4, width * 4];
    for (let x = 0; x < area.w; x++) {
      const cols = across?.[x] ?? { first: x, shares: [1] };
      for (let k = 0; k < 4; k++) {
        let sum = 0;
        for (let v = 0; v < rows.shares.length; v++) {
          for (let u = 0; u < cols.shares.length; u++) sum += data[(rows.first + v) * below + (cols.first + u) * right + k] * rows.shares[v] * cols.shares[u];
        }
        out[at + x * 4 + k] = sum;
      }
    }
  }

  /** Windows can have see-through corners. White is what is below them. */
  private fill(out: Uint8ClampedArray, at: number): void {
    for (let p = at; p < at + this.area.w * 4; p += 4) {
      const alpha = out[p + 3];
      if (alpha === 255) continue;
      for (let k = 0; k < 3; k++) out[p + k] = (out[p + k] * alpha + 255 * (255 - alpha)) / 255;
      out[p + 3] = 255;
    }
  }
}
