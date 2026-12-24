import { type Bars, comparedColumns, type Prepared, type Range } from './signature.ts';
import type { Match } from './types.ts';

/** Parts of the width that are looked at one by one, because a line on the left need not be as high as the one beside it. */
const BANDS = 10;
/** Brightness steps from one column to the next up to this are noise. Beyond the second one, something is written there. */
const NOISE = 6;
const MARK = 16;
/** Rows that a line of text has at least, and the part of the screen that it takes at most, or so many rows if there are few. Anything taller is a picture. */
const LOWEST = 4;
const TALLEST = 0.034;
const TALL = 20;
/** Part of the screen without anything on it that is between two lines. */
const SPACE = 0.004;
/** Parts of the screen at its top and at its bottom in which something can float above the page. */
const ABOVE = 0.18;
const BELOW = 0.17;
/** Part of the screen that is looked at beyond both ends of what agrees. The first line that does not agree tells most. */
const BEYOND = 0.05;
/** Columns that a letter takes, and how much there has to be in them. */
const LETTER = 3;
const INK = 160;
/** How much more of a letter has to differ than usual for it to be another one, and how many times as much. */
const OTHER = 0.25;
const UNUSUAL = 3;
/** The same for the difference itself. Of a pale letter, noise alone can be a large part. */
const LOUDER = 2;
/** The usual letter is the one here, if all of them are sorted by how much they differ. Up to the second value, it is the same. */
const USUAL = 0.6;
const CLEAN = 0.05;
/** How much of a letter can belong to something that stays in its place, and of everything that differs. With more, there is a wallpaper. */
const STILL = 0.2;
const WALLPAPER = 0.3;
/** If more than this part of the page itself seems to stay on another screenshot, that one was scrolled by whole lines. It is enough to look at some rows. */
const ALIGNED = 0.15;
const SOME = 3;
/** Something plain floats above the page if so many of these screenshots show it in the same place, and what part of all of them. */
const FLOATING = { count: 2, part: 0.6 };
/** Another letter or line has at least this part of what was there before. Otherwise, something came or went away. */
const REPLACED = 0.4;
/** Something only came or went away. That says nothing if more than this part of all that differs stays in its place. */
const RESTING = 0.01;
/** Lines on which it has to have come or gone away, and what part of all lines that has to be, if the usual letter differs a little. */
const LINES = 2;
const MANY = 0.4;

/** What is known about all screenshots. */
export interface Known {
  bars: Bars;
  /** The columns between which the page scrolls. */
  content?: Range;
  /** Some of the screenshots, to tell what stays in its place. */
  all?: Prepared[];
}

/** Two screenshots at the distance at which they seem to fit, and what of the first one is compared. */
interface Pair {
  a: Uint8Array;
  b: Uint8Array;
  cols: number;
  rows: number;
  offset: number;
  /** The rows of the first one that can be compared, and those that should be. */
  from: number;
  to: number;
  asked: Range;
  content: Range;
  /** For each of them, more screenshots that tell what stays in its place, and what is known about that already. */
  witnesses: [Uint8Array[], Uint8Array[]];
  ignored: [Uint8Array | null, Uint8Array | null];
  /** Brightness of the page itself on each of them. */
  ground: [number, number];
}

/** A place on a line of text. */
interface Letter {
  from: number;
  to: number;
  column: number;
  /** How much of it differs, 0..1, and how much that is on every row. */
  share: number;
  apart: number;
  /** How much there is on each of the two screenshots. */
  before: number;
  after: number;
  /** Whether it can be judged at all, because nothing lies above it that stays in its place. */
  isFree: boolean;
}

/** How much of everything that differs stays in its place, and how much does not. */
interface Tally {
  still: number;
  moved: number;
}

/**
 * Whether two screenshots only seem to show the same part of a page. In a list of orders or in a form, everything is
 * the same again a little further down, but for a name or a number on every line. So hardly anything differs on the
 * whole, but some letters differ completely.
 */
