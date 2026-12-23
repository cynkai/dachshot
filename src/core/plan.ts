import type { Join } from './layout.ts';
import type { Thumb } from './scrollbar.ts';
import type { Column } from './sides.ts';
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

/** A visible mark where something is missing. */
export interface Break {
  y: number;
  height: number;
  /** Number of the cut that it stands for. Without one, two screenshots do not overlap here. */
  cut?: number;
}

/**
 * A piece of a column that does not scroll, such as a menu. Every screenshot shows all of it once
 * more. So it is taken from the first one, and drawn over what the others have in that place.
 */
export interface Patch {
  /** Columns of the screenshots, and rows of the result. */
  x: number;
  w: number;
  y: number;
  h: number;
  image: number;
  /** Row of the image at which the piece starts. */
  from: number;
  /** The column has ended further up. Only that one empty row is shown, as high as needed. */
  empty: boolean;
}

/** A spot where the scroll bar was. Something from beside it is drawn over it, on the same screenshot. */
export interface Wipe {
  /** Columns of the screenshots, and rows of the result. */
  x: number;
  w: number;
  y: number;
  h: number;
  image: number;
  /** Row of the image at which it starts. */
  from: number;
  /** Row of the image that shows the empty track. Without one, every row is drawn out from the column before `x`. */
  empty: number | null;
}

/**
 * What goes where in the finished picture.
 *
 * Everything here is written for screenshots that are below each other. For those that are beside
 * each other, all of them are `turned`: what is called a row is one of their columns, counted from
 * the left, and what is called a column is one of their rows, counted from the top.
 */
export interface Plan {
  turned: boolean;
  width: number;
  height: number;
  /** Columns that are cut off at the left of every screenshot, and how wide those are as a whole. */
  left: number;
  full: number;
  slices: Slice[];
  /** Drawn over the slices. */
  patches: Patch[];
  /** Drawn over the slices as well. */
  wipes: Wipe[];
  breaks: Break[];
  /** Row of the result at which each join is, or `null` where it was cut away. */
  seams: (number | null)[];
}

export interface PlanOptions {
  /** Keep the status and title bar of the first screenshot. */
  topBar: boolean;
  /** Keep the input or tab bar of the last screenshot. */
  bottomBar: boolean;
  /** Draw a mark where something is missing. */
  marks: boolean;
  /** Show columns beside the content that do not scroll only once. */
  columns: boolean;
}

/** Anything that is looked up by image number. */
export type ByImage<T> = Record<number, T>;

/** The line above one row of a screenshot. */
export interface Edge {
  image: number;
  row: number;
}

/**
 * A part that was taken out. Both ends are fixed to a screenshot, even at the start and at the end of
 * the picture. Otherwise, screenshots that are added there later would vanish without a word.
 */
export interface Cut {
  from: Edge;
  to: Edge;
}

/** What was cut away: rows anywhere, and columns at both sides. */
export interface Trim {
  cuts: Cut[];
  left: number;
  right: number;
}

export const UNCUT: Trim = { cuts: [], left: 0, right: 0 };

/**
 * Where a picture is that somebody has cut out by hand, among others that begin and end elsewhere: its
 * first column and its width, and the row of the screen from which it was taken, as far as that is known.
 */
export interface Span {
  left: number;
  width: number;
  top: number;
  /** Colour of what is beside it, where others are wider. */
  color: [number, number, number];
}

/** Everything that decides where each row of each screenshot ends up. */
export interface Arrangement {
  order: number[];
  joins: Join[];
  rows: ByImage<number>;
  bars: ByImage<Bars>;
  /** Without them, every screenshot takes all of the width. */
  spans?: ByImage<Span>;
  /** Where the scroll bar shows how far the page has been scrolled. */
  thumbs?: ByImage<Thumb>;
}

/** For every screenshot, the row of the whole picture at which it starts. Nothing is cut away yet. */
export function startsOf({ order, joins }: Pick<Arrangement, 'order' | 'joins'>): number[] {
  const starts = [0];
  for (let k = 1; k < order.length; k++) starts.push(starts[k - 1] + joins[k - 1].offset);
  return starts;
}

