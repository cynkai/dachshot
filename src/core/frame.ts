import type { Aligner, Join } from './layout.ts';
import type { Span } from './plan.ts';
import { commonWidth } from './strip.ts';
import type { Margins } from './types.ts';

/**
 * Finds out where on the screen every picture was cut out. Somebody who draws a rectangle around a chat
 * does it a little differently every time, so the pictures have different sizes, and the same content is
 * in another place on each of them.
 *
 * Small pieces of rows are looked up in all other pictures. Whatever two of them have in common says how
 * far one lies to the right of the other: what scrolls only moves up and down, and what does not scroll
 * stays where it is. So it does not matter whether the two overlap.
 */

/** Length of a piece in pixels. */
const PIECE = 32;
/** Brightness is rounded to steps of this size, as a power of two. */
const COARSE = 5;
/** It is rounded twice, with the limits in different places. A little noise then spoils one of the two at most. */
const PHASES = [0, 16];
/** Steps from one pixel to the next that count as detail, and how many of them make a piece worth looking up. */
const EDGE = 24;
const LEAST = 4;
/** One piece out of so many is kept. What it shows decides about that, so it is the same ones in every picture. */
const SAMPLE = 16;
/** Pieces that a picture shows more often than this say nothing about how far to the side it lies. */
const COMMON = 24;
/** Rows that have one vote together, so that a long word that is there twice does not outvote everything else. */
const BAND = 12;
const MOST_BANDS = 256;
/** Pieces that it takes for a vote. */
const PER_VOTE = 3;
/** Votes that a distance needs, and how many times as many as any other one. */
const ENOUGH = 4;
const AHEAD = 1.3;
/** The same if whole parts of the pictures fit on top of each other, and how many distances are looked at for that. */
const AHEAD_WITHIN = 1.8;
const CLOSER = 6;
/** The part of the narrower picture that the other one has to share. */
const SHARED = 0.4;
/** How much higher or lower a picture can have been cut out than another one, as a part of its height. */
const WOBBLE = 0.15;
/** Rows up to which every single one counts when it comes to how far apart two pictures are. */
const FARTHEST = 6000;

/** What is kept of a picture to compare it with others. */
export interface Print {
  width: number;
  rows: number;
  /** Hashes of pieces of rows in ascending order, with the column and the row at which each one begins. */
  keys: Uint32Array;
  columns: Uint32Array;
  places: Uint32Array;
  /** How many columns at both sides look all the same. */
  quiet: { left: number; right: number };
  /** The colour that its first and its last column have most often. */
  color: Span['color'];
}

/** Where a picture was cut out of the screen. The first column and the first row that any picture shows are number 0. */
export interface Spot {
  left: number;
  top: number;
}

/** How pictures of different sizes are laid on top of each other, on a canvas that is as wide as needed. */
export interface Table {
  width: number;
  spans: Span[];
  rows: number[];
  /** What every picture has around the part that all of them show. */
  margins: Margins[];
  /** Columns at both sides of the canvas on which only some of the pictures show something. */
  uneven: { left: number; right: number };
  /** Whether what does not scroll is on top of itself. */
  isLevel: boolean;
}

