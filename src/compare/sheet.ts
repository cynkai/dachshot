import type { Rect } from '../core/plan.ts';
import type { Pixels } from '../core/types.ts';

/** What is known about a pixel: nobody has looked at it yet. */
export const UNKNOWN = 0;
/** It is in the other picture as well, wherever that is. */
export const SAME = 1;
/** It has the colour of something beside it that is the same, so there is nothing on it. */
export const PAPER = 2;
export const CHANGED = 3;
/** Everything there looks as if it was drawn a fraction of a pixel further. */
export const SLIGHT = 4;
/** There is nothing on it either, but colours go over into others more slowly or faster than before, because there is more or less room for that. */
export const STRETCHED = 5;

/** Colours look the same if their red, green and blue differ by no more than this. */
export const TOLERANCE = 3;

export function isNear(p: number, q: number, tolerance = TOLERANCE): boolean {
  if (p === q) return true;
  return Math.abs((p & 255) - (q & 255)) <= tolerance && Math.abs(((p >> 8) & 255) - ((q >> 8) & 255)) <= tolerance && Math.abs(((p >> 16) & 255) - ((q >> 16) & 255)) <= tolerance;
}

/** Slow gradients never change more than this from one pixel to the next one. */
export const SLOW = 5;

/** One of the two pictures, and what is known about it. */
export interface Side {
  /** One number for every pixel. */
  px: Uint32Array;
  width: number;
  height: number;
  state: Uint8Array;
  /** Which shift leads from here to the same thing in the other picture. 0 where nobody knows. */
  by: Uint16Array;
  squares: Squares;
}

/** What has been found out about each square of `TILE` pixels. */
interface Squares {
  cols: number;
  rows: number;
  /** How many pixels are the same as one beside them. It is only counted when somebody needs it. */
  same: Uint8Array | null;
  /** 0 until somebody has asked, then 1 if it is plain, or else 2. */
  plain: Uint8Array;
}

/** How far something has moved from the first picture to the second one. */
export interface Shift {
  dx: number;
  dy: number;
  /** The one that this one is only a pixel or so beside. */
  base: number;
  /** Whether it is about words of a text that has changed: they go where there is room for them. */
  isFlow: boolean;
}

/** More of them than fit into two bytes are never needed. */
const MOST = 65_000;
const FAR = 0x4000000;

export const keyOf = (dx: number, dy: number): number => dx * FAR + dy;
export function shiftOf(key: number): [number, number] {
  const dx = Math.round(key / FAR);
  return [dx, key - dx * FAR];
}

/** Two pictures that are compared. */
export class Sheet {
  readonly before: Side;
  readonly after: Side;
  readonly shifts: Shift[] = [{ dx: 0, dy: 0, base: 0, isFlow: false }];
  private readonly known = new Map<number, number>();
  private readonly flows = new Map<number, number>();

  constructor(before: Pixels, after: Pixels) {
    this.before = sideOf(before);
    this.after = sideOf(after);
  }

  /** The number of a shift. 0 if there are too many. */
  shift(dx: number, dy: number, base?: number, isFlow = false): number {
    const list = isFlow ? this.flows : this.known;
    const key = keyOf(dx, dy);
    let at = list.get(key);
    if (at === undefined) {
      at = this.shifts.length;
      if (at > MOST) return 0;
      this.shifts.push({ dx, dy, base: base ?? at, isFlow });
      list.set(key, at);
    }
    return at;
  }

  /** Whether there is the edge of something that is known. Empty paper is the same everywhere, and so is a slow gradient, so they do not tell how they have moved. */
  isThing({ px, by, width }: Side, i: number): boolean {
    const own = by[i];
    if (own === 0) return false;
    const { shifts } = this;
    const isEdge = (to: number): boolean => to < px.length && !isNear(px[to], px[i]) && by[to] > 0 && shifts[by[to]].base === shifts[own].base;
    return isEdge(i + 1) || isEdge(i + width);
  }
}

/** Pixels along each side of the squares that are looked at one by one. */
export const TILE = 8;
/** Around letters and lines, this share of the pixels at least is the same as the one beside it. In photos, it is much less. */
const FLAT = 0.6;

export const NEXT = [[0, 1], [0, -1], [1, 0], [-1, 0]] as const;

/** Whether the square around a pixel is where letters, lines and plain areas are, not in a photo or at the edge of one. */
export function isPlain(side: Side, x: number, y: number): boolean {
  const { cols, plain } = side.squares;
  const [col, row] = [Math.floor(x / TILE), Math.floor(y / TILE)];
  const at = row * cols + col;
  plain[at] ||= isFlat(side, col, row) && NEXT.every(([c, r]) => isFlat(side, col + c, row + r)) ? 1 : 2;
  return plain[at] === 1;
}

/** Whether there are more pixels with the colour of one beside them than in a photo, in a square and in those around it. */
function isFlat(side: Side, col: number, row: number): boolean {
  const { width, height, squares } = side;
  squares.same ??= countSame(side);
  let same = 0;
  for (let r = Math.max(0, row - 1); r <= Math.min(squares.rows - 1, row + 1); r++) for (let c = Math.max(0, col - 1); c <= Math.min(squares.cols - 1, col + 1); c++) same += squares.same[r * squares.cols + c];
  // In the first row and the first column, there is nothing to compare with.
  const [wide, high] = [[col, width], [row, height]].map(([at, most]) => Math.min(most, (at + 2) * TILE) - Math.max(1, (at - 1) * TILE));
  return same >= wide * high * FLAT;
}

function countSame({ px, width, height, squares: { cols, rows } }: Side): Uint8Array {
  const same = new Uint8Array(cols * rows);
  for (let y = 1; y < height; y++) for (let x = 1, i = y * width + 1, row = Math.floor(y / TILE) * cols; x < width; x++, i++) if (px[i] === px[i - 1] || px[i] === px[i - width]) same[row + Math.floor(x / TILE)]++;
  return same;
}

function sideOf({ width, height, data }: Pixels): Side {
  const count = width * height;
  // Windows can have see-through corners. White is what is below them.
  let isClear = false;
  for (let i = 3; i < count * 4 && !isClear; i += 4) isClear = data[i] !== 255;
  const own = isClear || data.byteOffset % 4 !== 0 ? data.slice(0, count * 4) : data;
  if (isClear) {
    for (let i = 0; i < own.length; i += 4) {
      const alpha = own[i + 3];
      for (let k = 0; k < 3; k++) own[i + k] = (own[i + k] * alpha + 255 * (255 - alpha)) / 255;
      own[i + 3] = 255;
    }
  }
  const [cols, rows] = [Math.ceil(width / TILE), Math.ceil(height / TILE)];
  return { px: new Uint32Array(own.buffer, own.byteOffset, count), width, height, state: new Uint8Array(count), by: new Uint16Array(count), squares: { cols, rows, same: null, plain: new Uint8Array(cols * rows) } };
}

export const between = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });

/** The smallest box around all of them. There can be more than a function takes at once. */
export function around(all: Rect[]): Rect {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y, w, h } of all) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x + w), Math.max(y1, y + h)];
  return between(x0, y0, x1, y1);
}

/** Whether two boxes overlap or touch, or are less than `gap` pixels apart. */
export const meets = (p: Rect, q: Rect, gap = 0): boolean => p.x <= q.x + q.w + gap && q.x <= p.x + p.w + gap && p.y <= q.y + q.h + gap && q.y <= p.y + p.h + gap;
