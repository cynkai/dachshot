import { NO_MARGINS, type Strip } from './types.ts';

/**
 * A column at one side of the screen that stays where it is while everything else scrolls: the menu
 * of a web page, or a list of chats beside the open one. All figures count columns and rows of a strip.
 */
export interface Column {
  width: number;
  /** A row on which there is nothing to see. Drawn out, it fills the space below the column. */
  empty: number;
  /** Whether the bar at the bottom of the screen reaches below it. Otherwise, it goes down to the edge. */
  aboveBar: boolean;
}

/** What stays where it is on both sides, from one screenshot to the next. */
export interface Still {
  left: Column | null;
  right: Column | null;
}

export const NO_COLUMNS: Still = { left: null, right: null };

/** The same in pixels of a picture. What is left over when columns are averaged is at the right. */
export function inPixels({ left, right }: Still, { cols, group, margins = NO_MARGINS }: Strip, width: number): Still {
  return {
    left: left && { ...left, width: margins.left + left.width * group },
    right: right && { ...right, width: right.width * group + width - margins.left - cols * group },
  };
}

/** On how many rows of every column two screenshots show the same detail, and on how many they do not. */
interface Columns {
  same: Uint32Array;
  differs: Uint32Array;
  /** On how many rows the brightness is not the same, whether there is any detail or not. */
  apart: Uint32Array;
}

/** Brightness steps from one row to the next that are smaller than this count as nothing. */
const DETAIL = 16;
/** The same for signs that a part of the page is in a column. A thin grey line is one. */
const FAINT = 8;
/** Only every other row is looked at. */
const STEP = 2;
/** The narrowest column that is worth the trouble, as a part of the width. A scroll bar is narrower. */
const NARROWEST = 0.03;
/** Screens that are taller than this in relation to their width are phones, which have no room for columns. */
const TALL = 1 / 0.6;

export function hasRoomForColumns({ cols, rows, group }: Strip): boolean {
  return rows < cols * group * TALL;
}

/**
 * Compares row `y + offset` of `a` with row `y` of `b`. Only steps from one row to the next count,
 * because a line that runs from top to bottom looks the same wherever one scrolls. After scrolling, a
 * picture that was made smaller can be half a row off, so then the two only have to be similar.
 */
function compareColumns(a: Strip, b: Strip, top: number, end: number, offset: number): Columns {
  const { cols } = a;
  const same = new Uint32Array(cols);
  const differs = new Uint32Array(cols);
  const apart = new Uint32Array(cols);
  const last = Math.min(end - offset, b.rows - 1, a.rows - 1 - offset);
  for (let y = top; y < last; y += STEP) {
    for (let x = 0, i = (y + offset) * cols, j = y * cols; x < cols; x++, i++, j++) {
      const d = a.data[i] - b.data[j];
      if (d > 12 || d < -12) apart[x]++;
      const ga = a.data[i + cols] - a.data[i];
      const gb = b.data[j + cols] - b.data[j];
      if (ga <= DETAIL && ga >= -DETAIL && gb <= DETAIL && gb >= -DETAIL) continue;
      if (Math.abs(ga - gb) <= (offset === 0 ? 10 : Math.max(10, Math.max(Math.abs(ga), Math.abs(gb)) * 0.5))) same[x]++;
      else differs[x]++;
    }
  }
  return { same, differs, apart };
}

/** Signs in every column that a part of the page is in it. */
interface Loose {
  /** Detail of the lower screenshot that is not in the same place on the upper one, but further down by as much as the page has moved. */
  scrolled: Uint32Array;
  /** Detail where the other screenshot has nothing at all. Something may cover it where it should be. */
  alone: Uint32Array;
}