/** Takes the pieces of a picture. `read` hands out its rows as RGBA. */
export function takePrint(width: number, rows: number, read: (from: number, to: number) => Uint8Array | Uint8ClampedArray): Print {
  let [keys, columns, places]: Uint32Array[] = [0, 1, 2].map(() => new Uint32Array(1 << 14));
  let count = 0;
  let power = 1;
  for (let k = 0; k < PIECE; k++) power = Math.imul(power, PRIME);
  const light = new Uint8Array(width);
  const strong = new Uint8Array(width);
  const levels = new Uint8Array(width);
  const quiet = { left: width, right: width };
  const colors = new Map<number, number>();
  for (let start = 0; start < rows; start += 512) {
    const stop = Math.min(rows, start + 512);
    const rgba = read(start, stop);
    for (let y = start, p = 0; y < stop; y++) {
      for (const q of [p, p + (width - 1) * 4]) {
        const color = (rgba[q] << 16) | (rgba[q + 1] << 8) | rgba[q + 2];
        colors.set(color, (colors.get(color) ?? 0) + 1);
      }
      let edges = 0;
      for (let x = 0; x < width; x++, p += 4) {
        light[x] = (rgba[p] * 19595 + rgba[p + 1] * 38470 + rgba[p + 2] * 7471 + 32768) >>> 16;
        if (x === 0) continue;
        const d = light[x] - light[x - 1];
        strong[x - 1] = d > EDGE || d < -EDGE ? 1 : 0;
        edges += strong[x - 1];
        if (d <= QUIET && d >= -QUIET) continue;
        if (x < quiet.left) quiet.left = x;
        if (width - x < quiet.right) quiet.right = width - x;
      }
      if (edges < LEAST) continue;
      for (const phase of PHASES) {
        for (let x = 0; x < width; x++) levels[x] = ((light[x] + phase) >> COARSE) + 1;
        let hash = 0;
        let detail = 0;
        for (let x = 0; x < width; x++) {
          hash = (Math.imul(hash, PRIME) + levels[x]) | 0;
          if (x > 0) detail += strong[x - 1];
          if (x >= PIECE) {
            hash = (hash - Math.imul(power, levels[x - PIECE])) | 0;
            detail -= strong[x - PIECE];
          }
          if (x < PIECE - 1 || detail < LEAST) continue;
          let key = hash ^ Math.imul(phase, 7919) ^ (hash >>> 15);
          key = Math.imul(key, 0x2c1b3c6d);
          key ^= key >>> 12;
          if (key % SAMPLE !== 0) continue;
          if (count === keys.length) [keys, columns, places] = [keys, columns, places].map(twice);
          keys[count] = key;
          columns[count] = x - PIECE + 1;
          places[count++] = y;
        }
      }
    }
  }
  // Sorted as one number each: the hash, and which one it was.
  const order = Float64Array.from({ length: count }, (_, k) => keys[k] * count + k).sort();
  const sorted = Uint32Array.from(order, (v) => v % count);
  const by = (list: Uint32Array): Uint32Array => Uint32Array.from(sorted, (k) => list[k]);
  const color = [...colors].reduce((most, one) => (one[1] > most[1] ? one : most))[0];
  return { width, rows, keys: by(keys), columns: by(columns), places: by(places), quiet, color: [color >> 16, (color >> 8) & 255, color & 255] };
}

const PRIME = 16777619;
/** Brightness steps up to this size are noise. */
const QUIET = 12;

function twice(list: Uint32Array): Uint32Array {
  const longer = new Uint32Array(list.length * 2);
  longer.set(list);
  return longer;
}

/** Whether something that a picture shows from its `from`th piece up to its `to`th is worth looking at. */
type Usable = (print: Print, from: number, to: number) => boolean;

const isRare: Usable = (_, from, to) => to - from <= COMMON;
/** Upright strokes look the same on several rows, so what is there once can have more than one piece. */
const isThereOnce: Usable = ({ columns, places }, from, to) => to - from <= COMMON && columns[from] === columns[to - 1] && places[to - 1] - places[from] < BAND * 2;

/** Calls `visit` with everything that two pictures have in common. The more often one of them shows it, the less it counts each time. */
function compare(a: Print, b: Print, isUsable: Usable, visit: (i: number, j: number, weight: number) => void): void {
  for (let i = 0, j = 0; i < a.keys.length && j < b.keys.length; ) {
    const key = a.keys[i];
    if (key < b.keys[j]) i++;
    else if (key > b.keys[j]) j++;
    else {
      let [iEnd, jEnd] = [i, j];
      while (iEnd < a.keys.length && a.keys[iEnd] === key) iEnd++;
      while (jEnd < b.keys.length && b.keys[jEnd] === key) jEnd++;
      if (isUsable(a, i, iEnd) && isUsable(b, j, jEnd)) {
        const weight = 1 / Math.max(iEnd - i, jEnd - j);
        for (let p = i; p < iEnd; p++) for (let q = j; q < jEnd; q++) visit(p, q, weight);
      }
      [i, j] = [iEnd, jEnd];
    }
  }
}

/** A distance between two pictures, with the votes for it and for the best other one. */
export interface Shift {
  by: number;
  votes: number;
  rival: number;
}

/** Counts votes for distances from `-reach` to `reach`. Every band of rows has one. */
class Poll {
  readonly reach: number;
  private readonly band: number;
  private readonly bands: number;
  private readonly cells: Float32Array;

  constructor(reach: number, rows: number) {
    this.reach = reach;
    this.band = Math.max(BAND, Math.ceil(rows / MOST_BANDS));
    this.bands = Math.ceil(rows / this.band);
    this.cells = new Float32Array((2 * reach + 1) * this.bands);
  }

  add(by: number, row: number, weight: number): void {
    if (by >= -this.reach && by <= this.reach) this.cells[(by + this.reach) * this.bands + Math.floor(row / this.band)] += weight;
  }

