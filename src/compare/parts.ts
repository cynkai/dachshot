import type { Rect } from '../core/plan.ts';
import { GRID, rowsOf, type Samples, survey, WINDOW, type Worth } from './samples.ts';
import { between, isNear, keyOf, SAME, type Sheet, type Side, shiftOf } from './sheet.ts';

/** A part of the first picture, and what stands there in the second one. */
export interface Pair {
  before: Rect;
  after: Rect;
}

/** How many of the most likely shifts are looked at closely. */
const TRIES = 10;
/** So many corners are needed to believe that something has moved in another way than what is beside it. If things are drawn larger, they have more of them. */
const FEW = 80;
/** What can be found more often than this tells nothing. */
const OFTEN = 6;
/** With fewer samples than this, it is only a chance if there is one of everything. */
const ENOUGH = 50;
/** Lengths on a page are rarely whole pixels, so everything can be a pixel higher or lower than what is above it. */
const JITTER = 1;
/** So many of the pixels of a tile can be a little off, and by how much. */
const FADED = { share: 1 / 8, most: 64 };

interface Task {
  pair: Pair;
  /** Samples that may be in it. */
  before: Int32Array;
  after: Int32Array;
}

interface Part {
  box: Rect;
  /** Corners in it. */
  weight: number;
  /** Pixels along each side of the tiles that it is made of. */
  size: number;
}

/**
 * Finds what is the same in both pictures, wherever it has moved to: first the largest rectangle that can be found
 * anywhere, then the largest one on each side of it, and so on. The parts between two rectangles stay together.
 */
export function findParts(sheet: Sheet, scale = 1): void {
  const { before, after } = sheet;
  const [a, b] = [survey(before), survey(after)];
  const largest = finder(before, after, b.worth);
  const todo: Task[] = [{ pair: { before: whole(before), after: whole(after) }, before: all(a.samples), after: all(b.samples) }];
  for (let task = todo.pop(); task; task = todo.pop()) {
    const { before: from, after: to } = task.pair;
    if (from.w <= 0 || from.h <= 0 || to.w <= 0 || to.h <= 0) continue;
    const own = { before: within(a.samples, task.before, from), after: within(b.samples, task.after, to) };
    // What has not moved in relation to one of the corners is more likely than anything else.
    const near = new Set<number>();
    for (const dx of [to.x - from.x, to.x + to.w - from.x - from.w]) for (const dy of [to.y - from.y, to.y + to.h - from.y - from.h]) near.add(keyOf(dx, dy));
    let best: (Part & { dx: number; dy: number }) | null = null;
    let most = 0;
    const isSparse = Math.min(own.before.length, own.after.length) < ENOUGH;
    for (const key of new Set([...near, ...likely(a.samples, own.before, b.samples, own.after), ...(isSparse ? byRows(sheet, task.pair) : [])])) {
      const [dx, dy] = shiftOf(key);
      const found = largest(task.pair, dx, dy);
      if (!found || found.weight < (near.has(key) ? 1 : FEW * scale)) continue;
      const value = found.weight * (near.has(key) ? 1.5 : 1);
      if (value > most) [best, most] = [{ ...found, dx, dy }, value];
    }
    if (!best) continue;
    claim(sheet, best, from);
    for (const pair of rest(sheet, task.pair, best.box, best.dx, best.dy)) todo.push({ pair, ...own });
  }
}

const whole = ({ width, height }: Side): Rect => ({ x: 0, y: 0, w: width, h: height });
const all = ({ count }: Samples): Int32Array => Int32Array.from({ length: count }, (_, k) => k);
const within = (samples: Samples, own: Int32Array, { x, y, w, h }: Rect): Int32Array => own.filter((k) => samples.x[k] >= x && samples.y[k] >= y && samples.x[k] + WINDOW <= x + w && samples.y[k] + WINDOW <= y + h);