/** The first and the last line of the content, between the bars at both ends. */
export function endsOf({ order, rows, bars }: Arrangement): [Edge, Edge] {
  const last = order[order.length - 1];
  return [
    { image: order[0], row: bars[order[0]].top },
    { image: last, row: rows[last] - bars[last].bottom },
  ];
}

/** The rows of the whole picture that a cut takes out, or `null` if there are none. */
function rangeOf(cut: Cut, arrangement: Arrangement, starts: number[]): [number, number] | null {
  const { order } = arrangement;
  const at = ({ image, row }: Edge): number => starts[order.indexOf(image)] + row;
  const [first, end] = endsOf(arrangement).map(at);
  // Bars are measured again when screenshots are added. That must not leave a few rows at one end.
  const crumb = arrangement.rows[order[0]] * 0.015;
  const [from, to] = [at(cut.from), at(cut.to)];
  const range: [number, number] = [from < first + crumb ? first : from, to > end - crumb ? end : to];
  return range[0] < range[1] ? range : null;
}

/** Adds a cut to the others. Those that it touches become part of it. */
export function withCut(cuts: Cut[], added: Cut, stack: Arrangement): Cut[] {
  const starts = startsOf(stack);
  let cut = added;
  let range = rangeOf(cut, stack, starts);
  if (!range) return cuts;
  const others: Cut[] = [];
  for (const other of cuts) {
    const old = rangeOf(other, stack, starts);
    if (!old) continue;
    if (old[1] < range[0] || old[0] > range[1]) {
      others.push(other);
      continue;
    }
    cut = { from: old[0] < range[0] ? other.from : cut.from, to: old[1] > range[1] ? other.to : cut.to };
    range = [Math.min(old[0], range[0]), Math.max(old[1], range[1])];
  }
  return [...others, cut];
}

