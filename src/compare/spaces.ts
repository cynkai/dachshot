import type { Rect } from '../core/plan.ts';
import { between, CHANGED, isNear, isPlain, meets, type Sheet } from './sheet.ts';
import { findSizes } from './sizes.ts';
import { type Slack } from './slack.ts';

/** So many columns have to say the same, and so many rows. */
const [COLUMNS, ROWS] = [3, 6];
/** Edges of the same thing are not further apart than this. */
const EDGE = 4;
/** Colours that are closer than this can be the same ones in a picture that is drawn again. */
const CLOSE = 10;
/** Lines of a text are not further apart than this. */
const ROOM = 60;

/** A place at which everything behind it has moved in another way than everything before it. */
interface Gap {
  /** How far things have moved before it, and behind it. */
  from: number;
  to: number;
  /** What is before it ends here, and what is behind it begins there. */
  start: number;
  end: number;
  /** Up to where things have surely moved like what is before it. Between here and `start`, both ways would be right, as along a line. */
  sure: number;
  /** Whether something has changed in between. */
  isMarked: boolean;
  /** How far things can be away there without a reason. */
  off: number;
  /** How far everything there has moved to the side. */
  side: number;
}

/** Something that makes everything behind it move. */
interface Reason {
  from: number | null;
  to: number | null;
  /** Where it is on the first picture and on the second one, along the way that things have moved, and across it. */
  before: Span | null;
  after: Span | null;
}

interface Span {
  start: number;
  end: number;
  first: number;
  last: number;
}

/** What has changed, and how far everything beside it has moved. */
export interface Cause {
  before: Rect | null;
  after: Rect | null;
  up: number | null;
  down: number | null;
  left: number | null;
  right: number | null;
}

export interface Space {
  before: Rect;
  after: Rect;
  /** A thing has moved or changed its size, or it is only the room between two things. */
  kind: 'moved' | 'changed' | 'space';
}

/**
 * Finds what is still the same, but not where it was: there is more room between two things, or something stands elsewhere, or is higher.
 * What has only moved because something else has changed does not count. Some things are only drawn at whole pixels of the page, so
 * they can be off by one of them, but only where there is a reason for that.
 */
export function findSpaces(sheet: Sheet, causes: Cause[], { first, isLoose, isMoved }: Slack, scale: number): Space[] {
  const off = scale > 1 ? Math.ceil(scale) + 1 : 1;
  // What is in a picture can go to all sides if that gets a pixel higher. But then it does not look exactly as before.
  const isInPicture = (x: number, y: number): boolean => x >= 0 && !isMoved(y) && !isPlain(sheet.after, x, y);
  return [
    // The first thing that has moved has a reason of its own. What is below it can be off by a fraction of a pixel more or less.
    ...along(sheet, causes, () => (_from, to, by) => (by === 0 && to < first ? 0 : off), true, scale),
    ...along(sheet, causes, (line) => (from, to) => (isLoose(line) || isInPicture(from, line) || isInPicture(to, line) ? off : 0), false, scale),
  ];
}

/** How far two things that follow each other in a column, or a row, can be off. The first one has moved by `by`. */
type OffAt = (from: number, to: number, by: number) => number;

