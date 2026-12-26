import type { Rect } from '../core/plan.ts';
import { type Group, groupsOf, neighboursOf } from './areas.ts';
import { around, between, CHANGED, isNear, meets, SAME, type Sheet, type Side, TOLERANCE } from './sheet.ts';
import { hasStayed, looksAlike, squaresOf, type Way, waysElsewhere } from './slight.ts';

/** A word, or something else with a gap on both sides. */
export interface Word extends Rect {
  /** Which picture it is on. */
  side: Side;
  /** The colour that is around it. */
  paper: number;
  /** How far all pixels are from that together, in red, green and blue. */
  ink: number[];
  /** The most that one pixel is away from it. */
  full: number[];
  /** Where it is on the other picture, if that is known already. */
  there: Place | null;
  /** Where it would be if that is known of most of it. */
  most: Place | null;
}

interface Place {
  x: number;
  y: number;
}

/**
 * The same word is drawn in another way wherever it begins at another fraction of a pixel. It never looks as if more ink than
 * that of about half a pixel had come or gone at any place, though, and between two different words, there is more. On 20,000
 * pairs of words in four fonts and seven sizes, the same ones came to 0.69 at most, and others to 0.85 at least, except for
 * an l and an I that look the same.
 */
const ALIKE = 0.75;
/** Nothing larger than this is a word. */
const LARGEST = { w: 600, h: 160 };
/** Borders are not wider than this. */
const THIN = 12;
/** More pairs of words than this are not looked at. */
const MOST = 4_000_000;

/**
 * If a word in the middle of a paragraph changes, everything behind it goes to another place, and some of it to another line.
 * Here, the words of both pictures are laid side by side in the order in which one reads them, and those that are on both are the same.
 * Gives back where some of them have gone to other places than others.
 */
export function findWords(sheet: Sheet, scale: number): Group[] {
  let flows: Group[] = [];
  // Words that are not found where they should be may be somewhere else in the same line. What is left can still have
  // letters in common, such as words that are cut in two at the end of a line.
  for (const { onlyRows, isFine } of [{ onlyRows: false, isFine: false }, { onlyRows: true, isFine: false }, { onlyRows: true, isFine: true }]) {
    for (const group of groupsOf(sheet, onlyRows)) {
      const { before, after } = group;
      if (before.length === 0 || after.length === 0) continue;
      const [p, q] = [read(sheet, true, around(before), isFine), read(sheet, false, around(after), isFine)];
      if (p.length * q.length > (isFine ? MOST / 16 : MOST)) continue;
      // Single letters are the same everywhere, but not beside one that is known, and not several of them that have moved together.
      const pairs = align(p, q).flatMap(({ pairs, isHeld }) => (!isFine || isHeld ? pairs : runsOf(pairs).filter((run) => run.reduce((sum, [{ w }]) => sum + w, 0) >= 2 * Math.max(...run.map(([{ h }]) => h))).flat()));
      if (areRecoloured(pairs)) continue;
      // If they have all moved in the same way, it is like with everything else.
      let isFlow = isSpread(pairs.map(([from, to]) => to.x - from.x)) || isSpread(pairs.map(([from, to]) => to.y - from.y));
      const [[from, to] = []] = pairs;
      if (!isFlow && from && to) {
        const [dx, dy] = [to.x - from.x, to.y - from.y];
        // Of some words, only a few letters are marked. Neighbours are what is beside the whole words.
        const [own, there] = [p, q].map((words) => words.filter((word) => !word.there));
        const isElsewhere = waysElsewhere(sheet, { before: own, after: there }, scale);
        // A flat curve that is a fraction of a pixel higher looks like a word that has gone to the side.
        if (isElsewhere({ dx, dy })) {
          if (hasStayed(sheet, group, scale)) continue;
          // If everything around it has moved in another way, it is a thing of its own that stands elsewhere now. Unless it only had to make room.
          const { left, right } = neighboursOf(sheet, true, around(own));
          const usual = left ?? right ?? 0;
          if (isElsewhere({ dx: usual, dy }) || !arePushed(own, there, pairs, usual, 3 * scale)) continue;
          isFlow = true;
        }
      }
      for (const [from, to] of pairs) if (!isInPlace(from, to) || isDrawnAgain(sheet, from, to, scale)) claim(sheet, from, to, isFlow);
      if (!isFlow) continue;
      // What a word has pushed may have been found before the word itself.
      const isPart = (flow: Group): boolean => meets(around(flow.before), around(before)) || meets(around(flow.after), around(after));
      const parts = [...flows.filter(isPart), group];
      flows = [...flows.filter((flow) => !isPart(flow)), { before: parts.flatMap((part) => part.before), after: parts.flatMap((part) => part.after) }];
    }
  }
  return flows;
}

