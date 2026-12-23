import type { Join } from './layout.ts';
import type { ByImage, Rect } from './plan.ts';
import type { Bars } from './signature.ts';
import type { Pixels, Strip } from './types.ts';

/**
 * Finds the scroll bar on screenshots. Its thumb is somewhere else on each of them, so a long picture
 * would show it again and again along its edge. There are two kinds: a thumb in a track of its own, which
 * looks the same from top to bottom, and one that floats above the page, where the page goes on to the
 * left of it. Either way there is something to paint over it.
 */

/** Pixels, counted from the end of the page, in which a floating scroll bar can be, and how wide any can be. Both have a limit as a part of the width as well. */
const NEAR = 72;
const NEAREST = 0.12;
const WIDE = 42;
const WIDEST = 0.06;
/** Columns and pixels that it takes at least. */
const NARROWEST = 2;
const THIN = 4;
/** Part of the width after which a track can be. There may be something else to the right of the page. */
const TRACKS = 0.35;
/** Height of the thumb, as a part of the screen, and in rows. */
const SHORTEST = 0.012;
const LEAST = 20;
const TALLEST = 0.8;
/** Brightness by which rows may differ that look the same, and by which the thumb has to differ from what is below it. */
const SAME = 3;
const CLEAR = 8;
/** Rows at both ends of the thumb that can be round. */
const ROUND = 6;
/** Rows inside of the thumb, and next to it, by which one can tell on which of two columns it is. */
const AROUND = 24;
/** How much of a column has to look like what is below the thumb, outside of the thumb. The first figure is for a track, the other one for a page. */
const PLAIN = 0.985;
const NEARLY = 0.97;
/** How much of the thumb has to differ from what is below it. A line of the page can shine through. */
const SOLID = 0.9;

/** A thumb on one screenshot, in pixels of it. */
export interface Thumb extends Rect {
  /** A row that shows the empty track, or `null` if the thumb floats above the page. */
  empty: number | null;
}

/** A stretch of rows on which a column looks different from the rest of it. */
interface Run {
  top: number;
  bottom: number;
  /** How far up and down there is nothing else. */
  above: number;
  below: number;
  /** How much brighter it is than what is below it. */
  step: number;
}

/** The same in columns and rows of a strip. */
export interface Mark extends Run {
  from: number;
  to: number;
  /** Brightness of the track, or a column of the page beside a thumb that floats above it. */
  ground: { level: number } | { column: number };
}

/** Finds the thumb on every screenshot, as far as strips can tell. Images are referred to by their place in `strips`. */
export function findMarks(strips: Strip[], bars: Bars[], joins: Join[]): ByImage<Mark> {
  const [first] = strips;
  // With other sizes, the thumb has another height, and nothing can be told from what stays in its place.
  if (joins.length === 0 || strips.some(({ cols, rows }) => cols !== first.cols || rows !== first.rows)) return {};
  const changing = changingRows(strips);
  const right = Math.max(0, ...joins.map(({ still }) => still.right?.width ?? 0));
  const marks = strips.map((strip) => marksOn(strip, changing, right));
  const places = placesOf(strips.length, joins);
  let best: (Mark | null)[] = [];
  const tried = new Set<Mark>();
  for (const seed of marks.flat()) {
    if (tried.has(seed)) continue;
    // The same thing on all screenshots, wherever it is up or down.
    const group = marks.map((list) => list.find((mark) => isLike(seed, mark)) ?? null);
    for (const mark of group) if (mark) tried.add(mark);
    if (countOf(group) > countOf(best) && isThumb(group, strips, bars, joins, places)) best = group;
  }
  return Object.fromEntries(best.flatMap((mark, i) => (mark ? [[i, mark]] : [])));
}

const countOf = (group: (Mark | null)[]): number => group.filter((mark) => mark !== null).length;

function isLike(a: Mark, b: Mark): boolean {
  const [tall, other] = [a.bottom - a.top, b.bottom - b.top];
  return Math.abs(a.from - b.from) <= 1 && Math.abs(a.to - b.to) <= 1 && Math.abs(a.step - b.step) <= Math.max(CLEAR, Math.abs(a.step) * 0.3) && Math.abs(tall - other) <= Math.max(4, tall * 0.15);
}

/** Where on the screen not all screenshots show the same. Bars do not change, and neither do the arrows at the ends of a track. */
function changingRows([first, ...others]: Strip[]): Uint8Array {
  const changing = new Uint8Array(first.data.length);
  for (const { data } of others) {
    for (let i = 0; i < data.length; i++) {
      const d = data[i] - first.data[i];
      if (d > SAME || d < -SAME) changing[i] = 1;
    }
  }
  return changing;
}

