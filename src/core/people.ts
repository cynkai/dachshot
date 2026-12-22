import { findNames, type Line, type Readable, readLines, type Speaker, toneOf, type Written } from './names.ts';
import { type Box, busyCells, compare, components, DIFFERENCE, findSame, luminance, makePatch, type Patch, searchable, tall, wide } from './patch.ts';
import type { Place, Rect } from './plan.ts';
import type { Pixels } from './types.ts';

/** Everything that belongs to one person: where the picture is, where the name is, and the average colours of both. */
export interface Found {
  faces: Place[];
  names: Place[];
  tone: [number, number, number];
  nameTone: [number, number, number];
}

/** Something at the edge of the screen that has the shape of a profile picture, together with a little of what is around it. */
interface Face extends Speaker {
  around: Pixels;
  /** The row of the whole chat at which it begins, and the rows between the bars of its screenshot. */
  at: number | null;
  bars: [from: number, to: number];
  /** Where the picture is in `around`, and what can be seen of it. A bar may cover the rest. */
  inner: Rect;
  seen: Rect;
}

/** Names are not wider than this part of the width of a phone. */
const WIDEST_NAME = 0.5;

/** Where profile pictures stand, in pixels. */
interface Column {
  x: number;
  size: number;
}

/** Difference of any colour value to the background at which something counts as painted. */
const PAINTED = 14;

/**
 * Finds the people in a chat: profile pictures stand in a column of their own, always at the same
 * size, and the name that goes with them is the same every time while messages are not.
 *
 * `look` learns from a few screenshots where the columns are, then `add` goes through all of them.
 */
export class People {
  /** How wide a phone would be if its pixels were as small as these. Sizes are measured by that. */
  private readonly phone: number;
  private readonly faces: Face[] = [];
  /** Pictures of which a bar covers more than half, what is left of each, and the row of the whole chat at which it begins. */
  private readonly cut: { speaker: Speaker; rect: Rect; at: number | null }[] = [];
  /** The first lines below the last picture of every screenshot. The picture that goes with them may be below the bar, or further down. */
  private readonly tails: Line[][] = [];
  private readonly shapes: { left: Column[]; right: Column[] } = { left: [], right: [] };
  private found: Column[] | null = null;
  /** Whether a single shape is all there is to go by, because something behind the other pictures touches them. */
  private isGuess = false;
  private width = 0;

  constructor(phone: number) {
    this.phone = phone;
  }

  /** Collects everything at both edges that is about as wide as it is tall, between two rows. A bar can show a picture of the whole group. */
  look(pixels: Pixels, from = 0, to = pixels.height): void {
    const { width } = pixels;
    const { phone } = this;
    const cell = Math.max(1, Math.round(phone / 540));
    // Where there is more room, there is also more of it beside the chat.
    const reach = Math.floor(phone * (phone < width ? 0.36 : 0.24));
    for (const side of ['left', 'right'] as const) {
      const mask = new Mask(pixels, side === 'left' ? 0 : width - reach, reach, cell, phone);
      for (const box of components(mask.solid(), mask.cols, mask.rows)) {
        const [w, h] = [wide(box) * cell, tall(box) * cell];
        const x = mask.x + box.x0 * cell;
        const apart = side === 'left' ? x : width - x - w;
        if (w < phone * 0.045 || w > phone * 0.15 || w / h < 0.88 || w / h > 1.14 || apart < phone * 0.008 || apart > reach - phone * 0.16 || box.y0 * cell <= from || box.y1 * cell >= to - cell) continue;
        // Outlines, such as the drawings on a wallpaper, show what is behind them.
        if (mask.share(x + w * 0.15, box.y0 * cell + h * 0.15, w * 0.7, h * 0.7) > 0.7) this.shapes[side].push({ x, size: Math.max(w, h) });
      }
    }
    this.found = null;
  }

  /**
   * Whether somebody is below a row. A line across the screen can be the edge of a bar, or stand
   * between two comments. Only comments have pictures.
   */
  isAnybodyBelow(pixels: Pixels, row: number): boolean {
    const { width, height } = pixels;
    const cell = Math.max(1, Math.round(this.phone / 540));
    return this.columns().some(({ x, size }) => {
      const left = Math.max(0, Math.floor(x - size * 0.2));
      const mask = new Mask(pixels, left, Math.min(width - left, Math.ceil(size * 1.4)), cell, this.phone);
      return mask.squares(x, size, row, height).length > 0 || mask.pieces(x, size, row, height).some((y) => y > row);
    });
  }

