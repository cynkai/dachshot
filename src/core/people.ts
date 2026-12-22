import { findNames, type Line, type Readable, readLines, type Speaker, toneOf, type Written } from './names.ts';
import { type Box, busyCells, compare, components, DIFFERENCE, findSame, luminance, makePatch, type Patch, searchable, tall, wide } from './patch.ts';
import type { Place, Rect } from './plan.ts';
import { findSquares, type Thing, withoutLines } from './squares.ts';
import type { Pixels } from './types.ts';

/** Everything that belongs to one person: where the picture is, where the name is, and the average colours of both. */
export interface Found {
  faces: Place[];
  names: Place[];
  tone: [number, number, number];
  nameTone: [number, number, number];
}

/** Something that has the shape of a profile picture, together with a little of what is around it. */
interface Face extends Speaker {
  /** The kind of the column in which it stands, and whether that is the one of the owner of the phone. */
  kind: number;
  isOwn: boolean;
  around: Pixels;
  /** The row of the whole chat at which it begins, and the rows between the bars of its screenshot. */
  at: number | null;
  bars: [from: number, to: number];
  /** Where the picture is in `around`, and what can be seen of it. A bar may cover the rest. */
  inner: Rect;
  seen: Rect;
}

/** Names are not wider than this part of the width of a phone. */
const WIDEST_NAME = 0.8;

/** Where profile pictures stand, in pixels. */
interface Shape {
  x: number;
  size: number;
}

/** Something on a screenshot that has the shape of a profile picture. */
interface Sight extends Shape {
  image: number;
  y: number;
}

/** The same with a line of text beside it, and the row of the whole chat at which it begins, if that is known. */
interface Pair extends Sight, Text {
  at: number | null;
  /** Which of the lines beside the picture it is. Above a name, there can be a note such as who has passed the message on. */
  order: number;
  /** Whether it stands on a card that has another colour than the edge of the screen. */
  isOnCard: boolean;
}

/** Something without a shape of its own, but with a line of text beside it. */
interface Vague extends Thing {
  image: number;
  at: number | null;
  /** Where the text begins, the middle of its first line, and how high its letters are. */
  line: { x: number; y: number; h: number };
}

/** Where a line of text is beside a picture: how far it is away, how far down its middle is, as a part of the picture, and how high its letters are. */
interface Text {
  dx: number;
  dy: number;
  h: number;
}

interface Column extends Shape {
  /** Pictures of the same size belong together. Those of somebody who answers stand further to the right. */
  kind: number;
  isOwn: boolean;
  /** Whether it is somewhere else than at the edge of the screen. */
  isInside: boolean;
  /** What is beside the pictures, if there are several with text at the same place. */
  text: Text | null;
}

/** A picture is larger than a line of text beside it by this factor. An emoji is hardly larger, and closer to the next word, measured by the height of the line. */
const OVER_TEXT = 1.7;
const OVER_EMOJI = 1.3;
const AWAY = 0.4;
/** If only one picture is of its kind, there has to be at least this much space between it and the text. Otherwise it can be a part of the text. */
const NEXT = 0.3;

/** Difference of any colour value to the background at which something counts as painted. */
const PAINTED = 14;

/**
 * Finds the people in a chat or below an article: profile pictures stand in a column of their own,
 * always at the same size, and the name that goes with them is the same every time while messages are
 * not. In a chat, the column is at the edge of the screen. Elsewhere it can be anywhere, and there is
 * another one for every answer to an answer.
 *
 * `look` learns from a few screenshots where the columns are, then `add` goes through all of them.
 */
export class People {
  /** How wide a phone would be if its pixels were as small as these. Sizes are measured by that. */
  private readonly phone: number;
  private readonly faces: Face[] = [];
  private readonly images = new Set<number>();
  /** Pictures of which a bar covers more than half, what is left of each, and the row of the whole chat at which it begins. */
  private readonly cut: { speaker: Speaker; rect: Rect; at: number | null; kind: number }[] = [];
  /** The first lines below the last picture of every screenshot. The picture that goes with them may be below the bar, or further down. */
  private readonly tails: { kind: number; lines: Line[] }[] = [];
  /** What stands at both edges of the screen, where chats have their pictures, and what stands beside a line of text anywhere. */
  private readonly shapes: { left: Sight[]; right: Sight[] } = { left: [], right: [] };
  private pairs: Pair[] = [];
  private vague: Vague[] = [];
  private looked = 0;
  private found: Column[] | null = null;
  /** Whether a single shape is all there is to go by, because something behind the other pictures touches them. */
  private isGuess = false;