export function isMixedUp(a: Prepared, b: Prepared, match: Match, known: Known): boolean {
  const tally: Tally = { still: 0, moved: 0 };
  const letters = lettersOn(pairOf(a, b, match, known), tally);
  if (letters.length === 0 || tally.still > (tally.still + tally.moved) * WALLPAPER) return false;
  // What is on one of them only says nothing about how well the others fit.
  const both = letters.filter(({ before, after }) => isOnBoth(before, after));
  const usualOf = (valueOf: (letter: Letter) => number): number => {
    const values = (both.length > 0 ? both : letters).map(valueOf).sort((p, q) => p - q);
    return values[Math.floor(values.length * USUAL)];
  };
  const usual = usualOf(({ share }) => share);
  const least = Math.max(usual + OTHER, usual * UNUSUAL);
  const noise = usualOf(({ apart }) => apart) * LOUDER;
  const isOther = ({ isFree, share, apart }: Letter): boolean => isFree && share > least && apart > noise;
  const isBeside = (one: Letter, other: Letter | undefined): boolean => other?.from === one.from && Math.abs(other.column - one.column) === 1 && isOther(other);
  // A single column can differ by chance. A letter is wider.
  const lines = byLine(letters.filter((one, k) => isOther(one) && (isBeside(one, letters[k - 1]) || isBeside(one, letters[k + 1]))));
  const sum = (line: Letter[], valueOf: (letter: Letter) => number): number => line.reduce((total, letter) => total + valueOf(letter), 0);
  const replaced = lines.filter((line) => isOnBoth(sum(line, ({ before }) => before), sum(line, ({ after }) => after)));
  if (replaced.length > lines.length / 2) return true;
  // What only came or went away can have been above the page, as a button is, or a wallpaper behind it. Then other things stay in their place, too.
  if (tally.still > (tally.still + tally.moved) * RESTING) return false;
  // If not all of the rest is the same, it takes more to believe it.
  return lines.length >= (usual <= CLEAN ? 1 : Math.max(LINES, byLine(letters).length * MANY));
}

function pairOf(one: Prepared, other: Prepared, { offset, from, to }: Match, { bars, content = comparedColumns(one.strip.cols), all = [one, other] }: Known): Pair {
  const { cols, rows, data: a } = one.strip;
  const { rows: high, data: b } = other.strip;
  const same = all.map(({ strip: { data } }) => data).filter(({ length }) => length === a.length);
  // Where the two agree, there is the page and nothing else.
  const ground: [number, number] = [mostOf(a.subarray(from * cols, to * cols)), mostOf(b.subarray((from - offset) * cols, (to - offset) * cols))];
  // A keyboard can be open on one of them. But where they agree, there is none.
  const top = Math.min(from, Math.max(covered(one, false, same, ground[0]), covered(other, false, same, ground[1]) + offset));
  const bottom = Math.max(to, Math.min(rows - covered(one, true, same, ground[0]), high - covered(other, true, same, ground[1]) + offset));
  const pair: Pair = {
    a,
    b,
    cols,
    rows,
    offset,
    from: Math.max(top, Math.max(0, offset) + Math.max(bars.top, bars.softTop, Math.round(rows * ABOVE))) + 1,
    to: Math.min(bottom, Math.min(rows, high + offset) - Math.max(bars.bottom, bars.softBottom, Math.round(rows * BELOW))) - 1,
    asked: [from - Math.round(rows * BEYOND), to + Math.round(rows * BEYOND)],
    // Of the last column, only the one after it would tell where something ends.
    content: [Math.max(2, content[0]), content[1] - 1],
    witnesses: [[], []],
    ignored: [null, null],
    ground,
  };
  pair.witnesses = [witnesses(pair, a, 0, same), witnesses(pair, b, offset, same)];
  // What is known comes from all of them. So it is of no use if one of them is not.
  const isTold = (own: Uint8Array, { length }: Uint8Array[]): boolean => length > 0 && length === same.filter((data) => data !== own).length;
  pair.ignored = [isTold(a, pair.witnesses[0]) ? one.ignored : null, isTold(b, pair.witnesses[1]) ? other.ignored : null];
  return pair;
}

