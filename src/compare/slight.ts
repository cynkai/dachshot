import type { Rect } from '../core/plan.ts';
import { type Group, groupsOf, neighboursOf } from './areas.ts';
import { around, CHANGED, isNear, isPlain, type Sheet, type Shift, type Side, SLIGHT, TILE, TOLERANCE } from './sheet.ts';
import { type Slack, slackOf } from './slack.ts';
import { apart, isCovered, isLong, isPartRow, isPoint, isRedrawn, LINE } from './soft.ts';

/** More areas than this in one place are not worth a closer look. */
const MOST = 4000;
/** Every thing can only be in one place. If something was drawn a little further, at least so many of its pixels are not known to be anywhere else. */
const FREE = 0.6;
/** What is drawn a fraction of a pixel further only gives ink to the pixels beside it. Counted over this many of them, this share of the contrast may come or go. */
const STRETCH = 5;
const SPARE = 0.2;
/** Differences that nobody can see: one pixel of the page that is this much lighter or darker, or more pixels that share it. */
const LITTLE = 120;
/** Something new brings more ink than this, even a short line in a pale colour. */
const PLENTY = 400;
/** With fewer pixels than this, it can be a chance that they look like something else. */
const MANY = 40;
/** If a drawing has only changed in one place, there is room for so many of these places in it. */
const SMALL = 4;
/** So many squares are enough to tell whether most of it is the same. */
const SAMPLES = 60;
/** With more squares than this, a few of them are looked at first. */
const LARGE = 4 * SAMPLES;
const GOLDEN = (Math.sqrt(5) - 1) / 2;

/** How far something has gone. If it is `isWhole`, lines and letters have to look the same there: they do not get blurred by being at another pixel of the page. */
export type Way = Pick<Shift, 'dx' | 'dy'> & { isWhole?: boolean };

/**
 * Pages have lengths that are not whole pixels. If something above changes, pictures become a pixel longer, and if other words are
 * in the same line, letters begin at other fractions of a pixel. Nobody can see that, so it is not a change. Marks what looks as if
 * it was only drawn a fraction of a pixel further, and gives back where that is, and where there is a reason for it at all.
 */
export function findSlight(sheet: Sheet, flows: Group[], scale: number): { slight: Group[]; slack: Slack } {
  const slight: Group[] = [];
  const others: Group[] = [];
  for (const group of groupsOf(sheet)) {
    const squares = squaresOf(sheet, group);
    const open: Way[][] = [];
    /** The boxes that are new if everything else in the group is only drawn a little further. */
    let fresh: Rect[] = [...group.before, ...group.after];
    const isShade = shadeOf(sheet, squares, scale);
    const isSlight = (ways: Way[]): boolean => {
      // The whole page can have got another shade. To compare all of it in every way would take minutes.
      if (isShade(ways)) return false;
      const ink = new Ink();
      if (looksAlike(sheet, squares, ways, scale, ink)) {
        const own = ink.newOnes(scale);
        if (own.length < fresh.length) fresh = own;
      } else open.push(ways);
      return fresh.length === 0;
    };
    const [old, own] = isLastRow(sheet, group, scale) || waysTogether(sheet, group, scale).some(isSlight) ? [group, null] : split(group, fresh);
    if (old) {
      settle(sheet, squares.filter(({ box }) => old.before.includes(box) || old.after.includes(box)));
      slight.push(old);
      if (own) others.push(own);
    } else others.push(narrow(sheet, group, squares, open, scale));
  }
  return { slight, slack: slackOf(sheet, [...others, ...flows], scale) };
}

/**
 * Tells from a few squares whether most of something has got darker, or most of it lighter, if it has gone one of some ways. What is
 * only drawn further does that at its edges. If there are not many squares, all of them are soon looked at, and this says nothing.
 */
function shadeOf(sheet: Sheet, squares: Square[], scale: number): (ways: Way[]) => boolean {
  const [plain] = sorted(sheet, squares);
  const few = squares.length > LARGE ? someOf(plain) : [];
  return (ways) => {
    const ink = new Ink();
    for (const square of few) ink.look(sheet, square, explain(sheet, square, ways, scale), scale);
    return ink.count > few.length / 2 && ink.isDarker(scale, few.length / plain.length);
  };
}

/** A few squares from all over. In steps of the golden ratio, they never come from the same columns. */
const someOf = (squares: Square[]): Square[] => (squares.length <= SAMPLES ? squares : Array.from({ length: SAMPLES }, (_, k) => squares[Math.floor(((k * GOLDEN) % 1) * squares.length)]));

