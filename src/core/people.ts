import { type Box, busyCells, compare, components, DIFFERENCE, findSame, luminance, makePatch, type Patch, searchable, tall, wide } from './patch.ts';
import type { Place, Rect } from './plan.ts';
import type { Pixels } from './types.ts';

/** A piece of a screenshot together with a little of what is around it. */
interface Piece {
  image: number;
  rect: Rect;
  around: Pixels;
  /** Where the piece is in `around`. */
  inner: Rect;
  /** Brightness of `around`, and the most common value in it, which is the background. */
  light: Uint8Array;
  ground: number;
}

/** Everything that belongs to one person: where the picture is, where the name is, and the average colours of both. */
export interface Found {
  faces: Place[];
  names: Place[];
  tone: [number, number, number];
  nameTone: [number, number, number];
}

/** Something at the edge of the screen that has the shape of a profile picture. */
interface Face extends Piece {
  /** Lines of text next to its upper half, which may be a name, a message or drawings on a wallpaper. */
  lines: Piece[];
  /** What can be seen of the picture itself, in `around`. A bar may cover the rest. */
  seen: Rect;
}

/** Everything that belongs to one person. */
interface Person {
  faces: Face[];
  names: Piece[];
}

/** Where profile pictures stand, in pixels. */
interface Column {
  x: number;
  size: number;
}

/** Difference of any colour value to the background at which something counts as painted. */
const PAINTED = 14;

/**
 * Finds the people in a chat: profile pictures stand in a column of their own, always at the same
 * size, and the name beside them is the same every time while messages are not.
 *
 * `look` learns from a few screenshots where the columns are, then `add` goes through all of them.
 */
export class People {
  /** How wide a phone would be if its pixels were as small as these. Sizes are measured by that. */
  private readonly phone: number;
  private readonly faces: Face[] = [];
  private readonly shapes: { left: Column[]; right: Column[] } = { left: [], right: [] };
  private found: Column[] | null = null;
  /** Whether a single shape is all there is to go by, because something behind the other pictures touches them. */
  private isGuess = false;
  private width = 0;

  constructor(phone: number) {
    this.phone = phone;
  }

  /** Collects everything at both edges that is about as wide as it is tall. */
  look(pixels: Pixels): void {
    const { width, height } = pixels;
    const { phone } = this;
    const cell = Math.max(1, Math.round(phone / 540));
    // Where there is more room, there is also more of it beside the chat.
    const reach = Math.floor(phone * (phone < width ? 0.36 : 0.24));
    for (const side of ['left', 'right'] as const) {
      const mask = new Mask(pixels, side === 'left' ? 0 : width - reach, reach, cell, phone);
      for (const box of components(mask.cells, mask.cols, mask.rows)) {
        const [w, h] = [wide(box) * cell, tall(box) * cell];
        const x = mask.x + box.x0 * cell;
        const apart = side === 'left' ? x : width - x - w;
        if (w < phone * 0.055 || w > phone * 0.15 || w / h < 0.88 || w / h > 1.14 || apart < phone * 0.008 || apart > reach - phone * 0.16 || box.y0 === 0 || box.y1 * cell >= height - cell) continue;
        // Outlines, such as the drawings on a wallpaper, show what is behind them.
        if (mask.share(x + w * 0.15, box.y0 * cell + h * 0.15, w * 0.7, h * 0.7) > 0.7) this.shapes[side].push({ x, size: Math.max(w, h) });
      }
    }
    this.found = null;
  }

