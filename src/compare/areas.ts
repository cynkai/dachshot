import type { Rect } from '../core/plan.ts';
import { around, between, CHANGED, isNear, meets, type Sheet, type Side } from './sheet.ts';

/** Marks that are so close to each other are one thing, whatever they are. */
const CLOSE = 3;
/** Between words, there is never more room than this. */
const ROOM = 80;
/** Everything that is higher is not a line of text. Then it only belongs to what it touches. */
const TALL = 160;

interface Blob {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** The one that it has become a part of. */
  to: Blob | null;
}

function top(blob: Blob): Blob {
  let up = blob;
  while (up.to) up = up.to;
  // The way is shorter the next time.
  for (let next = blob.to; next && next !== up; next = blob.to) {
    blob.to = up;
    blob = next;
  }
  return up;
}

function join(p: Blob, q: Blob): Blob {
  const [a, b] = [top(p), top(q)];
  if (a === b) return a;
  b.to = a;
  [a.x0, a.y0, a.x1, a.y1] = [Math.min(a.x0, b.x0), Math.min(a.y0, b.y0), Math.max(a.x1, b.x1), Math.max(a.y1, b.y1)];
  return a;
}

/** Boxes around everything that is marked as changed. Words that belong together share one, and so do the lines of a paragraph. */
export function areasOf(side: Side): Rect[] {
  let blobs = marksOf(side);
  // First what is beside each other, then what is below each other. A second time, because lines make other lines longer.
  for (const isAcross of [true, false, true, false]) {
    blobs.sort((p, q) => p.y0 - q.y0);
    for (const [k, blob] of blobs.entries()) {
      for (let n = k + 1; n < blobs.length; n++) {
        const [p, q] = [top(blob), top(blobs[n])];
        if (blobs[n].y0 > p.y1 + ROOM) break;
        if (p !== q && isNext(side, p, q, isAcross)) join(p, q);
      }
    }
    blobs = blobs.filter(({ to }) => !to);
  }
  return blobs.map(({ x0, y0, x1, y1 }) => between(x0, y0, x1, y1));
}

function isNext(side: Side, p: Blob, q: Blob, isAcross: boolean): boolean {
  const small = Math.min(p.y1 - p.y0, q.y1 - q.y0);
  const right = Math.max(p.x0, q.x0) - Math.min(p.x1, q.x1);
  const down = Math.max(p.y0, q.y0) - Math.min(p.y1, q.y1);
  if (right <= 0 && down <= 0) return true;
  const most = small > TALL ? 2 * CLOSE : ROOM;
  if (!isAcross) return right < 0 && down <= Math.min(most, Math.max(CLOSE, small * 1.2));
  if (down >= -small / 2) return false;
  const gap = Math.min(most, Math.max(CLOSE, small * 0.9));
  return right <= gap || isFull(side, between(Math.min(p.x1, q.x1), Math.max(p.y0, q.y0), Math.max(p.x0, q.x0), Math.min(p.y1, q.y1)), gap);
}

/** Whether a line goes on between two parts of it: there may be other words, but no wide gap. */
function isFull({ px, width }: Side, { x, y, w, h }: Rect, gap: number): boolean {
  if (w > 80 * gap || h < 3) return false;
  let empty = 0;
  for (let c = x; c < x + w; c++) {
    const paper = px[y * width + c];
    let isEmpty = true;
    for (let r = y + 1; r < y + h && isEmpty; r++) isEmpty = isNear(px[r * width + c], paper, 24);
    empty = isEmpty ? empty + 1 : 0;
    if (empty > gap) return false;
  }
  return true;
}

/** Marked pixels, with those that are close. */
function marksOf({ state, width }: Side): Blob[] {
  const blobs: Blob[] = [];
  // The last mark in every column.
  const rows = new Int32Array(width).fill(-1000);
  const last: Blob[] = new Array(width);
  for (let at = state.indexOf(CHANGED); at >= 0; ) {
    const x = at % width;
    const y = (at - x) / width;
    let end = x + 1;
    for (let n = end; n < width && n - end < CLOSE; n++) if (state[at + n - x] === CHANGED) end = n + 1;
    let blob: Blob = { x0: x, y0: y, x1: end, y1: y + 1, to: null };
    blobs.push(blob);
    for (let c = Math.max(0, x - CLOSE + 1); c < Math.min(width, end + CLOSE - 1); c++) if (y - rows[c] <= CLOSE) blob = join(last[c], blob);
    for (let c = x; c < end; c++) [rows[c], last[c]] = [y, blob];
    at = state.indexOf(CHANGED, at + end - x);
  }
  return blobs.filter(({ to }) => !to);
}

/** How far away something that is known can be to say where something else would be. */
export const SIGHT = 160;

/** How the next things in each direction have moved, seen from the picture that the box is on. */
export interface Neighbours {
  up: number | null;
  down: number | null;
  left: number | null;
  right: number | null;
  /** How far those above and below it have gone to the side. */
  aside: (number | null)[];
}