/** Divides a group into what is not in some boxes and what is, or gives back `null` for the first one if there is nothing else. */
function split({ before, after }: Group, boxes: Rect[]): [Group | null, Group] {
  const [old, own] = [false, true].map((isIn) => ({ before: before.filter((box) => boxes.includes(box) === isIn), after: after.filter((box) => boxes.includes(box) === isIn) }));
  return [old.before.length + old.after.length > 0 ? old : null, own];
}

/** What is marked in a small part of a picture, and the box that this is a part of. */
export interface Square {
  isBefore: boolean;
  x: number;
  y: number;
  marked: number[];
  box: Rect;
}

export function squaresOf(sheet: Sheet, { before, after }: Group): Square[] {
  const squares: Square[] = [];
  for (const [isBefore, { state, width }, boxes] of [[true, sheet.before, before], [false, sheet.after, after]] as const) {
    for (const box of boxes) for (let y = box.y; y < box.y + box.h; y += TILE) for (let x = box.x; x < box.x + box.w; x += TILE) {
      const marked: number[] = [];
      for (let r = y; r < Math.min(box.y + box.h, y + TILE); r++) for (let i = r * width + x; i < r * width + Math.min(box.x + box.w, x + TILE); i++) if (state[i] === CHANGED) marked.push(i);
      if (marked.length > 0) squares.push({ isBefore, x, y, marked, box });
    }
  }
  return squares;
}

/** The squares where letters, lines and plain areas are, and the others. Only the first ones tell whether something has got darker. */
function sorted(sheet: Sheet, squares: Square[]): [Square[], Square[]] {
  const [plain, drawn]: [Square[], Square[]] = [[], []];
  for (const square of squares) (isPlain(square.isBefore ? sheet.before : sheet.after, square.x, square.y) ? plain : drawn).push(square);
  return [plain, drawn];
}

/** Marks that nobody can see a difference there. */
function settle(sheet: Sheet, squares: Square[]): void {
  for (const { isBefore, marked } of squares) for (const i of marked) (isBefore ? sheet.before : sheet.after).state[i] = SLIGHT;
}

/** If there is no whole number of pixels for one of the page, the last row of a picture is only a part of one of the page. */
function isLastRow({ before, after }: Sheet, group: Group, scale: number): boolean {
  return scale % 1 !== 0 && group.before.every(({ y }) => y >= before.height - scale) && group.after.every(({ y }) => y >= after.height - scale);
}

/** Tells which ways are other ones than those that everything around something has gone. What has not gone to the side at all has stayed with most of the page. */
export function waysElsewhere(sheet: Sheet, { before, after }: Group, scale: number): (way: Way) => boolean {
  const off = scale > 1 ? Math.ceil(scale) + 1 : 1;
  const isNear = (all: (number | null)[], by: number): boolean => all.every((one) => one === null) || all.some((one) => one !== null && Math.abs(one - by) <= off);
  const near = [true, false].flatMap((isBefore) => {
    const boxes = isBefore ? before : after;
    return boxes.length === 0 ? [] : [{ ...neighboursOf(sheet, isBefore, around(boxes)), sign: isBefore ? 1 : -1 }];
  });
  // If nothing is beside it, it has gone as far to the side as what is above and below it.
  return ({ dx, dy }) => near.some(({ up, down, left, right, aside, sign }) => !isNear([up, down], dy * sign) || (dx !== 0 && !isNear(left === null && right === null ? aside : [left, right], dx * sign)));
}

/** All ways that something can have gone together with what is around it. If that is 43.4 pixels, some of it is 43 pixels further, and some of it 44, but nothing is 45. */
function waysTogether(sheet: Sheet, group: Group, scale: number): Way[][] {
  if (group.before.length + group.after.length > MOST) return [];
  const all = waysAround(sheet, group.before, group.after, scale);
  // Slanted edges that are a little higher look as if they had gone to the side. What is beside them has gone the right way.
  const beside = waysBeside(sheet, group).filter((way) => !all.some((one) => !one.isWhole && isSame(one, way)));
  const ways = [...beside, ...all.filter((way) => !beside.some((one) => isSame(one, way)))];
  const isElsewhere = waysElsewhere(sheet, group, scale);
  const reach = Math.ceil(scale);
  const sets = ways.flatMap(({ dx }) => ways.map(({ dy }) => ways.filter((way) => way.dx >= dx && way.dx <= dx + reach && way.dy >= dy && way.dy <= dy + reach)));
  return [...new Map(sets.map((near) => [near.map((way) => ways.indexOf(way)).join(), near])).values()].filter((near) => near.some((way) => !way.isWhole && !isElsewhere(way)));
}

