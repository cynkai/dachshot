import { type Area, areasOf, components, tall, wide } from './patch.ts';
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
  const line = width * 4;
  for (let y = 0; y < rows * cell; y++) {
    const below = y + 1 < height ? line : 0;
    let i = Math.floor(y / cell) * cols;
    for (let x = 0, p = y * line, within = 0; x < cols * cell; x++, p += 4) {
      if (busy[i] === 0) {
        const right = x + 1 < width ? 4 : 0;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        if (Math.abs(data[p + right] - r) > FLAT || Math.abs(data[p + below] - r) > FLAT || Math.abs(data[p + right + 1] - g) > FLAT || Math.abs(data[p + below + 1] - g) > FLAT || Math.abs(data[p + right + 2] - b) > FLAT || Math.abs(data[p + below + 2] - b) > FLAT) busy[i] = 1;
      }
      if (++within === cell) {
        within = 0;
        i++;
      }
    }
  }
  const all = new Uint8Array(busy.length).fill(1);
  const small: Area[] = [];
  for (const area of areasOf(busy, 0, cols, rows, 0)) {
    if (wide(area) >= vast || tall(area) >= vast) fillRuns(all, area.runs);
    // The inside of a letter is too small to matter.
    else if (area.count > 12) small.push(area);
  }
  const color = (i: number): number => (Math.floor(i / cols) * width + (i % cols)) * cell * 4;
  const isLike = (i: number, own: number): boolean => Math.abs(data[color(i)] - data[own]) <= FLAT && Math.abs(data[color(i) + 1] - data[own + 1]) <= FLAT && Math.abs(data[color(i) + 2] - data[own + 2]) <= FLAT;
  const others = all.slice();
  let changed = 0;
  for (const { x0, y0, x1, y1, count, runs } of small) {
    const middle = (runs.length >> 2) * 2;
    const own = color((runs[middle] + runs[middle + 1]) >> 1);
    const [x, y] = [(x0 + x1) >> 1, (y0 + y1) >> 1];
    /** Whether the closest large area in one direction has the same colour. */
    const isSame = (dx: number, dy: number): boolean => {
      let [col, row] = [dx > 0 ? x1 : dx < 0 ? x0 - 1 : x, dy > 0 ? y1 : dy < 0 ? y0 - 1 : y];
      for (let k = 0; k < vast / 3 && col >= 0 && row >= 0 && col < cols && row < rows; k++, col += dx, row += dy) if (!all[row * cols + col]) return isLike(row * cols + col, own);
      return false;
    };
    if (!isSame(1, 0) && !isSame(-1, 0) && !isSame(0, 1) && !isSame(0, -1)) continue;
    changed += count;
    fillRuns(others, runs);
  }
  return changed > 0 ? [all, others] : [all];
}

/** Clears all cells in some parts of rows. */
function fillRuns(cells: Uint8Array, runs: number[]): void {
  for (let k = 0; k < runs.length; k += 2) for (let i = runs[k]; i < runs[k + 1]; i++) cells[i] = 0;
}

/**
 * Leaves out everything that is as thin as a line: a cell stays if it is in a square of marked cells,
 * `reach` cells to every side of its middle.
 */
export function withoutLines(cells: Uint8Array, cols: number, rows: number, reach = 2): Uint8Array {
  const size = 2 * reach + 1;
  /** The middles of all such squares, and later everything that is no further away from one on the same row. */
  const near = new Uint8Array(cells.length);
  const down = new Uint16Array(cols);
  for (let y = 0, i = 0; y < rows; y++) {
    let across = 0;
    for (let x = 0; x < cols; x++, i++) {
      across = cells[i] === 0 ? 0 : across + 1;
      if (x < size - 1) continue;
      const middle = x - reach;
      down[middle] = across >= size ? down[middle] + 1 : 0;
      if (down[middle] >= size) near[i - reach - reach * cols] = 1;
    }
  }
  for (let y = 0; y < rows; y++) {
    let last = -1;
    // Backwards at first, because what is marked on the way must not count as a middle.
    for (let x = cols - 1, i = (y + 1) * cols - 1, next = cols + size; x >= 0; x--, i--) {
      if (near[i] === 1) next = x;
      else if (next - x <= reach) near[i] = 2;
    }
    for (let x = 0, i = y * cols; x < cols; x++, i++) {
      if (near[i] === 1) last = x;
      else if (last >= 0 && x - last <= reach) near[i] = 2;
    }
  }
  const out = new Uint8Array(cells.length);
  const until = new Int32Array(cols).fill(-1);
  for (let y = -reach, i = -reach * cols; y < rows; y++) {
    const ahead = y + reach < rows ? reach * cols : -1;
    for (let x = 0; x < cols; x++, i++) {
      if (ahead >= 0 && near[i + ahead] !== 0) until[x] = y + 2 * reach;
      if (y >= 0 && y <= until[x] && cells[i] !== 0) out[i] = 1;
    }
  }
  return out;
}
