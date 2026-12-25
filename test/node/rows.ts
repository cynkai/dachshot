import type { Pixels } from '../../src/core/types.ts';

const WORDS = 'walk dog park long leash river bridge morning coffee bench friend sun rain paw tail nap treat ball run slow'.split(' ');
const BITS = 8;

/** A line of text whose words depend on a number only. */
function words(k: number, count: number): string {
  return Array.from({ length: count }, (_, i) => WORDS[(k * 31 + i * i * 7 + (k >> 2) * i) % WORDS.length]).join(' ');
}

/**
 * A page with rows of the same height. At the left of every row, squares in black and white say which one it is.
 * So it can be read off a picture of the page whether anything is missing, or there twice.
 */
export function rowsPage(count: number, high = 64, around = (rows: string): string => rows, style = ''): string {
  const rows = Array.from({ length: count }, (_, k) => {
    const bits = Array.from({ length: BITS }, (_, b) => `<i class="${(k >> b) & 1 ? 'on' : ''}"></i>`).join('');
    return `<div class="row"><b>${bits}</b><span>${k + 1}. ${words(k, 5 + ((k * 7) % 12))}</span></div>`;
  }).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Rows</title><style>
*{box-sizing:border-box}body{margin:0;font:16px/1.4 sans-serif;color:#222}
.row{height:${high}px;display:flex;gap:12px;align-items:center;overflow:hidden;background:#fff}.row:nth-child(even){background:#eef2f7}
.row b{flex:none;display:flex;height:${Math.round(high / 2)}px;border:solid #f0f;border-width:0 6px}.row i{width:8px;background:#fff}.row i.on{background:#000}
${style}</style><body>${around(rows)}`;
}

/** How many of the pictures with 40 x 40 pixels can be seen that are on some of the pages. */
export function picturesOn({ data }: Pixels): number {
  let there = 0;
  for (let p = 0; p < data.length; p += 4) if (data[p] === 0xbb && data[p + 1] === 0x88 && data[p + 2] === 0xee) there++;
  return there / 40 / 40;
}

/** Reads off a picture which rows are on it, from top to bottom, and how many rows of pixels the squares of each take. */
export function rowsOn({ width, height, data }: Pixels): { row: number; high: number }[] {
  const found: { row: number; high: number }[] = [];
  const isPink = (p: number): boolean => data[p] > 200 && data[p + 1] < 90 && data[p + 2] > 200;
  let last = -1;
  for (let y = 0; y < height; y++) {
    let row = -1;
    for (let x = 0; x < width * 0.6 && row < 0; x++) {
      if (!isPink((y * width + x) * 4)) continue;
      let from = x;
      while (from < width && isPink((y * width + from) * 4)) from++;
      let to = from;
      while (to < width && !isPink((y * width + to) * 4)) to++;
      if (to >= width) break;
      row = 0;
      for (let b = 0; b < BITS; b++) if (data[(y * width + Math.floor(from + ((b + 0.5) * (to - from)) / BITS)) * 4] < 128) row += 1 << b;
      break;
    }
    if (row >= 0 && last >= 0 && found.at(-1)!.row === row) found.at(-1)!.high++;
    else if (row >= 0) found.push({ row, high: 1 });
    last = row;
  }
  return found;
}