const isSame = (p: Way, q: Way): boolean => p.dx === q.dx && p.dy === q.dy;

/** Whether something has gone where everything around it has, and was only drawn a fraction of a pixel further. */
export function hasStayed(sheet: Sheet, group: Group, scale: number): boolean {
  const isElsewhere = waysElsewhere(sheet, group, scale);
  const squares = squaresOf(sheet, group);
  const isShade = shadeOf(sheet, squares, scale);
  return waysTogether(sheet, group, scale).some((all) => {
    const [ways, ink] = [all.filter((way) => !isElsewhere(way)), new Ink()];
    return !isShade(ways) && looksAlike(sheet, squares, ways, scale, ink) && ink.newOnes(scale).length === 0;
  });
}

/** How far the next things above and below something have gone up or down, together with how far those beside it have gone to the side, or not at all. */
function waysBeside(sheet: Sheet, { before, after }: Group): Way[] {
  return [true, false].flatMap((isBefore) => {
    const boxes = isBefore ? before : after;
    if (boxes.length === 0) return [];
    const { up, down, left, right } = neighboursOf(sheet, isBefore, around(boxes));
    const sign = isBefore ? 1 : -1;
    const ways = [up, down].flatMap((dy) => (dy === null ? [] : [0, left ?? 0, right ?? 0].map((dx) => ({ dx: dx * sign, dy: dy * sign }))));
    return ways.filter((way, k) => ways.findIndex((one) => isSame(one, way)) === k);
  });
}

/**
 * If a drawing is a fraction of a pixel further, all edges in it are a little different. There may be a change in it all the same, such
 * as one bar of a chart that is longer. Then only that is left.
 */
function narrow(sheet: Sheet, group: Group, squares: Square[], sets: Way[][], scale: number): Group {
  const sizeOf = ({ before, after }: Group): number => [before, after].reduce((sum, boxes) => sum + (boxes.length > 0 ? around(boxes).w * around(boxes).h : 0), 0);
  const restOf = (open: Square[]): Group => {
    const [before, after] = [true, false].map((is) => open.filter(({ isBefore }) => isBefore === is).map(({ x, y }) => ({ x, y, w: TILE, h: TILE })));
    return { before, after };
  };
  const few = someOf(squares);
  const [plain, drawn] = sorted(sheet, squares);
  for (const ways of sets) {
    const isOpen = ({ off }: Explained): boolean => off > (LITTLE / 4) * scale ** 2;
    const lookAt = (squares: Square[], ink: Ink): { square: Square; explained: Explained }[] => squares.map((square) => {
      const explained = explain(sheet, square, ways, scale);
      if (!isOpen(explained)) ink.look(sheet, square, explained, scale);
      return { square, explained };
    });
    // If most of it has changed, there is no need to look at all of it.
    const some = few.filter((square) => isOpen(explain(sheet, square, ways, scale)));
    if (some.length > few.length / 2 || sizeOf(restOf(some)) * SMALL > sizeOf(group)) continue;
    const ink = new Ink();
    const known = lookAt(plain, ink);
    // If all of it is darker, everything is new. Drawings cannot tell that, and take much longer.
    if (ink.isDarker(scale)) continue;
    const all = known.concat(lookAt(drawn, ink));
    const fresh = ink.newOnes(scale);
    const [open, done] = [true, false].map((is) => all.filter(({ square, explained }) => (isOpen(explained) || fresh.includes(square.box)) === is).map(({ square }) => square));
    const rest = restOf(open);
    if (sizeOf(rest) * SMALL > sizeOf(group)) continue;
    settle(sheet, done);
    return rest;
  }
  return group;
}

/** How much darker and lighter things have become where letters, lines and plain areas are, and how much of each box is somewhere else already. */
class Ink {
  /** In how many squares there is another colour. */
  count = 0;
  private all = 0;
  private readonly sum = [0, 0, 0];
  private readonly boxes = new Map<Rect, { free: number; all: number }>();