  /**
   * Notes who is on one screenshot between two rows. The pixels are not needed afterwards. `start` is
   * the row of the whole chat at which the screenshot begins, if that is known.
   */
  add(image: number, pixels: Pixels, from = 0, to = pixels.height, start: number | null = null): void {
    this.width = pixels.width;
    const columns = this.columns();
    if (columns.length === 0) return;
    const { width, height } = pixels;
    const { phone } = this;
    const cell = Math.max(1, Math.round(phone / 540));
    const wide = Math.round(phone * WIDEST_NAME);
    const cols = Math.ceil(width / cell);
    // Next to a bar there can be a line. Letters that touch it would look like a part of it.
    const edge = Math.round(phone * 0.004);
    const [top, end] = [Math.ceil((from > 0 ? from + edge : 0) / cell), Math.floor((to < height ? to - edge : height) / cell)];
    if (end - top < 2) return;
    const letters = components(busyCells(luminance(pixels, top * cell, end * cell), width, cell, cols, end - top, 30), cols, end - top)
      .filter((b) => tall(b) <= (phone / cell) * 0.06)
      .map((b) => ({ ...b, y0: b.y0 + top, y1: b.y1 + top }));
    const linesOf = (x: number, first: number, last: number, limit = Infinity): Written[] => linesFrom(letters, { x, from: first, to: last, limit, top, end }, cell, width, phone);
    const content: Readable = { wide, from: top * cell, to: end * cell, bars: [from, to], start };
    for (const { x, size } of columns) {
      const isLeft = x < width / 2;
      const left = Math.max(0, Math.floor(x - size * 0.2));
      const mask = new Mask(pixels, left, Math.min(width - left, Math.ceil(size * 1.4)), cell, phone);
      const squares = mask.squares(x, size, from, to);
      const pieces = mask.pieces(x, size, content.from, content.to).filter((y) => squares.every((other) => Math.abs(other - y) > size * 0.6));
      const all = [...squares, ...pieces].sort((a, b) => a - b);
      const last = all.length > 0 ? all[all.length - 1] + size : from;
      if (isLeft && last < to) this.tails.push(readLines(image, pixels, linesOf(Math.max(0, x - cell) + size + 2 * cell, last, to, 2), content).lines);
      for (const [k, y] of all.entries()) {
        const rect = { x: Math.max(0, x - cell), y: y - cell, w: size + 2 * cell, h: size + 2 * cell };
        const edge = rect.x + rect.w;
        const { lines: beside, area } = isLeft ? readLines(image, pixels, linesOf(edge, y - size * 0.25, y + size * 0.85), content, { x: edge, y: rect.y, w: wide, h: size * 0.8 }) : { lines: [], area: null };
        const above = isLeft ? readLines(image, pixels, linesOf(edge, k > 0 ? all[k - 1] + size : from, y + size, 2), content).lines : [];
        if (pieces.includes(y)) {
          const [first, bottom] = [Math.max(from, rect.y), Math.min(to, rect.y + rect.h)];
          this.cut.push({ speaker: { image, rect, spot: -1, beside, area, above, isFirst: k === 0 }, rect: { ...rect, y: first, h: bottom - first }, at: start === null ? null : start + y });
          continue;
        }
        rect.y = Math.max(0, rect.y);
        const piece = cutOut(pixels, rect);
        const whole = center(piece.inner);
        // Compressed pictures are not quite themselves right next to a bar.
        const blur = Math.ceil(size * 0.04);
        const [first, bottom] = [from + blur, to - blur].map((row) => Math.max(whole.y, Math.min(whole.y + whole.h, Math.round(row) - rect.y + piece.inner.y)));
        const at = start === null ? null : start + y;
        const known = this.faces.find((face) => at !== null && face.at !== null && Math.abs(face.at - at) < size * 0.3 && Math.abs(face.rect.x - rect.x) < size);
        this.faces.push({ image, ...piece, at, bars: [from, to], spot: known?.spot ?? this.faces.length, beside, area, above, isFirst: k === 0, seen: { ...whole, y: first, h: bottom - first } });
      }
    }
  }

