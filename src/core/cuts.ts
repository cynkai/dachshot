import type { ByImage, Plan } from './plan.ts';
import type { Strip } from './types.ts';

/** How much would be damaged by cutting the result above each row: 0 for empty rows. */
export function cutCosts(plan: Plan, strips: ByImage<Strip>): Float32Array {
  const costs = new Float32Array(plan.height);
  for (const { image, from, to, y } of plan.slices) {
    const { cols, data } = strips[image];
    for (let row = from; row < to; row++) {
      let busy = 0;
      for (let i = row * cols + 1, stop = (row + 1) * cols; i < stop; i++) {
        const g = data[i] - data[i - 1];
        if (g > 10 || g < -10) busy++;
      }
      costs[y + row - from] = busy;
    }
  }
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
