import type { ByImage, Rect } from './plan.ts';
import { isEven, LEAST, type Mark, middleOf, PLAIN, ROUND, SAME, SOLID, THIN } from './scrollbar.ts';
import type { Pixels } from './types.ts';

/**
 * Finds the edges of the thumb of a scroll bar on the pixels of the screenshots. Strips have shown where it
 * is, but only to a few pixels, and what is left of it would be seen as a line along the picture.
 */

/** Pixels beside a mark that are looked at as well. */
const REACH = 16;
/** Least step of a column of pixels on the thumb, as a part of the thumb's. */
const SOFT = 0.15;
/** Rows beside the thumb among which there has to be one that shows nothing but the track. JPEG spreads an edge over sixteen rows at most. */
const BLOCK = 16;

/** A thumb on one screenshot, in pixels of it. */
export interface Thumb extends Rect {
  /** A row that shows the empty track, or `null` if the thumb floats above the page. */
  empty: number | null;
}

/**
 * Finds the exact edges of a thumb, in all ways to see it. `width` is that of the screenshot, and
 * `columnsOf` returns the pixels of some of its columns. What does not look like a thumb from close up is left out.
 */
export function measureThumb(marks: Mark[], group: number, width: number, columnsOf: (left: number, width: number) => Pixels): Thumb[] {
  return marks.flatMap((mark) => {
    const left = Math.max(0, 'column' in mark.ground ? mark.ground.column * group : mark.from * group - Math.max(group, REACH));
    return measure(columnsOf(left, Math.min(width, (mark.to + 2) * group) - left), left, mark, group) ?? [];
  });
}

/**
 * The thumb covers the same columns on all screenshots, so together they tell which of the ways to see it
 * is right. If they do not agree, there is none.
 */
export function chooseThumbs(ways: ByImage<Thumb[]>): ByImage<Thumb> {
  const lists = Object.values(ways);
  const isAlike = (a: Thumb, b: Thumb): boolean => Math.abs(a.x - b.x) <= 2 && Math.abs(a.x + a.w - b.x - b.w) <= 2;
  let best: Thumb[] = [];
  for (const thumb of lists.flat()) {
    const alike = lists.flatMap((list) => list.find((other) => isAlike(thumb, other)) ?? []);
    // Above a wallpaper, some of the ways show only a part of it.
    if (alike.length > best.length || (alike.length === best.length && thumb.w > best[0].w)) best = [thumb, ...alike.filter((other) => other !== thumb)];
  }
  if (best.length * 2 < lists.length) return {};
  const middle = (values: number[]): number => values.sort((a, b) => a - b)[values.length >> 1];
  const [left, right] = [middle(best.map(({ x }) => x)), middle(best.map(({ x, w }) => x + w))];
  return Object.fromEntries(
    Object.entries(ways).flatMap(([image, list]) => {
      const thumb = list.find((one) => isAlike(one, best[0])) ?? list.find(({ x, w }) => Math.min(x + w, right) - Math.max(x, left) >= (right - left) / 2);
      if (!thumb) return [];
      // What is beside a floating thumb will be drawn over it, so all of it has to be covered.
      const [x, end] = thumb.empty === null ? [Math.min(thumb.x, left), Math.max(thumb.x + thumb.w, right)] : [left, right];
      return [[image, { ...thumb, x, w: end - x }]];
    }),
  );
}

/** What can be said about a column of pixels, seen in the rows of a mark. */
interface Look {
  /** What is below the thumb, for every row. */
  ground: (y: number) => number;
  /** Whether it shows nothing else where the thumb is not. */
  isClear: boolean;
  /** Its brightness where the thumb is, and how much brighter that is. */
  light: number;
  step: number;
  /** Whether that is so in all of these rows, and only there. A button in the same place, or its shadow, does not end where the thumb ends. */
  isWhole: boolean;
}