/** Rows at one end of a screenshot of which it is known that they do not scroll, although they are not the same on all of them. */
function covered({ strip: { cols, rows, data }, fixed }: Prepared, isBelow: boolean, all: Uint8Array[], ground: number): number {
  const startOf = (count: number): number => (isBelow ? rows - 1 - count : count) * cols;
  let count = 0;
  while (count < rows && !fixed.subarray(startOf(count), startOf(count) + cols).includes(0)) count++;
  if (count === 0) return 0;
  // Above the keys, there is often a stretch with nothing on it. But then it has another color than the page.
  const isLike = (start: number, valueOf: (i: number) => number): boolean => data.subarray(start, start + cols).every((value, k) => Math.abs(value - valueOf(start + k)) <= NOISE);
  while (count < rows && !isLike(startOf(count), () => ground) && all.some((other) => other !== data && isLike(startOf(count), (i) => other[i]))) count++;
  return count;
}

/**
 * The screenshots that tell what stays in its place on one of the two. On one that was scrolled by whole lines of a
 * list, everything seems to. `by` is the distance of its rows from those of the first one.
 */
function witnesses({ a, b, cols, offset, from, to, asked, content }: Pair, own: Uint8Array, by: number, all: Uint8Array[]): Uint8Array[] {
  const others = all.filter((data) => data !== own);
  const same = others.map(() => 0);
  let count = 0;
  for (let y = Math.max(from, asked[0]); y < Math.min(to, asked[1]); y += SOME) {
    for (let x = content[0], i = y * cols + x, j = (y - offset) * cols + x; x < content[1]; x++, i++, j++) {
      const s = a[i + 1] - a[i];
      // What the two have in common at this distance belongs to the page.
      if (Math.abs(s) <= MARK || Math.abs(s - b[j + 1] + b[j]) > NOISE) continue;
      count++;
      for (let k = 0; k < others.length; k++) if (isSame(own, others[k], i - by * cols)) same[k]++;
    }
  }
  return others.filter((_, k) => same[k] <= count * ALIGNED);
}

/** Compares all lines in the stretch in which two screenshots agree. */
function lettersOn(pair: Pair, tally: Tally): Letter[] {
  const letters: Letter[] = [];
  const [left, right] = pair.content;
  for (let band = 0; band < BANDS; band++) {
    const [x0, x1] = [band, band + 1].map((k) => left + Math.floor(((right - left) * k) / BANDS));
    for (const [from, to] of linesIn(pair, x0, x1)) {
      const [apart, before, after, fixed] = compare(pair, x0, x1, from, to, tally);
      for (let k = 0; k + LETTER <= x1 - x0; k++) {
        const [d, p, q, other] = [apart, before, after, fixed].map((sums) => sums[k] + sums[k + 1] + sums[k + 2]);
        if (Math.max(p, q) < INK) continue;
        letters.push({ from, to, column: x0 + k, share: (2 * d) / (p + q), apart: d / (to - from), before: p, after: q, isFree: other <= (p + q) * STILL });
      }
    }
  }
  return letters;
}

/** Rows on which something is written between two columns, from the first one of every line to the one after its last. */
function linesIn({ a, b, cols, rows, offset, from, to, asked, ignored }: Pair, x0: number, x1: number): [number, number][] {
  const space = Math.max(2, Math.round(rows * SPACE));
  const isWritten = (y: number): boolean => {
    let marks = 0;
    for (let x = x0, i = y * cols + x0, j = (y - offset) * cols + x0; x < x1 && marks < 2; x++, i++, j++) {
      if ((Math.abs(a[i + 1] - a[i]) > MARK && !ignored[0]?.[i]) || (Math.abs(b[j + 1] - b[j]) > MARK && !ignored[1]?.[j])) marks++;
    }
    return marks >= 2;
  };
  const lines: [number, number][] = [];
  for (let y = from; y < to; y++) {
    if (!isWritten(y)) continue;
    const latest = lines[lines.length - 1];
    if (latest && y - latest[1] < space) latest[1] = y + 1;
    else lines.push([y, y + 1]);
  }
  // What reaches beyond the part that can be compared may be anything.
  const isWhole = (start: number, end: number): boolean => (start > from || !isWritten(from - 1)) && (end < to || !isWritten(to));
  return lines.filter(([start, end]) => end > asked[0] && start < asked[1] && end - start >= LOWEST && end - start <= Math.max(TALL, rows * TALLEST) && isWhole(start, end));
}

