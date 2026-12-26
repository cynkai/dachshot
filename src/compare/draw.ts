import { GROUND, paintMark } from '../core/mark.ts';
import type { Rect } from '../core/plan.ts';
import type { Pixels } from '../core/types.ts';
import type { Change, Found } from './changes.ts';
import { inkOf, NUMBER_HEIGHT, numberWidth } from './digits.ts';
import { alignRows, type Strip } from './rows.ts';
import { between, meets, type Side } from './sheet.ts';

/** All lengths are in pixels of the page. Between the two pages: two windows of 1280 pixels and this are just what Claude sees without making it smaller. */
const GUTTER = 16;
/** Above the first row, where numbers can stand. */
const HEAD = 24;
/** So much around a change is shown. */
const CONTEXT = 56;
/** The jagged line that stands for what is the same, and how many rows have to be left out for it. */
const FOLD = { height: 36, least: 90 };
/** Around what has changed. */
const FRAME = { gap: 4, line: 2, round: 4 };
/** Around a number. */
const LABEL = 4;
/** What is the same keeps this share of its contrast, so that one sees at once what is not. */
const FADED = 0.45;
/** How much colour lies on what is different. */
const TINT = 0.22;
/** What is gone, what is new, what is elsewhere, and where there is only more or less room. */
const [RED, GREEN, BLUE, AMBER] = [[214, 48, 49], [22, 143, 78], [44, 98, 214], [201, 123, 0]].map(pack);
const WHITE = pack([255, 255, 255]);
/** Stripes where one of the pages has nothing. A few rows less only come from rounding, so the last one is drawn again there. */
const [BLANK, STRIPE] = [[236, 240, 244], [226, 231, 237]].map(pack);
const THIN = 4;

/**
 * Draws both pictures beside each other, with the same things at the same height. What has changed has a frame and the number of its
 * place in the list. Where nothing has, there is a jagged line instead. `scale` is how many pixels there are for one of the page.
 */
export function draw({ changes, sheet }: Pick<Found, 'changes' | 'sheet'>, scale = 1): Pixels {
  const px = (length: number): number => Math.round(length * scale);
  const lines = linesOf(alignRows(sheet, px(THIN)));
  const isShown = shownOf(lines, changes, sheet.before.height, sheet.after.height, px(CONTEXT), px(FOLD.least));
  /** In which row of the picture a line is. All that are left out are where the jagged line is. */
  const places: number[] = [];
  const folds: number[] = [];
  let height = px(HEAD);
  for (const [k, isOpen] of isShown.entries()) {
    if (!isOpen && (k === 0 || isShown[k - 1])) {
      folds.push(height);
      height += px(FOLD.height);
    }
    places.push(isOpen ? height++ : folds.at(-1)!);
  }
  const width = sheet.before.width + px(GUTTER) + sheet.after.width;
  const canvas = new Canvas(width, height);
  const pages = [new Page(sheet.before, true, 0, lines, places), new Page(sheet.after, false, sheet.before.width + px(GUTTER), lines, places)];
  for (const page of pages) page.paint(canvas, lines, isShown, places, changes, px);
  for (const row of folds) paintMark(canvas.bytes.subarray(row * width * 4), width, px(FOLD.height), 0, px(FOLD.height));
  for (const page of pages) page.frame(canvas, changes, scale);
  return { width, height, data: canvas.bytes };
}

/** One row of each page, or -1 where there is none. */
interface Line {
  before: number;
  after: number;
}

function linesOf(strips: Strip[]): Line[] {
  return strips.flatMap(({ before, after, rows }) => Array.from({ length: rows }, (_, k) => ({ before: before === null ? -1 : before + k, after: after === null ? -1 : after + k })));
}