  constructor(phone: number) {
    this.phone = phone;
  }

  /**
   * Collects everything that is about as wide as it is tall, between two rows. A bar can show a picture
   * of the whole group. `start` is the row of the whole chat at which the screenshot begins, if that is known.
   */
  look(pixels: Pixels, from = 0, to = pixels.height, start: number | null = null): void {
    const { width } = pixels;
    const { phone, cell } = this;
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
        if (mask.share(x + w * 0.15, box.y0 * cell + h * 0.15, w * 0.7, h * 0.7) > 0.7) this.shapes[side].push({ x, y: box.y0 * cell, size: Math.max(w, h), image: this.looked });
      }
    }
    const letters = this.letters(pixels, from, to);
    const { squares, others } = findSquares(pixels, phone, from, to);
    const at = (y: number): number | null => (start === null ? null : start + y);
    const edge = { x: Math.round(phone * 0.004), w: Math.max(2, Math.round(phone * 0.012)) };
    for (const { x, y, size } of letters ? squares : []) {
      const [page, card] = [edge, { x: Math.max(0, x - edge.w - 2 * cell), w: edge.w }].map((strip) => toneOf(pixels, { ...strip, y, h: size }));
      const isOnCard = page.some((v, c) => Math.abs(v - card[c]) > PAINTED);
      this.textsBeside(letters!, width, x, y, size).forEach((text, order) => this.pairs.push({ x, y, size, ...text, order, isOnCard, image: this.looked, at: at(y) }));
    }
    for (const { x, y, w, h } of letters ? others : []) {
      const [text] = this.textsBeside(letters!, width, x + w - h, y, h);
      if (text) this.vague.push({ x, y, w, h, line: { x: x + w + text.dx, y: y + text.dy * h, h: text.h }, image: this.looked, at: at(y) });
    }
    this.looked++;
    this.found = null;
  }

  /** The first lines of text right beside a picture. Something that stands in the middle of a line has text on both sides. */
  private textsBeside(letters: Letters, width: number, x: number, y: number, size: number): Text[] {
    const { cell, phone } = this;
    const lines = this.linesOf(letters, width, x + size, y - size * 0.25, y + size * 0.85, 3);
    const [first] = lines;
    if (!first || first.rect.w < first.rect.h * 1.5) return [];
    const [left, top, bottom] = [x / cell, y / cell, (y + size) / cell];
    const reach = size / cell;
    if (letters.boxes.some((b) => b.x1 <= left + 1 && b.x1 > left - reach * 0.35 && tall(b) > reach * 0.25 && wide(b) > reach * 0.1 && b.y0 < bottom - reach * 0.2 && b.y1 > top + reach * 0.2)) return [];
    // A line is a little higher than its letters. Three dots are no letters.
    return lines.map(({ rect }) => ({ dx: rect.x - x - size, dy: (rect.y + rect.h / 2 - y) / size, h: rect.h / LINE })).filter(({ h }) => h > phone * 0.014);
  }

  /** Everything between two rows that is as small as a letter. Next to a bar there can be a line. Letters that touch it would look like a part of it. */
  private letters(pixels: Pixels, from: number, to: number): Letters | null {
    const { width, height } = pixels;
    const { phone, cell } = this;
    const edge = Math.round(phone * 0.004);
    const [top, end] = [Math.ceil((from > 0 ? from + edge : 0) / cell), Math.floor((to < height ? to - edge : height) / cell)];
    if (end - top < 2) return null;
    const cols = Math.ceil(width / cell);
    const boxes = components(busyCells(luminance(pixels, top * cell, end * cell), width, cell, cols, end - top, 30), cols, end - top)
      .filter((b) => tall(b) <= (phone / cell) * 0.06)
      .map((b) => ({ ...b, y0: b.y0 + top, y1: b.y1 + top }));
    return { boxes, top, end };
  }

  private linesOf({ boxes, top, end }: Letters, width: number, x: number, from: number, to: number, limit = Infinity): Written[] {
    return linesFrom(boxes, { x, from, to, limit, top, end }, this.cell, width, this.phone);
  }

  private get cell(): number {
    return Math.max(1, Math.round(this.phone / 540));
  }

  /**
   * Whether somebody is below a row. A line across the screen can be the edge of a bar, or stand
   * between two comments. Only comments have pictures.
   */
  isAnybodyBelow(pixels: Pixels, row: number): boolean {
    const { height } = pixels;
    return this.columns().some((column) => {
      const { x, size } = column;
      const mask = this.maskOf(pixels, column);
      return mask.squares(x, size, row, height).length > 0 || mask.pieces(x, size, row, height).some((y) => y > row);
    });
  }

  /** What stands in a column and right beside it. */
  private maskOf(pixels: Pixels, { x, size, text, isInside }: Column): Mask {
    const left = Math.max(0, Math.floor(x - size * 0.2));
    const wide = Math.ceil(size * (text ? Math.max(1.4, 1.25 + text.dx / size) : 1.4));
    return new Mask(pixels, left, Math.min(pixels.width - left, wide), this.cell, this.phone, isInside ? { x, size } : null);
  }

  /**
   * Notes who is on one screenshot between two rows. The pixels are not needed afterwards. `start` is
   * the row of the whole chat at which the screenshot begins, if that is known.
   */
  add(image: number, pixels: Pixels, from = 0, to = pixels.height, start: number | null = null): void {
    const columns = this.columns();
    if (columns.length === 0) return;
    this.images.add(image);
    const { width } = pixels;
    const { phone, cell } = this;
    const wide = Math.round(phone * WIDEST_NAME);
    const letters = this.letters(pixels, from, to);
    if (!letters) return;
    const linesOf = (x: number, first: number, last: number, limit = Infinity): Written[] => this.linesOf(letters, width, x, first, last, limit);
    for (const column of columns) {
      const { x, size, kind, isOwn, isInside, text } = column;
      // Beside a picture there is always a little space. At the edge of the screen it is on the left, where no bubble can reach.
      const space = Math.max(2, Math.round(size * 0.1));
      const page = isInside ? { x: x + size + 2 * cell, w: Math.max(2, Math.round(column.text!.dx * 0.4)) } : { x: Math.max(0, x - space - 2 * cell), w: space };
      const content: Readable = { wide, from: letters.top * cell, to: letters.end * cell, bars: [from, to], start, page };
      const isLeft = !isOwn;
      const mask = this.maskOf(pixels, column);
      const strong = mask.squares(x, size, from, to);
      const squares = [...strong, ...this.faint(mask, column, letters, linesOf, from, to, strong)].sort((a, b) => a - b);
      const pieces = mask.pieces(x, size, content.from, content.to).filter((y) => squares.every((other) => Math.abs(other - y) > size * 0.6));
      const all = [...squares, ...pieces].sort((a, b) => a - b);
      const last = all.length > 0 ? all[all.length - 1] + size : from;
      if (isLeft && last < to) this.tails.push({ kind, lines: readLines(image, pixels, linesOf(Math.max(0, x - cell) + size + 2 * cell, last, to, 2), content).lines });
      for (const [k, y] of all.entries()) {
        const rect = { x: Math.max(0, x - cell), y: y - cell, w: size + 2 * cell, h: size + 2 * cell };
        const edge = rect.x + rect.w;
        const { lines, area } = isLeft ? readLines(image, pixels, linesOf(edge, y - size * 0.25, y + size * 0.85), content, { x: edge, y: rect.y, w: wide, h: size * 0.8 }) : { lines: [], area: null };
        const isAbove = ({ rect: { x: left, y: top, h } }: Line): boolean => text !== null && top + h / 2 < y + text.dy * size - text.h * 0.8 && Math.abs(left - x - size - text.dx) > text.h * 0.5;
        const [beside, notes] = [lines.filter((line) => !isAbove(line)), lines.filter((line) => isAbove(line) && line.isOnPage)];
        // What is in the next picture is no text.
        const [under] = isLeft ? linesOf(x - 2 * cell, y + size, Math.min(y + size * 2, (all[k + 1] ?? to) - 2 * cell), 1) : [];
        const isOver = under !== undefined && Math.abs(under.rect.x - x) <= under.rect.h * 0.4;
        const above = isLeft ? readLines(image, pixels, linesOf(edge, k > 0 ? all[k - 1] + size : from, y + size, 2), content).lines : [];
        if (pieces.includes(y)) {
          const [first, bottom] = [Math.max(from, rect.y), Math.min(to, rect.y + rect.h)];
          this.cut.push({ speaker: { image, rect, spot: -1, beside, notes, area, above, isFirst: k === 0, isOver, isTop: false, isStuck: false, isRow: false }, rect: { ...rect, y: first, h: bottom - first }, at: start === null ? null : start + y, kind });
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
        this.faces.push({ image, ...piece, kind, isOwn, at, bars: [from, to], spot: known?.spot ?? this.faces.length, beside, notes, area, above, isFirst: k === 0, isOver, isTop: k === 0 && from > 0 && Math.abs(y - from) < size, isStuck: false, isRow: false, seen: { ...whole, y: first, h: bottom - first } });
      }
    }
  }

  /**
   * Pictures that do not fill their square, such as somebody in front of a white background. Where the
   * others stand is known, and where their names are. So there is one beside every line that begins at
   * the same place, if something is there and there is nothing between the two.
   */
  private faint(mask: Mask, { x, size, text }: Column, { boxes }: Letters, linesOf: (x: number, from: number, to: number) => Written[], from: number, to: number, known: number[]): number[] {
    if (!text) return [];
    const { cell } = this;
    const found: number[] = [];
    for (const { rect } of linesOf(x + size + text.dx - 2 * cell, from, to)) {
      const y = Math.round(rect.y + rect.h / 2 - text.dy * size);
      if (Math.abs(rect.x - x - size - text.dx) > 2 * cell + 1 || y < from || y + size > to || [...known, ...found].some((other) => Math.abs(other - y) < size * 0.8)) continue;
      // What touches a bar is the rest of a picture that goes on below it.
      const isBlank = mask.share(x + size + cell, y, text.dx - 2 * cell, size) < 0.03 && y - size * 0.2 >= from && [-0.2, 1.08].every((down) => mask.share(x, y + down * size, size, size * 0.12) < 0.15);
      // A line that leads from one comment to the next, or the time of a message, is something as well, but not this tall and wide.
      const painted = mask.extent(x, y, size);
      if (!isBlank || Math.min(painted.w, painted.h) < size * 0.45 || mask.share(x, y, size, size) < 0.12) continue;
      // The space can also be the one between two words. Then there are letters of the same size on the other side of it, and close to it.
      const [center, h] = [(rect.y + rect.h / 2) / cell, rect.h / LINE / cell];
      const before = boxes.filter((b) => b.x1 > (x + size * 0.3) / cell && b.x1 <= rect.x / cell && Math.abs((b.y0 + b.y1) / 2 - center) < h * 0.4 && tall(b) > h * 0.4 && tall(b) < h * 1.4);
      if (before.length < 2 || before.every((b) => b.x1 < rect.x / cell - h * 0.45)) found.push(y);
    }
    return found;
  }

  /** Beside a picture there is a name and what somebody says, and no other picture. After compression, some letters can look like one. */
  private leaveOutText(): void {
    const { cell } = this;
    const pictures = [...this.shapes.left, ...this.pairs];
    const isText = (one: { image: number; x: number; y: number }, size: number): boolean =>
      pictures.some((other) => other.image === one.image && other.x + other.size <= one.x + 2 * cell && one.x - other.x - other.size < other.size * 0.6 && Math.abs(other.y + other.size / 2 - one.y - size / 2) < other.size * 0.7);
    this.pairs = this.pairs.filter((one) => !isText(one, one.size));
    this.vague = this.vague.filter((one) => !isText(one, one.h));
  }

  /** Where the pictures stand: at the edges of the screen, as in most chats, and wherever else some of the same size have text beside them. */
  private columns(): Column[] {
    if (this.found) return this.found;
    this.leaveOutText();
    const { phone, cell } = this;
    const like = (one: Shape, near: number) => (other: Shape): boolean => Math.abs(other.x - one.x) <= near && Math.abs(other.size - one.size) <= near;
    const best = (list: Shape[], least: number): Shape | null => {
      const alike = (one: Shape, near: number): number => list.filter(like(one, near)).length;
      const usable = list.filter((one) => alike(one, phone * 0.01) >= least);
      // Something behind a picture can make it look larger, but hardly ever by the same amount.
      return usable.sort((p, q) => alike(q, cell) - alike(p, cell) || p.size - q.size)[0] ?? null;
    };
    const known = best(this.shapes.left, 2);
    const [left, right] = [known ?? best(this.shapes.left, 1), best(this.shapes.right, 3)];
    const found = this.kinds();
    // What was found both ways is where most chats have it. If it is smaller at the edge of the screen, there is a ring around it.
    const same = left && found.find((one) => isSame(left, one));
    if (left && same) {
      const isOnCard = this.pairs.some((one) => one.isOnCard && Math.abs(one.x - same.x) <= 3 * cell && Math.abs(one.size - same.size) <= same.size * 0.15);
      Object.assign(same, same.size > left.size * 1.1 ? {} : left, { isInside: isOnCard });
    }
    this.isGuess = !same && known === null;
    if (left && !same) {
      const near = this.pairs.filter((one) => one.order === 0 && like(left, 6 * cell)(one));
      const text = near.length > 0 ? { dx: middle(near.map(({ dx }) => dx)), dy: middle(near.map(({ dy }) => dy)), h: middle(near.map(({ h }) => h)) } : null;
      found.push({ ...left, kind: -1, isOwn: false, isInside: false, text });
    }
    if (found.length === 0) found.push(...this.guess());
    // A part of a picture can stand out from the rest of it.
    const sights = [...this.shapes.left, ...this.pairs];
    const isWithin = (one: Sight, other: Sight): boolean => one.image === other.image && one.size < other.size * 0.85 && (['x', 'y'] as const).every((axis) => one[axis] >= other[axis] - 3 * cell && one[axis] + one.size <= other[axis] + other.size + 3 * cell);
    const isPart = (column: Column): boolean => {
      const own = this.pairs.filter(like(column, 3 * cell));
      return own.length > 0 && own.every((one) => sights.some((other) => isWithin(one, other)));
    };
    found.splice(0, found.length, ...found.filter((one) => !isPart(one)));
    // A picture at the right edge is as large as those on the left.
    if (left && right && Math.abs(left.size - right.size) <= phone * 0.008) found.push({ ...right, kind: same?.kind ?? -1, isOwn: true, isInside: false, text: null });
    this.found = found;
    return found;
  }

  /**
   * If hardly anybody has a picture that fills its square, several of them together still show how large
   * it is: the text beside them begins at the same place.
   */
  private guess(): Column[] {
    const { cell, phone } = this;
    const things = [...this.vague, ...this.pairs.filter(({ order }) => order === 0).map(({ size, dx, dy, h, ...one }): Vague => ({ ...one, w: size, h: size, line: { x: one.x + size + dx, y: one.y + dy * size, h } }))];
    const alike = (one: Vague): Vague[] => things.filter(({ line }) => Math.abs(line.x - one.line.x) <= 2 * cell && Math.max(line.h, one.line.h) < Math.min(line.h, one.line.h) * 1.4);
    const [group, count] = things.map((one): [Vague[], number] => [alike(one), spotsIn(alike(one)).length]).reduce((most, one) => (one[1] > most[1] ? one : most), [[], 0]);
    if (count < 2) return [];
    const [left, right] = [Math.min(...group.map(({ x }) => x)), Math.max(...group.map(({ x, w }) => x + w))];
    const [top, bottom] = [Math.min(...group.map(({ y, line }) => y - line.y)), Math.max(...group.map(({ y, h, line }) => y + h - line.y))];
    const [size, h] = [Math.ceil(Math.max(right - left, bottom - top)), middle(group.map(({ line }) => line.h))];
    const dx = group[0].line.x - left - size;
    if (size > phone * 0.2 || size < h * OVER_TEXT || dx < 0) return [];
    return [{ x: left, size, kind: 0, isOwn: false, isInside: true, text: { dx, dy: -top / size, h } }];
  }

  /** Puts pictures of the same size together that have text at the same place beside them. One alone could be anything. */
  private kinds(): Column[] {
    const { cell } = this;
    let left = [...this.pairs];
    const single: Pair[] = [];
    const found: Column[] = [];
    const add = (group: Pair[], size: number, kind: number, text: Text): void => {
      // Beside a picture in the same column, there can be one line or several, and then the first one is further up.
      for (const { x } of group) if (!found.some((other) => isSame(other, { x, size }))) found.push({ x, size, kind, isOwn: false, isInside: true, text });
    };
    for (let kind = 0; left.length > 1; kind++) {
      // A sign in the lower right corner makes a picture larger, but neither the left side nor the text moves.
      const alike = (one: Pair): Pair[] =>
        left.filter((other) => {
          const [slack, text, down] = [Math.max(2 * cell, one.size * 0.15), Math.abs(other.size + other.dx - one.size - one.dx), Math.abs(other.dy * other.size - one.dy * one.size)];
          // A picture can stay where it is while the text beside it moves. A button does as well, but then it is the only thing in its column.
          const isStuck = other.order === 0 && one.order === 0 && Math.abs(other.x - one.x) <= 2 * cell && Math.abs(other.y - one.y) > slack;
          return Math.abs(other.size - one.size) <= slack && text <= Math.max(2 * cell, one.size * 0.08) && (down <= one.size * 0.12 || isStuck);
        });
      const group = left.map(alike).reduce((most, one) => (one.length > most.length ? one : most));
      left = left.filter((one) => !group.some((other) => other.image === one.image && other.x === one.x && other.y === one.y));
      const over = middle(group.map(({ size, h }) => size / h));
      const isAlone = spotsIn(group).length < 2;
      if (isAlone) single.push(...group);
      if (isAlone || over < OVER_EMOJI || (over < OVER_TEXT && middle(group.map(({ dx, h }) => dx / h)) < AWAY)) continue;
      const size = group.map((one) => one.size).sort((p, q) => p - q)[(group.length - 1) >> 1];
      const dx = middle(group.map((one) => one.size + one.dx)) - size;
      // Compression can make the first letters of two lines look like one thing, but then the rest of the line touches it.
      if (dx < 0) continue;
      add(group, size, kind, { dx, dy: middle(group.map((one) => one.dy * one.size)) / size, h: middle(group.map(({ h }) => h)) });
    }
    // Only one of them may fill its square. Then it takes something else that would fit in there, with a line that begins at the same place.
    for (const one of single) {
      if (one.order > 0 || one.size < one.h * OVER_TEXT || one.dx < one.h * NEXT || found.some((other) => isSame(other, one))) continue;
      const [left, middle] = [one.x + one.size + one.dx, one.y + one.dy * one.size];
      const isLike = ({ x, y, w, h, line }: Vague): boolean =>
        Math.abs(line.x - left) <= 2 * cell && Math.max(line.h, one.h) < Math.min(line.h, one.h) * 1.4 && Math.min(w, h) > one.size * 0.45 && x >= one.x - 2 * cell && x + w <= one.x + one.size + 2 * cell && y - line.y >= one.y - middle - 2 * cell && y + h - line.y <= one.y + one.size - middle + 2 * cell;
      if (spotsIn([one, ...this.vague.filter(isLike)]).length > 1) add([one], one.size, Math.max(-1, ...found.map(({ kind }) => kind)) + 1, { dx: one.dx, dy: one.dy, h: one.h });
    }
    // Whoever writes the first comment can have a larger picture than those who answer. The text beside it is at the same place.
    for (const one of [...single, ...left]) {
      const model = found.find(({ x, size, text }) => {
        if (text === null || one.dx < one.h * NEXT || Math.abs(text.dx - one.dx) > 2 * cell || Math.max(text.h, one.h) >= Math.min(text.h, one.h) * 1.25) return false;
        // Answers are further to the right, and never have a larger picture.
        const isPlausible = one.size > size ? one.x <= x + 2 * cell : one.x >= x - 2 * cell;
        return isPlausible && (Math.abs(text.dy - one.dy) <= 0.08 || Math.abs(text.dy * size - one.dy * one.size) <= 2 * cell);
      });
      if (model) add([one], one.size, model.kind, { dx: one.dx, dy: one.dy, h: one.h });
    }
    return found;
  }

  /**
   * Some pages keep the picture of whoever writes in view for as long as their message is on the
   * screen. Then it is at the same place below the bar again and again. In a list, that can be chance.
   */
  private findStuck(): void {
    const { cell } = this;
    const top = this.faces.filter(({ isTop }) => isTop);
    for (const face of top) {
      const near = Math.max(2 * cell, face.rect.h * 0.1);
      const alike = top.filter(({ rect, bars }) => Math.abs(rect.y - bars[0] - face.rect.y + face.bars[0]) <= near && Math.abs(rect.x - face.rect.x) <= near);
      face.isStuck = alike.length >= Math.max(2, this.images.size * 0.3);
      const lines = alike.flatMap(({ rect, beside }) => beside.filter(({ missing }) => !missing).slice(0, 1).map((line) => line.rect.y - rect.y));
      face.isRow = lines.length === alike.length && Math.max(...lines) - Math.min(...lines) <= near;
    }
  }

  groups(): Found[] {
    this.findStuck();
    // Where names stand beside the pictures is the same for all of one size.
    return [...new Set([...this.faces, ...this.cut].map(({ kind }) => kind))].sort((a, b) => a - b).flatMap((kind) => this.groupsOf(kind));
  }

  private groupsOf(kind: number): Found[] {
    const all = this.faces.filter((face) => face.kind === kind);
    const cut = this.cut.filter((one) => one.kind === kind);
    // A guess is right when the same place holds a picture again and again.
    const text = this.columns().find((column) => column.kind === kind && !column.isOwn)?.text;
    const isNamed = text && all[0] && all[0].rect.h > text.h * OVER_TEXT && all.every(({ beside }) => beside.length > 0 && Math.abs(beside[0].rect.x - all[0].beside[0].rect.x) <= 2 * this.cell);
    if (kind < 0 && this.isGuess && all.length < (isNamed && new Set(all.map(({ spot }) => spot)).size > 1 ? 2 : 3)) return [];
    const people: { faces: Face[]; patch: Patch | null }[] = [];
    const isWhole = (face: Face): boolean => face.seen.h === center(face.inner).h;
    // First those that can be seen as a whole, so that the others have something to be compared with.
    for (const face of [...all.filter(isWhole), ...all.filter((f) => !isWhole(f))]) {
      const known = people.find((p) => sameAs(p.patch, p.faces[0], face)) ?? (isWhole(face) ? undefined : people.find((p) => showsPart(p.faces[0], face)));
      if (known) known.faces.push(face);
      else people.push({ faces: [face], patch: makePatch(face.around, center(face.inner)) });
    }
    // At the right edge there is only the owner of the phone, always with the same picture. Short messages can have that shape too.
    const own = people.filter((p) => p.faces[0].isOwn).sort((p, q) => q.faces.length - p.faces.length);
    const atRight = own.reduce((n, p) => n + p.faces.length, 0);
    const chance = own.length > 0 && (own[0].faces.length < 3 || own[0].faces.length < atRight * 0.7);
    if (chance) people.splice(0, people.length, ...people.filter((p) => !own.includes(p)));
    if (people.length === 0) return [];
    const place = ({ image, rect }: Place): Place => ({ image, rect });
    /** Nothing is painted over a bar, unless another screenshot shows the same picture without one. */
    const visible = (face: Face): Place => {
      if (all.some((other) => other !== face && other.spot === face.spot)) return place(face);
      // On a single screenshot, the edge of a bar is only known to a row or so.
      const [y, end] = [Math.max(face.rect.y, face.bars[0] - 1), Math.min(face.rect.y + face.rect.h, face.bars[1] + 1)];
      return { image: face.image, rect: { ...face.rect, y, h: end - y } };
    };
    const names = findNames(people.map(({ faces }) => faces), this.tails.filter((tail) => tail.kind === kind).map(({ lines }) => lines), cut.map(({ speaker }) => speaker));
    // Nobody can tell whose pictures these are, but they have to be hidden as well. If another screenshot shows more of one, that is enough.
    const isSeen = ({ at, rect }: (typeof cut)[number]): boolean => at !== null && all.some((face) => face.at !== null && Math.abs(face.at - at) < face.rect.h * 0.3 && Math.abs(face.rect.x - rect.x) < rect.w);
    const others = cut.filter((one) => !isSeen(one)).map(({ speaker: { image }, rect }) => ({ image, rect }));
    return people.map(({ faces }, k) => ({ faces: [...faces.map(visible), ...(k === 0 ? others : [])], names: names[k].map(place), tone: toneOf(faces[0].around, faces[0].inner), nameTone: names[k][0]?.tone ?? [0, 0, 0] }));
  }
}

