import type { Rect } from '../core/plan.ts';
import { across, type Group } from './areas.ts';
import { around, CHANGED, isNear, isPlain, NEXT, SAME, type Sheet, type Side, SLIGHT, SLOW, STRETCHED, TILE, TOLERANCE } from './sheet.ts';
import { apart, isCovered, isRedrawn } from './soft.ts';
import { stretchOf } from './stretch.ts';
import { Tiles } from './tiles.ts';

/**
 * Where things can be a little different without being a change of their own. Nothing on a page moves by itself, or is drawn in
 * another way. So this always comes from something else that has changed.
 */
export interface Slack {
  /** Above this row, nothing looks different on either picture. */
  first: number;
  /** Above this row, nothing has moved up or down. Below it, everything can be off by a pixel of the page. */
  start: number;
  /** Whether what is in a row can be a little further to the side, because something else around there has changed. */
  isLoose: (y: number) => boolean;
  /** Whether something in a row is certainly further to the side. */
  isMoved: (y: number) => boolean;
}

/** If something becomes another one, a table can give all of its columns other widths. What is new only has an effect on what is beside it. */
const [FAR, BESIDE] = [400, 16];

export function slackOf(sheet: Sheet, changed: Group[], scale: number): Slack {
  const { height } = sheet.after;
  const { start, sideways } = movedIn(sheet, Math.ceil(scale) + 1);
  const loose = new Uint8Array(height);
  const first = changed.reduce((row, { before, after }) => [...before, ...after].reduce((row, { y }) => Math.min(row, y), row), Infinity);
  for (const { before, after } of changed) {
    const { y, h } = after.length > 0 ? around(after) : across(sheet, true, around(before));
    const more = (before.length > 0 && after.length > 0 ? FAR : BESIDE) * scale;
    loose.fill(1, Math.max(0, y - more), y + h + more);
  }
  return { first, start, isLoose: (y) => loose[y] === 1, isMoved: (y) => sideways[y] === 1 };
}

/** So many pixels of a square have to say that it has moved, and so many of them have to look different at the place where they were. */
const [MOST, CLEAR] = [TILE ** 2 * 0.75, 8];
/** Colours that are further apart than this do not only look different because something is drawn in another way. */
const DISTINCT = 24;
/** Something that has moved has at least two such squares, and the second one is not further down than this. */
const CLOSE = 5;
/** Round corners look as if a part of them had moved by a few pixels. That does not count if there is nothing within so many rows below it that really has. */
const [FEW, SIGHT] = [3, 160];

/** The first row, on either picture, with something that is higher or lower on the other one, even if it is only by one pixel, and all rows with something that is further to the side. */
function movedIn(sheet: Sheet, off: number): { start: number; sideways: Uint8Array } {
  const { before, after, shifts } = sheet;
  /** Whether something else is at the place where a pixel would be if it had only moved in the other direction, or not at all. */
  const isClear = (x: number, y: number, isDown: boolean, dy: number, tolerance = DISTINCT): boolean => {
    const row = isDown ? y : y - dy;
    return x < before.width && row >= 0 && row < before.height && !isNear(before.px[row * before.width + x], after.px[y * after.width + x], tolerance);
  };
  /** Which way a whole square has moved up or down, or to the side, or 0. */
  const wayOf = (left: number, top: number, isDown: boolean): number => {
    const counts = new Map<number, [number, number]>();
    for (let y = top; y < top + TILE; y++) for (let x = left; x < left + TILE; x++) {
      const by = after.by[y * after.width + x];
      const { dx, dy } = shifts[by];
      if ((isDown ? dy : dx) === 0) continue;
      const own = counts.get(by) ?? [0, 0];
      counts.set(by, own);
      own[0]++;
      if (isClear(x, y, isDown, dy)) own[1]++;
    }
    for (const [by, [all, clear]] of counts) if (all >= MOST && clear >= CLEAR) return by;
    return 0;
  };
  const sideways = new Uint8Array(after.height);
  let first: { by: number; row: number } | null = null;
  /** Where squares were last seen that have moved in a certain way. */
  const [down, across] = [new Map<number, number>(), new Map<number, number>()];
  for (let top = 0; top + TILE <= after.height; top += TILE) for (let left = 0; left + TILE <= after.width; left += TILE) {
    for (const [isDown, seen] of [[true, down], [false, across]] as const) {
      if (isDown && first) continue;
      const by = wayOf(left, top, isDown);
      const last = seen.get(by);
      if (by > 0 && last !== undefined && top - last <= CLOSE * TILE) {
        if (isDown) first = { by, row: last };
        else sideways.fill(1, Math.max(0, last - TILE), top + 2 * TILE);
      }
      seen.set(by, top);
    }
  }
  if (!first) return { start: Infinity, sideways };
  const { by, row } = first;
  const { dx, dy } = shifts[by];
  const isFew = Math.abs(dx) <= FEW && Math.abs(dy) <= FEW;
  const close = row - SIGHT;
  /** Whether a pixel is at the edge of something that has moved in one of these ways. */
  const isOne = (x: number, y: number, isWay: (by: number) => boolean): boolean => {
    const own = after.by[y * after.width + x];
    return isWay(own) && isClear(x, y, true, shifts[own].dy, isFew || y < close ? DISTINCT : TOLERANCE) && sheet.isThing(after, y * after.width + x);
  };
  const isIn = (y: number, isWay: (by: number) => boolean): boolean => {
    for (let x = 0; x < after.width; x++) if (isOne(x, y, isWay)) return true;
    return false;
  };
  // What was seen first can be the place where something was, with nothing on it now.
  let top = row;
  while (top < after.height && !isIn(top, (way) => shifts[way].dy !== 0)) top++;
  if (top === after.height) top = row;
  // The upper border of a box belongs to what is in it.
  for (let y = top; y >= Math.max(0, isFew ? close : 0); y--) if (isIn(y, (way) => way === by)) top = y;
  // If it has moved down, there is something else now at the place where it was. Of what is in the same row, some can have gone a pixel further than the rest.
  let start = Math.min(top, top - dy);
  for (let y = top; y < Math.min(after.height, top + off); y++) for (let x = 0; x < after.width; x++) if (isOne(x, y, (way) => Math.abs(shifts[way].dy - dy) < off)) start = Math.min(start, y - shifts[after.by[y * after.width + x]].dy);
  return { start, sideways };
}