/** For every screenshot, the row of the page at which it starts, and the first screenshot of the stretch that it is in. */
function placesOf(count: number, joins: Join[]): { start: number; y: number }[] {
  const places = Array.from({ length: count }, (_, i) => ({ start: i, y: 0 }));
  for (const { upper, lower, offset, confidence } of joins) if (confidence !== 'none') places[lower] = { start: places[upper].start, y: places[upper].y + offset };
  return places;
}

/**
 * Whether something that looks alike on several screenshots is the thumb of a scroll bar. It moves down
 * whenever the page is scrolled down, and by the same part of that every time. A button that floats above
 * the page stays where it is, and whatever belongs to the page moves up.
 */
function isThumb(marks: (Mark | null)[], strips: Strip[], bars: Bars[], joins: Join[], places: { start: number; y: number }[]): boolean {
  let isProven = false;
  for (const { upper, lower, offset, confidence } of joins) {
    if (confidence === 'none') continue;
    for (const [i, j, shift] of [[upper, lower, offset], [lower, upper, -offset]]) {
      const mark = marks[i];
      const answer = mark && scrollsAlong(mark, strips[j], bars[j], shift, marks[j]);
      if (answer === true) return false;
      // Another screenshot of the same place does not show it.
      if (answer === false && confidence === 'exact') isProven = true;
    }
  }
  const known = marks.flatMap((mark, i) => (mark ? [{ mark, ...places[i] }] : [])).sort((a, b) => a.start - b.start || a.y - b.y);
  const steps = known.slice(1).flatMap((one, k) => (one.start === known[k].start && one.y > known[k].y ? [{ by: one.mark.top - known[k].mark.top, page: one.y - known[k].y }] : []));
  if (steps.length === 0) return isProven;
  const total = steps.reduce((sum, { by, page }) => ({ by: sum.by + by, page: sum.page + page }), { by: 0, page: 0 });
  const speed = total.by / total.page;
  return (isProven || steps.length > 1) && total.by > 0 && speed < 1 && steps.every(({ by, page }) => Math.abs(by - speed * page) <= Math.max(3, speed * page * 0.2));
}

/** Everything on a screenshot that could be a thumb: in a track anywhere on the right half, or floating at the right end of the page. */
function marksOn(strip: Strip, changing: Uint8Array, right: number): Mark[] {
  const { cols, group, data } = strip;
  const widest = Math.ceil(Math.min(WIDE / group, cols * WIDEST)) + 1;
  const narrowest = Math.max(NARROWEST, Math.ceil(THIN / group));
  const start = (end: number): number => Math.max(1, end - Math.ceil(Math.min(NEAR / group, cols * NEAREST)));
  const isWide = ({ from, to }: Mark): boolean => to - from >= narrowest && to - from <= widest;
  const found = runs(Math.floor(cols * TRACKS), cols, (x) => trackRun(strip, changing, x)).filter(isWide);
  /** How much a column changes where the run begins and ends. */
  const jump = (column: number, { top, bottom, above, below }: Mark): number => {
    const typical = (rowOf: (k: number) => number): number => {
      const values = Array.from({ length: AROUND }, (_, k) => rowOf(k)).filter((y) => y >= above && y < below).map((y) => data[y * cols + column]);
      return values.sort((a, b) => a - b)[values.length >> 1] ?? 0;
    };
    const middle = (top + bottom - AROUND) >> 1;
    return Math.abs(typical((k) => middle + k) - typical((k) => (k % 2 === 0 ? top - ROUND - (k >> 1) : bottom + ROUND + (k >> 1))));
  };
  for (const end of new Set([cols - right, cols])) {
    let best: Mark | null = null;
    // The page beside the thumb can be any of these columns. On some of them there is a part of the thumb.
    for (let column = end - 2; column >= start(end); column--) {
      const floating = runs(column + 1, Math.min(end, column + widest + 2), (x) => {
        const run = runIn(strip, changing, x, (y) => data[y * cols + x] - data[y * cols + column], NEARLY);
        return run && { ...run, ground: { column } };
      });
      for (const mark of floating) {
        // Seen from the thumb, it is the margin beside it that differs.
        if (!isWide(mark) || jump((mark.from + mark.to) >> 1, mark) <= jump(column, mark)) continue;
        if (!best || Math.abs(mark.step) > Math.abs(best.step) + SAME) best = mark;
      }
    }
    if (best && !found.some(({ from, to }) => from < best.to && best.from < to)) found.push(best);
  }
  return found;
}