function countLoose({ upper: a, lower: b, offset }: Neighbours, top: number, end: number): Loose {
  const { cols } = b;
  const loose: Loose = { scrolled: new Uint32Array(cols), alone: new Uint32Array(cols) };
  const isBlank = ({ data }: Strip, i: number): boolean => {
    for (let row = i - 2 * cols; row <= i + 2 * cols; row += cols) {
      for (let k = row - 1; k <= row + 1; k++) if (Math.abs(data[k + cols] - data[k]) > 8 || Math.abs(data[k + 1] - data[k]) > 8) return false;
    }
    return true;
  };
  for (let y = Math.max(2, top); y < Math.min(end, b.rows - 4); y += STEP) {
    for (let x = 1, i = y * cols + 1; x < cols - 2; x++, i++) {
      const upper = a.data[i + cols] - a.data[i];
      const lower = b.data[i + cols] - b.data[i];
      if (Math.abs(upper) <= FAINT && Math.abs(lower) <= FAINT) continue;
      if ((Math.abs(lower) > DETAIL && isBlank(a, i)) || (Math.abs(upper) > DETAIL && isBlank(b, i))) loose.alone[x]++;
      if (Math.abs(lower) <= FAINT || y >= end - offset! || Math.abs(upper - lower) <= Math.max(6, Math.abs(lower) * 0.5)) continue;
      const further = a.data[i + (offset! + 1) * cols] - a.data[i + offset! * cols];
      if (Math.abs(further - lower) <= Math.max(3, Math.abs(lower) * 0.3)) loose.scrolled[x]++;
    }
  }
  return loose;
}

/**
 * How far a column that stays reaches from one edge of the screen: up to the last detail that is the
 * same on both. Where the two would match just as well after scrolling, such as in a row of equal
 * icons, it is content that happens to be in the same place.
 */
function reachOf(evidence: Evidence[], rows: number, atLeft: boolean): number {
  const cols = evidence[0].still.same.length;
  const count = evidence.length;
  const moved = evidence.filter((e) => e.moved);
  const share = moved.reduce((sum, e) => sum + e.share, 0) / count;
  let score = 0;
  let best = rows * 0.05;
  let reach = 0;
  for (let k = 0; k < cols && score > best - rows; k++) {
    const x = atLeft ? k : cols - 1 - k;
    let gain = 0;
    let loss = 0;
    for (const { still } of evidence) gain += still.same[x] - still.differs[x] * 1.2;
    for (const e of moved) loss += e.moved!.same[x];
    score += (gain - (share > 0 ? (loss / share) * 2 : 0)) / count;
    if (score <= best) continue;
    best = score;
    reach = k + 1;
  }
  return reach >= cols * NARROWEST && reach < cols * 0.6 ? reach : 0;
}

/** Neighbours in the given order that are compared before anything else is known. */
const NEAR = 3;

/**
 * A first guess at the columns of every single screenshot, before anybody knows where they belong:
 * whatever two of them show in the same place, while the rest of the screen is different. A row of
 * equal icons may be among it, which does no harm, because such a row does not tell where it belongs.
 */
export function columnsInPlace(strips: Strip[], isSameScreen: (a: Strip, b: Strip) => boolean): { left: number; right: number }[] {
  const found = strips.map(() => ({ left: 0, right: 0 }));
  strips.forEach((b, j) => {
    for (let i = Math.max(0, j - NEAR); i < j; i++) {
      const a = strips[i];
      if (a.rows !== b.rows || a.cols !== b.cols || isSameScreen(a, b)) continue;
      const evidence = [{ still: compareColumns(a, b, 0, a.rows, 0), moved: null, share: 0 }];
      for (const side of ['left', 'right'] as const) {
        const reach = reachOf(evidence, a.rows / STEP, side === 'left');
        const width = reach > 0 ? withMargin(a, evidence, reach, 0, a.rows - 1, side === 'left').width : 0;
        for (const k of [i, j]) found[k][side] = Math.max(found[k][side], width);
      }
    }
  });
  return found;
}

/**
 * Follows a column up to the line at which it ends. Something small may still change on the way, such
 * as the number of unread messages. Without a line, the column ends half-way to whatever comes next.
 */