/**
 * Marks everything as changed that is different without a reason: what is not the very same at the same place if nothing has moved, and
 * what does not look the same any more after everything around it has only gone up or down. If something has gone to the side, that is
 * left out at first. `known` is what has been found by then: if none of it is there, nobody knows why it has.
 * Gives back whether there is anything like that.
 */
export function compareStill(sheet: Sheet, slack: Slack, scale: number, known?: Known[]): boolean {
  if (sheet.before.width !== sheet.after.width) return false;
  const off = KNOWN * scale;
  const boxes = known?.flatMap(({ before, after }) => [before ?? [], after ?? []].flat());
  const isFound = compareAbove(sheet, slack, boxes && ((u, v) => boxes.some(({ x, y, w, h }) => u >= x - off && v >= y - off && u < x + w + off && v < y + h + off)));
  // If there is no whole number of pixels for one of the page, boxes are not drawn at whole ones either.
  if (scale % 1 !== 0) return isFound;
  const rows = known?.map(({ before, after }) => (after ?? before)!);
  const isOut = (v: number): boolean => slack.isLoose(v) || (slack.isMoved(v) && (!rows || rows.some(({ y, h }) => v >= y - off && v < y + h + off)));
  return [true, false].map((isBefore) => compareBelow(sheet, slack.start, isOut, scale, isBefore)).some(Boolean) || isFound;
}

/** Where something is that has been found, or `null` if it is not there. */
interface Known {
  before: Rect | null;
  after: Rect | null;
}

/** What is so close to something that has been found belongs to it. */
const KNOWN = 8;

function compareAbove(sheet: Sheet, { first, start, isLoose, isMoved }: Slack, isKnown?: (x: number, y: number) => boolean): boolean {
  const { before, after } = sheet;
  let isFound = false;
  const mark = (i: number, state: number): void => {
    before.state[i] = after.state[i] = state;
    before.by[i] = after.by[i] = 0;
    isFound ||= state === CHANGED;
  };
  const soft = new Tiles<number[]>(after);
  const end = Math.min(start, before.height, after.height);
  for (let y = 0; y < end; y++) {
    if (isLoose(y) || (isMoved(y) && !isKnown)) continue;
    for (let i = y * after.width, stop = i + after.width; i < stop; i++) {
      if (isNear(before.px[i], after.px[i]) || after.state[i] === STRETCHED || after.state[i] === CHANGED || isKnown?.(i % after.width, y)) continue;
      // Something is gone, and there is nothing in its place.
      if (before.state[i] === CHANGED && isSoft(after, i)) continue;
      if (!isSoft(before, i) || !isSoft(after, i)) mark(i, CHANGED);
      // Below a change, nobody can see whether a gradient has moved.
      else if (y < first) soft.at(i, () => []).push(i);
    }
  }
  // Only a gradient can be different all the way because of something further down: it is longer if there is more room for it.
  for (const { squares, box } of soft.regions(() => true)) {
    const isStretched = stretchOf(sheet, box);
    for (const { own } of squares) for (const i of own) mark(i, isStretched?.(i) ? STRETCHED : CHANGED);
  }
  return isFound;
}

/** Differences that nobody can see: one pixel of the page that is this much lighter or darker, or more pixels that share it. */
const LITTLE = 120;

/** Stands for a way that does not only lead up or down. */
const AWAY = 0x7fffffff;