/** Groups of neighbouring columns that have the same run. */
function runs(start: number, end: number, runOf: (x: number) => (Run & Pick<Mark, 'ground'>) | null): Mark[] {
  const found: Mark[] = [];
  let open: Mark | null = null;
  const close = (): void => {
    if (open && Math.abs(open.step) >= CLEAR) found.push(open);
    open = null;
  };
  for (let x = end - 1; x >= start; x--) {
    const run = runOf(x);
    if (!run || (open && (Math.abs(open.top - run.top) > ROUND || Math.abs(open.bottom - run.bottom) > ROUND || open.step > 0 !== run.step > 0))) close();
    if (!run) continue;
    if (!open) open = { from: x, to: x + 1, ...run };
    else {
      Object.assign(open, { from: x, top: Math.min(open.top, run.top), bottom: Math.max(open.bottom, run.bottom), above: Math.max(open.above, run.above), below: Math.min(open.below, run.below) });
      if (Math.abs(run.step) > Math.abs(open.step)) Object.assign(open, { step: run.step, ground: run.ground });
    }
  }
  close();
  return found;
}

/** The thumb in a column that looks the same everywhere else. */
function trackRun(strip: Strip, changing: Uint8Array, x: number): (Run & Pick<Mark, 'ground'>) | null {
  const { cols, rows, data } = strip;
  const counts = new Uint32Array(256);
  let isStill = true;
  for (let i = x; i < data.length; i += cols) {
    counts[data[i]]++;
    if (changing[i]) isStill = false;
  }
  if (isStill) return null;
  // The thumb can be taller than what is left of the track, so either of the two can be the most common brightness.
  const levels = [...counts.keys()].filter((v) => counts[v] > rows * 0.05).sort((a, b) => counts[b] - counts[a]);
  for (const level of levels.slice(0, 3)) {
    const run = runIn(strip, changing, x, (y) => data[y * cols + x] - level, PLAIN);
    if (run) return { ...run, ground: { level } };
  }
  return null;
}

/**
 * The only stretch of rows on which something differs from what is below it, always in the same way.
 * `plain` is how much of the rest has to be the same. What all screenshots show does not count.
 */
function runIn({ cols, rows }: Strip, changing: Uint8Array, x: number, stepAt: (y: number) => number, plain: number): Run | null {
  /** Stretches that differ. A line of the page that shines through may interrupt them for a few rows. */
  const list: { top: number; bottom: number; differs: number; changes: number }[] = [];
  for (let y = 0; y < rows; y++) {
    const step = stepAt(y);
    if (step <= SAME && step >= -SAME) continue;
    let last = list[list.length - 1];
    if (!last || y - last.bottom >= ROUND) list.push((last = { top: y, bottom: y, differs: 0, changes: 0 }));
    last.bottom = y + 1;
    last.differs++;
    if (changing[y * cols + x]) last.changes++;
  }
  const alive = list.filter(({ changes }) => changes > 0);
  if (alive.length === 0) return null;
  const main = alive.reduce((a, b) => (b.differs > a.differs ? b : a));
  const { top, bottom } = main;
  const length = bottom - top;
  if (length < Math.max(LEAST, rows * SHORTEST) || length > rows * TALLEST) return null;
  if (alive.reduce((sum, { differs }) => sum + differs, 0) - main.differs > (rows - length) * (1 - plain)) return null;
  const steps = Array.from({ length }, (_, k) => stepAt(top + k));
  const step = [...steps].sort((a, b) => a - b)[length >> 1];
  if (Math.abs(step) <= SAME) return null;
  if (steps.filter((other) => Math.abs(other - step) <= Math.max(SAME, Math.abs(step) * 0.25)).length < (length - 2 * ROUND) * SOLID) return null;
  const at = list.indexOf(main);
  return { top, bottom, step, above: list[at - 1]?.bottom ?? 0, below: list[at + 1]?.top ?? rows };
}

/**
 * Whether another screenshot that shows the same rows of the page shows the mark there as well. Then it
 * belongs to the page. `null` if it does not show enough of those rows.
 */