function withMargin(a: Strip, evidence: Evidence[], reach: number, top: number, end: number, atLeft: boolean): { width: number; hasLine: boolean } {
  const { cols, data } = a;
  const at = (k: number): number => (atLeft ? k : cols - 1 - k);
  const rows = (end - top) / STEP;
  let empty = 0;
  let balance = 0;
  let line = 0;
  for (let k = reach; k < cols * 0.7 && (line === 0 || k <= line + 2); k++) {
    // The brightness changes here on nearly every row, and always in the same direction.
    const x = Math.min(at(k), cols - 2);
    let up = 0;
    let down = 0;
    let sum = 0;
    let count = 0;
    for (let y = top; y < end; y += 8, count++) {
      const g = data[y * cols + x + 1] - data[y * cols + x];
      if (g > 1) up++;
      else if (g < -1) down++;
      sum += g;
    }
    if (Math.max(up, down) >= count * 0.85 && Math.abs(sum) > count * 2.5) line = k + 1;
    let [same, differs] = [0, 0];
    for (const { still } of evidence) {
      same += still.same[at(k)];
      differs += still.differs[at(k)];
    }
    if (empty === k - reach && (same + differs) / evidence.length <= rows * 0.01) empty++;
    balance += (same - differs * 1.2) / evidence.length;
    if (balance < -rows * 0.12) break;
  }
  return { width: line > 0 ? Math.min(line + 1, cols) : reach + (empty >> 1), hasLine: line > 0 };
}

/** The middle of the longest stretch of rows on which there is as little as possible between two columns. */
function emptyRow({ cols, data }: Strip, from: number, to: number, top: number, end: number): number {
  const busy = new Uint32Array(end - top);
  for (let y = top; y < end; y++) {
    let sum = 0;
    for (let i = y * cols + from, stop = y * cols + to - 1; i < stop; i++) if (Math.abs(data[i + 1] - data[i]) > 8 || Math.abs(data[i + cols] - data[i]) > 8) sum++;
    busy[y - top] = sum;
  }
  const least = busy.reduce((a, b) => Math.min(a, b)) + 1;
  let best = 0;
  let longest = 0;
  for (let y = 0, start = 0; y <= busy.length; y++) {
    if (y < busy.length && busy[y] <= least) continue;
    if (y - start > longest) [longest, best] = [y - start, start + ((y - start) >> 1)];
    start = y + 1;
  }
  return top + best;
}

/** Two neighbours. The lower one was taken `offset` rows further down, or nobody knows how far. */
export interface Neighbours {
  upper: Strip;
  lower: Strip;
  offset: number | null;
}

interface Evidence {
  still: Columns;
  /** The same after scrolling, and which part of the screen is on both screenshots then. */
  moved: Columns | null;
  share: number;
}

/** A column beside the content is not worth it if part of the page could be lost. */
const SURE_SHARE = 0.1;
/** The clock and the battery of a phone are at the very top, within this part of the height. They change by themselves. */
const CLOCK = 0.07;

/**
 * Finds what stays where it is beside the content, for every pair of neighbours. `top` and `end` are
 * the rows between the bars. What all pairs say together decides how wide a column is, because an
 * unread message or a highlighted headline can change in there at any time. With `turned`, the left
 * side is the top of the screen. There is a bar on nearly every screen, so there it takes less to be sure.
 */
export function stillSides(pairs: Neighbours[], top: number, end: number, turned = false): Still[] {
  const found = pairs.map((): Still => ({ ...NO_COLUMNS }));
  const bar = end;
  // The line at the end of a bar can start where the content does.
  const pad = Math.max(4, Math.round((end - top) * 0.01));
  top += pad;
  end -= pad;
  const rows = (end - top) / STEP;
  if (rows < 40) return found;
  const evidence = pairs.map(({ upper: a, lower: b, offset }): Evidence | null => {
    // Two screenshots of the same place show the same everywhere.
    if (a.rows !== b.rows || a.cols !== b.cols || (offset !== null && offset < (end - top) * 0.02)) return null;
    const share = offset === null ? 0 : Math.max(0, 1 - offset / (end - top));
    return { still: compareColumns(a, b, top, end, 0), moved: share > 0.04 ? compareColumns(a, b, top, end, offset!) : null, share };
  });
  for (const side of ['left', 'right'] as const) {
    const atLeft = side === 'left';
    const sure = evidence.flatMap((e, k) => (e && (e.moved || turned) && reachOf([e], rows, atLeft) > 0 ? [k] : []));
    if (sure.length === 0) continue;
    const reach = reachOf(sure.map((k) => evidence[k]!), rows, atLeft);
    if (reach === 0) continue;
    const { upper } = pairs[sure[0]];
    const margin = withMargin(upper, sure.map((k) => evidence[k]!), reach, top, end, atLeft);
    const clock = turned && atLeft ? Math.floor(upper.cols * CLOCK) : 0;
    const width = withoutContent(reach, margin.width, clock, sure.map((k) => pairs[k]), sure.map((k) => evidence[k]!), top, end, atLeft);
    if (width < upper.cols * NARROWEST || (!turned && sure.reduce((share, k) => share + evidence[k]!.share, 0) < SURE_SHARE)) continue;
    const [from, to] = atLeft ? [0, width] : [upper.cols - width, upper.cols];
    // A button can float beside the content all the time. It is no column if there is little else, or if the page shows below it.
    if (!margin.hasLine && rowsWithDetail(upper, pairs[sure[0]].lower, from, to, top, end) < 0.12) continue;
    if (sure.some((k) => sum(evidence[k]!.still.apart, from, to) > rows * width * 0.15)) continue;
    const column: Column = { width, empty: emptyRow(upper, from, to, top, end), aboveBar: hasLine(upper, from, to, bar) };
    evidence.forEach((e, k) => {
      if (e && e.still.same.length === upper.cols && stays(e, from, to, clock, rows)) found[k][side] = column;
    });
  }
  return found;
}

