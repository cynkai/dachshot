import type { Range } from './signature.ts';
import type { Strip } from './types.ts';

/** Brightness steps on a row without which there is nothing on it. */
const EDGE = 12;
const EDGES = 2;
/** What moves by no more than this has stayed where it is. */
const STILL = 2;
/** Part of the rows that can be different although everything is the same. A line can be drawn one row further down. */
const ODD = 0.005;
/** Rows that have to be the same at a distance, or there is nothing in it. */
const FEW = 3;

/** One number for every row of a screenshot, which is the same only if everything on the row is. */
export interface Lines {
  print: Uint32Array;
  /** Whether there is anything on the row. Empty rows are the same everywhere, which proves nothing. */
  marked: Uint8Array;
}

/** What two screenshots have in common at one distance, to the last pixel. */
export interface Same {
  offset: number;
  /** Rows with something on them in the longest stretch without any difference. */
  long: number;
  /** Whether that is everything that both of them show. */
  isWhole: boolean;
}

export function linesOf({ cols, rows, data }: Strip, [first, last]: Range): Lines {
  const [print, marked] = [new Uint32Array(rows), new Uint8Array(rows)];
  for (let y = 0; y < rows; y++) {
    let [hash, edges] = [2166136261, 0];
    for (let i = y * cols + first, stop = y * cols + last, before = data[i]; i < stop; i++) {
      const value = data[i];
      if (value - before > EDGE || before - value > EDGE) edges++;
      hash = Math.imul(hash ^ value, 16777619);
      before = value;
    }
    print[y] = hash >>> 0;
    if (edges >= EDGES) marked[y] = 1;
  }
  return { print, marked };
}

/**
 * Every distance at which two screenshots have something in common, the longest stretch first. `top` and
 * `bottom` are the rows at both ends that do not scroll. Only distances within `range` are looked at.
 */
export function sameAt(a: Lines, b: Lines, top: number, bottom: number, range: Range = [-Infinity, Infinity]): Same[] {
  const [last, end] = [a.print.length - bottom, b.print.length - bottom];
  const rowsOf = new Map<number, number[]>();
  for (let y = top; y < end; y++) {
    if (!b.marked[y]) continue;
    const rows = rowsOf.get(b.print[y]);
    if (rows) rows.push(y);
    else rowsOf.set(b.print[y], [y]);
  }
  // Only where some rows are the same, it is worth looking at all of them.
  const votes = new Uint16Array(last + end);
  for (let y = top; y < last; y++) if (a.marked[y]) for (const other of rowsOf.get(a.print[y]) ?? []) votes[y - other + end]++;
  const found: Same[] = [];
  for (let offset = Math.max(Math.ceil(range[0]), top + 1 - end), most = Math.min(range[1] + 1, last - top); offset < most; offset++) {
    if (Math.abs(offset) <= STILL || votes[offset + end] < FEW) continue;
    const [from, to] = [Math.max(top, top + offset), Math.min(last, end + offset)];
    let [run, long, differs] = [0, 0, 0];
    for (let y = from; y < to; y++) {
      if (a.print[y] !== b.print[y - offset]) {
        run = 0;
        differs++;
      } else if (a.marked[y] && ++run > long) long = run;
    }
    found.push({ offset, long, isWhole: differs <= 1 + (to - from) * ODD });
  }
  return found.sort((p, q) => q.long - p.long);
}