/** Which lines are close to a change. */
function shownOf(lines: Line[], changes: Change[], before: number, after: number, context: number, least: number): boolean[] {
  const [first, second] = [new Int32Array(before + 1), new Int32Array(after + 1)];
  for (const [k, line] of lines.entries()) {
    if (line.before >= 0) first[line.before] = k;
    if (line.after >= 0) second[line.after] = k;
  }
  const isShown: boolean[] = new Array(lines.length).fill(false);
  for (const { parts } of changes) for (const [boxes, at, end] of [[parts.before, first, before], [parts.after, second, after]] as const) for (const { y, h } of boxes) {
    const [top, bottom] = [at[Math.min(y, end - 1)], at[Math.min(end - 1, Math.max(y, y + h - 1))]];
    isShown.fill(true, Math.max(0, top - context), Math.min(lines.length, bottom + 1 + context));
  }
  // A few rows are shown rather than left out.
  for (let from = 0; from < lines.length; from++) {
    if (isShown[from]) continue;
    let to = from;
    while (to < lines.length && !isShown[to]) to++;
    if (to - from < least) isShown.fill(true, from, to);
    from = to;
  }
  return isShown;
}

class Canvas {
  readonly width: number;
  readonly height: number;
  readonly bytes: Uint8ClampedArray;
  private readonly px: Uint32Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.px = new Uint32Array(width * height).fill(pack(GROUND));
    this.bytes = new Uint8ClampedArray(this.px.buffer);
  }

  row(x: number, y: number, count: number): Uint32Array {
    return this.px.subarray(y * this.width + x, y * this.width + x + count);
  }

  /** Lays a colour over a box, `share` of it at most. `inkAt` says how much for each pixel, and gets the place in the box. */
  lay({ x, y, w, h }: Rect, color: number, share: number, inkAt?: (x: number, y: number) => number): void {
    for (let r = Math.max(0, y); r < Math.min(this.height, y + h); r++) for (let c = Math.max(0, x); c < Math.min(this.width, x + w); c++) {
      const ink = inkAt ? inkAt(c - x, r - y) * share : share;
      const i = r * this.width + c;
      if (ink > 0) this.px[i] = mix(this.px[i], color, ink);
    }
  }
}

/** One of the two pages, and where it is in the picture. */
class Page {
  private readonly side: Side;
  private readonly isBefore: boolean;
  private readonly left: number;
  /** In which row of the picture each of its rows is. */
  private readonly rows: Int32Array;

  constructor(side: Side, isBefore: boolean, left: number, lines: Line[], places: number[]) {
    this.side = side;
    this.isBefore = isBefore;
    this.left = left;
    this.rows = new Int32Array(side.height);
    for (const [k, line] of lines.entries()) if (this.of(line) >= 0) this.rows[this.of(line)] = places[k];
  }

  private of(line: Line): number {
    return this.isBefore ? line.before : line.after;
  }

  private colorOf({ kind }: Change): number {
    return kind === 'moved' ? BLUE : kind === 'space' ? AMBER : this.isBefore ? RED : GREEN;
  }

  /** Where a box of this page is in the picture, with some room around it. */
  private put({ x, y, w, h }: Rect, gap: number): Rect {
    const { side, left, rows } = this;
    const top = rows[Math.min(y, side.height - 1)];
    const bottom = h > 0 ? rows[Math.min(y + h, side.height) - 1] + 1 : top;
    return between(left + Math.max(0, x - gap), top - gap, left + Math.min(side.width, x + w + gap), bottom + gap);
  }

  paint(canvas: Canvas, lines: Line[], isShown: boolean[], places: number[], changes: Change[], px: (length: number) => number): void {
    const { side, left } = this;
    const ground = groundOf(side);
    const own = changes.flatMap((change) => {
      const [box, parts] = this.isBefore ? [change.before, change.parts.before] : [change.after, change.parts.after];
      return box ? [{ color: this.colorOf(change), frame: this.put(box, px(FRAME.gap)), parts: parts.map((part) => this.put(part, px(1))) }] : [];
    });
    const isThin = thinOf(lines.map((line) => this.of(line) < 0), px(THIN));
    let last = -1;
    for (const [k, line] of lines.entries()) {
      if (!isShown[k]) continue;
      const row = places[k];
      const y = this.of(line) < 0 && isThin[k] ? last : this.of(line);
      const out = canvas.row(left, row, side.width);
      last = y;
      if (y < 0) {
        for (let x = 0; x < side.width; x++) out[x] = (x + row) % px(16) < px(8) ? BLANK : STRIPE;
        continue;
      }
      const from = side.px.subarray(y * side.width, (y + 1) * side.width);
      for (let x = 0; x < side.width; x++) out[x] = mix(ground, from[x], FADED);
      for (const { frame } of own) if (row >= frame.y && row < frame.y + frame.h) out.set(from.subarray(frame.x - left, frame.x - left + frame.w), frame.x - left);
      for (const { parts, color } of own) for (const part of parts) if (row >= part.y && row < part.y + part.h) canvas.lay({ ...part, y: row, h: 1 }, color, TINT);
    }
  }