export function buildPlan(full: number, rows: ByImage<number>, order: number[], joins: Join[], bars: ByImage<Bars>, options: PlanOptions, trim: Trim = UNCUT, turned = false, thumbs: ByImage<Thumb> = {}): Plan {
  const width = full - trim.left - trim.right;
  const plan: Plan = { turned, width, height: 0, left: trim.left, full, slices: [], patches: [], wipes: [], breaks: [], seams: joins.map(() => null) };
  if (order.length === 0) return plan;
  const last = order.length - 1;
  const starts = startsOf({ order, joins });
  const seams = joins.map((join, k) => starts[k] + join.seam);
  const arrangement = { order, joins, rows, bars };
  const end = starts[last] + rows[order[last]];
  const [top, bottom] = [bars[order[0]].top, end - bars[order[last]].bottom];

  // The rows that stay: the content between the cuts, and the bars at both ends if they are wanted.
  const cuts = trim.cuts.flatMap((cut, index) => {
    const range = rangeOf(cut, arrangement, starts);
    return range ? [{ index, from: range[0], to: range[1] }] : [];
  });
  cuts.sort((a, b) => a.from - b.from);
  const kept: { from: number; to: number; cut?: number }[] = [];
  let at = top;
  for (const cut of [...cuts, { index: undefined, from: bottom, to: bottom }]) {
    if (cut.from > at) kept.push({ from: at, to: cut.from, cut: cut.index });
    else if (kept.length > 0) kept[kept.length - 1].cut ??= cut.index;
    at = Math.max(at, cut.to);
  }
  if (at >= bottom && kept.length > 0) kept[kept.length - 1].cut = undefined;
  if (options.topBar && top > 0) kept.unshift({ from: 0, to: top });
  if (options.bottomBar && bottom < end) kept.push({ from: bottom, to: end });

  const height = Math.max(12, Math.round(width * 0.05));
  const mark = (cut?: number): void => {
    if (!options.marks) return;
    plan.breaks.push({ y: plan.height, height, ...(cut === undefined ? {} : { cut }) });
    plan.height += height;
  };
  const show = (from: number, to: number): void => {
    for (let k = 0; k <= last; k++) {
      const [start, stop] = [Math.max(from, k > 0 ? seams[k - 1] : 0), Math.min(to, seams[k] ?? end)];
      if (stop > start) {
        const slice = { image: order[k], from: start - starts[k], to: stop - starts[k], y: plan.height };
        const before = plan.slices[plan.slices.length - 1];
        if (before?.image === slice.image && before.to === slice.from && before.y + before.to - before.from === slice.y) before.to = slice.to;
        else plan.slices.push(slice);
        plan.height += stop - start;
      }
      if (k < last && seams[k] > from && seams[k] < to) {
        plan.seams[k] = plan.height;
        if (joins[k].confidence === 'none') mark();
      }
    }
  };
  for (const part of kept) {
    show(part.from, part.to);
    if (part.cut !== undefined) mark(part.cut);
  }
  if (options.columns) {
    const sources = { left: columnSources(joins, 'left'), right: columnSources(joins, 'right') };
    for (const slice of plan.slices) {
      const k = order.indexOf(slice.image);
      for (const side of ['left', 'right'] as const) {
        const source = sources[side][k];
        if (!source) continue;
        const [image, { width: w, empty, aboveBar }] = [order[source.from], source.column];
        const x = side === 'left' ? 0 : full - w;
        // The same rows, counted from the start of the screenshot that shows the column.
        const shift = starts[k] - starts[source.from];
        const stop = Math.min(slice.to, aboveBar && k === last ? rows[slice.image] - bars[slice.image].bottom : Infinity) + shift;
        const end = rows[image] - (aboveBar ? bars[image].bottom : 0);
        const add = (from: number, to: number, row: number | null): void => {
          if (to > from) plan.patches.push({ x, w, y: slice.y + from - shift - slice.from, h: to - from, image, from: row ?? from, empty: row !== null });
        };
        add(slice.from + shift, Math.min(stop, end), null);
        add(Math.max(slice.from + shift, end), stop, empty);
      }
    }
  }
  // The scroll bar says something about each of the screenshots, but nothing about the whole.
  for (const { image, from, to, y } of plan.slices) {
    const thumb = thumbs[image];
    if (!thumb) continue;
    // A column that is drawn over the slice hides the thumb already.
    const over = plan.patches.filter(({ x, w }) => thumb.x >= x && thumb.x + thumb.w <= x + w);
    const [first, last] = [Math.max(from, thumb.y), Math.min(to, thumb.y + thumb.h)];
    const free = (row: number): boolean => !over.some((p) => y + row - from >= p.y && y + row - from < p.y + p.h);
    for (let row = first; row < last; row++) {
      if (!free(row)) continue;
      const start = row;
      while (row < last && free(row)) row++;
      plan.wipes.push({ x: thumb.x, w: thumb.w, y: y + start - from, h: row - start, image, from: start, empty: thumb.empty });
    }
  }
  for (const { image, x, w, y, h, from, empty } of plan.patches) {
    const thumb = thumbs[image];
    if (!thumb || thumb.x < x || thumb.x + thumb.w > x + w) continue;
    const [first, last] = [Math.max(from, thumb.y), Math.min(from + (empty ? 1 : h), thumb.y + thumb.h)];
    if (last <= first) continue;
    // The row that is drawn out can be one with the thumb on it.
    if (!empty) plan.wipes.push({ x: thumb.x, w: thumb.w, y: y + first - from, h: last - first, image, from: first, empty: thumb.empty });
    else if (thumb.empty !== null) plan.wipes.push({ x: thumb.x, w: thumb.w, y, h, image, from, empty: thumb.empty });
  }
  return plan;
}