/** Whether most of a word is known to be there already. Then what is still different at this very place needs a reason. */
const isInPlace = ({ most }: Word, { x, y }: Word): boolean => most !== null && most.x === x && most.y === y;

/** Whether some letters of a word only begin at another fraction of a pixel. */
function isDrawnAgain(sheet: Sheet, from: Word, to: Word, scale: number): boolean {
  const ways = [0, -1, 1].map((off): Way => ({ dx: to.x - from.x + off, dy: to.y - from.y }));
  return looksAlike(sheet, squaresOf(sheet, { before: [from], after: [to] }), ways, scale);
}

/** Whether these numbers are further apart than what comes from fractions of a pixel. */
const isSpread = (all: number[]): boolean => all.length > 1 && Math.max(...all) - Math.min(...all) > 3;

/**
 * Whether these words are only further to the side because something else in their line is new, is gone, or needs more room or less.
 * Then the line still begins or ends where it did, and they are as far away from what is before them as they were.
 */
function arePushed(p: Word[], q: Word[], pairs: [Word, Word][], dx: number, off: number): boolean {
  /** How far away the ends of the line and of these words are from the left, or all of it as if in a mirror, and the room before the first of these words. */
  const ends = (words: Word[], k: number, sign: number): { end: number; isOther: boolean; room: number } => {
    const own = pairs.map((pair) => pair[k]);
    const line = words.filter((word) => own.some((one) => Math.min(word.y + word.h, one.y + one.h) - Math.max(word.y, one.y) > Math.min(word.h, one.h) / 2));
    const all = line.map(({ x, w, ...word }) => ({ from: sign > 0 ? x : -x - w, to: sign > 0 ? x + w : -x, isOther: !own.some((one) => meets({ x, w, ...word }, one, -1)) }));
    const end = all.reduce((p, q) => (q.from < p.from ? q : p));
    const start = Math.min(...all.filter(({ isOther }) => !isOther).map(({ from }) => from));
    return { end: end.from, isOther: end.isOther, room: start - Math.max(...all.filter(({ isOther, from }) => isOther && from < start).map(({ to }) => to)) };
  };
  return [1, -1].some((sign) => {
    const [from, to] = [ends(p, 0, sign), ends(q, 1, sign)];
    // If there was nothing before them, or if there is nothing any more, any room is right.
    const isAsFar = !(Math.abs(to.room - from.room) > off) || from.room === Infinity || to.room === Infinity;
    return (from.isOther || to.isOther) && Math.abs(to.end - from.end - dx * sign) <= off && isAsFar;
  });
}