  /** Notes who is on one screenshot between two rows. The pixels are not needed afterwards. */
  add(image: number, pixels: Pixels, from = 0, to = pixels.height): void {
    this.width = pixels.width;
    const columns = this.columns();
    if (columns.length === 0) return;
    const { width, height } = pixels;
    const { phone } = this;
    const cell = Math.max(1, Math.round(phone / 540));
    const [cols, rows] = [Math.ceil(width / cell), Math.ceil(height / cell)];
    const letters = components(busyCells(luminance(pixels, 0, height), width, cell, cols, rows, 18), cols, rows).filter((b) => tall(b) <= (phone / cell) * 0.05);
    for (const { x, size } of columns) {
      const isLeft = x < width / 2;
      const start = Math.max(0, Math.floor(x - size * 0.2));
      const mask = new Mask(pixels, start, Math.min(width - start, Math.ceil(size * 1.4)), cell, phone);
      for (const y of mask.squares(x, size, from, to)) {
        const rect = { x: Math.max(0, x - cell), y: Math.max(0, y - cell), w: size + 2 * cell, h: size + 2 * cell };
        const lines = isLeft ? linesBeside(rect, letters, cell, width, phone) : [];
        const piece = cutOut(image, pixels, rect);
        const whole = center(piece.inner);
        // Compressed pictures are not quite themselves right next to a bar.
        const blur = Math.ceil(size * 0.04);
        const [first, last] = [from + blur, to - blur].map((row) => Math.max(whole.y, Math.min(whole.y + whole.h, Math.round(row) - rect.y + piece.inner.y)));
        this.faces.push({ ...piece, lines: lines.map((line) => cutOut(image, pixels, line)), seen: { ...whole, y: first, h: last - first } });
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
    const people: (Person & { patch: Patch | null })[] = [];
    const isWhole = (face: Face): boolean => face.seen.h === center(face.inner).h;
    // First those that can be seen as a whole, so that the others have something to be compared with.
    for (const face of [...this.faces.filter(isWhole), ...this.faces.filter((f) => !isWhole(f))]) {
      const known = people.find((p) => sameAs(p.patch, p.faces[0], face)) ?? (isWhole(face) ? undefined : people.find((p) => showsPart(p.faces[0], face)));
      if (known) known.faces.push(face);
      else people.push({ faces: [face], names: [], patch: makePatch(face.around, center(face.inner)) });
    }
    // At the right edge there is only the owner of the phone, always with the same picture. Short messages can have that shape too.
    const isRight = ({ rect }: Face): boolean => rect.x > this.width / 2;
    const own = people.filter((p) => isRight(p.faces[0])).sort((p, q) => q.faces.length - p.faces.length);
    const atRight = own.reduce((n, p) => n + p.faces.length, 0);
    const chance = own.length > 0 && (own[0].faces.length < 3 || own[0].faces.length < atRight * 0.7);
    if (chance) people.splice(0, people.length, ...people.filter((p) => !own.includes(p)));
    for (const person of people) person.names = namesOf(person.faces);
    // Somebody who appears only once has the name in the same place as all others.
    const height = (face: Face, line: Piece): number => (line.rect.y - face.rect.y) / face.rect.h;
    const isKnown = (names: Piece[], face: Face): boolean => names.some((n) => face.lines.some((line) => line.image === n.image && line.rect.y === n.rect.y));
    const heights = people.flatMap(({ faces, names }) => faces.flatMap((f) => f.lines.filter((line) => names.some((n) => n.image === line.image && n.rect.y === line.rect.y)).map((line) => height(f, line))));
    const usual = heights.sort((a, b) => a - b)[heights.length >> 1];
    for (const { faces, names } of usual === undefined ? [] : people) {
      for (const face of faces) {
        if (isKnown(names, face)) continue;
        const line = face.lines.find((l) => Math.abs(height(face, l) - usual) < 0.1);
        if (line) names.push(line);
      }
    }
    const place = ({ image, rect }: Piece): Place => ({ image, rect });
    return people.map(({ faces, names }) => ({ faces: faces.map(place), names: names.map(place), tone: toneOf(faces[0]), nameTone: names.length > 0 ? toneOf(names[0]) : [0, 0, 0] }));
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
    this.sums = new Uint32Array((this.cols + 1) * (this.rows + 1));
    for (let row = 0; row < this.rows; row++) {
      let line = 0;
      for (let col = 0; col < this.cols; col++) {
        line += this.cells[row * this.cols + col];
        this.sums[(row + 1) * (this.cols + 1) + col + 1] = this.sums[row * (this.cols + 1) + col + 1] + line;
      }
    }
  }

  /** Part of a rectangle that is painted, 0..1. Whatever is outside counts as empty. */
  share(x: number, y: number, w: number, h: number): number {
    const at = (v: number, most: number): number => Math.max(0, Math.min(most, Math.round(v / this.cell)));
    const [x0, x1] = [at(x - this.x, this.cols), at(x - this.x + w, this.cols)];
    const [y0, y1] = [at(y, this.rows), at(y + h, this.rows)];
    const sum = (col: number, row: number): number => this.sums[row * (this.cols + 1) + col];
    return (sum(x1, y1) - sum(x0, y1) - sum(x1, y0) + sum(x0, y0)) / Math.max(1, (w * h) / this.cell ** 2);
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
      if (ends < 0.45 || beyond > 0.45) continue;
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

/** The lines of text that start right next to the upper half of a picture. */
function linesBeside(face: Rect, letters: Box[], cell: number, width: number, phone: number): Rect[] {
  const [edge, top] = [(face.x + face.w) / cell, face.y / cell];
  const size = face.h / cell;
  const cols = phone / cell;
  const middle = (b: Box): number => (b.y0 + b.y1) / 2;
  const beside = letters.filter((b) => b.x0 >= edge - 1 && b.y1 > top - size * 0.3 && b.y0 < top + size).sort((a, b) => a.x0 - b.x0);
  const lines: Box[] = [];
  for (const first of beside) {
    if (first.x0 > edge + cols * 0.1 || lines.length === 3) break;
    if (middle(first) < top - size * 0.25 || middle(first) > top + size * 0.65 || tall(first) < cols * 0.01 || wide(first) < 3) continue;
    if (lines.some((l) => middle(first) > l.y0 && middle(first) < l.y1)) continue;
    // Whatever follows at the same height, up to a gap that is wider than the space between two words.
    const line = { ...first };
    for (const b of beside) {
      // Letters can consist of parts above each other, and the first part may be a small one.
      const slack = Math.max(2, tall(line) * 0.4);
      const height = Math.max(line.y1, b.y1) - Math.min(line.y0, b.y0);
      if (b.x0 < line.x0 - 2 || middle(b) < line.y0 - slack || middle(b) > line.y1 + slack || height > cols * 0.045) continue;
      if (b.x0 > line.x1 + Math.max(cols * 0.012, tall(line) * 0.9)) break;
      line.x0 = Math.min(line.x0, b.x0);
      line.x1 = Math.max(line.x1, b.x1);
      line.y0 = Math.min(line.y0, b.y0);
      line.y1 = Math.max(line.y1, b.y1);
    }
    if (wide(line) >= tall(line) * 0.9) lines.push(line);
  }
  return lines.map((line) => {
    const pad = Math.max(1, Math.round(tall(line) * 0.15));
    const x = Math.max(0, (line.x0 - pad) * cell);
    const y = Math.max(0, (line.y0 - pad) * cell);
    return { x, y, w: Math.min(width, (line.x1 + pad) * cell) - x, h: (line.y1 + pad) * cell - y };
  });
}

/** Copies a piece and what is around it, so that the whole screenshot does not have to be kept. */
function cutOut(image: number, { width, height, data }: Pixels, wanted: Rect): Piece {
  const rect = { ...wanted, w: Math.min(width - wanted.x, wanted.w), h: Math.min(height - wanted.y, wanted.h) };
  const margin = Math.round(rect.h * 0.5) + 4;
  const [x0, y0] = [Math.max(0, rect.x - margin), Math.max(0, rect.y - 6)];
  const [x1, y1] = [Math.min(width, rect.x + rect.w + margin), Math.min(height, rect.y + rect.h + 6)];
  const around = { width: x1 - x0, height: y1 - y0, data: new Uint8ClampedArray((x1 - x0) * (y1 - y0) * 4) };
  for (let row = y0; row < y1; row++) around.data.set(data.subarray((row * width + x0) * 4, (row * width + x1) * 4), (row - y0) * around.width * 4);
  const light = luminance(around, 0, around.height);
  const counts = new Uint32Array(256);
  for (const v of light) counts[v]++;
  return { image, rect, around, inner: { ...rect, x: rect.x - x0, y: rect.y - y0 }, light, ground: counts.indexOf(Math.max(...counts)) };
}

function toneOf({ around, inner }: Piece): [number, number, number] {
  const sum = [0, 0, 0];
  for (let y = inner.y; y < inner.y + inner.h; y++) for (let x = inner.x; x < inner.x + inner.w; x++) for (let c = 0; c < 3; c++) sum[c] += around.data[(y * around.width + x) * 4 + c];
  return sum.map((v) => Math.round(v / (inner.w * inner.h))) as [number, number, number];
}

/** The part of a round picture that has no background in its corners. */
function center({ x, y, w, h }: Rect): Rect {
  const [dx, dy] = [Math.round(w * 0.16), Math.round(h * 0.16)];
  return { x: x + dx, y: y + dy, w: w - 2 * dx, h: h - 2 * dy };
}

/** Whether a picture shows the same as the one from which a patch was made. Both may be a few pixels off. */
function sameAs(patch: Patch | null, original: Piece, piece: Piece): boolean {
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

/**
 * What the lines beside one person's pictures have in common at their start. That is the name, perhaps
 * followed by a time that is different every time. Lines that share nothing are messages.
 */
function namesOf(faces: Face[]): Piece[] {
  const speaking = faces.filter((f) => f.lines.length > 0);
  let most: Piece[] = [];
  // The first one may be the odd one, for example because something covers half of it.
  for (const first of speaking.slice(0, 3).flatMap((f) => f.lines)) {
    const shared = speaking.flatMap(({ lines }) => {
      if (lines.includes(first)) return [];
      const [best] = lines.map((line) => ({ line, length: commonStart(first, line) })).sort((a, b) => b.length - a.length);
      return best.length > 0 ? [best] : [];
    });
    // As much as most of them have in common.
    const length = shared.map((s) => s.length).sort((a, b) => a - b)[Math.floor(shared.length * 0.25)];
    if (length === undefined) continue;
    const names = [first, ...shared.filter((s) => s.length >= length * 0.95).map((s) => s.line)].map((line) => ({ ...line, rect: { ...line.rect, w: Math.min(line.rect.w, length) } }));
    if (names.length > most.length) most = names;
  }
  return most.length > 1 && most.length >= speaking.length * 0.5 ? most : [];
}

/** Width of the words with which two lines begin alike, or 0. */
function commonStart(a: Piece, b: Piece): number {
  const h = Math.min(a.inner.h, b.inner.h);
  if (Math.abs(a.inner.h - b.inner.h) > h * 0.35) return 0;
  const most = Math.min(a.inner.w, b.inner.w) + Math.round(h * 0.4);
  const [p, q] = [a.around, b.around];
  /** For every column: how much the two differ, and how much is written there. */
  const columns = (dx: number, dy: number, count: number): { apart: Float64Array; ink: Float64Array } => {
    const apart = new Float64Array(count);
    const ink = new Float64Array(count);
    for (let x = 0; x < count; x++) {
      for (let y = 0; y < h; y++) {
        const [px, py, qx, qy] = [a.inner.x + x, a.inner.y + y, b.inner.x + x + dx, b.inner.y + y + dy];
        if (px >= p.width || py >= p.height || qx < 0 || qy < 0 || qx >= q.width || qy >= q.height) continue;
        const [u, v] = [a.light[py * p.width + px] - a.ground, b.light[qy * q.width + qx] - b.ground];
        apart[x] += (u - v) ** 2;
        ink[x] += Math.max(u * u, v * v);
      }
    }
    return { apart, ink };
  };
  // Both may be a few pixels off. The first letters are enough to find out by how much.
  let shift = [0, 0];
  let least = Infinity;
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const difference = columns(dx, dy, Math.min(most, h)).apart.reduce((sum, v) => sum + v, 0);
      if (difference >= least) continue;
      least = difference;
      shift = [dx, dy];
    }
  }
  const { apart, ink } = columns(shift[0], shift[1], most);
  return alikeUntil(apart, ink, h);
}

/** Goes through the columns of two lines and returns where the last word ends that is the same in both. */
function alikeUntil(apart: Float64Array, ink: Float64Array, h: number): number {
  const letter = Math.max(4, Math.round(h * 0.8));
  const faint = h * 12 * 12;
  let end = 0;
  let written = 0;
  let empty = 0;
  for (let x = 0; x < apart.length; x++) {
    let difference = 0;
    let amount = 0;
    for (let k = x; k < Math.min(apart.length, x + letter); k++) {
      difference += apart[k];
      amount += ink[k];
    }
    if (amount > faint * letter * 0.15 && difference > amount * 0.4) break;
    if (ink[x] > faint) {
      written = x + 1;
      empty = 0;
    } else if (++empty >= h * 0.2 && written > 0) end = written;
  }
  // A single letter or two could be chance.
  return end >= h * 0.9 ? end + 1 : 0;
}