  /** The place and the size that most of the shapes share. */
  private columns(): Column[] {
    const { phone } = this;
    if (this.found) return this.found;
    const like = (one: Column, near: number) => (other: Column): boolean => Math.abs(other.x - one.x) <= near && Math.abs(other.size - one.size) <= near;
    const best = (list: Column[], least: number): Column | null => {
      const alike = (one: Column, near: number): number => list.filter(like(one, near)).length;
      const usable = list.filter((one) => alike(one, phone * 0.01) >= least);
      // Something behind a picture can make it look larger, but hardly ever by the same amount.
      const cell = Math.max(1, Math.round(phone / 540));
      return usable.sort((p, q) => alike(q, cell) - alike(p, cell) || p.size - q.size)[0] ?? null;
    };
    const known = best(this.shapes.left, 2);
    const [left, right] = [known ?? best(this.shapes.left, 1), best(this.shapes.right, 3)];
    this.isGuess = known === null;
    // A picture at the right edge is as large as those on the left.
    this.found = [...(left ? [left] : []), ...(left && right && Math.abs(left.size - right.size) <= phone * 0.008 ? [right] : [])];
    return this.found;
  }

  groups(): Found[] {
    // A guess is right when the same place holds a picture again and again.
    if (this.isGuess && this.faces.length < 3) return [];
    const people: { faces: Face[]; patch: Patch | null }[] = [];
    const isWhole = (face: Face): boolean => face.seen.h === center(face.inner).h;
    // First those that can be seen as a whole, so that the others have something to be compared with.
    for (const face of [...this.faces.filter(isWhole), ...this.faces.filter((f) => !isWhole(f))]) {
      const known = people.find((p) => sameAs(p.patch, p.faces[0], face)) ?? (isWhole(face) ? undefined : people.find((p) => showsPart(p.faces[0], face)));
      if (known) known.faces.push(face);
      else people.push({ faces: [face], patch: makePatch(face.around, center(face.inner)) });
    }
    // At the right edge there is only the owner of the phone, always with the same picture. Short messages can have that shape too.
    const isRight = ({ rect }: Face): boolean => rect.x > this.width / 2;
    const own = people.filter((p) => isRight(p.faces[0])).sort((p, q) => q.faces.length - p.faces.length);
    const atRight = own.reduce((n, p) => n + p.faces.length, 0);
    const chance = own.length > 0 && (own[0].faces.length < 3 || own[0].faces.length < atRight * 0.7);
    if (chance) people.splice(0, people.length, ...people.filter((p) => !own.includes(p)));
    const place = ({ image, rect }: Place): Place => ({ image, rect });
    /** Nothing is painted over a bar, unless another screenshot shows the same picture without one. */
    const visible = (face: Face): Place => {
      if (this.faces.some((other) => other !== face && other.spot === face.spot)) return place(face);
      // On a single screenshot, the edge of a bar is only known to a row or so.
      const [y, end] = [Math.max(face.rect.y, face.bars[0] - 1), Math.min(face.rect.y + face.rect.h, face.bars[1] + 1)];
      return { image: face.image, rect: { ...face.rect, y, h: end - y } };
    };
    const names = findNames(people.map(({ faces }) => faces), this.tails, this.cut.map(({ speaker }) => speaker));
    // Nobody can tell whose pictures these are, but they have to be hidden as well. If another screenshot shows more of one, that is enough.
    const isSeen = ({ at, rect }: (typeof this.cut)[number]): boolean => at !== null && this.faces.some((face) => face.at !== null && Math.abs(face.at - at) < face.rect.h * 0.3 && Math.abs(face.rect.x - rect.x) < rect.w);
    const others = this.cut.filter((one) => !isSeen(one)).map(({ speaker: { image }, rect }) => ({ image, rect }));
    return people.map(({ faces }, k) => ({ faces: [...faces.map(visible), ...(k === 0 ? others : [])], names: names[k].map(place), tone: toneOf(faces[0].around, faces[0].inner), nameTone: names[k][0]?.tone ?? [0, 0, 0] }));
  }
}

