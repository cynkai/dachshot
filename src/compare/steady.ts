import type { Rect } from '../core/plan.ts';
import { across, boxOf } from './areas.ts';
import type { Change, Found } from './changes.ts';
import { around, between, isNear, meets, type Side } from './sheet.ts';

/** If this share of something is where a page changes by itself, it has changed by itself. */
const MOST = 0.5;
/** Things that change by themselves and are not further apart than this on the page are one thing. */
const CLOSE = 16;
/** Some letters are wider than others, so it can be a little larger the next time. Whatever is further away has its own reason. */
const ROOM = 3;
/** Everything that is higher is not a word. Between two letters, there is not more than this share of their height. */
const [TALL, GAP] = [160, 0.17];
/** So many pixels around a letter are looked at to see what it stands on, and colours that are further apart than this are not the same. */
const [AROUND, OTHER] = [24, 24];

/**
 * Leaves out what a page does by itself, such as a clock or the next picture in a row. `again` is what was found between one
 * of the two pictures and the same page a moment later, and `compareAgain` finds what there is between that and the other picture.
 * Gives back what is left, and where on the page that was photographed twice things change by themselves.
 */
export function leaveOut(found: Found, again: Found, isBefore: boolean, scale: number, compareAgain: () => Found): { changes: Change[]; unsteady: Rect[] } {
  const [own, other] = isBefore ? (['before', 'after'] as const) : (['after', 'before'] as const);
  const unsteady = unsteadyIn(again, scale);
  const isSteady = (box: Rect): boolean => share(box, unsteady, scale) < MOST;
  let second: Found | null = null;
  /** Whether any of it is different the second time as well. */
  const isThereAgain = (parts: Change['parts']): boolean => {
    const { changes } = (second ??= compareAgain());
    const isMarked = (side: 'before' | 'after', box: Rect): boolean => changes.some(({ parts }) => parts[side].some((one) => meets(one, box, Math.max(CLOSE * scale, box.h))));
    return parts[other].some((box) => isMarked(other, box)) || parts[own].some((box) => isMarked(own, across(again.sheet, true, box)));
  };
  const hit = new Set<Rect>();
  const changes = found.changes.flatMap((change): Change[] => {
    // What is only on the other picture would be somewhere on this one.
    const places = new Map([...change.parts[own].map((box) => [box, box] as const), ...change.parts[other].map((box) => [box, across(found.sheet, !isBefore, box)] as const)]);
    const left = { [own]: change.parts[own].filter((box) => isSteady(places.get(box)!)), [other]: change.parts[other].filter((box) => isSteady(places.get(box)!)) } as unknown as Change['parts'];
    if (left[own].length + left[other].length === places.size) return [change];
    for (const box of places.values()) for (const one of unsteady) if (meets(one, box, CLOSE * scale)) hit.add(one);
    // What comes late now and then can be more than one thing, and something else may stand there until it does.
    if (left[own].length + left[other].length === 0 || !isThereAgain(left)) return [];
    // What is on both pictures has to stay on both.
    if ((left.before.length === 0) !== (change.before === null) || (left.after.length === 0) !== (change.after === null)) return [change];
    return [{ kind: change.kind, before: boxOf(left.before), after: boxOf(left.after), parts: left }];
  });
  return { changes, unsteady: unsteady.filter((box) => hit.has(box)) };
}

/** Where a page has changed a moment later, seen from the picture that was taken first. */
function unsteadyIn({ changes, sheet }: Found, scale: number): Rect[] {
  let boxes = changes.flatMap(({ before, after, parts }) => (before ? parts.before.map((box) => wordAt(sheet.before, box)) : [across(sheet, false, after!)]));
  for (let count = Infinity; boxes.length < count; ) {
    count = boxes.length;
    boxes = boxes.reduce<Rect[]>((joined, box) => {
      const near = joined.filter((one) => meets(one, box, CLOSE * scale));
      return [...joined.filter((one) => !near.includes(one)), around([box, ...near])];
    }, []);
  }
  return boxes;
}

/** If the last digit of a clock is another one, all of them will be at some time. So everything counts that goes on without a gap. */
function wordAt(side: Side, box: Rect): Rect {
  const { px, width, height } = side;
  if (box.h > TALL) return box;
  const ground = groundAt(side, box);
  const isEmpty = (first: number, step: number, count: number): boolean => {
    for (let n = 1, i = first + step; n < count; n++, i += step) if (!isNear(px[i], px[first], OTHER)) return false;
    return true;
  };
  const isRowEmpty = (y: number): boolean => isNear(px[y * width + box.x], ground, OTHER) && isEmpty(y * width + box.x, 1, box.w);
  let [top, end] = [box.y, box.y + box.h];
  while (top > 0 && end - top < TALL && !isRowEmpty(top - 1)) top--;
  while (end < height && end - top < TALL && !isRowEmpty(end)) end++;
  // A letter can be as high as all of them. So the empty rows above and below them have to look the same as well.
  const [above, below] = [Math.max(0, top - 1), Math.min(height, end + 1)];
  /** The last column in one direction that has something in it. */
  const last = (from: number, step: number): number => {
    let found = from;
    for (let x = from + step, gap = 0; x >= 0 && x < width && gap <= Math.max(2, (end - top) * GAP); x += step) {
      if (isEmpty(above * width + x, width, below - above)) gap++;
      else [found, gap] = [x, 0];
    }
    return found;
  };
  return between(last(box.x, -1), top, last(box.x + box.w - 1, 1) + 1, end);
}

/** The colour of what a word stands on: there is more of it than of the letters. */
function groundAt({ px, width, height }: Side, { x, y, w, h }: Rect): number {
  /** Colours that are nearly the same count as one, so a gradient does not lose against letters that all have the same colour. */
  const votes = new Map<number, { color: number; count: number }>();
  for (let r = Math.max(0, y - AROUND); r < Math.min(height, y + h + AROUND); r++) for (let i = r * width + Math.max(0, x - AROUND), end = r * width + Math.min(width, x + w + AROUND); i < end; i++) {
    const about = (px[i] >> 4) & 0x0f0f0f;
    const own = votes.get(about);
    if (own) own.count++;
    else votes.set(about, { color: px[i], count: 1 });
  }
  return [...votes.values()].reduce((most, one) => (one.count > most.count ? one : most)).color;
}

/** How much of a box is in the others, or right beside them. */
function share({ x: left, y: top, ...size }: Rect, others: Rect[], scale: number): number {
  // Where there was no room for something, there is a line at most.
  const [w, h] = [Math.max(1, size.w), Math.max(1, size.h)];
  let all = 0;
  for (const other of others) {
    const near = between(other.x - ROOM * scale, other.y - ROOM * scale, other.x + other.w + ROOM * scale, other.y + other.h + ROOM * scale);
    const [wide, high] = [Math.min(left + w, near.x + near.w) - Math.max(left, near.x), Math.min(top + h, near.y + near.h) - Math.max(top, near.y)];
    if (wide > 0 && high > 0) all += wide * high;
  }
  return all / (w * h);
}