function scrollsAlong({ from, to, top, bottom, step, ground }: Mark, { cols, rows, data }: Strip, bars: Bars, offset: number, own: Mark | null): boolean | null {
  const x = (from + to) >> 1;
  let [there, gone] = [0, 0];
  for (let y = Math.max(top + 2, bars.softTop + offset + 2); y < Math.min(bottom - 2, rows - bars.softBottom + offset - 2); y++) {
    // The other thumb can be in the same place.
    if (own && y - offset >= own.top - 2 && y - offset < own.bottom + 2) continue;
    const row = (y - offset) * cols;
    const seen = data[row + x] - ('level' in ground ? ground.level : data[row + ground.column]);
    if (Math.abs(seen - step) < Math.abs(seen)) there++;
    else gone++;
  }
  if (there + gone < Math.min(10, (bottom - top) * 0.3)) return null;
  return there > gone;
}

/** The first column of the pixels that `measureThumb` wants to see, and how many of them. */
export function areaAround({ from, to, ground }: Mark, group: number, width: number): { left: number; width: number } {
  const left = Math.max(0, ('column' in ground ? ground.column : from - 1) * group);
  return { left, width: Math.min(width, (to + 2) * group) - left };
}

/**
 * Finds the exact edges of a thumb. `area` holds the pixels of all rows, for a few columns that begin at
 * `left`. Returns `null` if it does not look like one from close up.
 */
export function measureThumb({ width, data }: Pixels, left: number, mark: Mark, group: number): Thumb | null {
  // There can be a soft edge where something else begins.
  const [from, to] = [mark.above === 0 ? 0 : mark.above + 2, mark.below - 2];
  const light = new Float32Array(data.length / 4);
  for (let i = 0, p = 0; i < light.length; i++, p += 4) light[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  const floats = 'column' in mark.ground;
  const beside = floats ? group >> 1 : -1;
  const isInside = (y: number): boolean => y >= mark.top - ROUND && y < mark.bottom + ROUND;
  /** What is below the thumb in a column, for every row, or `null` if the thumb is not on it. */
  const groundOf = (x: number): ((y: number) => number) | null => {
    let ground = (y: number): number => light[y * width + beside];
    if (!floats) {
      const counts = new Map<number, number>();
      for (let y = from; y < to; y++) if (!isInside(y)) counts.set(Math.round(light[y * width + x]), (counts.get(Math.round(light[y * width + x])) ?? 0) + 1);
      if (counts.size === 0) return null;
      const [[level]] = [...counts].sort((a, b) => b[1] - a[1]);
      ground = () => level;
    }
    let [outside, same, thumb] = [0, 0, 0];
    for (let y = from; y < to; y++) {
      const differs = Math.abs(light[y * width + x] - ground(y)) > SAME;
      if (!isInside(y)) {
        outside++;
        if (!differs) same++;
      } else if (differs && y >= mark.top + ROUND && y < mark.bottom - ROUND) thumb++;
    }
    return same >= outside * (floats ? NEARLY : PLAIN) && thumb >= (mark.bottom - mark.top - 2 * ROUND) * 0.5 ? ground : null;
  };
  const middle = Math.max(0, Math.min(width - 1, Math.round(((mark.from + mark.to) / 2) * group) - left));
  const grounds = new Map<number, (y: number) => number>();
  for (const step of [-1, 1]) {
    for (let x = step < 0 ? middle : middle + 1; x > beside && x < width; x += step) {
      const ground = groundOf(x);
      if (!ground) break;
      grounds.set(x, ground);
    }
  }
  if (grounds.size === 0) return null;
  const columns = [...grounds.keys()].sort((a, b) => a - b);
  const isPlain = (y: number): boolean => columns.every((x) => Math.abs(light[y * width + x] - grounds.get(x)!(y)) <= SAME);
  // The ends can be round, and there can be a faint edge around it.
  let [first, last] = [mark.top, mark.bottom];
  while (first > from && !isPlain(first - 1)) first--;
  while (last < to && !isPlain(last)) last++;
  if (last - first > (mark.bottom - mark.top) * 1.3 + 4 * ROUND) return null;
  const rect = { x: left + columns[0], w: columns[columns.length - 1] - columns[0] + 1, y: first, h: last - first };
  // The column right beside the thumb is what will be drawn over it. A soft edge of the thumb must not be on it.
  if (floats) return rect.x > 1 ? { x: rect.x - 1, y: rect.y, w: rect.w + (rect.x + rect.w < left + width ? 2 : 1), h: rect.h, empty: null } : null;
  const [above, below] = [first - 2, last + 1];
  const empty = above >= from && isPlain(above) ? above : below < to && isPlain(below) ? below : -1;
  return empty < 0 ? null : { ...rect, empty };
}