/**
 * How wide a column can be without taking a part of the page with it. Its margin may shrink. But if
 * there are signs of the page between things that stay, those only float above it. What is new within
 * the first `clock` columns is no such sign.
 */
function withoutContent(reach: number, width: number, clock: number, pairs: Neighbours[], evidence: Evidence[], top: number, end: number, atLeft: boolean): number {
  const { cols } = pairs[0].upper;
  const loose = pairs.map((pair) => countLoose(pair, top, end));
  let [same, scrolled, alone] = [0, 0, 0];
  for (let k = 0; k < width; k++) {
    const x = atLeft ? k : cols - 1 - k;
    let here = 0;
    for (const list of loose) {
      const news = k < clock ? 0 : list.alone[x];
      here += list.scrolled[x] + news;
      if (k < reach) [scrolled, alone] = [scrolled + list.scrolled[x], alone + news];
    }
    if (k >= reach && here > 0) return scrolled > 2 || alone > same * 0.01 + 2 ? 0 : Math.max(reach, k - 1);
    for (const { still } of evidence) same += still.same[x];
  }
  return scrolled > 2 || alone > same * 0.01 + 2 ? 0 : width;
}

/** On which part of the rows there is something between two columns that is the same on both screenshots. */
function rowsWithDetail(a: Strip, b: Strip, from: number, to: number, top: number, end: number): number {
  const { cols } = a;
  let count = 0;
  for (let y = top; y < end; y++) {
    for (let i = y * cols + from, stop = y * cols + to - 1; i < stop; i++) {
      const g = a.data[i + 1] - a.data[i];
      if ((g <= DETAIL && g >= -DETAIL) || Math.abs(b.data[i + 1] - b.data[i] - g) > 10) continue;
      count++;
      break;
    }
  }
  return count / (end - top);
}

/** Whether a line runs from one column to another at about a row. That is where a bar begins. */
function hasLine({ cols, rows, data }: Strip, from: number, to: number, row: number): boolean {
  for (let y = Math.max(0, row - 3); y < Math.min(rows - 1, row + 3); y++) {
    let steps = 0;
    for (let i = y * cols + from; i < y * cols + to; i++) if (Math.abs(data[i + cols] - data[i]) > 4) steps++;
    if (steps > (to - from) * 0.8) return true;
  }
  return false;
}

/** Whether most of what is between two columns is the same on both screenshots, but would not be after scrolling. The first `clock` columns may differ. */
function stays({ still, moved, share }: Evidence, from: number, to: number, clock: number, rows: number): boolean {
  const [same, differs] = [sum(still.same, from, to), sum(still.differs, Math.max(from, clock), to)];
  return same > rows * 0.04 && same > (same + differs) * 0.35 && (!moved || sum(moved.same, from, to) / share < same * 0.7);
}

function sum(list: Uint32Array, from: number, to: number): number {
  return list.subarray(from, to).reduce((a, b) => a + b, 0);
}
