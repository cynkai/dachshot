import type { Join } from './layout.ts';
import type { Bars } from './signature.ts';

/** A run of rows taken from one image. */
export interface Slice {
  image: number;
  /** First and last (exclusive) row of the image that is shown. */
  from: number;
  to: number;
  /** Row of the result at which it starts. */
  y: number;
}

/** A visible mark where two neighbouring screenshots do not overlap. */
export interface Break {
  y: number;
  height: number;
}

/** What goes where in the finished picture. */
export interface Plan {
  width: number;
  height: number;
  slices: Slice[];
  breaks: Break[];
}

export interface PlanOptions {
  /** Keep the status and title bar of the first screenshot. */
  topBar: boolean;
  /** Keep the input or tab bar of the last screenshot. */
  bottomBar: boolean;
  /** Draw a mark where something is missing. */
  marks: boolean;
}

/** Anything that is looked up by image number. */
export type ByImage<T> = Record<number, T>;

export function buildPlan(width: number, rows: ByImage<number>, order: number[], joins: Join[], bars: ByImage<Bars>, options: PlanOptions): Plan {
  const slices: Slice[] = [];
  const breaks: Break[] = [];
  const mark = Math.max(12, Math.round(width * 0.05));
  let y = 0;
  let from = options.topBar || order.length === 0 ? 0 : bars[order[0]].top;
  order.forEach((image, k) => {
    const join = joins[k];
    const last = k === order.length - 1;
    const to = last ? rows[image] - (options.bottomBar ? 0 : bars[image].bottom) : join.seam;
    if (to > from) {
      slices.push({ image, from, to, y });
      y += to - from;
    }
    if (last) return;
    if (join.confidence === 'none' && options.marks) {
      breaks.push({ y, height: mark });
      y += mark;
    }
    from = join.seam - join.offset;
  });
  return { width, height: y, slices, breaks };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A spot on one of the screenshots. */
export interface Place {
  image: number;
  rect: Rect;
}

/** The slice that is shown at a row of the result, or undefined inside a gap mark. */
export function sliceAt(plan: Plan, y: number): Slice | undefined {
  return plan.slices.find((s) => y >= s.y && y < s.y + s.to - s.from);
}

/**
 * Finds the same spot on every screenshot that shows it. Neighbours overlap, so something hidden on
 * one of them would come back as soon as a seam moves.
 */
export function sameSpot({ image, rect }: Place, order: number[], joins: Join[], rows: ByImage<number>, bars: ByImage<Bars>): Place[] {
  const at = order.indexOf(image);
  const found = [{ image, rect }];
  if (at < 0) return found;
  const add = (k: number, y: number): boolean => {
    // Content that lies under a bar of the other screenshot is not visible there.
    const { top, bottom } = bars[order[k]];
    const visible = y + rect.h > top && y < rows[order[k]] - bottom;
    if (visible) found.push({ image: order[k], rect: { ...rect, y } });
    return visible;
  };
  for (let k = at, y = rect.y; k + 1 < order.length && joins[k].confidence !== 'none'; k++) {
    y -= joins[k].offset;
    if (!add(k + 1, y)) break;
  }
  for (let k = at, y = rect.y; k > 0 && joins[k - 1].confidence !== 'none'; k--) {
    y += joins[k - 1].offset;
    if (!add(k - 1, y)) break;
  }
  return found;
}
