import type { Join } from './layout.ts';
import type { ByImage } from './plan.ts';
import type { Bars } from './signature.ts';
import type { Strip } from './types.ts';

/**
 * Finds the scroll bar on screenshots. Its thumb is somewhere else on each of them, so a long picture
 * would show it again and again along its edge. There are two kinds: a thumb in a track of its own, which
 * looks the same from top to bottom, and one that floats above the page, where the page goes on to the
 * left of it, or above a margin of the page, which is almost as plain as a track. In all of these cases
 * there is something to paint over it.
 */

/** Pixels, counted from the end of the page, in which a floating scroll bar can be, and how wide any can be. Both have a limit as a part of the width as well. */
const NEAR = 72;
const NEAREST = 0.12;
const WIDE = 42;
const WIDEST = 0.06;
/** Pixels that it takes at least. */
export const THIN = 4;
/** Part of the width after which a track can be. There may be something else to the right of the page. */
const TRACKS = 0.35;
/** Height of the thumb, as a part of the screen, and in rows. */
const SHORTEST = 0.012;
export const LEAST = 16;
const TALLEST = 0.8;
/** Brightness by which rows may differ that look the same, and by which the thumb has to differ from what is below it. */
export const SAME = 3;
const CLEAR = 8;
/** Rows at both ends of the thumb that can be round. */
export const ROUND = 6;
/** Rows at both ends of the thumb, inside of it and next to it, by which one can tell on which of two columns it is. */
const AROUND = 12;
/** How much of a column has to look like what is below the thumb, outside of the thumb. */
export const PLAIN = { track: 0.985, page: 0.97, margin: 0.95 };
/** What gives the best picture where the thumb was comes first. */
const KINDS = ['track', 'page', 'margin'] as const;
/** How much of the thumb has to differ from what is below it. A line of the page can shine through. */
export const SOLID = 0.9;
/** Rows by which a thumb has to move at least from the first screenshot to the last one. */
const MOVES = 5;
/** How far from the end of the page a thumb can be that is on one screenshot only, as a part of the width. A bubble can end not far from there. */
const EDGE = 0.01;
/** Part of the rows of a thumb that have to be empty on another screenshot, to prove that it does not belong to the page. */
const EMPTY = 0.8;
/** Step from which a column is on the thumb as a whole, as a part of the greatest one. */
const WHOLE = 0.9;

/** A stretch of rows on which a column looks different from the rest of it. */
interface Run {
  top: number;
  bottom: number;
  /** How far up and down there is nothing else. */
  above: number;
  below: number;
  /** Its brightness, and how much brighter it is than what is below it. */
  light: number;
  step: number;
  /** In how many of the rows another screenshot shows something else. */
  changes: number;
}

/** The same in columns and rows of a strip. */
export interface Mark extends Run {
  from: number;
  to: number;
  /** What is below it: a track, the page as it is beside it, or a margin of the page, in which only a few rows look different. */
  kind: keyof typeof PLAIN;
  /** Brightness of the track or margin, or a column of the page beside a thumb that floats above it. */
  ground: { level: number } | { column: number };
}

type Column = Run & Pick<Mark, 'kind' | 'ground'>;

/**
 * Finds the thumb on every screenshot, as far as strips can tell. Images are referred to by their place in
 * `strips`. If there are several ways to see the same thumb, the best one comes first.
 */