export function neighboursOf(sheet: Sheet, isBefore: boolean, box: Rect): Neighbours {
  const [up, down, left, right] = [true, false].flatMap((isRow) => ([-1, 1] as const).map((step) => nextThing(sheet, isBefore, box, isRow, step, SIGHT)));
  return { up: up?.by ?? null, down: down?.by ?? null, left: left?.by ?? null, right: right?.by ?? null, aside: [up?.aside ?? null, down?.aside ?? null] };
}

/** If no more than this share of what stands in a line is known, it only counts if there is no better one. */
const LITTLE = 0.1;

/** Whether the next pixel or the one below has another colour. */
function isEdge({ px, width }: Side, i: number): boolean {
  return !isNear(px[i], px[i + 1] ?? px[i]) || !isNear(px[i], px[i + width] ?? px[i]);
}

/** The next line beside a box, in one direction, on which something is known, and how far that has moved: away from the box or towards it, and to the side. What most of it says counts. */
export function nextThing(sheet: Sheet, isBefore: boolean, { x, y, w, h }: Rect, isRow: boolean, step: 1 | -1, sight: number): { line: number; by: number; aside: number } | null {
  const [side, sign] = isBefore ? [sheet.before, 1] : [sheet.after, -1];
  const [start, from, to] = isRow ? [step < 0 ? y - 1 : y + h, x - 8, x + w + 8] : [step < 0 ? x - 1 : x + w, y - 2, y + h + 2];
  const [end, size] = isRow ? [side.height, side.width] : [side.width, side.height];
  let hint: ReturnType<typeof nextThing> = null;
  for (let line = start, n = 0; line >= 0 && line < end && n < sight; line += step, n++) {
    const votes = new Map<number, number>();
    let unknown = 0;
    for (let k = Math.max(0, from); k < Math.min(size, to); k++) {
      const i = isRow ? line * side.width + k : k * side.width + line;
      if (sheet.isThing(side, i)) votes.set(side.by[i], (votes.get(side.by[i]) ?? 0) + 1);
      else if (side.by[i] === 0 && isEdge(side, i)) unknown++;
    }
    if (votes.size === 0) continue;
    const [[by, most]] = [...votes].sort((p, q) => q[1] - p[1]);
    const { dx, dy } = sheet.shifts[by];
    const thing = isRow ? { line, by: dy * sign, aside: dx * sign } : { line, by: dx * sign, aside: dy * sign };
    // The lines of a table all look the same. So a small part of a new one can be taken for a part of another one.
    if (most >= unknown * LITTLE) return thing;
    hint ??= thing;
  }
  return hint;
}

/** Where on the other picture something would be, from what is known beside it. If there was nothing between, it has no height or no width. */
export function across(sheet: Sheet, isBefore: boolean, box: Rect, { up, down, left, right } = neighboursOf(sheet, isBefore, box)): Rect {
  const { width, height } = isBefore ? sheet.after : sheet.before;
  const { x, y, w, h } = box;
  const clamp = (value: number, low: number, most: number): number => Math.max(low, Math.min(most, value));
  const [x0, y0] = [clamp(x + (left ?? right ?? 0), 0, width), clamp(y + (up ?? down ?? 0), 0, height)];
  return between(x0, y0, clamp(x + w + (right ?? left ?? 0), x0, width), clamp(y + h + (down ?? up ?? 0), y0, height));
}

/** Boxes in both pictures that have to do with each other. */
export interface Group {
  before: Rect[];
  after: Rect[];
}

/** Puts together what is at the same place in relation to everything else. If only `rows` count, it is enough to be at the same height. */
export function groupsOf(sheet: Sheet, onlyRows = false): Group[] {
  const [before, after] = [areasOf(sheet.before), areasOf(sheet.after)];
  const most = Math.max(sheet.before.width, sheet.after.width);
  const place = (isBefore: boolean) => (box: Rect): Rect => ({ ...across(sheet, isBefore, box), ...(onlyRows && { x: 0, w: most }) });
  const [there, back] = [before.map(place(true)), after.map(place(false))];
  const to = Array.from({ length: before.length + after.length }, (_, k) => k);
  const first = (k: number): number => {
    while (to[k] !== k) k = to[k] = to[to[k]];
    return k;
  };
  for (const [i, p] of before.entries()) for (const [j, q] of after.entries()) if (meets(there[i], q) || meets(back[j], p)) to[first(i)] = first(before.length + j);
  const groups = new Map<number, Group>();
  for (const [k, box] of [...before, ...after].entries()) {
    const group = groups.get(first(k)) ?? { before: [], after: [] };
    groups.set(first(k), group);
    (k < before.length ? group.before : group.after).push(box);
  }
  return [...groups.values()];
}

/** The smallest box around all boxes of one picture. */
export const boxOf = (boxes: Rect[]): Rect | null => (boxes.length > 0 ? around(boxes) : null);