/** What differs from the background near one edge of a screenshot, in cells of a few pixels. */
class Mask {
  readonly x: number;
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;
  readonly cells: Uint8Array;
  /** Sums of all cells above and to the left, so that any rectangle can be counted at once. */
  private readonly sums: Uint32Array;

  constructor({ width, height, data }: Pixels, x: number, wide: number, cell: number, phone: number) {
    this.x = x;
    this.cell = cell;
    this.cols = Math.floor(wide / cell);
    this.rows = Math.floor(height / cell);
    this.cells = new Uint8Array(this.cols * this.rows);
    // The strip along the edge of the screen is empty in every chat, so it has the colour of the background.
    const margin = Math.max(2, Math.round(phone * 0.012));
    const from = x < width / 2 ? Math.round(phone * 0.004) : width - margin - Math.round(phone * 0.004);
    const ground = [0, 0, 0];
    for (let row = 0; row < this.rows; row++) {
      const y = row * cell;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let k = 0; k < margin; k++) sum += data[(y * width + from + k) * 4 + c];
        ground[c] = sum / margin;
      }
      for (let col = 0; col < this.cols; col++) {
        const p = (y * width + x + col * cell) * 4;
        for (let c = 0; c < 3; c++) if (Math.abs(data[p + c] - ground[c]) > PAINTED) this.cells[row * this.cols + col] = 1;
      }
    }
    this.sums = this.sumsOf(this.cells);
  }

  private sumsOf(cells: Uint8Array): Uint32Array {
    const sums = new Uint32Array((this.cols + 1) * (this.rows + 1));
    for (let row = 0; row < this.rows; row++) {
      let line = 0;
      for (let col = 0; col < this.cols; col++) {
        line += cells[row * this.cols + col];
        sums[(row + 1) * (this.cols + 1) + col + 1] = sums[row * (this.cols + 1) + col + 1] + line;
      }
    }
    return sums;
  }

  /** The same without anything that is as thin as a line. The drawings on a wallpaper can touch every picture. */
  solid(): Uint8Array {
    const reach = 2;
    /** Marks every painted cell around which at least so many others are marked. */
    const around = (sums: Uint32Array, least: number): Uint8Array => {
      const out = new Uint8Array(this.cells.length);
      const width = this.cols + 1;
      for (let row = 0; row < this.rows; row++) {
        const [y0, y1] = [Math.max(0, row - reach) * width, Math.min(this.rows, row + reach + 1) * width];
        for (let col = 0; col < this.cols; col++) {
          if (!this.cells[row * this.cols + col]) continue;
          const [x0, x1] = [Math.max(0, col - reach), Math.min(this.cols, col + reach + 1)];
          if (sums[y1 + x1] - sums[y0 + x1] - sums[y1 + x0] + sums[y0 + x0] >= least) out[row * this.cols + col] = 1;
        }
      }
      return out;
    };
    const core = around(this.sums, (2 * reach + 1) ** 2);
    return around(this.sumsOf(core), 1);
  }

  /** Part of a rectangle that is painted, 0..1. Whatever is outside counts as empty. */
  share(x: number, y: number, w: number, h: number): number {
    const at = (v: number, most: number): number => Math.max(0, Math.min(most, Math.round(v / this.cell)));
    const [x0, x1] = [at(x - this.x, this.cols), at(x - this.x + w, this.cols)];
    const [y0, y1] = [at(y, this.rows), at(y + h, this.rows)];
    const sum = (col: number, row: number): number => this.sums[row * (this.cols + 1) + col];
    return (sum(x1, y1) - sum(x0, y1) - sum(x1, y0) + sum(x0, y0)) / Math.max(1, (w * h) / this.cell ** 2);
  }

  /** The rows at which pictures begin of which a bar covers about half or more. From the bar on, the middle of the column is painted up to where the picture ends. */
  pieces(x: number, size: number, from: number, to: number): number[] {
    const { cell } = this;
    const found: number[] = [];
    const rim = Math.max(2, Math.round(size / cell / 14)) * cell;
    for (const step of [cell, -cell]) {
      const start = step > 0 ? from : to - cell;
      let y = start;
      while (y >= from && y < to && Math.abs(y - start) <= size && this.share(x + size * 0.15, y, size * 0.7, cell) > 0.45) y += step;
      const [first, last] = step > 0 ? [from, y] : [y + cell, to];
      const seen = last - first;
      if (seen < size * 0.12 || seen > size * 0.7) continue;
      // Beyond it there is nothing, and neither is there directly beside it.
      const beyond = this.share(x + size * 0.2, step > 0 ? last + cell : first - rim - cell, size * 0.6, rim);
      if (beyond > 0.45 || this.share(x + size + cell, first, size * 0.12, seen) > 0.5) continue;
      found.push(step > 0 ? last - size : first);
    }
    return found;
  }

  /** The rows at which a painted square of the given size stands by itself. Bars may cover almost half of it: only what is between two rows counts. */
  squares(x: number, size: number, from: number, to: number): number[] {
    const { cell } = this;
    const found: { y: number; score: number }[] = [];
    const rim = Math.max(2, Math.round(size / cell / 14)) * cell;
    /** Mean of what can be seen of some rectangles. */
    const seen = (...parts: [x: number, y: number, w: number, h: number][]): number => {
      const open = parts.map(([dx, y, w, h]) => ({ dx, w, top: Math.max(y, from), end: Math.min(y + h, to), h })).filter(({ top, end, h }) => end - top >= h / 2);
      return open.reduce((sum, { dx, w, top, end }) => sum + this.share(x + dx, top, w, end - top), 0) / Math.max(1, open.length);
    };
    const [first, last] = [Math.max(rim, from - size / 2), Math.min(this.rows * cell - size - rim, to - size / 2)];
    for (let y = Math.ceil(first / cell) * cell; y < last; y += cell) {
      const inside = seen([size * 0.15, y + size * 0.15, size * 0.7, size * 0.7]);
      if (inside < 0.6) continue;
      // The first and the last rows of a round picture are short, so this looks at their middle.
      const ends = seen([size * 0.35, y, size * 0.3, rim], [size * 0.35, y + size - rim, size * 0.3, rim]);
      const beyond = seen([size * 0.2, y - rim, size * 0.6, rim], [size * 0.2, y + size, size * 0.6, rim]);
      // Compression leaves its traces around every edge, but the edge is still stronger.
      if (ends < 0.45 || beyond > Math.max(0.45, ends - 0.33)) continue;
      // There is a little space next to every profile picture. Anything wider is something else.
      if (seen([size + cell, y + size * 0.2, size * 0.12, size * 0.6]) > 0.5) continue;
      found.push({ y, score: inside + ends - beyond });
    }
    found.sort((a, b) => b.score - a.score);
    const kept: typeof found = [];
    for (const one of found) if (kept.every((other) => Math.abs(other.y - one.y) > size * 0.7)) kept.push(one);
    return kept.map(({ y }) => y).sort((a, b) => a - b);
  }
}