function along(sheet: Sheet, causes: Cause[], offIn: (line: number) => OffAt, isDown: boolean, scale: number): Space[] {
  const { before, after } = sheet;
  const span = (box: Rect | null): Span | null => box && (isDown ? { start: box.y, end: box.y + box.h, first: box.x, last: box.x + box.w } : { start: box.x, end: box.x + box.w, first: box.y, last: box.y + box.h });
  const reasons = causes.map((cause): Reason => ({ from: isDown ? cause.up : cause.left, to: isDown ? cause.down : cause.right, before: span(cause.before), after: span(cause.after) }));
  const [spaces, things]: [Bundle[], Bundle[]] = [[], []];
  const [size, most, few] = isDown ? [before.height, after.height, COLUMNS] : [before.width, after.width, ROWS];
  /** A page that is shorter than the window has room at its end. Whatever gets longer fills that first. */
  const isFilled = (from: number, to: number, end: number): boolean => end === most && [from, ...reasons.map((reason) => reason.to ?? 0)].some((by) => to * by > 0 && Math.abs(to) < Math.abs(by));
  // If both are as high as the window, that says nothing about where the page ends.
  const last = isDown && size === most ? lastBy(sheet) : most - size;
  for (let line = 0; line < (isDown ? after.width : after.height); line++) {
    // To the sides, everything moves if something in the same line gets longer.
    if (!isDown && reasons.some((reason) => isBeside(reason, line))) continue;
    const gaps = gapsAlong(sheet, line, isDown, offIn(line), last);
    if (gaps.length === 0) continue;
    // What is further down has not moved by itself.
    for (const gap of gaps) gap.isMarked ||= leads(reasons, gap.from, gap.to, gap.end, gap.off) || (Math.abs(gap.to - gap.from) <= aboutOf(gap.off) && reasons.some((reason) => isAt(reason, line, gap)));
    // What is in the same line has been left out already, and what is in other ones does not make room there.
    const open = unexplained(gaps, isDown ? reasons : []);
    for (let k = 0; k < open.length; k++) {
      const [gap, next] = [open[k], open[k + 1]];
      // Everything is where it was again: only what is in between has moved.
      if (next && Math.abs(next.to - gap.from) <= next.off && next.start > gap.end) {
        add(things, { line, by: gap.to - gap.from, from: gap.to, start: gap.end, end: Math.max(gap.end, next.sure), off: gap.off, side: gap.side }, true);
        k++;
      } else if (!isFilled(gap.from, gap.to, gap.end)) add(spaces, { line, by: gap.to - gap.from, from: gap.from, start: gap.start, end: gap.end, off: gap.off, side: gap.side }, false);
    }
  }
  // Something can have moved in more columns than those where something is below it that has not.
  const others = spaces.filter(({ first, last, end, by, from, count }) => {
    const own = things.find((thing) => thing.by === by && thing.from === from + by && Math.abs(thing.start - end) <= EDGE);
    if (own) [own.first, own.last, own.count] = [Math.min(own.first, first), Math.max(own.last, last), own.count + count];
    return !own;
  });
  const box = (first: number, last: number, start: number, end: number, side = 0): Rect => (isDown ? between(first - side, start, last - side, end) : between(start, first - side, end, last - side));
  const found: Space[] = [];
  for (const { first, last, start, end, from, count, side } of things) if (count >= few && !isLoose(first, last, count)) found.push({ before: box(first, last + 1, start - from, end + 1 - from, side), after: box(first, last + 1, start, end + 1), kind: 'moved' });
  // Below more room, everything is further down in all other columns as well, wherever there is something again.
  for (const { first, last, start, end, by, from, count, off, side } of others.sort((p, q) => p.end - q.end)) {
    if (count < few || isLoose(first, last, count) || isFilled(from, from + by, end) || leads(reasons, from, from + by, end, off)) continue;
    const b = Math.min(most, end);
    // Between two parts of a line that gets longer, there is nothing.
    const a = Math.max(0, Math.min(start + 1, b - Math.max(0, by)));
    found.push({ before: box(first, last + 1, a - from, Math.max(a - from, Math.min(size, b - from - by)), side), after: box(first, last + 1, a, b), kind: 'space' });
    reasons.push({ from, to: from + by, before: null, after: { start, end, first, last } });
  }
  // To the sides, nothing is different below something that has changed.
  if (isDown) for (const { before: old, after: own } of findSizes(sheet, scale)) {
    const gap = { from: own.y - old.y, to: own.y + own.h - old.y - old.h, start: own.y - 1, end: own.y + own.h };
    const isKnown = found.some(({ after }) => meets(after, own)) || leads(reasons, gap.from, gap.to, gap.end, 0) || reasons.some((reason) => isAt(reason, own.x, gap));
    if (!isKnown) found.push({ before: old, after: own, kind: 'changed' });
  }
  return found;
}

/** Lines that say the same. */
interface Bundle {
  first: number;
  last: number;
  start: number;
  end: number;
  by: number;
  from: number;
  count: number;
  off: number;
  side: number;
}

