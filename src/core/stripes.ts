import type { Strip } from './types.ts';

/**
 * While this page watches a window, it wears a band of stripes along its upper edge. If somebody scrolls in
 * another tab of the same window, this page is in the picture as well, at first and at last. How long that
 * takes depends on the browser and on the other page, so it has to be told apart by its looks. These are the
 * heights of the stripes, a dark one first, then a light one, and so on.
 */
export const STRIPES = [2, 1, 3, 1, 2, 1, 2];

/** The first and the last one can run into what is beside them. */
const INNER = STRIPES.slice(1, -1);
const UNITS = INNER.reduce((sum, tall) => sum + tall, 0);
/** Brightness by which two stripes have to differ at least. */
const APART = 6;
/** Rows and part of its height by which a stripe can be off. Both of its edges can be drawn half a row away from where they should be. */
const ROWS = 1;
const PART = 0.25;
/**
 * Only every so many columns are looked at, and this part of all of them has to show the stripes. There can be
 * something beside the page, or above it: at first, that is where somebody has just chosen the window.
 */
const EVERY = 4;
const WIDE = 0.12;

/** Where the brightness changes, to a part of a row, and by how much. */
interface Edge {
  at: number;
  by: number;
}

/** Whether a screen shows the band, at any size and in any place. */
export function wearsStripes(strip: Strip): boolean {
  let before: Edge[] | null = null;
  let count = 0;
  for (let x = 0; x < strip.cols; x += EVERY) {
    const edges = stripesIn(edgesOf(strip, x));
    // Text can have the same rhythm by accident, but it does not look the same everywhere.
    const goesOn = edges?.every(({ at, by }, k) => before && Math.abs(at - before[k].at) < 0.5 && Math.abs(by - before[k].by) <= 2);
    count = edges ? (goesOn ? count + 1 : 1) : 0;
    if (count * EVERY >= strip.cols * WIDE) return true;
    before = edges;
  }
  return false;
}

/** The edges in one column. Where a stripe covers a row only in part, two or three changes make one edge. */
function edgesOf({ cols, rows, data }: Strip, x: number): Edge[] {
  const edges: Edge[] = [];
  let [by, weight] = [0, 0];
  const close = (): void => {
    if (Math.abs(by) >= APART) edges.push({ at: weight / by, by });
    [by, weight] = [0, 0];
  };
  for (let y = 1, i = cols + x; y < rows; y++, i += cols) {
    const change = data[i] - data[i - cols];
    if (change === 0 || change > 0 !== by > 0) close();
    by += change;
    weight += change * y;
  }
  close();
  return edges;
}

/** Those that belong to the band. */
function stripesIn(edges: Edge[]): Edge[] | null {
  for (let k = 0; k + INNER.length < edges.length; k++) {
    const some = edges.slice(k, k + INNER.length + 1);
    const unit = (some[INNER.length].at - some[0].at) / UNITS;
    const fits = INNER.every((tall, n) => some[n].by > 0 !== some[n + 1].by > 0 && Math.abs(some[n + 1].at - some[n].at - tall * unit) <= Math.max(ROWS, tall * unit * PART));
    if (fits) return some;
  }
  return null;
}