/**
 * The lines of text that start at the left side of the messages, from top to bottom. The middle of a
 * line has to be between two rows. With a limit, only the first ones. `top` and `end` are where the
 * bars are, in cells: a line that touches one of them goes on below it.
 */
function linesFrom(letters: Box[], area: { x: number; from: number; to: number; limit: number; top: number; end: number }, cell: number, width: number, phone: number): Written[] {
  const [edge, first, last] = [area.x / cell, area.from / cell, area.to / cell];
  const cols = phone / cell;
  const middle = (b: Box): number => (b.y0 + b.y1) / 2;
  const near = letters.filter((b) => b.x0 >= edge - 1 && b.y1 > first - cols * 0.05 && b.y0 < last + cols * 0.05).sort((a, b) => a.x0 - b.x0);
  const lines: Box[] = [];
  for (const start of near) {
    if (start.x0 > edge + cols * 0.1) break;
    // Of letters that go on below a bar, hardly anything may be left.
    const isCut = start.y0 <= area.top || start.y1 >= area.end - 1;
    if (middle(start) < first || middle(start) > last || tall(start) < cols * (isCut ? 0.005 : 0.01) || wide(start) < 3) continue;
    if (lines.some((l) => middle(start) > l.y0 && middle(start) < l.y1)) continue;
    // Whatever follows at the same height, up to a gap that is wider than the space between two words.
    const line = { ...start };
    for (const b of near) {
      // Letters can consist of parts above each other, and the first part may be a small one.
      const slack = Math.max(2, tall(line) * 0.4);
      const height = Math.max(line.y1, b.y1) - Math.min(line.y0, b.y0);
      if (b.x0 < line.x0 - 2 || middle(b) < line.y0 - slack || middle(b) > line.y1 + slack || height > cols * 0.06) continue;
      if (b.x0 > line.x1 + Math.max(cols * (isCut ? 0.03 : 0.012), tall(line) * 0.9)) break;
      line.x0 = Math.min(line.x0, b.x0);
      line.x1 = Math.max(line.x1, b.x1);
      line.y0 = Math.min(line.y0, b.y0);
      line.y1 = Math.max(line.y1, b.y1);
    }
    if (wide(line) >= tall(line) * 0.9) lines.push(line);
  }
  return lines
    .sort((a, b) => a.y0 - b.y0)
    .slice(0, area.limit)
    .map((line) => {
      const pad = Math.max(1, Math.round(tall(line) * 0.15));
      const x = Math.max(0, (line.x0 - pad) * cell);
      const y = Math.max(0, (line.y0 - pad) * cell);
      const missing = line.y0 <= area.top ? 'top' : line.y1 >= area.end - 1 ? 'bottom' : null;
      return { rect: { x, y, w: Math.min(width, (line.x1 + pad) * cell) - x, h: (line.y1 + pad) * cell - y }, missing };
    });
}