export function findMarks(strips: Strip[], bars: Bars[], joins: Join[]): ByImage<Mark[]> {
  const [first] = strips;
  // With other sizes, the thumb has another height, and nothing can be told from what stays in its place.
  if (joins.length === 0 || strips.some(({ cols, rows }) => cols !== first.cols || rows !== first.rows)) return {};
  const changing = changingRows(strips);
  // There can be something to the right of the page that does not move.
  const ends = [...new Set([first.cols - Math.max(0, ...joins.map(({ still }) => still.right?.width ?? 0)), first.cols])];
  const marks = strips.map((strip, i) => marksOn(strip, changing, ends, bars[i]));
  const places = placesOf(strips.length, joins);
  let best: (Mark | null)[] = [];
  const tried = new Set<Mark>();
  for (const seed of marks.flat()) {
    if (tried.has(seed)) continue;
    // The same thing on all screenshots, wherever it is up or down.
    const group = marks.map((list) => {
      const alike = list.filter((mark) => isLike(seed, mark));
      return alike.find(({ kind }) => kind === seed.kind) ?? alike[0] ?? null;
    });
    for (const mark of group) if (mark) tried.add(mark);
    if (isBetter(group, best) && isThumb(group, strips, bars, joins, places, ends)) best = group;
  }
  const ways = best.map((mark, i) => (mark ? marks[i].filter((other) => isSame(other, mark)) : []));
  /**
   * What is in a bar is the same on all screenshots, so another one shows what is below the thumb there. The
   * header of a page can end at the scroll bar, or go on below it.
   */
  const isWrong = (mark: Mark, i: number): number => {
    let [seen, wrong] = [0, 0];
    for (let y = mark.top; y < mark.bottom; y++) {
      if (y >= bars[i].top && y < first.rows - bars[i].bottom) continue;
      for (const [j, { cols, data }] of strips.entries()) {
        const own = best[j];
        if (j === i || (own && y >= own.top - ROUND && y < own.bottom + ROUND)) continue;
        seen++;
        if (Math.abs(data[y * cols + ((mark.from + mark.to) >> 1)] - ('level' in mark.ground ? mark.ground.level : data[y * cols + mark.ground.column])) > SAME) wrong++;
      }
    }
    return wrong > seen * (1 - EMPTY) ? 1 : 0;
  };
  for (const [i, list] of ways.entries()) list.sort((a, b) => isWrong(a, i) - isWrong(b, i) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  return Object.fromEntries(ways.flatMap((list, i) => (list.length > 0 ? [[i, list]] : [])));
}

/** Where the thumb is on every one of a number of screenshots. */
export interface Handles {
  /** Row of its middle. It is as far down its way as the screenshot is down the page. */
  at: number[];
  height: number;
  /** Its first column. */
  from: number;
  /** Whether it is at the very end of the page. There is hardly anything else that is. */
  isAtEnd: boolean;
}

/** Rows that the thumb takes at least if it is on all screenshots, and the same as a part of the screen. */
const SMALL = 10;
const SMALLEST = 0.008;
/** Rows by which the thumb can be taller on one screenshot than on another one of the same page. */
const TALLER = 3;
/** Columns that a track takes at least if there is something else to the right of it. The mark in a table of contents is only a line. */
const BROAD = 2;
/** Pixels that can be between the thumb and the end of the page. */
const INSET = 8;

/**
 * Finds the thumb without knowing how the screenshots belong together. That takes more: it has to be on
 * all of them, in the same columns and just as tall, and it has to look like a thumb and nothing else.
 * `right` are the columns at the right end that do not scroll.
 */
export function findHandles(strips: Strip[], bars: Bars[], right: number): Handles | null {
  const [first] = strips;
  if (strips.length < 2 || strips.some(({ cols, rows }) => cols !== first.cols || rows !== first.rows)) return null;
  const changing = changingRows(strips);
  const ends = [...new Set([first.cols - right, first.cols])];
  /** What looks the same on all screenshots so far. */
  let groups: Mark[][] = [];
  for (const [i, strip] of strips.entries()) {
    const marks = marksOn(strip, changing, ends, bars[i], Math.max(SMALL, strip.rows * SMALLEST)).filter((mark) => standsAlone(mark, strip));
    if (i === 0) groups = marks.filter((mark) => isAtEnd(mark, ends) || (mark.kind === 'track' && mark.to - mark.from >= BROAD)).map((mark) => [mark]);
    else {
      groups = groups.flatMap((group) => {
        const alike = marks.filter((mark) => isTwin(group[0], mark));
        const own = alike.find(({ kind }) => kind === group[0].kind) ?? alike[0];
        return own ? [[...group, own]] : [];
      });
    }
    if (groups.length === 0) return null;
  }
  const moves = (group: Mark[]): boolean => Math.max(...group.map(({ top }) => top)) - Math.min(...group.map(({ top }) => top)) >= MOVES;
  groups = groups.filter((group) => moves(group) && !group.every((mark, i) => isEdge(mark, strips[i])));
  // At both ends of the page, the rest of the track is all in one piece, and moves as well.
  groups = groups.filter((group) => !group.every((mark, i) => isRest(mark, strips[i], bars[i])));
  const [best] = groups.filter((group) => groups.every((other) => !isBeside(group, other) || isGreyer(group[0], other[0]))).sort((p, q) => sizeOf(q) - sizeOf(p));
  if (!best) return null;
  const inset = Math.max(INSET / first.group, first.cols * EDGE);
  return {
    at: best.map(({ top, bottom }) => (top + bottom) / 2),
    height: best.reduce((sum, { top, bottom }) => sum + bottom - top, 0) / best.length,
    from: Math.min(...best.map(({ from }) => from)),
    isAtEnd: best.every(({ to }) => ends.some((end) => to - end <= 1 && end - to <= inset)),
  };
}

/** Whether there is more like it further up or down in the same columns, as at both ends of a track. A thumb is there only once. */
function isRest({ from, to, top, bottom, light }: Mark, { cols, rows, data }: Strip, bars: Bars): boolean {
  let count = 0;
  for (let y = bars.top; y < rows - bars.bottom; y++) {
    if (y >= top - 1 && y <= bottom) continue;
    let same = 0;
    for (let x = from; x < to; x++) if (Math.abs(data[y * cols + x] - light) <= SAME) same++;
    if (same === to - from) count++;
  }
  return count >= 2;
}

/** Tracks are nearly white or nearly black, and thumbs are something in between. */
const isGreyer = (thumb: Mark, track: Mark): boolean => Math.abs(track.light - 128) - Math.abs(thumb.light - 128) >= CLEAR;

/** Whether one of two marks always begins where the other one ends, so one of them is the thumb, and the other one is the rest of the track. */
const isBeside = (group: Mark[], other: Mark[]): boolean =>
  group !== other && Math.abs(group[0].from - other[0].from) <= 1 && group.every((mark, i) => Math.min(Math.abs(mark.bottom - other[i].top), Math.abs(mark.top - other[i].bottom)) <= ROUND);

/** Whether two marks are the same thumb if hardly anything but its place on the screen can change. Some fade away when nobody scrolls. */
const isTwin = (a: Mark, b: Mark): boolean =>
  Math.abs(a.from - b.from) <= 1 && Math.abs(a.to - b.to) <= 1 && Math.abs(a.bottom - a.top - b.bottom + b.top) <= TALLER && (a.step > 0 === b.step > 0 || Math.abs(a.light - b.light) <= SAME);

const sizeOf = (marks: Mark[]): number => marks.reduce((sum, { from, to, top, bottom }) => sum + (to - from) * (bottom - top), 0);

/**
 * Of several things that move like a thumb, the largest one is it. A table of contents can have a small
 * mark that goes down with the page as well. What is on one screenshot only was never seen moving.
 */
function isBetter(group: (Mark | null)[], best: (Mark | null)[]): boolean {
  const [[moves, size], [others, other]] = [group, best].map((list) => {
    const marks = list.filter((mark) => mark !== null);
    return [marks.length > 1, sizeOf(marks)] as const;
  });
  return moves === others ? size > other : moves;
}

/** Whether two marks on one screenshot are the same thumb. */
const isSame = (a: Mark, b: Mark): boolean => isLike(a, b) && Math.abs(a.top - b.top) <= ROUND && Math.abs(a.bottom - b.bottom) <= ROUND;

/** Whether two marks can be the same thumb, on one screenshot or on two. */
function isLike(a: Mark, b: Mark): boolean {
  const [tall, other] = [a.bottom - a.top, b.bottom - b.top];
  const shared = Math.min(a.to, b.to) - Math.max(a.from, b.from);
  if (shared * 2 < Math.max(a.to - a.from, b.to - b.from) || Math.abs(tall - other) > Math.max(4, tall * 0.15)) return false;
  // One that the page shines through differs from it by the same, whatever that is. Another one always looks the same itself.
  return Math.abs(a.light - b.light) <= SAME || Math.abs(a.step - b.step) <= Math.max(CLEAR, Math.abs(a.step) * 0.3);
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
function isThumb(marks: (Mark | null)[], strips: Strip[], bars: Bars[], joins: Join[], places: { start: number; y: number }[], ends: number[]): boolean {
  let isProven = false;
  for (const { upper, lower, offset, confidence } of joins) {
    if (confidence === 'none') continue;
    for (const [i, j, shift] of [[upper, lower, offset], [lower, upper, -offset]]) {
      const mark = marks[i];
      const answer = mark && scrollsAlong(mark, strips[i], strips[j], bars[j], shift, marks[j]);
      if (answer === true) return false;
      // Another screenshot of the same place does not show it.
      if (answer === false && confidence === 'exact') isProven = true;
    }
  }
  /** How far both ends of it moved, and how far the page did. */
  const steps: { top: number; bottom: number; page: number }[] = [];
  const add = (a: Mark, b: Mark, page: number): void => void steps.push({ top: b.top - a.top, bottom: b.bottom - a.bottom, page });
  // If there are some that are certain, a wrong one among the others does no harm.
  const certain = joins.filter(({ upper, lower, offset, confidence }) => confidence === 'exact' && offset > 0 && marks[upper] && marks[lower]);
  if (certain.length > 1) for (const { upper, lower, offset } of certain) add(marks[upper]!, marks[lower]!, offset);
  else {
    const known = marks.flatMap((mark, i) => (mark ? [{ mark, ...places[i] }] : [])).sort((a, b) => a.start - b.start || a.y - b.y);
    for (const [k, one] of known.slice(1).entries()) if (one.start === known[k].start && one.y > known[k].y) add(known[k].mark, one.mark, one.y - known[k].y);
  }
  const moved = steps.reduce((sum, { top, bottom }) => sum + (top + bottom) / 2, 0);
  const speed = moved / steps.reduce((sum, { page }) => sum + page, 0);
  if (steps.length > 0) {
    const isEven = steps.every(({ top, bottom, page }) => Math.abs((top + bottom) / 2 - speed * page) <= Math.max(3, speed * page * 0.2) && Math.abs(top - bottom) <= Math.max(ROUND, speed * page * 0.25));
    if (moved < MOVES || speed >= 1 || !isEven) return false;
    if (isProven || steps.length > 1) return true;
  } else if (!isProven) return false;
  // This is not much to go by, so it also has to look like a thumb and nothing else.
  return marks.every((mark, i) => !mark || (isAtEnd(mark, ends) && isLikely(mark, strips[i], bars[i], steps.length > 0 ? speed : null)));
}

const isAtEnd = ({ to }: Mark, ends: number[]): boolean => ends.some((end) => to <= end && end - to <= end * EDGE);

/**
 * Whether a mark can be a thumb by the looks of it. It is as tall, compared with the screen, as the screen
 * is compared with the page, unless it would be too small to be hit.
 */
function isLikely(mark: Mark, strip: Strip, bars: Bars, speed: number | null): boolean {
  const { rows } = strip;
  const tall = mark.bottom - mark.top;
  if (speed === null && mark.changes < tall * SOLID) return false;
  if (speed !== null && (tall < speed * (rows - bars.top - bars.bottom) * 0.8 || tall > Math.max(rows * 0.08, speed * rows * 1.25))) return false;
  return standsAlone(mark, strip);
}

/** Whether there is nothing like it right beside it. At the end of a bubble, there is a margin that looks like a thumb as well, but the bubble goes on. */
const standsAlone = ({ from, top, bottom, light }: Mark, { cols, data }: Strip): boolean =>
  [from - 2, from - 3].every((x) => {
    if (x < 0) return true;
    let same = 0;
    for (let y = top; y < bottom; y++) if (Math.abs(data[y * cols + x] - light) <= SAME) same++;
    return same < (bottom - top) / 2;
  });

/** Whether what is beside it begins and ends in the same rows, as it does at the edge of a picture. */
function isEdge({ from, top, bottom }: Mark, { cols, rows, data }: Strip): boolean {
  const typical = (x: number, start: number): number => middleOf(Int16Array.from({ length: AROUND }, (_, k) => data[Math.max(0, Math.min(rows - 1, start + k)) * cols + x]));
  const changesAt = (x: number, y: number): boolean => Math.abs(typical(x, y - 2 - AROUND) - typical(x, y + 2)) > CLEAR;
  const beside = [2, 3, 4, 6, 8].map((k) => from - k).filter((x) => x >= 0);
  return beside.filter((x) => changesAt(x, top) && changesAt(x, bottom)).length > beside.length / 2;
}

/** Everything on a screenshot that could be a thumb: in a track anywhere on the right half, or floating at the right end of the page. */
function marksOn(strip: Strip, changing: Uint8Array, ends: number[], bars: Bars, shortest = Math.max(LEAST, strip.rows * SHORTEST)): Mark[] {
  const { cols, group, data } = strip;
  const widest = Math.ceil(Math.min(WIDE / group, cols * WIDEST)) + 1;
  const narrowest = Math.ceil(THIN / group);
  const start = (end: number): number => Math.max(1, end - Math.ceil(Math.min(NEAR / group, cols * NEAREST)));
  const isWide = ({ from, to }: Mark): boolean => to - from >= narrowest && to - from <= widest;
  const levels = new Map<number, number[]>();
  const levelOf = (x: number, rank: number): number | undefined => {
    if (!levels.has(x)) levels.set(x, commonLevels(strip, changing, x));
    return levels.get(x)![rank];
  };
  // The thumb can be taller than what is left of the track, so either of the two can be the most common brightness.
  const tracks = (start: number, end: number, kind: 'track' | 'margin'): Mark[] =>
    [0, 1, 2].flatMap((rank) => {
      const columnAt = (x: number): Column | null => {
        const level = levelOf(x, rank);
        const run = level === undefined ? null : runIn(strip, changing, x, bars, { level }, PLAIN[kind], shortest);
        return run && { ...run, kind, ground: { level: level! } };
      };
      return runs(start, end, columnAt).filter(isWide);
    });
  const found = tracks(Math.floor(cols * TRACKS), cols, 'track');
  /**
   * Whether the thumb is on one column rather than on another one beside it. Its brightness changes where the
   * run begins or ends, while the other one goes on. Below a title bar, both of them change.
   */
  const isOn = (x: number, column: number, { top, bottom, above, below }: Mark): boolean => {
    const typical = (at: number, start: number): number | null => {
      const rows = Array.from({ length: AROUND }, (_, k) => start + k).filter((y) => y >= above && y < below);
      return rows.length > 0 ? middleOf(Int16Array.from(rows, (y) => data[y * cols + at])) : null;
    };
    let [ends, by] = [0, 0];
    for (const [outside, inside] of [[top - ROUND - AROUND, top + ROUND], [bottom + ROUND, bottom - ROUND - AROUND]]) {
      const [own, other] = [x, column].map((at) => {
        const [a, b] = [typical(at, outside), typical(at, inside)];
        return a === null || b === null ? 0 : Math.abs(a - b);
      });
      if (own > SAME !== other > SAME) ends += own > other ? 1 : -1;
      by += own - other;
    }
    return ends === 0 ? by > 0 : ends > 0;
  };
  for (const end of ends) {
    const floating: Mark[] = [];
    // The page beside the thumb can be any of these columns. On some of them there is a part of the thumb.
    for (let column = end - 2; column >= start(end); column--) {
      const beside = runs(column + 1, Math.min(end, column + widest + 2), (x) => {
        const run = runIn(strip, changing, x, bars, { column }, PLAIN.page, shortest);
        return run && { ...run, kind: 'page', ground: { column } };
      });
      for (const mark of beside) {
        // Seen from the thumb, it is the margin beside it that differs.
        if (!isWide(mark) || !isOn((mark.from + mark.to) >> 1, column, mark)) continue;
        const same = floating.findIndex((other) => isSame(other, mark));
        if (same < 0) floating.push(mark);
        else if (Math.abs(mark.step) > Math.abs(floating[same].step) + SAME) floating[same] = mark;
      }
    }
    // Which of them is right only shows on all screenshots together. At the end of its way, the rest of a track looks like a thumb, too.
    found.push(...floating);
  }
  for (const end of ends) found.push(...tracks(start(end), end, 'margin'));
  return found;
}

/** Groups of neighbouring columns that have the same run. */
function runs(start: number, end: number, runOf: (x: number) => Column | null): Mark[] {
  const found: Mark[] = [];
  let open: Column[] = [];
  const close = (from: number): void => {
    const strongest = open.reduce<Column | null>((a, b) => (a && Math.abs(a.step) >= Math.abs(b.step) ? a : b), null);
    if (strongest && Math.abs(strongest.step) >= CLEAR) {
      // At its edges, a column of the strip shows some of the page beside it as well.
      const whole = open.filter(({ step }) => Math.abs(step) >= Math.abs(strongest.step) * WHOLE);
      const least = (of: (run: Column) => number): number => Math.min(...whole.map(of));
      const most = (of: (run: Column) => number): number => Math.max(...whole.map(of));
      found.push({ ...strongest, from, to: from + open.length, top: least((run) => run.top), bottom: most((run) => run.bottom), above: least((run) => run.above), below: most((run) => run.below) });
    }
    open = [];
  };
  for (let x = end - 1; x >= start; x--) {
    const run = runOf(x);
    const beside = open[open.length - 1];
    if (!run || (beside && (Math.abs(beside.top - run.top) > ROUND || Math.abs(beside.bottom - run.bottom) > ROUND || beside.step > 0 !== run.step > 0))) close(x + 1);
    if (run) open.push(run);
  }
  close(start);
  return found;
}

/** The brightnesses that are the most common ones in a column, unless all screenshots show the same there. */
function commonLevels({ rows, cols, data }: Strip, changing: Uint8Array, x: number): number[] {
  const counts = new Uint32Array(256);
  let isStill = true;
  for (let i = x; i < data.length; i += cols) {
    counts[data[i]]++;
    if (changing[i]) isStill = false;
  }
  return isStill ? [] : [...counts.keys()].filter((v) => counts[v] > rows * 0.05).sort((a, b) => counts[b] - counts[a]);
}

/** The value in the middle of a list of brightnesses, or of differences between them. */
export function middleOf(values: Int16Array): number {
  const counts = new Uint32Array(511);
  for (let k = 0; k < values.length; k++) counts[values[k] + 255]++;
  let [value, seen] = [-1, 0];
  while (seen <= values.length >> 1) seen += counts[++value];
  return value - 255;
}

/**
 * Whether a column looks like a thumb on at least so many rows. If the page shines through, it differs
 * from that by the same everywhere. If not, it looks the same everywhere itself.
 */
export function isEven(steps: Int16Array, own: Int16Array, least: number): boolean {
  const keeps = (values: Int16Array, most: number): boolean => {
    const typical = middleOf(values);
    let count = 0;
    for (let k = 0; k < values.length; k++) if (Math.abs(values[k] - typical) <= most) count++;
    return count >= least;
  };
  return keeps(steps, Math.max(SAME, Math.abs(middleOf(steps)) * 0.25)) || keeps(own, SAME);
}

/**
 * The rows on which a thumb covers a column. The rest of it has to look like what is below the thumb;
 * `plain` is how much of it. What all screenshots show does not count, and neither does what is in a bar,
 * such as a clock. The thumb itself can be beside a bar, though: the header of a page often stays where it
 * is, and the scroll bar begins above it.
 */
function runIn({ cols, rows, data }: Strip, changing: Uint8Array, x: number, bars: Bars, ground: Mark['ground'], plain: number, shortest: number): Run | null {
  const [level, beside] = 'level' in ground ? [ground.level, 0] : [0, ground.column - x];
  /** Stretches that differ. A line of the page that shines through may interrupt them for a few rows. */
  const list: { top: number; bottom: number; differs: number; changes: number }[] = [];
  let main: (typeof list)[number] | null = null;
  let others = 0;
  const close = (): void => {
    const last = list[list.length - 1];
    if (!last || last.changes === 0) return;
    if (main && last.changes <= main.changes) others += last.differs;
    else [main, others] = [last, others + (main?.differs ?? 0)];
  };
  for (let y = 0, i = x; y < rows; y++, i += cols) {
    const step = data[i] - (beside === 0 ? level : data[i + beside]);
    if (step <= SAME && step >= -SAME) continue;
    let last = list[list.length - 1];
    if (!last || y - last.bottom >= ROUND) {
      close();
      // Most columns show text or pictures, and need not be looked at any further.
      if (others > rows * (1 - plain)) return null;
      list.push((last = { top: y, bottom: y, differs: 0, changes: 0 }));
    }
    last.bottom = y + 1;
    if (y >= bars.top && y < rows - bars.bottom) last.differs++;
    if (changing[i]) last.changes++;
  }
  close();
  if (!main || others > rows * (1 - plain)) return null;
  // Something else can begin right above the thumb, or below it. Only the thumb has moved.
  const { top: start, bottom: end } = main as (typeof list)[number];
  const [own, steps, moved, movedSteps] = [0, 1, 2, 3].map(() => new Int16Array(end - start));
  let count = 0;
  for (let k = 0, i = start * cols + x; k < own.length; k++, i += cols) {
    own[k] = data[i];
    steps[k] = data[i] - (beside === 0 ? level : data[i + beside]);
    if (changing[i]) [moved[count], movedSteps[count++]] = [own[k], steps[k]];
  }
  const [light, step] = [middleOf(moved.subarray(0, count)), middleOf(movedSteps.subarray(0, count))];
  if (Math.abs(step) <= SAME) return null;
  // If the page shines through, the thumb differs from it by the same everywhere. If not, it looks the same everywhere itself.
  const most = Math.max(SAME, Math.abs(step) * 0.25);
  let [top, bottom, even, changes] = [0, 0, 0, 0];
  for (let k = 0, from = -1, to = -ROUND, like = 0, others = 0; k <= own.length; k++) {
    const isEnd = k === own.length;
    if (!isEnd && Math.abs(steps[k] - step) > most && Math.abs(own[k] - light) > SAME) continue;
    if (isEnd || k - to >= ROUND) {
      if (like > even) [top, bottom, even, changes] = [start + from, start + to, like, others];
      [from, like, others] = [k, 0, 0];
    }
    to = k + 1;
    like++;
    if (!isEnd && changing[(start + k) * cols + x]) others++;
  }
  const length = bottom - top;
  if (length < shortest || length > rows * TALLEST || even < (length - 2 * Math.min(ROUND, length / 4)) * SOLID) return null;
  // With something else on both sides of it, there is no telling what is below it.
  if (others > (rows - length) * (1 - plain) || (top - start > ROUND && end - bottom > ROUND)) return null;
  // The thumb can touch a bar. Its end can be soft there, but the edge of the bar does not belong to it.
  const at = list.indexOf(main);
  let above = top - start > ROUND ? top : (list[at - 1]?.bottom ?? 0);
  let below = end - bottom > ROUND ? bottom : (list[at + 1]?.top ?? rows);
  if (top >= bars.top && top - bars.top <= ROUND) above = Math.min(above, bars.top - 2);
  if (bottom <= rows - bars.bottom && rows - bars.bottom - bottom <= ROUND) below = Math.max(below, rows - bars.bottom + 2);
  for (let k = 1; k <= ROUND; k++) {
    if (above === top && Math.abs(steps[top - start - k]) <= SAME) above = top - k - 2;
    if (below === bottom && Math.abs(steps[bottom - start + k - 1]) <= SAME) below = bottom + k + 2;
  }
  return { top, bottom, light, step, above, below, changes };
}

/**
 * Whether another screenshot that shows the same rows of the page shows the mark there as well. Then it
 * belongs to the page. `null` if there is no telling.
 */
function scrollsAlong({ from, to, top, bottom, ground }: Mark, strip: Strip, other: Strip, bars: Bars, offset: number, own: Mark | null): boolean | null {
  const { cols, rows } = other;
  const x = (from + to) >> 1;
  let [there, gone, empty] = [0, 0, 0];
  for (let y = Math.max(top + 2, bars.softTop + offset + 2); y < Math.min(bottom - 2, rows - bars.softBottom + offset - 2); y++) {
    // The other thumb can be in the same place.
    if (own && y - offset >= own.top - 2 && y - offset < own.bottom + 2) continue;
    const row = (y - offset) * cols;
    const seen = other.data[row + x];
    const below = Math.abs(seen - ('level' in ground ? ground.level : other.data[row + ground.column]));
    if (Math.abs(seen - strip.data[y * cols + x]) < below) there++;
    else gone++;
    if (below <= 2 * SAME) empty++;
  }
  if (there + gone < Math.min(10, (bottom - top) * 0.3)) return null;
  return there > gone || (empty >= (there + gone) * EMPTY ? false : null);
}