  look(sheet: Sheet, { isBefore, marked, box }: Square, { way, isStrict, free }: Explained, scale: number): void {
    const own = this.boxes.get(box) ?? { free: 0, all: 0 };
    this.boxes.set(box, { free: own.free + free, all: own.all + marked.length });
    if (!isStrict || !way) return;
    const [side, other, sign] = isBefore ? [sheet.before, sheet.after, 1] : [sheet.after, sheet.before, -1];
    const { all } = this;
    for (const i of marked) {
      const [x, y] = [i % side.width, Math.floor(i / side.width)];
      const [u, v] = [x + way.dx * sign, y + way.dy * sign];
      if (u < 0 || v < 0 || u >= other.width || v >= other.height) continue;
      const j = v * other.width + u;
      const [p, q] = [side.px[i], other.px[j]];
      if (p === q || isEdge(side, other, x, y, u, v, scale % 1 !== 0) || isPoint(side, i, other, j, scale) || isPartRow(side, i, other, j, scale)) continue;
      this.all += apart(p, q);
      for (const k of [0, 1, 2]) this.sum[k] += (((q >> (8 * k)) & 255) - ((p >> (8 * k)) & 255)) * sign;
    }
    if (this.all > all) this.count++;
  }

  /** What is only drawn further gets darker on one side and lighter on the other. `share` is how much of it was looked at. */
  isDarker(scale: number, share = 1): boolean {
    const gained = Math.max(...this.sum.map(Math.abs));
    return gained > PLENTY * scale ** 2 * share && gained > this.all / 2;
  }

  /** If all of it is darker, everything is new, and otherwise what is another one of something that is still there. */
  newOnes(scale: number): Rect[] {
    const isDarker = this.isDarker(scale);
    return [...this.boxes].flatMap(([box, { free, all }]) => (isDarker || (all > MANY * scale ** 2 && free < all * FREE) ? [box] : []));
  }
}

/** How things have moved in and around these boxes, the most common way first. */
export function waysAround(sheet: Sheet, before: Rect[], after: Rect[], scale: number): Way[] {
  const votes = new Map<number, number>();
  for (const [{ by, width, height }, boxes] of [[sheet.before, before], [sheet.after, after]] as const) for (const { x, y, w, h } of boxes) {
    for (let r = Math.max(0, y - 6); r < Math.min(height, y + h + 6); r++) for (let i = r * width + Math.max(0, x - 6); i < r * width + Math.min(width, x + w + 6); i++) if (by[i] > 0) votes.set(by[i], (votes.get(by[i]) ?? 0) + 1);
  }
  const found: Way[] = [...votes].sort((p, q) => q[1] - p[1]).slice(0, 5).map(([k]) => sheet.shifts[k]);
  // Boxes begin and end at whole pixels of the page, so what is at the edge of one can be off by one of them.
  const off = Array.from({ length: Math.ceil(scale) }, (_, k) => [k + 1, -k - 1]).flat();
  const more = found.slice(0, 2).flatMap(({ dx, dy }) => off.flatMap((n): Way[] => [{ dx, dy: dy + n, isWhole: true }, { dx: dx + n, dy, isWhole: true }]));
  return [...new Map([...more, ...found].map((way) => [`${way.dx},${way.dy}`, way])).values()].sort((p, q) => Number(p.isWhole ?? false) - Number(q.isWhole ?? false));
}

/** Whether everything that is marked in these squares is on the other picture as well, one of these ways further. */
export function looksAlike(sheet: Sheet, squares: Square[], ways: Way[], scale: number, ink = new Ink()): boolean {
  return [true, false].every((isBefore) => {
    let left = LITTLE * scale ** 2;
    let likely = ways;
    return squares.every((square) => {
      if (square.isBefore !== isBefore) return true;
      const explained = explain(sheet, square, likely, scale);
      const { way, off, count, isStrict } = explained;
      // The next one has most likely gone the same way.
      if (way) likely = [way, ...ways.filter((one) => one !== way)];
      if (isStrict || count > 2) left -= off;
      if (left < 0) return false;
      ink.look(sheet, square, explained, scale);
      return true;
    });
  });
}

/** Which way some pixels have most likely gone, and what cannot be explained by that. */
interface Explained {
  way?: Way;
  /** How different the pixels are for which there is no explanation, and how many of them there are. */
  off: number;
  count: number;
  /** How many of them look like something that is not known to be anywhere else. */
  free: number;
  /** Whether that is where letters, lines and plain areas are. */
  isStrict: boolean;
}