/** Copies a picture and what is around it, so that the whole screenshot does not have to be kept. */
function cutOut({ width, height, data }: Pixels, wanted: Rect): Pick<Face, 'rect' | 'around' | 'inner'> {
  const rect = { ...wanted, w: Math.min(width - wanted.x, wanted.w), h: Math.min(height - wanted.y, wanted.h) };
  const margin = Math.round(rect.h * 0.5) + 4;
  const [x0, y0] = [Math.max(0, rect.x - margin), Math.max(0, rect.y - 6)];
  const [x1, y1] = [Math.min(width, rect.x + rect.w + margin), Math.min(height, rect.y + rect.h + 6)];
  const around = { width: x1 - x0, height: y1 - y0, data: new Uint8ClampedArray((x1 - x0) * (y1 - y0) * 4) };
  for (let row = y0; row < y1; row++) around.data.set(data.subarray((row * width + x0) * 4, (row * width + x1) * 4), (row - y0) * around.width * 4);
  return { rect, around, inner: { ...rect, x: rect.x - x0, y: rect.y - y0 } };
}

/** The part of a round picture that has no background in its corners. */
function center({ x, y, w, h }: Rect): Rect {
  const [dx, dy] = [Math.round(w * 0.16), Math.round(h * 0.16)];
  return { x: x + dx, y: y + dy, w: w - 2 * dx, h: h - 2 * dy };
}

/** Whether a picture shows the same as the one from which a patch was made. Both may be a few pixels off. */
function sameAs(patch: Patch | null, original: Face, piece: Face): boolean {
  const [a, b] = [center(original.inner), center(piece.inner)];
  if (Math.abs(a.w - b.w) > a.h * 0.3 || Math.abs(a.h - b.h) > a.h * 0.3) return false;
  // Without any detail, only the size is left to go by.
  if (!patch) return makePatch(piece.around, b) === null;
  const image = searchable(piece.around);
  const [x, y] = [b.x - patch.inner.x, b.y - patch.inner.y];
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (x + dx < 0 || y + dy < 0 || x + dx + patch.w > image.width || y + dy + patch.h > image.height) continue;
      if (compare(image, patch, x + dx, y + dy, DIFFERENCE) < DIFFERENCE) return true;
    }
  }
  return false;
}

/** Whether another picture contains what a bar leaves of this one. */
function showsPart(whole: Face, { around, seen, inner }: Face): boolean {
  const patch = seen.h > inner.h * 0.25 ? makePatch(around, seen) : null;
  return patch !== null && findSame(searchable(whole.around), patch).length > 0;
}