/** The words in a part of a picture, in the order in which one reads them. */
export function read(sheet: Sheet, isBefore: boolean, at: Rect, isFine = false): Word[] {
  const side = isBefore ? sheet.before : sheet.after;
  const { px, width, height, state, by } = side;
  // Marks can begin and end in the middle of a word.
  const more = Math.round(Math.min(80, at.h * 1.5));
  const all = between(Math.max(0, at.x - more), Math.max(0, at.y - 4), Math.min(width, at.x + at.w + more), Math.min(height, at.y + at.h + 4));
  const paper = paperOf(side, at);
  const words: Word[] = [];
  const add = (box: Rect): void => {
    if (box.w > LARGEST.w || box.h > LARGEST.h) return;
    const [ink, full] = [[0, 0, 0], [0, 0, 0]];
    let [marked, filled] = [0, 0];
    const known = new Map<number, number>();
    for (let y = box.y; y < box.y + box.h; y++) for (let i = y * width + box.x, stop = i + box.w; i < stop; i++) {
      if (state[i] === CHANGED) marked++;
      if (!isNear(px[i], paper, 24)) {
        filled++;
        if (by[i] > 0) known.set(by[i], (known.get(by[i]) ?? 0) + 1);
      }
      for (let k = 0; k < 3; k++) {
        const off = ((px[i] >> (k * 8)) & 255) - ((paper >> (k * 8)) & 255);
        ink[k] += off;
        if (Math.abs(off) > full[k]) full[k] = Math.abs(off);
      }
    }
    const [[way, count]] = known.size > 0 ? [...known].sort((p, q) => q[1] - p[1]) : [[0, 0]];
    const { dx, dy } = sheet.shifts[way];
    const place = way === 0 ? null : isBefore ? { x: box.x + dx, y: box.y + dy } : { x: box.x - dx, y: box.y - dy };
    if (marked > 0) words.push({ ...box, side, paper, ink, full, there: null, most: count > filled / 2 ? place : null });
    else if (place) words.push({ ...box, side, paper, ink, full, there: place, most: place });
  };
  const filled = ({ x, y, w, h }: Rect, isRows: boolean): Uint8Array => {
    const found = new Uint8Array(isRows ? h : w);
    for (let r = 0; r < h; r++) for (let c = 0, i = (y + r) * width + x; c < w; c++, i++) if (found[isRows ? r : c] === 0 && !isNear(px[i], paper, 24)) found[isRows ? r : c] = 1;
    return found;
  };
  /** Cuts a text into lines, lines into words, and words into letters if wanted, until nothing can be cut. */
  const cut = (box: Rect): void => {
    const lines = withDots(partsOf(filled(box, true), 1)).map(([from, to]) => ({ ...box, y: box.y + from, h: to - from }));
    if (lines.length !== 1) return lines.forEach(cut);
    const [line] = lines;
    const columns = filled(line, false);
    const place = ([from, to]: [number, number]): Rect => ({ ...line, x: line.x + from, w: to - from });
    // Between two words there is a gap that is as wide as a part of their height.
    let words = partsOf(columns, Math.max(2, Math.round(Math.min(line.h, LARGEST.h / 4) * 0.17)));
    if (isFine && words.length === 1) words = partsOf(columns, 1);
    // Lines cannot be told apart if there is a border beside them. It is cut off first.
    const isBorder = (word: [number, number]): boolean => word[1] - word[0] <= THIN && filled(place(word), true).every(Boolean);
    if (line.h > LARGEST.h / 4 && words.some(isBorder)) {
      const kept: [number, number][] = [];
      let isAfterBorder = true;
      for (const word of words) {
        if (!isBorder(word) && !isAfterBorder) kept.at(-1)![1] = word[1];
        else kept.push(word);
        isAfterBorder = isBorder(word);
      }
      words = kept;
    }
    if (words.length === 1) add(place(words[0]));
    else words.map(place).forEach(cut);
  };
  if (all.w > 0 && all.h > 0) cut(all);
  return words;
}

/** Puts small parts to the large ones that they are close to. */
function withDots(parts: [number, number][]): [number, number][] {
  const joined: [number, number][] = [];
  for (const [from, to] of parts) {
    const last = joined.at(-1);
    const [low, high] = last ? [Math.min(last[1] - last[0], to - from), Math.max(last[1] - last[0], to - from)] : [0, 0];
    if (last && low < high * 0.4 && from - last[1] <= Math.max(2, high * 0.35)) last[1] = to;
    else joined.push([from, to]);
  }
  return joined;
}

/** From where to where something is, if gaps of `gap` cut it in two. */
function partsOf(filled: Uint8Array, gap: number): [number, number][] {
  const parts: [number, number][] = [];
  for (let k = 0; k < filled.length; k++) {
    if (filled[k] === 0) continue;
    const last = parts.at(-1);
    if (last && k - last[1] < gap) last[1] = k + 1;
    else parts.push([k, k + 1]);
  }
  return parts;
}

/** The most common colour. */
function paperOf({ px, width }: Side, { x, y, w, h }: Rect): number {
  const counts = new Map<number, number>();
  for (let r = y; r < y + h; r++) for (let i = r * width + x, stop = i + w; i < stop; i += 3) counts.set(px[i], (counts.get(px[i]) ?? 0) + 1);
  let [paper, most] = [0, 0];
  for (const [color, count] of counts) if (count > most) [paper, most] = [color, count];
  return paper;
}