/** The shifts by which most samples would come to lie on the same ones. */
function likely(a: Samples, before: Int32Array, b: Samples, after: Int32Array): number[] {
  const places = new Map<number, { before: number[]; after: number[] }>();
  for (const k of after) {
    const place = places.get(b.print[k]);
    if (!place) places.set(b.print[k], { before: [], after: [k] });
    else if (place.after.length <= OFTEN) place.after.push(k);
  }
  for (const k of before) {
    const place = places.get(a.print[k]);
    if (place && place.before.length <= OFTEN) place.before.push(k);
  }
  const votes = new Map<number, number>();
  for (const { before: there, after: here } of places.values()) {
    if (there.length === 0 || there.length > OFTEN || here.length > OFTEN) continue;
    const share = 1 / (there.length * here.length);
    for (const i of there) for (const j of here) {
      const key = keyOf(b.x[j] - a.x[i], b.y[j] - a.y[i]);
      votes.set(key, (votes.get(key) ?? 0) + share);
    }
  }
  const found: number[] = [];
  for (const [key] of [...votes].sort((p, q) => q[1] - p[1])) {
    if (found.length === TRIES) break;
    // One of them stands for those that are a pixel higher or lower.
    if (!found.some((other) => Math.abs(other - key) <= JITTER)) found.push(key);
  }
  return found;
}

/** How far most rows of a part have gone up or down, if it still begins or ends where it did to the sides. */
function byRows({ before, after }: Sheet, { before: from, after: to }: Pair): number[] {
  return [...new Set([to.x - from.x, to.x + to.w - from.x - from.w])].flatMap((dx) => {
    const x = Math.max(to.x, from.x + dx);
    const w = Math.min(to.x + to.w, from.x + from.w + dx) - x;
    if (w <= 0) return [];
    const [p, q] = [rowsOf(before, { ...from, x: x - dx, w }), rowsOf(after, { ...to, x, w })];
    return likely(p, all(p), q, all(q));
  });
}

function isTileSame(before: Side, after: Side, x: number, y: number, dx: number, dy: number, size: number): boolean {
  const [p, q] = [before.px, after.px];
  for (let row = y; row < y + size; row++) {
    let j = row * after.width + x;
    let i = (row - dy) * before.width + x - dx;
    for (const stop = j + size; j < stop; i++, j++) if (p[i] !== q[j] && !isNear(p[i], q[j])) return false;
  }
  return true;
}

/** Whether a tile is the same, or would be if a few pixels were a little darker or lighter: dots and round corners begin at fractions of a pixel. */
function isTileAlike(before: Side, after: Side, x: number, y: number, dx: number, dy: number, size: number): boolean {
  const [p, q] = [before.px, after.px];
  let left = size ** 2 * FADED.share;
  for (let row = y; row < y + size; row++) {
    let j = row * after.width + x;
    let i = (row - dy) * before.width + x - dx;
    for (const stop = j + size; j < stop; i++, j++) if (p[i] !== q[j] && !isNear(p[i], q[j]) && (--left < 0 || !isNear(p[i], q[j], FADED.most))) return false;
  }
  return true;
}

/** Looks for the rectangle with the most in it that is the same if everything has moved by `dx` and `dy`. */
function finder(before: Side, after: Side, { cols, rows, sums }: Worth): (pair: Pair, dx: number, dy: number) => Part | null {
  const worth = (c0: number, c1: number, r0: number, r1: number): number => sums[r1 * (cols + 1) + c1] - sums[r0 * (cols + 1) + c1] - sums[r1 * (cols + 1) + c0] + sums[r0 * (cols + 1) + c0];
  // How many tiles in a row are the same above each place, and the rectangles that are still growing.
  const [heights, tall, starts] = [new Int32Array(cols + 2), new Int32Array(cols + 2), new Int32Array(cols + 2)];
  return ({ before: from, after: to }, dx, dy) => {
    const [x0, x1] = [Math.max(to.x, from.x + dx), Math.min(to.x + to.w, from.x + from.w + dx)];
    const [y0, y1] = [Math.max(to.y, from.y + dy), Math.min(to.y + to.h, from.y + from.h + dy)];
    const size = Math.min(x1 - x0, y1 - y0) < 48 ? 4 : 8;
    const step = size / GRID;
    const [left, right] = [Math.ceil(x0 / size), Math.min(Math.floor(cols / step), Math.floor(x1 / size))];
    const [top, end] = [Math.ceil(y0 / size), Math.min(Math.floor(rows / step), Math.floor(y1 / size))];
    if (left >= right || top >= end || worth(left * step, right * step, top * step, end * step) === 0) return null;
    heights.fill(0, left, right + 1);
    let best: Part | null = null;
    for (let r = top; r < end; r++) {
      const y = r * size;
      const [canUp, canDown] = [y - dy - JITTER >= from.y, y + size - dy + JITTER <= from.y + from.h];
      let open = 0;
      for (let c = left; c <= right; c++) {
        const x = c * size;
        const isSame = c < right && (isTileAlike(before, after, x, y, dx, dy, size) || (canUp && isTileAlike(before, after, x, y, dx, dy + JITTER, size)) || (canDown && isTileAlike(before, after, x, y, dx, dy - JITTER, size)));
        const high = isSame ? heights[c] + 1 : 0;
        heights[c] = high;
        let start = c;
        while (open > 0 && tall[open - 1] > high) {
          open--;
          start = starts[open];
          const weight = worth(start * step, c * step, (r + 1 - tall[open]) * step, (r + 1) * step);
          if (weight > (best?.weight ?? 0)) best = { box: { x: start * size, y: (r + 1 - tall[open]) * size, w: (c - start) * size, h: tall[open] * size }, weight, size };
        }
        if (high > 0 && (open === 0 || tall[open - 1] < high)) {
          tall[open] = high;
          starts[open++] = start;
        }
      }
    }
    return best;
  };
}