/** The same for one mark. `area` holds the pixels of all rows, for a few columns that begin at `left`. */
function measure({ width, data }: Pixels, left: number, mark: Mark, group: number): Thumb | null {
  const light = new Float32Array(data.length / 4);
  for (let i = 0, p = 0; i < light.length; i++, p += 4) light[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  const at = (x: number, y: number): number => light[y * width + x];
  const isSame = (a: number, b: number): boolean => Math.abs(a - b) <= SAME;
  // There can be a soft edge where something else begins.
  const [from, to] = [mark.above === 0 ? 0 : Math.min(mark.above + 2, mark.top), Math.max(mark.below - 2, mark.bottom)];
  /** How many of these rows are like that, where rows that are not looked at do not count. */
  const count = (start: number, end: number, isSo: (y: number) => boolean): number => {
    let rows = 0;
    for (let y = Math.max(from, start); y < Math.min(to, end); y++) if (isSo(y)) rows++;
    return rows;
  };
  const [upper, lower] = [mark.top + ROUND, mark.bottom - ROUND];
  const floats = 'column' in mark.ground;
  const beside = floats ? group >> 1 : -1;

  const lookAt = (x: number): Look | null => {
    if (x <= beside || x >= width) return null;
    let ground = (y: number): number => at(beside, y);
    if (!floats) {
      const counts = new Uint32Array(256);
      for (let y = from; y < to; y++) if (y < mark.top - ROUND || y >= mark.bottom + ROUND) counts[Math.round(at(x, y))]++;
      const level = counts.indexOf(Math.max(...counts));
      ground = () => level;
    }
    const differs = (y: number): boolean => !isSame(at(x, y), ground(y));
    const others = count(from, mark.top - ROUND, differs) + count(mark.bottom + ROUND, to, differs);
    const own = Int16Array.from({ length: lower - upper }, (_, k) => Math.round(at(x, upper + k)));
    const steps = own.map((value, k) => Math.round(value - ground(upper + k)));
    const ends = count(mark.top - 3 * ROUND, mark.top - ROUND, differs) <= ROUND && count(mark.bottom + ROUND, mark.bottom + 3 * ROUND, differs) <= ROUND;
    const rows = Math.max(0, mark.top - ROUND - from) + Math.max(0, to - mark.bottom - ROUND);
    return { ground, isClear: others <= rows * (1 - PLAIN[mark.kind]), light: middleOf(own), step: middleOf(steps), isWhole: ends && isEven(steps, own, steps.length * SOLID) };
  };
  const [start, end] = [mark.from * group - left, mark.to * group - left];
  const covered = new Map<number, Look>();
  const isCovered = (x: number): boolean => {
    const look = x >= start - group && x < end + group ? lookAt(x) : null;
    if (!look?.isClear || !look.isWhole || Math.abs(look.step) <= SAME) return false;
    if (!isSame(look.light, mark.light) && (look.step > 0 !== mark.step > 0 || Math.abs(look.step) < Math.abs(mark.step) * SOFT)) return false;
    covered.set(x, look);
    return true;
  };
  // Any of these columns can be the first one. A thumb can be narrower than a column of the strip.
  const middle = (start + end - 1) / 2;
  const seed = Array.from({ length: end - start }, (_, k) => start + k).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle)).find(isCovered);
  if (seed === undefined) return null;
  for (const step of [-1, 1]) for (let x = seed + step; isCovered(x); x += step);
  // The mark beside a chapter in a table of contents is only a line.
  if (covered.size < Math.max(THIN, group)) return null;

  // A box of the page can end below the thumb. There, only the thumb itself looks the same as in the column before.
  const thumb = at(seed, (mark.top + mark.bottom) >> 1);
  const goesOn = (x: number, before: number): boolean =>
    x > beside &&
    x >= 0 &&
    x < width &&
    count(upper, lower, (y) => isSame(at(x, y), at(before, y))) >= (lower - upper) * SOLID &&
    count(mark.top - ROUND, mark.top, (y) => !isSame(at(x, y), thumb)) + count(mark.bottom, mark.bottom + ROUND, (y) => !isSame(at(x, y), thumb)) >= ROUND;
  let [x, right] = [Math.min(...covered.keys()), Math.max(...covered.keys()) + 1];
  while (goesOn(x - 1, x)) x--;
  while (goesOn(right, right - 1)) right++;
  // Its edges can be soft, or look raised. The column beside a floating thumb is what will be drawn over it, so nothing of it must be left there.
  const isSoft = (x: number): boolean => {
    const look = x >= 0 ? lookAt(x) : null;
    return !!look?.isClear && look.step !== 0;
  };
  if (isSoft(x - 1)) x--;
  if (isSoft(right)) right++;

  const outside = x > beside + 1 ? x - 1 : right;
  const isEmpty = (y: number): boolean => [...covered].every(([x, { ground }]) => isSame(at(x, y), ground(y)));
  /** Whether a row shows nothing of the thumb. If there is something else, it goes on beside the thumb. */
  const isPlain = (y: number): boolean => isEmpty(y) || (outside < width && [...covered.keys()].every((x) => isSame(at(x, y), at(outside, y))));
  // The ends can be round, or seem to go on because something begins right below the thumb.
  let [first, last] = [mark.top, mark.bottom];
  while (first < last && isPlain(first)) first++;
  while (last > first && isPlain(last - 1)) last--;
  while (first > from && !isPlain(first - 1)) first--;
  while (last < to && !isPlain(last)) last++;
  if (last - first < LEAST || last - first > (mark.bottom - mark.top) * 1.3 + 4 * ROUND) return null;
  const rect = { x: left + x, w: right - x, y: first, h: last - first };
  // A margin goes on beside the thumb, and so does whatever interrupts it.
  const goesBeside = (y: number): boolean => isSame(at(x - 1, y), at(seed, y));
  const rows = first - ROUND - from + (to - last - ROUND);
  const isBeside = mark.kind === 'margin' && x > 0 && count(from, first - ROUND, goesBeside) + count(last + ROUND, to, goesBeside) >= rows * PLAIN.page;
  if (floats || isBeside) return { ...rect, empty: null };
  // Right beside the thumb, a compressed picture is not as plain as further away.
  const around = Array.from({ length: BLOCK }, (_, k) => [first - 2 - k, last + 1 + k]).flat();
  const empty = around.find((y) => y >= from && y < to && isEmpty(y)) ?? -1;
  return empty < 0 ? null : { ...rect, empty };
}