/** For every column of a line: how much differs, how much is there on both screenshots, and how much stays in its place. */
function compare(pair: Pair, x0: number, x1: number, from: number, to: number, tally: Tally): Float64Array[] {
  const { a, b, cols, offset } = pair;
  const [apart, before, after, fixed] = [0, 1, 2, 3].map(() => new Float64Array(x1 - x0));
  for (let y = from; y < to; y++) {
    for (let x = x0, i = y * cols + x0, j = (y - offset) * cols + x0; x < x1; x++, i++, j++) {
      const s = a[i + 1] - a[i];
      const t = b[j + 1] - b[j];
      const p = Math.abs(s);
      const q = Math.abs(t);
      if (p <= NOISE && q <= NOISE) continue;
      // A row further up or down is as good.
      let d = Math.abs(s - t);
      for (let next = -cols; next <= cols && d > NOISE; next += 2 * cols) d = Math.min(d, Math.abs(s - b[j + next + 1] + b[j + next]), Math.abs(t - a[i + next + 1] + a[i + next]));
      if (d > NOISE) {
        const isStill = isInPlace(pair, 0, i) || isInPlace(pair, 1, j);
        if (d > MARK) tally[isStill ? 'still' : 'moved'] += Math.max(p, q);
        if (isStill) {
          fixed[x - x0] += Math.max(p, q);
          continue;
        }
      }
      before[x - x0] += p;
      after[x - x0] += q;
      apart[x - x0] += d;
    }
  }
  return [apart, before, after, fixed];
}

/** Whether something on one of the two is in the same place on others, so that it does not belong to the page. */
function isInPlace({ a, b, witnesses, ignored, ground }: Pair, which: 0 | 1, i: number): boolean {
  if (ignored[which]?.[i]) return true;
  const own = which === 0 ? a : b;
  const others = witnesses[which];
  if (Math.abs(own[i + 1] - own[i]) > NOISE && others.some((data) => isSame(own, data, i))) return true;
  // A button has no edges in its middle, but it hides what is below it. Where it ends, one side of the edge belongs to the page.
  const isPlain = (at: number): boolean => {
    if (others.length < FLOATING.count || Math.abs(own[at] - ground[which]) <= MARK) return false;
    let count = 0;
    for (const data of others) if (Math.abs(data[at] - own[at]) <= NOISE) count++;
    return count >= Math.max(FLOATING.count, others.length * FLOATING.part);
  };
  return isPlain(i) || isPlain(i + 1);
}

/** Whether two screenshots show the same in the same place. */
function isSame(a: Uint8Array, b: Uint8Array, i: number): boolean {
  return Math.abs(a[i] - b[i]) <= NOISE && Math.abs(a[i + 1] - a[i] - b[i + 1] + b[i]) <= NOISE;
}

/** The brightness that most of a picture has. */
function mostOf(data: Uint8Array): number {
  const counts = new Uint32Array(256);
  for (let i = 0; i < data.length; i += SOME) counts[data[i]]++;
  return counts.indexOf(Math.max(...counts));
}

/** Whether there is about as much on one screenshot as on the other. */
const isOnBoth = (before: number, after: number): boolean => Math.min(before, after) > Math.max(before, after) * REPLACED;

/** The letters of every line, from top to bottom. */
function byLine(letters: Letter[]): Letter[][] {
  const lines: Letter[][] = [];
  let end = 0;
  for (const letter of [...letters].sort((p, q) => p.to - q.to)) {
    if (letter.from < end) lines[lines.length - 1].push(letter);
    else lines.push([letter]);
    end = letter.to;
  }
  return lines;
}