/** Pairs of words that follow each other on both pictures, with nothing in between. */
interface Chain {
  pairs: [Word, Word][];
  /** Whether they begin or end at a word that was known already. */
  isHeld: boolean;
}

/** Pairs of words that are the same, in an order that both have. Where a word ends is not always clear, so up to three can be one. */
export function align(p: Word[], q: Word[]): Chain[] {
  const [n, m] = [p.length, q.length];
  const [before, after] = [longer(p), longer(q)];
  // How much is the same from here on, and how many words make one here: 3 for each on the one side, 1 for each on the other one.
  const best = new Float64Array((n + 1) * (m + 1));
  const how = new Uint8Array(n * m);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    let most = Math.max(best[(i + 1) * (m + 1) + j], best[i * (m + 1) + j + 1]);
    if (p[i].there || q[j].there) {
      // Nothing goes past what is known, unless there is much more of it.
      const value = best[(i + 1) * (m + 1) + j + 1] + KNOWN * Math.max(p[i].w, p[i].h);
      if (value > most && isPair(p[i], q[j])) [most, how[i * m + j]] = [value, 1];
      best[i * (m + 1) + j] = most;
      continue;
    }
    for (const [c, from] of before[i].entries()) for (const [d, to] of after[j].entries()) {
      if (Math.abs(from.w - to.w) > 1 || Math.abs(from.h - to.h) > 1) continue;
      const value = best[(i + c + 1) * (m + 1) + j + d + 1] + from.w;
      if (value <= most || unlike(from, to) > ALIKE) continue;
      most = value;
      how[i * m + j] = c * 3 + d + 1;
    }
    best[i * (m + 1) + j] = most;
  }
  const chains: Chain[] = [{ pairs: [], isHeld: false }];
  for (let i = 0, j = 0; i < n && j < m; ) {
    const own = how[i * m + j] - 1;
    if (own < 0) {
      if (best[(i + 1) * (m + 1) + j] >= best[i * (m + 1) + j + 1]) i++;
      else j++;
      chains.push({ pairs: [], isHeld: false });
      continue;
    }
    const [c, d] = [Math.floor(own / 3), own % 3];
    if (p[i].there) {
      chains.at(-1)!.isHeld = true;
      chains.push({ pairs: [], isHeld: true });
    } else chains.at(-1)!.pairs.push([before[i][c], after[j][d]]);
    [i, j] = [i + c + 1, j + d + 1];
  }
  return chains.filter(({ pairs }) => pairs.length > 0);
}

const KNOWN = 2;

/** Whether it is known already that these two are the same. */
function isPair(p: Word, q: Word): boolean {
  const isAt = ({ there }: Word, { x, y }: Place): boolean => there !== null && Math.abs(there.x - x) <= 3 && Math.abs(there.y - y) <= 3;
  return isAt(p, q) && isAt(q, p);
}

/** Every word alone, with the next one, and with the next two, as long as they are in the same line. */
function longer(words: Word[]): Word[][] {
  return words.map((word, k) => {
    const own = [word];
    for (const next of word.there ? [] : words.slice(k + 1, k + 3)) {
      const last = own.at(-1)!;
      if (next.there) break;
      const gap = next.x - last.x - last.w;
      const shared = Math.min(last.y + last.h, next.y + next.h) - Math.max(last.y, next.y);
      if (gap < 0 || gap > Math.max(last.h, next.h) * 0.45 || shared < Math.min(last.h, next.h) * 0.6) break;
      own.push({ ...word, ...around([last, next]), most: null, ink: last.ink.map((v, c) => v + next.ink[c]), full: last.full.map((v, c) => Math.max(v, next.full[c])) });
    }
    return own;
  });
}