  /** The votes for every distance, beginning with `-reach`. */
  count(): Float32Array {
    const votes = new Float32Array(2 * this.reach + 1);
    for (let k = 0, i = 0; k < votes.length; k++) for (let band = 0; band < this.bands; band++, i++) votes[k] += Math.min(1, this.cells[i] / PER_VOTE);
    return votes;
  }
}

/** The distances with the most votes, best first. Those right beside a better one do not count. */
function winners(votes: Float32Array, reach: number, most: number): { by: number; votes: number }[] {
  const left = votes.slice();
  return Array.from({ length: most }, () => {
    let best = 0;
    for (let k = 1; k < left.length; k++) if (left[k] > left[best]) best = k;
    const found = { by: best - reach, votes: left[best] };
    left.fill(0, Math.max(0, best - 1), best + 2);
    return found;
  });
}

function decide(votes: Float32Array, reach: number): Shift {
  const [first, second] = winners(votes, reach, 2);
  return { ...first, rival: second.votes };
}

/** Votes for how far to the right the second picture lies, going by all they have in common. Whoever cuts something out several times begins at about the same place, so what is close counts for more. */
function pollSideways(a: Print, b: Print): { votes: Float32Array; reach: number } {
  const reach = Math.max(a.width, b.width);
  const poll = new Poll(reach, a.rows);
  compare(a, b, isRare, (i, j, weight) => poll.add(a.columns[i] - b.columns[j], a.places[i], weight));
  return { votes: poll.count().map((votes, k) => votes / (1 + (2 * Math.abs(k - reach)) / reach)), reach };
}

/** Votes for how much further down the second picture lies, when it is known how far it lies to the right. */
function pollDownwards(a: Print, b: Print, right: number, reach: number, isUsable = isRare): Shift {
  // Very long pictures do not have to be this exact.
  const step = Math.ceil(reach / FARTHEST);
  const poll = new Poll(Math.ceil(reach / step), a.rows);
  compare(a, b, isUsable, (i, j, weight) => {
    if (Math.abs(a.columns[i] - b.columns[j] - right) <= 1) poll.add(Math.round((a.places[i] - b.places[j]) / step), a.places[i], weight);
  });
  const { by, votes, rival } = decide(poll.count(), poll.reach);
  return { by: by * step, votes, rival };
}

/** How far to the right the second picture lies, or `null` if that is not certain. */
export function sideways(a: Print, b: Print): Shift | null {
  const { votes, reach } = pollSideways(a, b);
  const first = decide(votes, reach);
  if (isClear(first, AHEAD)) return isBeside(first.by, a, b) ? first : null;
  // Lines of text begin with the same words again and again. But where two pictures overlap, a whole part of one of them is on the other one too.
  const closer = winners(votes, reach, CLOSER)
    .filter((shift) => shift.votes >= ENOUGH / 2 && isBeside(shift.by, a, b))
    .map(({ by }) => ({ ...pollDownwards(a, b, by, Math.max(a.rows, b.rows)), by }))
    .sort((p, q) => q.votes - p.votes);
  if (closer.length === 0) return null;
  const best = { ...closer[0], rival: Math.max(closer[0].rival, closer[1]?.votes ?? 0) };
  return isClear(best, AHEAD_WITHIN) ? best : null;
}

function isClear({ votes, rival }: Shift, ahead: number): boolean {
  return votes >= ENOUGH && votes >= rival * ahead;
}

/** Whether two pictures show enough of the same columns. */
function isBeside(by: number, a: Print, b: Print): boolean {
  return Math.min(a.width, by + b.width) - Math.max(0, by) >= Math.min(a.width, b.width) * SHARED;
}

/** Where a picture lies that has little in common with any single one of the others, but maybe enough with all of them together. */
function besideAll(picture: Print, others: { print: Print; left: number }[]): number | null {
  const reach = Math.max(...others.map(({ print, left }) => Math.max(print.width, picture.width) + Math.abs(left)));
  const sum = new Float32Array(2 * reach + 1);
  for (const { print, left } of others) {
    const poll = pollSideways(print, picture);
    poll.votes.forEach((votes, k) => (sum[k - poll.reach + left + reach] += votes));
  }
  const all = decide(sum, reach);
  return isClear(all, AHEAD) && isBeside(all.by - others[0].left, others[0].print, picture) ? all.by : null;
}