/** If a text gets longer, the box around it is centred again, everything is rounded, and so on. */
const aboutOf = (off: number): number => 2 * off + 1;

function add(bundles: Bundle[], { line, ...one }: Omit<Bundle, 'first' | 'last' | 'count'> & { line: number }, isThing: boolean): void {
  const { by, from, start, end, off } = one;
  // Room has to be free on all lines, but a thing is as large as the largest part of it.
  const own = bundles.find((other) => Math.abs(other.by - by) <= off && Math.abs(other.from - from) <= off && other.start < end && start < other.end);
  if (!own) return void bundles.push({ ...one, first: line, last: line, count: 1 });
  own.count++;
  own.last = line;
  const [low, high] = isThing ? [Math.min, Math.max] : [Math.max, Math.min];
  [own.start, own.end] = [low(own.start, start), high(own.end, end)];
}

/** How far most of the last things on a page have moved. */
function lastBy(sheet: Sheet): number {
  const { px, by, state, width } = sheet.after;
  const votes = new Map<number, number>();
  for (let x = 0; x < width; x++) for (let i = px.length - width + x; i >= 0 && state[i] !== CHANGED; i -= width) {
    if (by[i] === 0 || !sheet.isThing(sheet.after, i)) continue;
    const { dy } = sheet.shifts[by[i]];
    votes.set(dy, (votes.get(dy) ?? 0) + 1);
    break;
  }
  return [...votes].reduce((most, one) => (one[1] > most[1] ? one : most), [0, 0])[0];
}