/** Which of these ways the marks in a square have gone if they are only drawn a little further. */
export function explain(sheet: Sheet, { isBefore, x: left, y: top, marked }: Square, ways: Way[], scale: number): Explained {
  const [here, there, sign] = isBefore ? [sheet.before, sheet.after, 1] : [sheet.after, sheet.before, -1];
  const isStrict = isPlain(here, left, top);
  const near = scale > 1 ? Math.ceil(scale) + 1 : 1;
  let best: Explained & { rest: number } = { off: Infinity, count: marked.length, free: marked.length, isStrict, rest: Infinity };
  for (const way of ways) {
    /** Whether what is there has gone another way. */
    const isTaken = (j: number): boolean => {
      const { dx, dy } = sheet.shifts[there.by[j]];
      return there.by[j] > 0 && (Math.abs(dx - way.dx) > near || Math.abs(dy - way.dy) > near);
    };
    // What cannot be explained, and how different the rest is.
    let [off, count, free, rest] = [0, 0, 0, 0];
    for (const i of marked) {
      const [x, y] = [i % here.width, Math.floor(i / here.width)];
      const [u, v] = [x + way.dx * sign, y + way.dy * sign];
      const isIn = u >= 0 && v >= 0 && u < there.width && v < there.height;
      const j = v * there.width + u;
      const own = isIn ? apart(here.px[i], there.px[j]) : 255;
      if (isIn && (own > TOLERANCE || there.state[j] === CHANGED || !((isStrict && isThin(there, u, v, 3 * scale)) || isTaken(j)))) free++;
      if (isIn && (!isStrict ? isRedrawn(here, there, x, y, u, v) : way.isWhole ? own <= TOLERANCE : isKept(here, there, x, y, u, v) && !isRepainted(here, there, x, y, u, v, scale))) rest += own;
      else if (isIn && ((isPoint(here, i, there, j, scale) && isCovered(here, i, there, j, scale)) || isPartRow(here, i, there, j, scale))) rest += own;
      // The last row of a picture is only a part of a pixel of the page then, and has a colour of its own.
      else if (isIn && scale % 1 !== 0 && isEdge(here, there, x, y, u, v, true)) rest += own;
      else {
        count++;
        off += own;
      }
      if (off > best.off) break;
    }
    // What is there already is somewhere else.
    if (isStrict && free < marked.length * FREE) [off, count, rest] = [off + rest, marked.length, 0];
    if (off > best.off || (off === best.off && rest >= best.rest)) continue;
    best = { way, off, count, free, isStrict, rest };
    if (off + rest === 0) break;
  }
  return best;
}

/** Whether a pixel only got ink from the ones beside it or gave it to them, as if it was drawn up to half a pixel further. */
function isKept(p: Side, q: Side, x: number, y: number, u: number, v: number): boolean {
  if (isNear(p.px[y * p.width + x], q.px[v * q.width + u])) return true;
  return isKeptAlong(p, q, x, y, u, v, 1, 0) || isKeptAlong(p, q, x, y, u, v, 0, 1);
}

function isKeptAlong(p: Side, q: Side, x: number, y: number, u: number, v: number, right: number, down: number): boolean {
  readRows(p, q, x, y, u, v, right, down);
  for (let k = 0; k < 3; k++) {
    const [A, B] = [HERE[k], THERE[k]];
    // Every row of up to five pixels with this one in it.
    for (let from = 1; from <= STRETCH; from++) {
      let sum = 0;
      let low = Math.min(A[from - 1], B[from - 1]);
      let high = Math.max(A[from - 1], B[from - 1]);
      for (let to = from; to < from + STRETCH; to++) {
        sum += A[to] - B[to];
        low = Math.min(low, A[to], B[to]);
        high = Math.max(high, A[to], B[to]);
        if (to < STRETCH) continue;
        // Half a pixel further means that half of the last one comes in, and half of the first one goes out.
        const ends = Math.max(Math.abs(A[to] - A[from - 1]), Math.abs(B[to] - B[from - 1]), Math.abs(A[to + 1] - A[from]), Math.abs(B[to + 1] - B[from])) / 2;
        const range = Math.max(high, A[to + 1], B[to + 1]) - Math.min(low, A[to + 1], B[to + 1]);
        if (Math.abs(sum) > ends + 4 + range * SPARE) return false;
      }
    }
  }
  return true;
}

/**
 * Whether a pixel is on a straight line, such as a border, that has another colour now. If it was only drawn further, it would get
 * lighter on one side and darker on the other one. The edge between two areas can get no other colours than those that lie between theirs.
 */