const middle = (list: number[]): number => [...list].sort((a, b) => a - b)[list.length >> 1];

/** One of each picture. Overlapping screenshots show the same one more than once. */
function spotsIn<T extends { x: number; at: number | null; image: number }>(list: T[]): T[] {
  const isSpot = (a: T, b: T): boolean => a.at !== null && b.at !== null && Math.abs(a.at - b.at) < 12 && Math.abs(a.x - b.x) < 12;
  return list.filter((one, k) => list.findIndex((other) => one === other || isSpot(one, other)) === k);
}

/** Whether two columns are one and the same. Something behind a picture can make it look larger. */
function isSame(a: Shape, b: Shape): boolean {
  const [shared, all] = [Math.min(a.x + a.size, b.x + b.size) - Math.max(a.x, b.x), Math.max(a.x + a.size, b.x + b.size) - Math.min(a.x, b.x)];
  return shared > all * 0.6;
}

/** All letters between two bars, in cells, with the first and the last row of cells. */
interface Letters {
  boxes: Box[];
  top: number;
  end: number;
}

/** A line has some space above and below its letters. This is how much higher it is. */
const LINE = 1.3;

/** What differs from the background near one edge of a screenshot, or in a column somewhere else, in cells of a few pixels. */
class Mask {
  readonly x: number;
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;
  readonly cells: Uint8Array;
  /** Sums of all cells above and to the left, so that any rectangle can be counted at once. */
  private readonly sums: Uint32Array;