/** Where along a column, or a row, things begin to have moved in another way. What comes after it has moved by `end`. */
export function gapsAlong(sheet: Sheet, line: number, isDown: boolean, offAt: OffAt, end = isDown ? sheet.after.height - sheet.before.height : sheet.after.width - sheet.before.width): Gap[] {
  const { before, after, shifts } = sheet;
  const [length, step, first] = isDown ? [after.height, after.width, line] : [after.width, 1, line * after.width];
  const gaps: Gap[] = [];
  /**
   * The last thing, how far to the side it has moved, and how far everything has moved since the last gap, at least and at most. If
   * that is 43.4 pixels, some of it is 43 pixels further, and some of it 44. But if something is 42 and something else 44, they are not
   * as far apart any more as they were.
   */
  let last = { at: -1, sure: -1, low: 0, high: 0, side: 0 };
  /** How far the most and the least that has moved are apart if something else has moved by so much. */
  const spread = (by: number): number => Math.max(last.high, by) - Math.min(last.low, by);
  /** How far the other end of that is away. */
  const from = (by: number): number => (by > last.low ? last.low : last.high);
  let isMarked = false;
  /** Whether everything around here looks as it did there. If it `isSoft`, it can be up to half a pixel higher or lower. */
  const isAlike = (at: number, by: number, side: number, isSoft = false): boolean => {
    const [dx, dy] = isDown ? [side, by] : [by, side];
    for (let along = -2; along <= 8; along++) for (let aside = -4; aside <= 4; aside += 2) {
      const [x, y] = isDown ? [line + aside, at + along] : [at + along, line + aside];
      const [u, v] = [x - dx, y - dy];
      if (x < 0 || y < 0 || x >= after.width || y >= after.height) continue;
      if (u < 0 || v < 0 || u >= before.width || v >= before.height) return false;
      const [own, j] = [after.px[y * after.width + x], v * before.width + u];
      if (!isNear(before.px[j], own, CLOSE) && !(isSoft && isHalfway(own, before.px[j], before.px[j - before.width], before.px[j + before.width]))) return false;
    }
    return true;
  };
  /**
   * Whether it can have moved like the last thing. If something slanted is only drawn a fraction of a pixel higher, it looks as if it
   * had gone to the side, and the flatter it is, the further. So the last thing itself may not really have gone to the side either.
   */
  const fitsLast = (at: number, off: number): boolean => {
    const sides = isDown ? [last.side, 0] : [last.side, last.side - 1, last.side + 1];
    for (let by = Math.min(last.low, last.high - off); by <= Math.max(last.high, last.low + off); by++) if (sides.some((side) => isAlike(at, by, side, true))) return true;
    return false;
  };
  /** Whether there is something on the first picture that is gone. */
  const wasMarked = (at: number, by: number, side: number): boolean => {
    for (const other of new Set([line - last.side, line - side])) {
      if (other < 0 || other >= (isDown ? before.width : before.height)) continue;
      const end = Math.min(at - by, isDown ? before.height : before.width);
      for (let k = Math.max(0, last.at + 1 - last.low); k < end; k++) {
        const i = isDown ? k * before.width + other : other * before.width + k;
        if (before.state[i] === CHANGED || shifts[before.by[i]].isFlow) return true;
      }
    }
    return false;
  };
  /** Which way an edge has gone. It is between two pixels, and maybe only the second one has gone along with it. */
  const wayOf = (i: number): number => {
    const [own, next] = [after.by[i], after.by[i + step] ?? 0];
    if (next === 0 || next === own || isNear(after.px[i], after.px[i + step])) return own;
    const isThere = (by: number): boolean => [i, i + step].every((j) => {
      const [x, y] = [(j % after.width) - shifts[by].dx, Math.floor(j / after.width) - shifts[by].dy];
      return x >= 0 && y >= 0 && x < before.width && y < before.height && isNear(before.px[y * before.width + x], after.px[j]);
    });
    return !isThere(own) && isThere(next) ? next : own;
  };
  for (let k = 0, i = first; k < length; k++, i += step) {
    if (after.state[i] === CHANGED) isMarked = true;
    if (after.by[i] === 0) continue;
    const shift = shifts[wayOf(i)];
    if (shift.isFlow) isMarked = true;
    if (shift.isFlow || !sheet.isThing(after, i)) continue;
    // Being a pixel beside it is what comes from fractions, if anything has changed at all.
    const base = shifts[shift.base];
    const off = offAt(last.at, k, last.low || last.high);
    const own = off > 0 && Math.abs(shift.dx - base.dx) <= 1 && Math.abs(shift.dy - base.dy) <= 1 ? base : shift;
    const [by, side] = isDown ? [shift.dy, own.dx] : [shift.dx, own.dy];
    const isClose = spread(by) <= off;
    // Nothing is known about the left end of a row, but it has gone down like the first thing that is in it.
    if (last.at < 0 && !isDown) last.side = side;
    // A few pixels can look the same by chance, or because a picture is drawn a fraction of a pixel further. Then there is something else around them.
    const isOther = !isClose && !fitsLast(k, off) && isAlike(k, by, side);
    if (isOther) gaps.push({ from: from(by), to: by, start: last.at, end: k, sure: last.sure, isMarked: isMarked || wasMarked(k, by, side), off, side });
    // To the sides, what is off in a picture says nothing about what comes after it. Nor does it if it can have moved as far as everything else.
    const isNew = isClose && isDown && spread(by) > last.high - last.low && !fitsLast(k, 0);
    const [low, high] = isOther ? [by, by] : isNew ? [Math.min(last.low, by), Math.max(last.high, by)] : [last.low, last.high];
    last = isOther || isClose ? { at: k, sure: k, low, high, side } : { ...last, at: k };
    isMarked = false;
  }
  const off = offAt(last.at, length - 1, last.low || last.high);
  if (spread(end) > off) gaps.push({ from: from(end), to: end, start: last.at, end: length, sure: last.sure, isMarked: isMarked || wasMarked(length, end, last.side), off, side: last.side });
  return gaps;
}

/** Whether a colour can come from another one that is up to half a pixel higher or lower, with these ones above and below it. */
function isHalfway(own: number, from: number, up: number, down: number): boolean {
  return [0, 8, 16].every((k) => {
    const [p, q, a, b] = [own, from, up, down].map((color) => (color >> k) & 255);
    const [low, high] = [Math.min(q, a, b), Math.max(q, a, b)];
    return p >= low - CLOSE && p <= high + CLOSE && Math.abs(p - q) <= (high - low) / 2 + CLOSE;
  });
}