/** For every screenshot, the one further up that already shows the same column, if there is one. */
function columnSources(joins: Join[], side: 'left' | 'right'): ({ from: number; column: Column } | null)[] {
  const sources: ({ from: number; column: Column } | null)[] = [null];
  joins.forEach(({ still }, k) => {
    const column = still[side];
    const before = sources[k];
    sources.push(column ? (before ?? { from: k, column }) : null);
  });
  return sources;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The same rectangle on a screenshot that is turned, or turned back. */
export function turn({ x, y, w, h }: Rect): Rect {
  return { x: y, y: x, w: h, h: w };
}

/** A spot on one of the screenshots. */
export interface Place {
  image: number;
  rect: Rect;
}

/** The row of the result at which a line is, or the closest one if it was cut away. */
export function locate({ image, row }: Edge, plan: Plan, arrangement: Arrangement): number {
  const starts = startsOf(arrangement);
  const start = (id: number): number => starts[arrangement.order.indexOf(id)];
  const wanted = start(image) + row;
  let best = 0;
  let distance = Infinity;
  for (const slice of plan.slices) {
    const [from, to] = [start(slice.image) + slice.from, start(slice.image) + slice.to];
    const there = Math.max(from, Math.min(to, wanted));
    if (Math.abs(there - wanted) >= distance) continue;
    distance = Math.abs(there - wanted);
    best = slice.y + there - from;
  }
  return best;
}

/** The piece of a column that is drawn over the slices at one spot of the result. */
export function patchAt({ patches, left }: Pick<Plan, 'patches' | 'left'>, x: number, y: number): Patch | undefined {
  return patches.find((p) => x + left >= p.x && x + left < p.x + p.w && y >= p.y && y < p.y + p.h);
}

/** Whether any part of a spot on a screenshot can be seen in the result. */
export function isShown({ image, rect }: Place, { slices, patches }: Pick<Plan, 'slices' | 'patches'>): boolean {
  const meets = (at: number, size: number, from: number, to: number): boolean => at < to && at + size > from;
  if (patches.some((p) => p.image === image && !p.empty && meets(rect.y, rect.h, p.from, p.from + p.h) && meets(rect.x, rect.w, p.x, p.x + p.w))) return true;
  return slices.some((s) => {
    if (s.image !== image || !meets(rect.y, rect.h, s.from, s.to)) return false;
    // All of it may be below a column that is drawn over it.
    const [middle, y] = [rect.x + rect.w / 2, s.y + Math.max(rect.y, s.from) - s.from];
    return !patches.some((p) => y >= p.y && y < p.y + p.h && middle >= p.x && middle < p.x + p.w);
  });
}

/** The slice that is shown at a row of the result, or undefined inside a gap mark. */
export function sliceAt(plan: Pick<Plan, 'slices'>, y: number): Slice | undefined {
  return plan.slices.find((s) => y >= s.y && y < s.y + s.to - s.from);
}

/**
 * Finds the same spot on every screenshot that shows it. Neighbours overlap, so something hidden on
 * one of them would come back as soon as a seam moves.
 */
export function sameSpot({ image, rect }: Place, full: number, { order, joins, rows, bars, spans }: Arrangement): Place[] {
  const at = order.indexOf(image);
  const found = [{ image, rect }];
  const middle = rect.y + rect.h / 2;
  // What is on a bar does not belong to the page, so it is nowhere on the pages of the others.
  if (at < 0 || middle < bars[image].top || middle >= rows[image] - bars[image].bottom) return found;
  const across = rect.x + rect.w / 2;
  /** Columns beside the content do not scroll, so everything on them is in the same place of the screen again. */
  const isStill = ({ still: { left, right } }: Join): boolean => (left !== null && across < left.width) || (right !== null && across >= full - right.width);
  const top = (k: number): number => spans?.[order[k]].top ?? 0;
  const step = (k: number): number => (isStill(joins[k]) ? top(k + 1) - top(k) : joins[k].offset);
  const add = (k: number, y: number): boolean => {
    // Content that lies under a bar of the other screenshot is not visible there.
    const { top, bottom } = bars[order[k]];
    const visible = y + rect.h > top && y < rows[order[k]] - bottom;
    if (visible) found.push({ image: order[k], rect: { ...rect, y } });
    return visible;
  };
  for (let k = at, y = rect.y; k + 1 < order.length && (joins[k].confidence !== 'none' || isStill(joins[k])); k++) {
    y -= step(k);
    if (!add(k + 1, y)) break;
  }
  for (let k = at, y = rect.y; k > 0 && (joins[k - 1].confidence !== 'none' || isStill(joins[k - 1])); k--) {
    y += step(k - 1);
    if (!add(k - 1, y)) break;
  }
  return found;
}