  frame(canvas: Canvas, changes: Change[], scale: number): void {
    const labels: Rect[] = [];
    for (const [k, change] of changes.entries()) {
      const box = this.isBefore ? change.before : change.after;
      if (!box) continue;
      const color = this.colorOf(change);
      const frame = this.put(box, FRAME.gap * scale);
      const line = Math.max(1, Math.round(FRAME.line * scale));
      canvas.lay(frame, color, 1, (x, y) => insideOf(x, y, frame.w, frame.h, FRAME.round * scale) * (1 - insideOf(x - line, y - line, frame.w - 2 * line, frame.h - 2 * line, FRAME.round * scale - line)));
      // Numbers are not on top of each other, and not on what they stand for.
      const label = { x: frame.x, w: Math.round((numberWidth(k + 1) + 2 * LABEL + 2) * scale), h: Math.round((NUMBER_HEIGHT + 2 * LABEL) * scale), y: 0 };
      label.y = Math.max(0, frame.y - label.h + line);
      for (let other; (other = labels.find((one) => meets(one, label, -1))); ) label.x = other.x + other.w + line;
      label.x = Math.max(this.left, Math.min(label.x, this.left + this.side.width - label.w));
      labels.push(label);
      canvas.lay(label, color, 1, (x, y) => insideOf(x, y, label.w, label.h, FRAME.round * scale));
      canvas.lay(label, WHITE, 1, (x, y) => inkOf(k + 1, (x + 0.5) / scale - LABEL - 1, (y + 0.5) / scale - LABEL, 1 / scale));
    }
  }
}

/** Where at most so many lines follow each other for which something is true. */
function thinOf(is: boolean[], most: number): boolean[] {
  const isThin = is.map(() => false);
  for (let from = 0, to = 0; from < is.length; from = to + 1) {
    for (to = from; to < is.length && is[to]; ) to++;
    if (to - from <= most) isThin.fill(true, from, to);
  }
  return isThin;
}

/** How much of a pixel is in a box with round corners. */
function insideOf(x: number, y: number, w: number, h: number, round: number): number {
  if (x < 0 || y < 0 || x >= w || y >= h) return 0;
  const [right, down] = [Math.max(round - x - 0.5, x + 0.5 - w + round, 0), Math.max(round - y - 0.5, y + 0.5 - h + round, 0)];
  return right === 0 || down === 0 ? 1 : Math.max(0, Math.min(1, round - Math.hypot(right, down) + 0.5));
}

/** The most common colour. */
function groundOf({ px }: Side): number {
  const counts = new Map<number, number>();
  for (let i = 0; i < px.length; i += 31) counts.set(px[i], (counts.get(px[i]) ?? 0) + 1);
  return [...counts].reduce((most, one) => (one[1] > most[1] ? one : most), [WHITE, 0])[0];
}

function pack([r, g, b]: number[]): number {
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/** So much of the second colour in the first one. */
function mix(p: number, q: number, share: number): number {
  const own = Math.round(share * 256);
  // Red and blue together, with room between them.
  const rb = ((p & 0xff00ff) * (256 - own) + (q & 0xff00ff) * own) / 256;
  const g = ((p & 0xff00) * (256 - own) + (q & 0xff00) * own) / 256;
  return ((255 << 24) | (rb & 0xff00ff) | (g & 0xff00)) >>> 0;
}