/** How different two words are at the worst place, in pixels full of ink. Everything above 1 is another word. */
export function unlike(p: Word, q: Word): number {
  if (Math.abs(p.w - q.w) > 1 || Math.abs(p.h - q.h) > 1 || !isNear(p.paper, q.paper)) return Infinity;
  const most = Math.max(...p.ink.map(Math.abs), ...q.ink.map(Math.abs));
  // Another colour, or thicker letters.
  if (p.ink.some((ink, k) => Math.abs(ink - q.ink[k]) > most * 0.08 + 60) || isRecoloured(p, q)) return Infinity;
  let best = Infinity;
  for (const down of p.h === q.h ? [0] : [0, p.h - q.h]) for (const right of [0, -1, 1]) best = Math.min(best, worst(p, q, right, down, best));
  return best;
}

/**
 * The darkest pixel of a word is almost the same wherever the word begins: it was never more than 4 further from the paper on a
 * thousand of them. Only a single stroke can lie between two pixels, but then there is still as much ink as before.
 */
const DARKER = 6;

function isRecoloured(p: Word, q: Word): boolean {
  return [0, 1, 2].some((k) => {
    const [most, off] = [Math.max(p.full[k], q.full[k]), q.full[k] - p.full[k]];
    if (Math.abs(off) <= DARKER) return false;
    const more = (Math.abs(q.ink[k]) - Math.abs(p.ink[k])) / Math.max(1, Math.abs(p.ink[k]), Math.abs(q.ink[k]));
    return (more * Math.sign(off)) > Math.abs(off) / most / 2;
  });
}

/** If many words together are a little lighter or darker, that is no chance any more. */
function areRecoloured(pairs: [Word, Word][]): boolean {
  return pairs.length >= 4 && [0, 1, 2].some((k) => {
    const off = pairs.map(([p, q]) => q.full[k] - p.full[k]).sort((a, b) => a - b);
    return Math.abs(off[off.length >> 1]) > TOLERANCE;
  });
}

/** As many pixels beside each other are taken together. */
const TOGETHER = 5;

function worst(p: Word, q: Word, right: number, down: number, limit: number): number {
  const [a, b] = [p.side, q.side];
  const color = ({ px, width }: Side, x: number, y: number, k: number): number => ((x < 0 || x >= width ? p.paper : px[y * width + x]) >> k) & 255;
  let most = 0;
  for (let y = -1; y <= Math.max(p.h, q.h); y++) {
    const [r, s] = [p.y + y + Math.max(0, down), q.y + y + Math.max(0, -down)];
    if (r < 0 || s < 0 || r >= a.height || s >= b.height) continue;
    for (let k = 0; k < 3; k++) {
      const full = Math.max(16, p.full[k], q.full[k]);
      let sum = 0;
      for (let x = -2; x < Math.max(p.w, q.w) + TOGETHER - 1; x++) {
        sum += color(a, p.x + x + right, r, k * 8) - color(b, q.x + x, s, k * 8);
        if (x >= TOGETHER - 2) sum -= color(a, p.x + x + right - TOGETHER, r, k * 8) - color(b, q.x + x - TOGETHER, s, k * 8);
        if (Math.abs(sum) > most * full) most = Math.abs(sum) / full;
      }
      if (most >= limit) return most;
    }
  }
  return most;
}

/** Pairs that have moved in the same way, one behind the other. */
function runsOf(pairs: [Word, Word][]): [Word, Word][][] {
  const runs: [Word, Word][][] = [];
  for (const pair of pairs) {
    const [from, to] = pair;
    const last = runs.at(-1)?.at(-1);
    const isNext = last && Math.abs(to.x - from.x - last[1].x + last[0].x) <= 1 && Math.abs(to.y - from.y - last[1].y + last[0].y) <= from.h / 2;
    if (isNext) runs.at(-1)!.push(pair);
    else runs.push([pair]);
  }
  return runs;
}

function claim(sheet: Sheet, from: Word, to: Word, isFlow: boolean): void {
  const by = sheet.shift(to.x - from.x, to.y - from.y, undefined, isFlow);
  for (const { side, x, y, w, h } of [from, to]) {
    // The faintest pixels of a letter are a little outside.
    const [left, right] = [Math.max(0, x - 2), Math.min(side.width, x + w + 2)];
    for (let r = Math.max(0, y - 1); r < Math.min(side.height, y + h + 1); r++) for (let i = r * side.width + left; i < r * side.width + right; i++) {
      if (side.state[i] !== CHANGED) continue;
      side.state[i] = SAME;
      side.by[i] = by;
    }
  }
}