/** Writes down that a rectangle is the same. Each of its tiles can be a pixel higher or lower, like the one above it. */
function claim(sheet: Sheet, { box: { x, y, w, h }, size, dx, dy }: Part & { dx: number; dy: number }, from: Rect): void {
  const { before, after } = sheet;
  const base = sheet.shift(dx, dy);
  const tries = [base, sheet.shift(dx, dy + JITTER, base), sheet.shift(dx, dy - JITTER, base)];
  let above = new Uint8Array(w / size);
  for (let r = y; r < y + h; r += size) {
    const own = new Uint8Array(w / size);
    for (let c = x, k = 0; c < x + w; c += size, k++) {
      const which = [above[k], 0, 1, 2].find((n) => {
        const shift = sheet.shifts[tries[n]];
        return r - shift.dy >= from.y && r + size - shift.dy <= from.y + from.h && isTileSame(before, after, c, r, dx, shift.dy, size);
      });
      if (which === undefined) continue;
      own[k] = which;
      for (let row = r; row < r + size; row++) {
        const [j, i] = [row * after.width + c, (row - sheet.shifts[tries[which]].dy) * before.width + c - dx];
        for (const [side, at] of [[after, j], [before, i]] as const) {
          side.state.fill(SAME, at, at + size);
          side.by.fill(tries[which], at, at + size);
        }
      }
    }
    above = own;
  }
}

/** The parts around a rectangle, cut in the way that cuts less in two. */
function rest({ before, after }: Sheet, { before: from, after: to }: Pair, { x, y, w, h }: Rect, dx: number, dy: number): Pair[] {
  const [ax, ay] = [x - dx, y - dy];
  const [fx, fy, tx, ty] = [from.x + from.w, from.y + from.h, to.x + to.w, to.y + to.h];
  const down = crossings(before, ax, from.y, from.h, false) + crossings(before, ax + w, from.y, from.h, false) + crossings(after, x, to.y, to.h, false) + crossings(after, x + w, to.y, to.h, false);
  const across = crossings(before, from.x, ay, from.w, true) + crossings(before, from.x, ay + h, from.w, true) + crossings(after, to.x, y, to.w, true) + crossings(after, to.x, y + h, to.w, true);
  if (across < down) {
    return [
      { before: between(from.x, from.y, fx, ay), after: between(to.x, to.y, tx, y) },
      { before: between(from.x, ay + h, fx, fy), after: between(to.x, y + h, tx, ty) },
      { before: between(from.x, ay, ax, ay + h), after: between(to.x, y, x, y + h) },
      { before: between(ax + w, ay, fx, ay + h), after: between(x + w, y, tx, y + h) },
    ];
  }
  return [
    { before: between(from.x, from.y, ax, fy), after: between(to.x, to.y, x, ty) },
    { before: between(ax + w, from.y, fx, fy), after: between(x + w, to.y, tx, ty) },
    { before: between(ax, from.y, ax + w, ay), after: between(x, to.y, x + w, y) },
    { before: between(ax, ay + h, ax + w, fy), after: between(x, y + h, x + w, ty) },
  ];
}

/** How many things would be cut in two along a line. */
function crossings({ px, width, height }: Side, x: number, y: number, count: number, isRow: boolean): number {
  if (x < 0 || y < 0 || (isRow ? y === 0 || y >= height : x === 0 || x >= width)) return 0;
  const [next, back] = isRow ? [1, width] : [width, 1];
  let n = 0;
  // Where something begins or ends on both sides of the line.
  for (let k = 1, i = y * width + x; k < count; k++, i += next) if (!isNear(px[i], px[i + next], 12) && !isNear(px[i - back], px[i - back + next], 12)) n++;
  return n;
}