/** Two pictures of which it is known how far apart they are. */
interface Link {
  a: number;
  b: number;
  by: number;
  strength: number;
}

/** Follows the strongest links. Returns the place of every picture, or `null` for those that hang together with none of the others. */
function follow(count: number, links: Link[]): (number | null)[] {
  const group = Array.from({ length: count }, (_, k) => k);
  const place = new Array<number>(count).fill(0);
  for (const { a, b, by } of [...links].sort((p, q) => q.strength - p.strength)) {
    const [from, to] = [group[b], group[a]];
    if (from === to) continue;
    const move = place[a] + by - place[b];
    for (let k = 0; k < count; k++) if (group[k] === from) [group[k], place[k]] = [to, place[k] + move];
  }
  const sizes = group.map((g) => group.filter((other) => other === g).length);
  const main = group[sizes.indexOf(Math.max(...sizes))];
  if (Math.max(...sizes) < 2) return group.map(() => null);
  return place.map((p, k) => (group[k] === main ? p : null));
}

/** Up to so many pictures, each is compared with all others. Of more, each is only compared with those that have most in common with it. */
const ALL_UP_TO = 8;
const PARTNERS = 4;

function pairs(prints: Print[]): [number, number][] {
  const all: [number, number][] = [];
  for (let a = 0; a < prints.length; a++) for (let b = a + 1; b < prints.length; b++) all.push([a, b]);
  if (prints.length <= ALL_UP_TO) return all;
  const likely = prints.map((): { pair: [number, number]; common: number }[] => []);
  for (const pair of all) for (const k of pair) likely[k].push({ pair, common: likeness(prints[pair[0]], prints[pair[1]]) });
  return [...new Set(likely.flatMap((list) => list.sort((p, q) => q.common - p.common).slice(0, PARTNERS).map(({ pair }) => pair)))];
}

/** A quick guess at how much two pictures have in common: the most pieces that are equally far above or below on the other one. */
function likeness(a: Print, b: Print): number {
  const votes = new Float32Array(a.rows + b.rows);
  compare(a, b, isRare, (i, j, weight) => (votes[a.places[i] - b.places[j] + b.rows] += weight));
  return votes.reduce((most, one) => Math.max(most, one));
}

/**
 * Finds the place of every picture on the screen: `null` for a picture that shows nothing the others show,
 * or at another size. The rows are only known if something on the pictures does not scroll.
 */
export function findSpots(prints: Print[]): { spots: (Spot | null)[]; hasTops: boolean } {
  const links = pairs(prints).flatMap(([a, b]): Link[] => {
    const shift = sideways(prints[a], prints[b]);
    return shift ? [{ a, b, by: shift.by, strength: shift.votes - shift.rival }] : [];
  });
  const lefts = follow(prints.length, links);
  const known = [...lefts.keys()].filter((k) => lefts[k] !== null);
  for (const k of known.length > 1 ? lefts.keys() : []) {
    if (lefts[k] !== null) continue;
    lefts[k] = besideAll(prints[k], known.map((other) => ({ print: prints[other], left: lefts[other]! })));
    if (lefts[k] !== null) known.push(k);
  }
  const first = Math.min(...known.map((k) => lefts[k]!));
  const tops = findTops(prints, lefts, known);
  const highest = tops ? Math.min(...known.map((k) => tops[k])) : 0;
  return { spots: lefts.map((left, k) => (left === null ? null : { left: left - first, top: tops ? tops[k] - highest : 0 })), hasTops: tops !== null };
}

/** What does not scroll is in the same place on all pictures, even on those that do not overlap. Returns `null` if there is no such thing. */
function findTops(prints: Print[], lefts: (number | null)[], known: number[]): number[] | null {
  if (known.length < 2) return null;
  // Tables and lists are full of equal words at equal distances, so only what is there once counts.
  const all = pairs(known.map((k) => prints[k])).map(([i, j]) => {
    const [a, b] = [known[i], known[j]];
    return { a, b, ...pollDownwards(prints[a], prints[b], lefts[b]! - lefts[a]!, Math.ceil(Math.min(prints[a].rows, prints[b].rows) * WOBBLE), isThereOnce) };
  });
  const tops = follow(prints.length, all.flatMap(({ a, b, by, votes }) => (votes >= 1 ? [{ a, b, by, strength: votes }] : [])));
  if (known.some((k) => tops[k] === null)) return null;
  // Of only two pictures, nobody can say whether a third one would agree.
  if (all.length === 1) return all[0].votes >= ENOUGH && all[0].votes >= all[0].rival * 2 ? tops.map((top) => top ?? 0) : null;
  const agree = all.filter(({ a, b, by, votes }) => votes >= 1 && Math.abs(tops[b]! - tops[a]! - by) <= 1);
  return agree.length >= all.length * 0.7 ? tops.map((top) => top ?? 0) : null;
}

