import type { Rect } from '../core/plan.ts';
import { CHANGED, isNear, isPlain, type Sheet, type Side, SLOW } from './sheet.ts';

/** What is larger than this, in pixels of the page, gets higher if there is more in it. And lines are not thicker than that. */
const [SMALL, THIN] = [48, 4];
/** So many columns have to say the same. */
const FEW = 3;
/** So many pixels of the page beside it have to look as before. Otherwise it may be a part of another letter. */
const BESIDE = 8;

/** Something of one colour that is higher or lower than before. */
export interface Size {
  before: Rect;
  after: Rect;
}

/** A part of a column that has one colour, on both pictures. */
interface Run {
  x: number;
  top: number;
  bottom: number;
  from: Omit<Run, 'from'>;
}

/**
 * Finds small things of one colour that are not as high as before. Texts only stand at whole pixels of the page, so there can be more
 * or less room around them than before without a reason. But boxes stand at whole pixels of the picture. So they can only be one of
 * these higher or lower, and lines not even that.
 */
export function findSizes(sheet: Sheet, scale: number): Size[] {
  const sizes: Size[] = [];
  /** Those that are in the column before this one as well. */
  let open: { run: Run; size: Size }[] = [];
  for (let x = 0; x < sheet.after.width; x++) {
    open = runsAlong(sheet, x, scale).map((run) => {
      const { top, bottom, from } = run;
      const own = open.find(({ run: last }) => last.top === top && last.bottom === bottom && last.from.x === from.x - 1 && last.from.top === from.top && last.from.bottom === from.bottom);
      const size = own?.size ?? { before: { x: from.x, y: from.top, w: 0, h: from.bottom + 1 - from.top }, after: { x, y: top, w: 0, h: bottom + 1 - top } };
      if (!own) sizes.push(size);
      size.before.w++;
      size.after.w++;
      return { run, size };
    });
  }
  return sizes.filter(({ after }) => after.w >= FEW);
}

/** Everything in a column that has one colour and is not as high as before. */
function runsAlong(sheet: Sheet, x: number, scale: number): Run[] {
  const { px, width, height } = sheet.after;
  const runs: Run[] = [];
  for (let y = 1, top = 0; y <= height; y++) {
    if (y < height && isNear(px[y * width + x], px[top * width + x])) continue;
    if (y - top <= SMALL * scale) {
      const run = { x, top, bottom: y - 1 };
      const from = beforeOf(sheet, run, scale);
      const give = from && isPlain(sheet.after, x, top) && giveOf(sheet, run, from, scale);
      if (from && typeof give === 'number' && Math.abs(from.bottom - from.top - (run.bottom - top)) > give) runs.push({ ...run, from });
    }
    top = y;
  }
  return runs;
}

/** The same thing on the first picture if it is not as high there. */
function beforeOf({ before, after, shifts }: Sheet, { x, top, bottom }: Omit<Run, 'from'>, scale: number): Omit<Run, 'from'> | null {
  const color = after.px[top * after.width + x];
  let own: Omit<Run, 'from'> | null = null;
  for (let y = Math.max(0, top - 1), last = 0; y <= Math.min(after.height - 1, bottom + 1); y++) {
    const i = y * after.width + x;
    if (after.state[i] === CHANGED) return null;
    const way = after.by[i];
    if (way === 0 || way === last) continue;
    last = way;
    const { dx, dy, isFlow } = shifts[way];
    const u = x - dx;
    if (isFlow || u < 0 || u >= before.width) return null;
    const isOwn = (row: number): boolean => row >= 0 && row < before.height && isNear(before.px[row * before.width + u], color);
    let first = top - dy;
    while (first <= bottom - dy && !isOwn(first)) first++;
    if (first > bottom - dy) continue;
    let end = first;
    while (isOwn(first - 1) && end - first <= 2 * SMALL * scale) first--;
    while (isOwn(end + 1) && end - first <= 2 * SMALL * scale) end++;
    if (end - first === bottom - top) return null;
    own ??= { x: u, top: first, bottom: end };
  }
  return own;
}

/** How many pixels something can be higher or lower without a reason, or `null` if it is only the room between two things. */
function giveOf({ before, after }: Sheet, run: Omit<Run, 'from'>, from: Omit<Run, 'from'>, scale: number): number | null {
  if (!isClosed(after, run, scale) || !isClosed(before, from, scale) || !isSameBeside(before, after, run, from, scale)) return null;
  // If there is no whole number of pixels for one of the page, lines do not have the same number of them everywhere.
  const isLine = [run, from].every(({ top, bottom }) => bottom - top < THIN * scale) && scale % 1 === 0;
  return isLine && isSharp(after, run) && isSharp(before, from) ? 0 : 1;
}

/** Whether there is a way out neither above and below something of one colour nor at its sides. The room between two lines of a text goes on between the letters. */
function isClosed({ px, width, height }: Side, { x, top, bottom }: Omit<Run, 'from'>, scale: number): boolean {
  const size = bottom - top + 1;
  if (size > 2 * SMALL * scale || top < 2 || bottom + 2 >= height) return false;
  const color = px[top * width + x];
  const isOwn = (c: number, row: number, tolerance?: number): boolean => isNear(px[row * width + c], color, tolerance);
  // In a gradient, there are no edges.
  if (isOwn(x, top - 1, SLOW) || isOwn(x, bottom + 1, SLOW)) return false;
  const middle = Math.floor((top + bottom) / 2);
  return [1, -1].every((step) => {
    for (let c = x, far = 0; c >= 0 && c < width; c += step, far++) {
      const [isTop, isFoot] = [isOwn(c, top), isOwn(c, bottom)];
      if ((isTop && isOwn(c, top - 1)) || (isFoot && isOwn(c, bottom + 1))) return false;
      // At round corners, the rows in the middle are longer.
      if (!isTop && !isFoot) {
        for (let more = 0; more <= size; more++, c += step) if (c < 0 || c >= width || !isOwn(c, middle)) return true;
        return false;
      }
      // Lines are as long as they want.
      if (far > SMALL * scale) return size <= THIN * scale;
    }
    return true;
  });
}

/** Whether something is as wide as before, with the same things beside it. */
function isSameBeside(before: Side, after: Side, run: Omit<Run, 'from'>, from: Omit<Run, 'from'>, scale: number): boolean {
  const colorAt = ({ px, width }: Side, { x, top, bottom }: Omit<Run, 'from'>, k: number): number => (x + k < 0 || x + k >= width ? -1 : px[Math.floor((top + bottom) / 2) * width + x + k]);
  const color = colorAt(after, run, 0);
  return [1, -1].every((step) => {
    for (let k = 0, left = BESIDE * scale; left > 0 && k <= SMALL * scale; k++) {
      const own = colorAt(after, run, k * step);
      if (!isNear(own, colorAt(before, from, k * step))) return false;
      if (left < BESIDE * scale || !isNear(own, color)) left--;
    }
    return true;
  });
}

/** Whether something has straight edges. Where one is drawn at a fraction of a pixel, there is another colour in between. */
function isSharp({ px, width }: Side, { x, top, bottom }: Omit<Run, 'from'>): boolean {
  const at = (row: number): number => px[row * width + x];
  return isNear(at(top - 1), at(top - 2)) && isNear(at(bottom + 1), at(bottom + 2));
}