/** Everything has gone up or down there. So boxes can begin and end one pixel of the page further, and pictures are stretched a little, but nothing is different to the sides. */
function compareBelow(sheet: Sheet, start: number, isOut: (y: number) => boolean, scale: number, isBefore: boolean): boolean {
  const { shifts } = sheet;
  const [side, other, sign] = isBefore ? [sheet.before, sheet.after, 1] : [sheet.after, sheet.before, -1];
  const { px, state, by, width, height } = side;
  const off = Math.ceil(scale);
  const sumOf = (all: { by: number }[]): number => all.reduce((sum, { by }) => sum + by, 0);
  /** Whether a pixel of the other picture has only gone up or down, and looks as before. */
  const isFound = (to: Side, j: number): boolean => {
    const { dx, dy } = shifts[to.by[j]];
    return to.by[j] > 0 && dx === 0 && isNear(to.px[j], px[j - dy * sign * width]);
  };
  /** What is different in each square, where it should be on the other picture, and how different it is. */
  const odd = new Tiles<{ at: number; to: number; by: number }[]>(side);
  /** How far away on the other picture everything is that has gone up or down. */
  const steps = Int32Array.from(shifts, ({ dx, dy }, k) => (k === 0 || dx !== 0 ? AWAY : dy * sign * width));
  for (let top = 0; top < height; top += TILE) for (let left = 0; left < width; left += TILE) {
    const own: number[] = [];
    for (let y = top; y < Math.min(height, top + TILE); y++) for (let i = y * width + left, stop = y * width + Math.min(width, left + TILE); i < stop; i++) {
      if (state[i] !== SAME && state[i] !== SLIGHT) continue;
      const step = steps[by[i]];
      if (step === AWAY || (px[i] !== other.px[i + step] && !isNear(px[i], other.px[i + step]))) own.push(i);
    }
    if (own.length === 0) continue;
    const ways = upright(sheet, side, left, top);
    const row = top + (isBefore ? ways[0] ?? 0 : 0);
    if (ways.length === 0 || row + TILE <= start || isOut(row) || isOut(row + TILE - 1)) continue;
    const isFlat = isPlain(side, left, top);
    /** Where a pixel can be on the other picture if it has only gone up or down. */
    const placesOf = (i: number, dy: number): number[] => Array.from({ length: 2 * off + 1 }, (_, k) => i + (dy + k - off) * sign * width).filter((j) => j >= 0 && j < other.px.length);
    const isSame = (i: number, dy: number): boolean => placesOf(i, dy).some((j) => isNear(px[i], other.px[j]) || (isFlat ? isCovered(side, i, other, j, scale) : isAlike(side, i, other, j)));
    const [least] = ways.map((dy) => ({ dy, left: own.filter((i) => !isSame(i, dy)) })).sort((p, q) => p.left.length - q.left.length);
    const found = least.left.flatMap((at) => {
      const to = at + least.dy * sign * width;
      const isIn = to >= 0 && to < other.px.length;
      // If there is nothing here, and what is there on the other picture has come from another place, both of them are as they should be.
      if (isIn && isSoft(side, at) && isFound(other, to)) return [];
      return [{ at, to: isIn ? to : -1, by: Math.min(255, ...placesOf(at, least.dy).map((j) => apart(px[at], other.px[j]))) }];
    });
    // In a picture that is drawn again, there is always something somewhere.
    if (found.length > 0 && (isFlat || sumOf(found) > LITTLE * scale ** 2)) odd.at(found[0].at, () => found);
  }
  let isAny = false;
  for (const { squares } of odd.regions(() => true)) {
    const all = squares.flatMap(({ own }) => own);
    if (sumOf(all) <= LITTLE * scale ** 2) continue;
    isAny = true;
    for (const { at, to } of all) {
      [state[at], by[at]] = [CHANGED, 0];
      if (to >= 0) [other.state[to], other.by[to]] = [CHANGED, 0];
    }
  }
  return isAny;
}

/** How far things in and around a square have gone up or down, the most common ways first. */
function upright({ shifts }: Sheet, { by, width, height }: Side, left: number, top: number): number[] {
  const votes = new Map<number, number>();
  for (let y = Math.max(0, top - TILE); y < Math.min(height, top + 2 * TILE); y++) for (let i = y * width + Math.max(0, left - TILE), stop = y * width + Math.min(width, left + 2 * TILE); i < stop; i++) {
    const { dx, base } = shifts[by[i]];
    if (by[i] > 0 && dx === 0) votes.set(shifts[base].dy, (votes.get(shifts[base].dy) ?? 0) + 1);
  }
  return [...votes].sort((p, q) => q[1] - p[1]).slice(0, 2).map(([dy]) => dy);
}

/** Whether there is no edge at a place. */
function isSoft({ px, width, height }: Side, i: number): boolean {
  const [x, y] = [i % width, Math.floor(i / width)];
  return NEXT.every(([c, r]) => x + c < 0 || x + c >= width || y + r < 0 || y + r >= height || isNear(px[i], px[i + r * width + c], SLOW));
}

/** Whether two pixels can be the same place of a picture that was drawn again in another size. If it has become a pixel higher, it can be cut off at the sides as well. */
function isAlike(side: Side, i: number, other: Side, j: number): boolean {
  return isRedrawn(side, other, i % side.width, Math.floor(i / side.width), j % other.width, Math.floor(j / other.width));
}
