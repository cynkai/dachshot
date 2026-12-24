import type { Area } from './step.ts';
import type { Strip } from './types.ts';

/** How the thumb of a scroll bar has moved from one screen to the next, in rows. */
export interface Pull {
  by: number;
  /**
   * How long the thumb is, if all of it can be seen. It takes as much of its track as the screen shows of the page. That is
   * not so if something is written to the right of it: the mark in a table of contents goes down with the page, but further.
   */
  long: number | null;
}

/** Brightness by which a row has changed, and by which a thumb differs from what is below it, at least. */
const CHANGED = 6;
const CLEAR = 20;
/** Rows that a thumb has at least, that something as thin as a line has, and by which the thumb can seem longer on one of two screens. */
const SHORTEST = 14;
const THIN = 3;
const UNEQUAL = 3;
/** Brightness by which the rows of a thumb can differ, and how many of them can differ by more. The page can shine through it. */
const SHADE = 12;
const UNEVEN = 0.1;
/** Rows at both ends of it that can be round. */
const ROUND = 6;
/** How much fainter anything else has to be on the same columns. */
const FAINTER = 0.5;
/** Columns from the first one that changes, seen from the right, among which a thumb can be. To the right of it, nothing else moves. */
const NEAR = 4;
/** Part of the width after which there can be a scroll bar, and how wide it can be. */
const TRACKS = 0.65;
const WIDEST = 0.06;
/** Part of the width that its track can take to the right of it, and part of the rows on which something is written after that, at least. */
const BESIDE = 0.015;
const WRITTEN = 0.02;
/** Rows by which something can be off that goes along with the page. */
const ALONG = 2;
/** Columns and rows around the end of a thumb that are looked at for something that goes along with it, and how much of that there has to be. */
const NEXT = 12;
const AROUND = 10;
const SOME = 12;
const SAME = 0.8;
/** How many times further than expected it has to move to say something else than the page, with how many rows more of its length and how many rows on top. */
const FARTHER = 1.6;
const LONGER = 6;
const SLACK = 4;
/** Rows by which it has to move in the other direction. */
const BACK = 3;

/** Something on a column that is as long as a thumb, and has one brightness from one end to the other. */
interface Mark {
  from: number;
  to: number;
  level: number;
  /** By how much it is brighter than what is below it. */
  step: number;
}

/**
 * Finds out how far a scroll bar has moved between two screens. `by` is how far the page seems to have moved: whatever
 * goes along with it is a part of the page, and no scroll bar. `area` are the rows between which the page scrolls.
 */
export function pullBetween(a: Strip, b: Strip, by: number, area: Area): Pull | null {
  const { cols, rows } = a;
  let last = -1;
  let best: Moved | null = null;
  for (let c = cols - 1; c >= cols * TRACKS && (last < 0 || c > last - NEAR); c--) {
    if (!hasChanged(a, b, c)) continue;
    if (last < 0) last = c;
    // Mostly, it has a track of its own from the top of the window to its bottom. Or it lies above the page and the bars.
    const found = moved(a, b, c, [0, rows]) ?? moved(a, b, c, area);
    if (found && Math.abs(found.by + by) > ALONG && (!best || found.step > best.step)) best = found;
  }
  return best && { by: best.by, long: isLast(a, best.right, area) ? best.long : null };
}

/** Whether a scroll bar would have moved in another way if the page had moved by so many rows. */
export function speaksAgainst(pull: Pull, by: number, [top, bottom]: Area): boolean {
  if (pull.by * by < 0) return Math.abs(pull.by) >= BACK;
  return pull.long !== null && Math.abs(pull.by) > (Math.abs(by) / (bottom - top)) * (pull.long + LONGER) * FARTHER + SLACK;
}

/** Whether nothing is written to the right of a column. */
function isLast({ cols, data }: Strip, column: number, [top, bottom]: Area): boolean {
  let count = 0;
  for (let y = top + 1; y < bottom; y++) {
    for (let c = column + 1 + Math.ceil(cols * BESIDE), i = y * cols + c; c < cols; c++, i++) {
      if (Math.abs(data[i] - data[i - cols]) < CLEAR) continue;
      count++;
      break;
    }
  }
  return count < (bottom - top) * WRITTEN;
}

function hasChanged(a: Strip, b: Strip, column: number): boolean {
  let count = 0;
  for (let i = a.cols + column; i < a.data.length - a.cols; i += a.cols) {
    const d = a.data[i] - b.data[i];
    if ((d > CHANGED || d < -CHANGED) && ++count > THIN) return true;
  }
  return false;
}

/** What has moved, how much it stands out, and its last column. */
type Moved = Pull & { step: number; right: number };

