import type { Rect } from '../core/plan.ts';
import { edges } from './grow.ts';
import { CHANGED, isNear, isPlain, NEXT, PAPER, SAME, type Sheet, type Side, SLOW, STRETCHED, TILE, UNKNOWN } from './sheet.ts';
import { Shades } from './shades.ts';
import { stretchOf } from './stretch.ts';
import { type Region, Tiles } from './tiles.ts';

/** How far away something that is known can be to say how a blank place has moved. */
const SIGHT = 160;
/** More edges than this are not in a row where there is nothing. */
const AREAS = 8;
/** How many pixels of a square have to have another colour, as they do along a soft shadow, and how many of them there have to be together. */
const [STAINED, TINTED] = [12, 128];

/**
 * Where the colour goes on from something that is the same, there is nothing. What is left then has changed. Gives back how
 * many places are only so little lighter or darker than before that they still count as the same.
 */
export function findPaper(sheet: Sheet): number {
  const { before, after } = sheet;
  flood(sheet, before);
  const by = flood(sheet, after);
  freeEnds(sheet);
  /** The same place on the first picture, or -1. */
  const opposite = (j: number): number => counterpart(sheet, j, by[j] || after.by[j]);
  /** Whether there is nothing on both pictures, but the colour is another one. */
  const isTinted = (i: number, j: number): boolean => by[j] > 0 && before.state[i] === PAPER && !isNear(before.px[i], after.px[j]);
  // A line can have the colour of what is beside it and still be new. Then there is nothing on both sides, but it is not the same.
  const lines: number[] = [];
  const tints = new Tiles<{ count: number }>(after);
  const shades = new Shades(sheet);
  for (let j = 0; j < by.length; j++) {
    const i = opposite(j);
    if (i < 0 || before.px[i] === after.px[j]) continue;
    if (isNear(before.px[i], after.px[j])) shades.add(j, i);
    if (!isTinted(i, j)) continue;
    tints.at(j, () => ({ count: 0 })).count++;
    const isOther = (way: number): boolean => {
      const i = counterpart(sheet, j, way);
      return i >= 0 && !isNear(before.px[i], after.px[j]) && isStep(before, after, i, j);
    };
    // If a box has become higher, one of the other ways is the right one.
    if (isOther(by[j]) && isPlain(after, j % after.width, Math.floor(j / after.width)) && [...waysFrom(after, j), ...waysFrom(before, i)].every(isOther)) lines.push(j);
  }
  const mark = (j: number, state: number): void => void (before.state[opposite(j)] = after.state[j] = state);
  for (const j of lines) mark(j, CHANGED);
  for (const region of tints.regions(({ count }) => count >= STAINED)) {
    const found = tintedIn(sheet, region, (j) => isTinted(opposite(j), j));
    if (found) for (const j of found) mark(j, CHANGED);
    else for (const j of pixelsAround(after, region.box)) if (after.state[j] === PAPER && opposite(j) >= 0) mark(j, STRETCHED);
  }
  const others = shades.plain();
  for (const region of others) for (const j of pixelsIn(after, region)) mark(j, CHANGED);
  return shades.others(others);
}

/**
 * Colours can go over into others so slowly that there is no edge anywhere. Then only the colours themselves tell that something
 * is different. If they only go over into each other more slowly than before, this gives back null.
 */
function tintedIn(sheet: Sheet, region: Region<object>, isTinted: (j: number) => boolean): number[] | null {
  const all = pixelsIn(sheet.after, region).filter(isTinted);
  if (all.length < TINTED) return [];
  const isStretched = stretchOf(sheet, region.box);
  if (!isStretched) return all;
  const found = all.filter((j) => !isStretched(j));
  return found.length >= TINTED ? found : null;
}

/** All pixels in a box and right beside it. */
function* pixelsAround({ width, height }: Side, { x, y, w, h }: Rect): Generator<number> {
  for (let r = Math.max(0, y - TILE); r < Math.min(height, y + h + TILE); r++) for (let i = r * width + Math.max(0, x - TILE); i < r * width + Math.min(width, x + w + TILE); i++) yield i;
}

function pixelsIn({ width }: Side, { squares }: Region<object>): number[] {
  const found: number[] = [];
  for (const { at: { x, y, w, h } } of squares) for (let r = y; r < y + h; r++) for (let i = r * width + x; i < r * width + x + w; i++) found.push(i);
  return found;
}

