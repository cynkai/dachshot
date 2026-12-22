import type { Pixels, Strip } from './types.ts';

const TARGET_COLS = 360;

/** Number of source columns that are averaged into one strip column. */
export function columnGroup(width: number): number {
  return Math.max(1, Math.round(width / TARGET_COLS));
}

export function toStrip(image: Pixels, group = columnGroup(image.width)): Strip {
  const { width, height, data } = image;
  const cols = Math.max(1, Math.floor(width / group));
  const out = new Uint8Array(cols * height);
  // Rec. 601 weights scaled to 1<<16, folded with the average over `group` columns.
  const scale = 65536 / group;
  const wr = Math.round(0.299 * scale);
  const wg = Math.round(0.587 * scale);
  const wb = Math.round(0.114 * scale);
  for (let y = 0; y < height; y++) {
    let p = y * width * 4;
    let o = y * cols;
    for (let c = 0; c < cols; c++) {
      let sum = 32768;
      for (let g = 0; g < group; g++, p += 4) {
        sum += wr * data[p] + wg * data[p + 1] + wb * data[p + 2];
      }
      const v = sum >>> 16;
      out[o++] = v > 255 ? 255 : v;
    }
  }
  return { cols, rows: height, group, data: out };
}

/** The width most images have. Of several equally common ones, the largest. */
export function commonWidth(widths: number[]): number {
  const counts = new Map<number, number>();
  for (const w of widths) counts.set(w, (counts.get(w) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}
