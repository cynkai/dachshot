import type { Rect } from '../core/plan.ts';
import { type Side } from './sheet.ts';

/** Pixels along each side of a window that is remembered. */
export const WINDOW = 8;
/** One in so many windows is remembered. What is in it decides that, so they are the same ones wherever they are. */
const RARE = 32;
/** A window with fewer corners than this could be anywhere. */
const LEAST = 4;
/** Corners are counted on a grid of squares this large. */
export const GRID = 4;

/** Windows of a picture by which one finds the same thing in another picture. */
export interface Samples {
  x: Int32Array;
  y: Int32Array;
  /** A number for what is in it. */
  print: Int32Array;
  count: number;
}

/** How much there is to see in each part of a picture. */
export interface Worth {
  cols: number;
  rows: number;
  /** All corners above and to the left. */
  sums: Uint32Array;
}

/** Goes through a picture once, and remembers a few windows and how many corners there are where. */
export function survey({ px, width, height }: Side): { samples: Samples; worth: Worth } {
  const [cols, rows] = [Math.floor(width / GRID), Math.floor(height / GRID)];
  const sums = new Uint32Array((cols + 1) * (rows + 1));
  const [DOWN, ACROSS, MIX] = [0x01000193, 0x9e3779b1, 0x2c1b3c6d];
  let [out, off] = [1, 1];
  for (let k = 1; k < WINDOW; k++) [out, off] = [Math.imul(out, DOWN), Math.imul(off, ACROSS)];
  let samples: Samples = { x: new Int32Array(1 << 14), y: new Int32Array(1 << 14), print: new Int32Array(1 << 14), count: 0 };
  // Sums over the last rows, so that a window costs no more than a pixel.
  const [down, seen] = [new Int32Array(width), new Int32Array(width)];
  const lines = Array.from({ length: WINDOW }, () => new Int32Array(width));
  const corners = Array.from({ length: WINDOW }, () => new Uint8Array(width));
  const squares = new Uint32Array(cols);
  const last = width - WINDOW;
  for (let y = 0; y < height; y++) {
    const at = y * width;
    const below = y + 1 < height ? width : 0;
    const [line, corner] = [lines[y % WINDOW], corners[y % WINDOW]];
    let hash = 0;
    let count = 0;
    for (let x = width - 1; x >= 0; x--) {
      const v = px[at + x];
      const isCorner = x + 1 < width && v !== px[at + x + 1] && v !== px[at + x + below] ? 1 : 0;
      if (isCorner && x < cols * GRID) squares[x >> 2]++;
      if (x + WINDOW < width) {
        const w = px[at + x + WINDOW];
        hash = (hash - Math.imul(Math.imul(w ^ (w >>> 15), MIX), off)) | 0;
        count -= x + WINDOW + 1 < width && w !== px[at + x + WINDOW + 1] && w !== px[at + x + WINDOW + below] ? 1 : 0;
      }
      hash = (Math.imul(hash, ACROSS) + Math.imul(v ^ (v >>> 15), MIX)) | 0;
      count += isCorner;
      if (x > last) continue;
      down[x] = (Math.imul((down[x] - Math.imul(line[x], out)) | 0, DOWN) + hash) | 0;
      seen[x] += count - corner[x];
      line[x] = hash;
      corner[x] = count;
      if (y < WINDOW - 1 || seen[x] < LEAST) continue;
      let print = Math.imul(down[x] ^ (down[x] >>> 16), 0x45d9f3b);
      print ^= print >>> 15;
      if ((print & (RARE - 1)) !== 0) continue;
      if (samples.count === samples.x.length) samples = { x: twice(samples.x), y: twice(samples.y), print: twice(samples.print), count: samples.count };
      samples.x[samples.count] = x;
      samples.y[samples.count] = y - WINDOW + 1;
      samples.print[samples.count++] = down[x];
    }
    if (y % GRID !== GRID - 1 || y >> 2 >= rows) continue;
    const r = y >> 2;
    let sum = 0;
    for (let c = 0; c < cols; c++) {
      // A photo has corners everywhere. It is not worth more than a text because of that.
      sum += Math.min(4, squares[c]);
      sums[(r + 1) * (cols + 1) + c + 1] = sums[r * (cols + 1) + c + 1] + sum;
    }
    squares.fill(0);
  }
  return { samples, worth: { cols, rows, sums } };
}

/**
 * Large shapes, such as empty boxes or very large letters, have so few corners that no window of them is remembered. But every row at
 * which something begins or ends is different from the one above it. So these are samples as well, each of them as wide as the box.
 */
export function rowsOf({ px, width }: Side, { x, y, w, h }: Rect): Samples {
  const samples: Samples = { x: new Int32Array(h).fill(x), y: new Int32Array(h), print: new Int32Array(h), count: 0 };
  let last = 0;
  for (let row = y; row < y + h; row++) {
    let print = 0;
    for (let i = row * width + x, stop = i + w; i < stop; i++) print = (Math.imul(print, 0x01000193) + px[i]) | 0;
    if (row > y && print !== last) [samples.y[samples.count], samples.print[samples.count++]] = [row, (Math.imul(last, 31) + print) | 0];
    last = print;
  }
  return samples;
}

function twice(list: Int32Array): Int32Array {
  const more = new Int32Array(list.length * 2);
  more.set(list);
  return more;
}