/** Marks everything that has a colour which goes on from something that is the same, and gives back how that has moved. */
function flood({ shifts }: Sheet, side: Side): Uint16Array {
  const { px, width, state } = side;
  const by = new Uint16Array(px.length);
  for (let edge = edges(side, SAME); edge.length > 0; ) {
    const next: number[] = [];
    const reach = (from: number, to: number): void => {
      if (state[to] !== UNKNOWN || !isNear(px[from], px[to])) return;
      state[to] = PAPER;
      by[to] = by[from] || shifts[side.by[from]].base;
      next.push(to);
    };
    for (const i of edge) {
      const x = i % width;
      if (x > 0) reach(i, i - 1);
      if (x + 1 < width) reach(i, i + 1);
      if (i >= width) reach(i, i - width);
      if (i + width < state.length) reach(i, i + width);
    }
    edge = next;
  }
  for (let i = 0; i < state.length; i++) if (state[i] === UNKNOWN) state[i] = CHANGED;
  return by;
}

/**
 * If a page is shorter than the window, there is nothing below it but its ground. When something is added to the page, there is
 * less of that, or none at all. That is no change.
 */
function freeEnds({ before, after }: Sheet): void {
  for (const { px, width, state } of [before, after]) {
    const last = px.length - width;
    if (!isBlank(px, last, width)) continue;
    for (let x = 0; x < width; x++) {
      const ground = px[last + x];
      let i = last + x;
      while (i >= 0 && state[i] === CHANGED && isNear(px[i], ground)) i -= width;
      const end = i;
      // It is the ground if it is there further up as well, and has not changed.
      while (i >= 0 && !(px[i] === ground && state[i] !== CHANGED)) i -= width;
      if (i >= 0) for (let k = last + x; k > end; k -= width) state[k] = PAPER;
    }
  }
}

/** Whether there are only a few areas in a row, such as a menu and the page beside it, and no letters. */
function isBlank(px: Uint32Array, first: number, width: number): boolean {
  let count = 0;
  for (let i = first + 1; i < first + width; i++) if (!isNear(px[i], px[i - 1])) count++;
  return count <= AREAS;
}

/** Where a pixel of the second picture is on the first one if it has moved in this way, or -1 if it is not on it, or nobody knows the way. */
function counterpart({ before, after, shifts }: Sheet, j: number, by: number): number {
  const x = (j % after.width) - shifts[by].dx;
  const y = Math.floor(j / after.width) - shifts[by].dy;
  return by === 0 || x < 0 || y < 0 || x >= before.width || y >= before.height ? -1 : y * before.width + x;
}

/** Whether there is an edge beside a place on one picture that is not on the other one, or hardly there. */
function isStep(before: Side, after: Side, i: number, j: number): boolean {
  const [x, y, u, v] = [i % before.width, Math.floor(i / before.width), j % after.width, Math.floor(j / after.width)];
  for (const [c, r] of NEXT) {
    if (Math.min(x + c, y + r, u + c, v + r) < 0 || x + c >= before.width || y + r >= before.height || u + c >= after.width || v + r >= after.height) continue;
    const [p, q] = [before.px[i + r * before.width + c], after.px[j + r * after.width + c]];
    for (let k = 0; k < 24; k += 8) {
      const [a, b] = [((p >> k) & 255) - ((before.px[i] >> k) & 255), ((q >> k) & 255) - ((after.px[j] >> k) & 255)];
      if (Math.abs(a - b) > Math.max(SLOW, Math.abs(a) / 2, Math.abs(b) / 2)) return true;
    }
  }
  return false;
}

/** How the next things in all four directions have moved. */
function waysFrom({ state, by, width }: Side, i: number): number[] {
  const x = i % width;
  const found = [];
  for (const [step, most] of [[-1, x], [1, width - 1 - x], [-width, SIGHT], [width, SIGHT]]) {
    for (let n = 1, k = i + step; n <= Math.min(SIGHT, most) && k >= 0 && k < state.length; n++, k += step) {
      if (state[k] !== SAME) continue;
      found.push(by[k]);
      break;
    }
  }
  return found;
}