function moved(a: Strip, b: Strip, column: number, range: Area): Moved | null {
  const old = markOn(a, column, range);
  const now = old && markOn(b, column, range);
  if (!old || !now || Math.sign(old.step) !== Math.sign(now.step) || Math.abs(old.level - now.level) > SHADE) return null;
  // A bubble or a card is wider. And whatever the thumb is, it has the same shape on both screens.
  const [p, q] = [across(a, column, old), across(b, column, now)];
  if (Math.max(p[1] - p[0], q[1] - q[0]) > a.cols * WIDEST || Math.abs(p[0] - q[0]) > 1 || Math.abs(p[1] - q[1]) > 1) return null;
  const [top, bottom] = range;
  const [was, is] = [old.to - old.from, now.to - now.from];
  // A bar of the page can lie above one end of it, or below. Then the other end shows how far it has moved. But no thumb leaves the window.
  const isPart = bottom - top < a.rows;
  const isCut = [isPart && Math.min(old.from, now.from) <= top + 1, isPart && Math.max(old.to, now.to) >= bottom - 1];
  if (isCut[0] && isCut[1]) return null;
  if (!isCut[0] && !isCut[1] && Math.abs(was - is) > UNEQUAL) return null;
  const by = isCut[0] ? now.to - old.to : isCut[1] ? now.from - old.from : (now.from + now.to - old.from - old.to) / 2;
  const isWhole = !isPart || [old, now].some(({ from, to }) => from > top + 1 && to < bottom - 1);
  if (by === 0 || hasCompany(a, b, p[0], old, now)) return null;
  return { by, long: isWhole ? Math.max(was, is) : null, step: Math.abs(old.step), right: p[1] };
}

/** Whether what is written to the left of it has moved by as much. Then it is a part of the page, as the end of a label is. */
function hasCompany({ cols, rows, data: a }: Strip, { data: b }: Strip, column: number, old: Mark, now: Mark): boolean {
  const by = now.from - old.from;
  let [count, same] = [0, 0];
  for (let y = Math.max(1, old.from - AROUND, 1 - by); y < Math.min(rows, old.to + AROUND, rows - by); y++) {
    for (let c = Math.max(0, column - NEXT), i = y * cols + c, j = (y + by) * cols + c; c < column - 1; c++, i++, j++) {
      // The line at the edge of a track is the same on every row.
      const [s, t] = [a[i] - a[i - cols], b[j] - b[j - cols]];
      if (Math.max(Math.abs(s), Math.abs(t)) < CLEAR) continue;
      count++;
      if (Math.abs(s - t) <= SHADE) same++;
    }
  }
  return count >= SOME && same >= count * SAME;
}

/** The columns on both sides at which it ends. */
function across({ cols, data }: Strip, column: number, { from, to, level }: Mark): [number, number] {
  const row = ((from + to) >> 1) * cols;
  const isPart = (c: number): boolean => c >= 0 && c < cols && Math.abs(data[row + c] - level) <= SHADE;
  let [left, right] = [column, column];
  while (isPart(left - 1)) left--;
  while (isPart(right + 1)) right++;
  return [left, right];
}

/** What looks like a thumb on a column, if there is only one such thing. */
function markOn({ cols, data }: Strip, column: number, [top, bottom]: Area): Mark | null {
  const counts = new Uint16Array(256);
  for (let y = top, i = top * cols + column; y < bottom; y++, i += cols) counts[data[i]]++;
  const ground = mostOf(counts);
  let best: Mark | null = null;
  let most = 0;
  let rival = 0;
  for (let y = top; y < bottom; ) {
    if (Math.abs(data[y * cols + column] - ground) < CLEAR) {
      y++;
      continue;
    }
    const from = y;
    let to = y + 1;
    for (y = to; y < bottom && y - to < THIN; y++) if (Math.abs(data[y * cols + column] - ground) >= CLEAR) to = y + 1;
    y = to;
    if (to - from < SHORTEST) continue;
    const mark = evenly(data, cols, column, from, to, ground);
    // What is not even is no thumb. How much it stands out does not matter then.
    const step = mark ? Math.abs(mark.step) : CLEAR;
    if (mark && step > most) [best, most, rival] = [mark, step, Math.max(rival, most)];
    else rival = Math.max(rival, step);
  }
  return best && rival <= most * FAINTER ? best : null;
}

/** The rows between two others that have the same brightness, if nearly all of them have. Beside them, there can be a line of the page. */
function evenly(data: Uint8Array, cols: number, column: number, from: number, to: number, ground: number): Mark | null {
  const counts = new Uint16Array(256);
  for (let y = from; y < to; y++) counts[data[y * cols + column]]++;
  const level = mostOf(counts);
  const isPart = (y: number): boolean => Math.abs(data[y * cols + column] - level) <= SHADE;
  let [first, end] = [from, to];
  while (first < end && !isPart(first)) first++;
  while (end > first && !isPart(end - 1)) end--;
  if (end - first < SHORTEST || first - from > ROUND || to - end > ROUND) return null;
  let others = 0;
  for (let y = first; y < end; y++) if (!isPart(y)) others++;
  return others <= (end - first) * UNEVEN ? { from: first, to: end, level, step: level - ground } : null;
}

function mostOf(counts: Uint16Array): number {
  let most = 0;
  for (let k = 1; k < counts.length; k++) if (counts[k] > counts[most]) most = k;
  return most;
}