  constructor({ width, height, data }: Pixels, x: number, wide: number, cell: number, phone: number, column: Shape | null = null) {
    this.x = x;
    this.cell = cell;
    this.cols = Math.floor(wide / cell);
    this.rows = Math.floor(height / cell);
    this.cells = new Uint8Array(this.cols * this.rows);
    // The strip along the edge of the screen is empty in every chat, so it has the colour of the background.
    const margin = Math.max(2, Math.round(phone * 0.012));
    const from = x < width / 2 ? Math.round(phone * 0.004) : width - margin - Math.round(phone * 0.004);
    // Elsewhere, there is a little space on both sides of the pictures. A line can run through one of the two.
    const beside = Math.max(2, Math.round((column?.size ?? 0) * 0.07));
    const strips = column ? [column.x - beside - cell, column.x + column.size + cell].filter((left) => left >= 0 && left + beside <= width) : [];
    const ground = [0, 0, 0];
    for (let row = 0; row < this.rows; row++) {
      const y = row * cell;
      for (let c = 0; c < 3; c++) {
        if (strips.length > 0) {
          const values = strips.flatMap((left) => Array.from({ length: beside }, (_, k) => data[(y * width + left + k) * 4 + c])).sort((a, b) => a - b);
          ground[c] = values[values.length >> 1];
          continue;
        }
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

  /** The same without anything that is as thin as a line. The drawings on a wallpaper can touch every picture. */
  solid(): Uint8Array {
    return withoutLines(this.cells, this.cols, this.rows);
  }

  /** Part of a rectangle that is painted, 0..1. Whatever is outside counts as empty. */
  share(x: number, y: number, w: number, h: number): number {
    const at = (v: number, most: number): number => Math.max(0, Math.min(most, Math.round(v / this.cell)));
    const [x0, x1] = [at(x - this.x, this.cols), at(x - this.x + w, this.cols)];
    const [y0, y1] = [at(y, this.rows), at(y + h, this.rows)];
    const sum = (col: number, row: number): number => this.sums[row * (this.cols + 1) + col];
    return (sum(x1, y1) - sum(x0, y1) - sum(x1, y0) + sum(x0, y0)) / Math.max(1, (w * h) / this.cell ** 2);
  }

  /** How wide and how tall everything together is that is painted in a square. A speck does not count. */
  extent(x: number, y: number, size: number): { w: number; h: number } {
    const { cell } = this;
    const steps = Array.from({ length: Math.floor(size / cell) }, (_, k) => k * cell);
    const reach = (isPainted: (step: number) => boolean): number => {
      const some = steps.filter(isPainted);
      return some.length > 0 ? some[some.length - 1] - some[0] + cell : 0;
    };
    return { w: reach((step) => this.share(x + step, y, cell, size) > 0.04), h: reach((step) => this.share(x, y + step, size, cell) > 0.04) };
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
    // One picture never covers a part of the next one.
    for (const one of found) if (kept.every((other) => Math.abs(other.y - one.y) > size * 0.9)) kept.push(one);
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
