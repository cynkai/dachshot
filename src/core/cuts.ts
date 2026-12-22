import type { ByImage, Plan } from './plan.ts';
import { NO_MARGINS, type Strip } from './types.ts';

/** How much would be damaged by cutting the result above each row: 0 for empty rows. */
export function cutCosts(plan: Plan, strips: ByImage<Strip>): Float32Array {
  const costs = new Float32Array(plan.height);
  const add = (image: number, from: number, y: number, rows: number, first: number, last: number): void => {
    const { cols, group, data, margins = NO_MARGINS } = strips[image];
    const [x0, x1] = [first, last].map((x) => Math.round((x - margins.left) / group)).map((x) => Math.max(1, Math.min(cols, x)));
    // Nothing is known about the few rows that are not on the strip.
    for (let row = Math.max(0, margins.top - from); row < Math.min(rows, margins.top + strips[image].rows - from); row++) {
      for (let i = (from + row - margins.top) * cols + x0, stop = (from + row - margins.top) * cols + x1; i < stop; i++) {
        const g = data[i] - data[i - 1];
        if (g > 10 || g < -10) costs[y + row]++;
      }
    }
  };
  for (const { image, from, to, y } of plan.slices) {
    // Below a column that is drawn over it, a slice cannot be seen.
    const over = plan.patches.filter((p) => p.y >= y && p.y < y + to - from);
    const first = Math.max(0, ...over.filter((p) => p.x === 0).map((p) => p.w));
    const last = Math.min(plan.full, ...over.filter((p) => p.x > 0).map((p) => p.x));
    add(image, from, y, to - from, first, last);
  }
  for (const { image, from, y, h, x, w, empty } of plan.patches) if (!empty) add(image, from, y, h, x, x + w);
  return costs;
}

/** Picks the emptiest row between `lo` and `hi`, near `ideal` when several are equally good. */
export function quietRow(costs: Float32Array, ideal: number, lo: number, hi: number): number {
  let best = ideal;
  let bestCost = Infinity;
  for (let y = Math.max(1, lo); y <= Math.min(costs.length - 1, hi); y++) {
    // Two rows either side, so that the cut does not touch the text next to it.
    let around = 0;
    for (let k = Math.max(0, y - 3); k < Math.min(costs.length, y + 3); k++) around += costs[k];
    const cost = around + (Math.abs(y - ideal) / (hi - lo + 1)) * 4;
    if (cost < bestCost) {
      bestCost = cost;
      best = y;
    }
  }
  return best;
}

/** The middle of the empty stretch closest to a row, so that a cut there leaves the same space on both sides. */
export function betweenLines(costs: Float32Array, y: number, reach: number): number {
  const best = quietRow(costs, y, y - reach, y + reach);
  let [from, to] = [best, best];
  while (from > 1 && best - from < reach && costs[from - 1] <= costs[best]) from--;
  while (to < costs.length - 1 && to - best < reach && costs[to + 1] <= costs[best]) to++;
  return Math.round((from + to) / 2);
}

/** Cuts the result into pieces that are at most `most` rows high. Returns the start of every piece. */
export function pages(costs: Float32Array, most: number): number[] {
  const starts = [0];
  for (;;) {
    const from = starts[starts.length - 1];
    if (costs.length - from <= most) return starts;
    starts.push(quietRow(costs, from + most, from + Math.ceil(most * 0.75), from + most));
  }
}

/** Cuts the result into `count` pieces of about the same height. Returns the start of every piece. */
export function split(costs: Float32Array, count: number): number[] {
  const size = costs.length / count;
  const starts = [0];
  for (let k = 1; k < count; k++) {
    const ideal = Math.round(k * size);
    const y = quietRow(costs, ideal, Math.round(ideal - size * 0.2), Math.round(ideal + size * 0.2));
    if (y > starts[starts.length - 1]) starts.push(y);
  }
  return starts;
}