/** Whether something is beside a gap: if the text of a button changes, its border can be a little further away from everything around it. */
function isAt({ before, after }: Reason, line: number, { from, to, start, end }: Pick<Gap, 'from' | 'to' | 'start' | 'end'>): boolean {
  // What is as large as before does not push anything away.
  if (before && after && before.end - before.start === after.end - after.start && before.last - before.first === after.last - after.first) return false;
  const isIn = (span: Span | null, start: number, end: number): boolean => span !== null && line > span.first - ROOM && line < span.last + ROOM && span.start < end + ROOM && span.end > start - ROOM;
  return isIn(after, start, end) || isIn(before, start - from, end - to);
}

/** Whether most of the lines between the first one and the last one say something else. Then it is only a chance that some of them agree. */
const isLoose = (first: number, last: number, count: number): boolean => count * 10 < last - first;

/** Whether something is in the same line, or in the one above or below. */
function isBeside({ before, after }: Reason, line: number): boolean {
  return [before, after].some((span) => {
    const more = span ? Math.min(ROOM, (span.last - span.first) * 1.5) : 0;
    return span !== null && line > span.first - more && line < span.last + more;
  });
}

/** Those that nothing explains. */
export function unexplained(gaps: Gap[], reasons: Reason[]): Gap[] {
  const isExplained = gaps.map(({ isMarked }) => isMarked);
  const isIn = (span: Span | null, start: number, end: number): boolean => span !== null && span.start < end && span.end > start;
  for (const [i, first] of gaps.entries()) {
    /** Everything up to another gap, and how much of what is known is in there. */
    const rows = gaps.slice(i).map((last, k) => ({
      j: i + k,
      by: last.to - first.from,
      off: aboutOf(Math.max(first.off, last.off)),
      near: reasons.filter(({ before, after }) => isIn(after, first.start, last.end) || isIn(before, first.start - first.from, last.end - last.to)),
    }));
    // If something gets longer, there is less room behind it in a box, or on both sides of it if it is in the middle. Whatever else is in there has a reason of its own.
    for (const { j, by, off, near } of rows) if (Math.abs(by) <= off && (near.length > 0 || gaps.slice(i, j + 1).some(({ isMarked }) => isMarked))) isExplained[i] = isExplained[j] = true;
    for (const reason of reasons) {
      const { from, to } = reason;
      let best = { j: -1, more: Infinity };
      for (const { j, by, off, near } of rows) {
        if (!near.includes(reason)) continue;
        // Nobody knows what something does if nothing is beside it. Then it only counts right there.
        const more = from === null || to === null ? (i === j ? 0 : Infinity) : Math.abs(to - from - by);
        // What comes after that has nothing to do with it any more.
        if (more <= off && more < best.more) best = { j, more };
      }
      if (best.j >= 0) isExplained.fill(true, i, best.j + 1);
    }
  }
  return gaps.filter((_, k) => !isExplained[k]);
}

/** Whether what is known already leads from one distance to another one, in one or more steps before `end`. */
function leads(reasons: Reason[], from: number, to: number, end: number, off: number): boolean {
  const about = aboutOf(off);
  if (Math.abs(from - to) <= off) return true;
  const isNear = (a: number | null, b: number): boolean => a === null || Math.abs(a - b) <= about;
  const steps = reasons.flatMap((reason) => (reason.to === null || (reason.after ? reason.after.start : reason.before!.start + (reason.from ?? 0)) >= end ? [] : [{ from: reason.from, to: reason.to }]));
  /** Every distance that can be reached, and how far that is from the first one if all steps are added up. */
  const seen = new Map([[from, 0]]);
  for (const [at, sum] of seen) {
    // Going there and back again leads nowhere.
    if (isNear(at, to) && Math.abs(sum) > off) return true;
    if (seen.size > 200) return false;
    for (const step of steps) {
      if (isNear(step.from, at) && !seen.has(step.to)) seen.set(step.to, sum + step.to - (step.from ?? at));
      if (step.from !== null && isNear(step.to, at) && !seen.has(step.from)) seen.set(step.from, sum + step.from - step.to);
    }
  }
  return false;
}