function isRepainted(p: Side, q: Side, x: number, y: number, u: number, v: number, scale: number): boolean {
  return isRepaintedAlong(p, q, x, y, u, v, 1, 0, scale) || isRepaintedAlong(p, q, x, y, u, v, 0, 1, scale);
}

function isRepaintedAlong(p: Side, q: Side, x: number, y: number, u: number, v: number, right: number, down: number, scale: number): boolean {
  if (!isLong(p, x, y, right, down, LINE * scale) || !isLong(q, u, v, right, down, LINE * scale)) return false;
  readRows(p, q, x, y, u, v, down, right);
  for (let k = 0; k < 3; k++) {
    const [A, B] = [HERE[k], THERE[k]];
    if (Math.abs(B[0] - A[0]) > TOLERANCE || Math.abs(B[ROW - 1] - A[ROW - 1]) > TOLERANCE) continue;
    let [sum, all] = [0, 0];
    for (let n = 0; n < ROW; n++) {
      sum += B[n] - A[n];
      all += Math.abs(B[n] - A[n]);
    }
    if (Math.abs(sum) > all - TOLERANCE && Math.abs(sum) > Math.abs(A[0] - A[ROW - 1]) + TOLERANCE) return true;
  }
  return false;
}

/**
 * Whether a pixel is at the edge between two areas with different colours that is up to a pixel further. Then one of them is smaller,
 * and nothing makes up for it. If it `isMixed`, it can have another colour than these two, but not a clearer one.
 */
function isEdge(p: Side, q: Side, x: number, y: number, u: number, v: number, isMixed = false): boolean {
  return isEdgeAlong(p, q, x, y, u, v, 1, 0, isMixed) || isEdgeAlong(p, q, x, y, u, v, 0, 1, isMixed);
}

function isEdgeAlong(p: Side, q: Side, x: number, y: number, u: number, v: number, right: number, down: number, isMixed: boolean): boolean {
  readRows(p, q, x, y, u, v, right, down);
  return ENDS.some(([first, last]) => {
    const contrast = isMixed ? Math.max(...HERE.map((row) => Math.abs(row[first] - row[last]))) : 0;
    for (let k = 0; k < 3; k++) {
      const [A, B] = [HERE[k], THERE[k]];
      if (Math.abs(B[first] - A[first]) > TOLERANCE || Math.abs(B[last] - A[last]) > TOLERANCE) return false;
      let sum = 0;
      for (let n = first; n <= last; n++) sum += B[n] - A[n];
      if (Math.abs(sum) > Math.max(contrast, Math.abs(A[first] - A[last])) + TOLERANCE) return false;
    }
    return true;
  });
}

/** A pixel and those on both sides of it, for each colour. There are millions of pixels to look at, so there is only one place for them. */
const ROW = 2 * STRETCH + 1;
/** Where the areas on both sides of an edge are looked at. Another edge can be right behind them. */
const ENDS = [[0, ROW - 1], ...[1, 2].flatMap((off) => [[0, ROW - 1 - off], [off, ROW - 1]])];
const [HERE, THERE] = [0, 1].map(() => [0, 1, 2].map(() => new Int32Array(ROW)));

function readRows(p: Side, q: Side, x: number, y: number, u: number, v: number, right: number, down: number): void {
  readRow(p, x, y, right, down, HERE);
  readRow(q, u, v, right, down, THERE);
}

function readRow({ px, width, height }: Side, x: number, y: number, right: number, down: number, row: Int32Array[]): void {
  for (let n = 0; n < ROW; n++) {
    const color = px[Math.max(0, Math.min(height - 1, y + (n - STRETCH) * down)) * width + Math.max(0, Math.min(width - 1, x + (n - STRETCH) * right))];
    row[0][n] = color & 255;
    row[1][n] = (color >> 8) & 255;
    row[2][n] = (color >> 16) & 255;
  }
}

/** Whether a pixel is on a line. Those do not get thicker by being drawn further. */
function isThin({ px, width, height }: Side, x: number, y: number, most: number): boolean {
  const own = px[y * width + x];
  const isLine = (right: number, down: number): boolean => {
    let n = 1;
    for (const way of [-1, 1]) for (let k = 1; n <= most; k++, n++) {
      const [u, v] = [x + k * right * way, y + k * down * way];
      if (u < 0 || v < 0 || u >= width || v >= height || !isNear(px[v * width + u], own, 2 * TOLERANCE)) break;
    }
    return n <= most;
  };
  return isLine(1, 0) || isLine(0, 1);
}
