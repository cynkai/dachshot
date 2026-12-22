import { type Box, components, tall, wide } from './patch.ts';
import type { Pixels } from './types.ts';

/** Colours that differ by less than this are the same. */
const FLAT = 10;
/** An area of one colour is the ground on which something stands if it is at least this wide or high, as a part of the width of a phone. */
const VAST = 0.26;
/** Half the width of the lines in a drawing. */
const THIN = 0.0045;
/** How large a small picture can be, as a part of the width of a phone. */
const SMALLEST = 0.05;
const LARGEST = 0.2;

/** A pixel that differs by more than this from what is around a thing belongs to it. So much of its middle has to, or it is only an outline. */
const PAINTED = 14;
const SHOWS = 0.35;

/** Something that is about as wide as it is high. */
export interface Square {
  x: number;
  y: number;
  size: number;
}

/** Something that could be a picture in front of a background of the same colour as the page, so that its square cannot be seen. */
export interface Thing {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The narrowest thing of that kind, as a part of its longer side. */
const NARROW = 0.4;

/**
 * Finds everything on a screenshot that has the shape and the size of a profile picture, wherever it
 * stands. Whatever does not belong to a large area of one colour stands on one: letters, lines and
 * pictures. Letters and lines are thin, and most other things are not square.
 */
export function findSquares(pixels: Pixels, phone: number, from = 0, to = pixels.height): { squares: Square[]; others: Thing[] } {
  const cell = Math.max(1, Math.round(phone / 540));
  const [cols, rows] = [Math.floor(pixels.width / cell), Math.floor(pixels.height / cell)];
  const found: Square[] = [];
  const others: Thing[] = [];
  const thin = Math.max(2, Math.round((phone / cell) * THIN));
  // What touches a bar goes on behind it, so nobody knows how large it is.
  const [first, last] = [from > 0 ? from + 2 * cell : 0, to < pixels.height ? to - 2 * cell : pixels.height];
  // Within a drawing on a wallpaper, one sees the wallpaper. Within a picture, one can see the same colour as around it.
  for (const things of offGround(pixels, cell, cols, rows, (phone / cell) * VAST)) {
    for (const box of components(withoutLines(things, cols, rows, thin), cols, rows)) {
      const [w, h] = [wide(box) * cell, tall(box) * cell];
      const [x, y, size] = [box.x0 * cell, box.y0 * cell, Math.max(w, h)];
      if (size < phone * SMALLEST || size > phone * LARGEST || y < first || y + h > last) continue;
      // A circle fills about four fifths of the square around it.
      if (w / h < 0.84 || w / h > 1.19 || box.filled < 0.68) {
        if (Math.min(w, h) > size * NARROW) others.push({ x, y, w, h });
        continue;
      }
      const square = { x, y, size };
      const isKnown = found.some((other) => Math.abs(other.x - square.x) < square.size * 0.3 && Math.abs(other.y - square.y) < square.size * 0.3);
      if (!isKnown && !isOutline(pixels, square)) found.push(square);
    }
  }
  return { squares: found, others };
}

/** Whether one sees what is behind a thing, as with a drawing on a wallpaper or a button that is just a line around a sign. */
function isOutline({ width, height, data }: Pixels, { x, y, size }: Square): boolean {
  const [left, right] = [Math.max(0, x - 3), Math.min(width - 1, x + size + 2)];
  const beside: number[][] = [[], [], []];
  const [first, last] = [y + Math.round(size * 0.3), Math.min(height, y + Math.round(size * 0.7))];
  for (let row = first; row < last; row++) for (const col of [left, right]) beside.forEach((list, c) => list.push(data[(row * width + col) * 4 + c]));
  const ground = beside.map((list) => list.sort((a, b) => a - b)[list.length >> 1]);
  let [count, painted] = [0, 0];
  for (let row = y + Math.round(size * 0.15); row < Math.min(height, y + size * 0.85); row += 2) {
    for (let col = x + Math.round(size * 0.15); col < Math.min(width, x + size * 0.85); col += 2, count++) {
      if (ground.some((v, c) => Math.abs(data[(row * width + col) * 4 + c] - v) > PAINTED)) painted++;
    }
  }
  return painted < count * SHOWS;
}

/**
 * Marks all cells that do not belong to an area of one colour that is wide or high enough. The second
 * time, smaller areas are left out as well if they have the same colour as what is around them.
 */
function offGround({ width, height, data }: Pixels, cell: number, cols: number, rows: number, vast: number): Uint8Array[] {
  const busy = new Uint8Array(cols * rows);
  for (let y = 0; y < rows * cell; y++) {
    const row = Math.floor(y / cell) * cols;
    const below = y + 1 < height ? width * 4 : 0;
    for (let x = 0, p = y * width * 4; x < cols * cell; x++, p += 4) {
      const i = row + Math.floor(x / cell);
      if (busy[i]) continue;
      const right = x + 1 < width ? 4 : 0;
      for (let c = 0; c < 3; c++) {
        const [a, b] = [data[p + right + c] - data[p + c], data[p + below + c] - data[p + c]];
        if (a > FLAT || a < -FLAT || b > FLAT || b < -FLAT) busy[i] = 1;
      }
    }
  }
  const all = new Uint8Array(busy.length).fill(1);
  const small: { box: Box; cells: Uint32Array }[] = [];
  const seen = busy.slice();
  const area = new Uint32Array(busy.length);
  for (let start = 0; start < busy.length; start++) {
    if (seen[start]) continue;
    const box: Box = { x0: cols, y0: rows, x1: 0, y1: 0 };
    let count = 1;
    area[0] = start;
    seen[start] = 1;
    for (let k = 0; k < count; k++) {
      const i = area[k];
      const x = i % cols;
      const y = (i - x) / cols;
      box.x0 = Math.min(box.x0, x);
      box.x1 = Math.max(box.x1, x + 1);
      box.y0 = Math.min(box.y0, y);
      box.y1 = Math.max(box.y1, y + 1);
      if (x > 0 && !seen[i - 1]) (seen[i - 1] = 1), (area[count++] = i - 1);
      if (x < cols - 1 && !seen[i + 1]) (seen[i + 1] = 1), (area[count++] = i + 1);
      if (y > 0 && !seen[i - cols]) (seen[i - cols] = 1), (area[count++] = i - cols);
      if (y < rows - 1 && !seen[i + cols]) (seen[i + cols] = 1), (area[count++] = i + cols);
    }
    if (wide(box) >= vast || tall(box) >= vast) for (let k = 0; k < count; k++) all[area[k]] = 0;
    // The inside of a letter is too small to matter.
    else if (count > 12) small.push({ box, cells: area.slice(0, count) });
  }
  const others = all.slice();
  for (const { box, cells } of small) {
    const color = (i: number): number => (Math.floor(i / cols) * width + (i % cols)) * cell * 4;
    const own = color(cells[cells.length >> 1]);
    const [x, y] = [(box.x0 + box.x1) >> 1, (box.y0 + box.y1) >> 1];
    /** The closest cell in one direction that belongs to a large area. */
    const next = (dx: number, dy: number): number | null => {
      let [col, row] = [dx > 0 ? box.x1 : dx < 0 ? box.x0 - 1 : x, dy > 0 ? box.y1 : dy < 0 ? box.y0 - 1 : y];
      for (let k = 0; k < vast / 3 && col >= 0 && row >= 0 && col < cols && row < rows; k++, col += dx, row += dy) if (!all[row * cols + col]) return row * cols + col;
      return null;
    };
    const isSame = [next(1, 0), next(-1, 0), next(0, 1), next(0, -1)].some((i) => i !== null && [0, 1, 2].every((c) => Math.abs(data[color(i) + c] - data[own + c]) <= FLAT));
    if (isSame) for (const i of cells) others[i] = 0;
  }
  return small.length > 0 ? [all, others] : [all];
}

/** Leaves out everything that is as thin as a line. */
export function withoutLines(cells: Uint8Array, cols: number, rows: number, reach = 2): Uint8Array {
  /** Marks every cell around which at least so many others are marked. */
  const around = (marked: Uint8Array, least: number): Uint8Array => {
    const width = cols + 1;
    const sums = new Uint32Array(width * (rows + 1));
    for (let row = 0; row < rows; row++) {
      let line = 0;
      for (let col = 0; col < cols; col++) {
        line += marked[row * cols + col];
        sums[(row + 1) * width + col + 1] = sums[row * width + col + 1] + line;
      }
    }
    const out = new Uint8Array(cells.length);
    for (let row = 0; row < rows; row++) {
      const [y0, y1] = [Math.max(0, row - reach) * width, Math.min(rows, row + reach + 1) * width];
      for (let col = 0; col < cols; col++) {
        if (!cells[row * cols + col]) continue;
        const [x0, x1] = [Math.max(0, col - reach), Math.min(cols, col + reach + 1)];
        if (sums[y1 + x1] - sums[y0 + x1] - sums[y1 + x0] + sums[y0 + x0] >= least) out[row * cols + col] = 1;
      }
    }
    return out;
  };
  return around(around(cells, (2 * reach + 1) ** 2), 1);
}