/** So many of the pictures have to be recognised. */
const MOST = 0.6;
/** The part of the widest picture that all of them have to show, and the part of a usual height. */
const COMMON_WIDTH = 0.25;
const COMMON_HEIGHT = 0.8;

/**
 * The ways in which pictures of different sizes may lie on each other, the most promising one first.
 * There is none if they have nothing to do with each other, or if they all show the full width of the
 * screen. Then each of them is made as wide as the others, whatever size it has.
 */
export function waysToLay(prints: Print[]): Table[] {
  if (prints.length < 2) return [];
  const { spots, hasTops } = findSpots(prints);
  const known = [...spots.keys()].filter((k) => spots[k] !== null);
  // Two of many that look alike do not make a set.
  if (known.length < Math.max(2, prints.length * MOST)) return [];
  // One that was not recognised probably has another size. It is taken for one that shows as much as most of the others.
  const width = commonWidth(known.map((k) => prints[k].width));
  const usual = known.find((k) => prints[k].width === width)!;
  const placed = prints.map((print, k) => {
    const spot = spots[k];
    if (spot) return { ...spot, width: print.width, rows: print.rows };
    return { ...spots[usual]!, width, rows: Math.max(1, Math.round((print.rows * width) / print.width)) };
  });
  const isKnown = placed.every(({ rows }, k) => spots[k] !== null || Math.abs(rows - prints[usual].rows) <= rows * 0.01);
  const lay = (isWithTops: boolean): Table | null => {
    const [left, right] = [Math.max(...placed.map((p) => p.left)), Math.min(...placed.map((p) => p.left + p.width))];
    if (right - left < Math.max(...placed.map((p) => p.width)) * COMMON_WIDTH) return null;
    const [top, end] = [Math.max(...placed.map((p) => p.top)), Math.min(...placed.map((p) => p.top + p.rows))];
    const middle = placed.map((p) => p.rows).sort((a, b) => a - b)[placed.length >> 1];
    if (isWithTops && end - top < middle * COMMON_HEIGHT) return null;
    // Blank columns are no loss. Without them, all pictures begin and end at the same place.
    const isBlank = (side: 'left' | 'right'): boolean => placed.every((p, k) => spots[k] === null || prints[k].quiet[side] >= (side === 'left' ? left - p.left : p.left + p.width - right));
    const first = isBlank('left') ? left : Math.min(...placed.map((p) => p.left));
    const last = isBlank('right') ? right : Math.max(...placed.map((p) => p.left + p.width));
    return {
      width: last - first,
      spans: placed.map((p, k) => ({ left: p.left - first, width: p.width, top: isWithTops ? p.top : 0, color: prints[k].color })),
      rows: placed.map((p) => p.rows),
      margins: placed.map((p) => ({ left: left - first, right: last - right, top: isWithTops ? top - p.top : 0, bottom: isWithTops ? p.top + p.rows - end : 0 })),
      uneven: { left: left - first, right: last - right },
      isLevel: isWithTops,
    };
  };
  const isEqual = placed.every((p) => p.left === placed[0].left && p.width === placed[0].width);
  const isLevel = placed.every((p) => p.top === placed[0].top && p.rows === placed[0].rows);
  return [hasTops && isKnown && !(isEqual && isLevel) ? lay(true) : null, isEqual ? null : lay(false)].filter((table) => table !== null);
}

/** What has come of a way to lay the pictures. */
export interface Tried {
  table: Table | null;
  aligner: Aligner;
  joins: Join[];
}

const isCertain = ({ confidence }: Join): boolean => confidence === 'exact';

/** Pictures can agree by accident about what does not scroll. Then nothing stays in its place after all. */
const isFounded = ({ table, aligner }: Tried): boolean => !table?.isLevel || aligner.hasStill;

/** Whether there is no need to try another way. */
export function isGood(tried: Tried): boolean {
  return tried.joins.every(isCertain) && isFounded(tried);
}

/** Whether a way to lay the pictures is better than the one that was tried before. */
export function isBetter(next: Tried, before: Tried): boolean {
  const [now, then] = [next, before].map(({ joins }) => joins.filter(isCertain).length);
  return now > then || (now === then && !isFounded(before));
}
