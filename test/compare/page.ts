import { around } from '../../src/compare/sheet.ts';
import type { Rect } from '../../src/core/plan.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill, line, random, type Rgb } from '../pictures.ts';

/** Something on a page, as high as it says. */
export interface Block {
  height: number;
  draw: (image: Pixels, y: number) => void;
}

const LEFT = 20;

/** Lines that look like text. */
export const text = (seed: number, lines = 2, { x = LEFT, width = 300, color = [30, 30, 34] }: { x?: number; width?: number; color?: Rgb } = {}): Block => ({
  height: lines * 24,
  draw: (image, y) => {
    const rand = random(seed);
    for (let n = 0; n < lines; n++) line(image, rand, x, y + n * 24 + 5, width, 14, color);
  },
});

/** A plain area, with or without a border. */
export const box = (height: number, color: Rgb, { x = LEFT, width = 360, border }: { x?: number; width?: number; border?: Rgb } = {}): Block => ({
  height,
  draw: (image, y) => {
    fill(image, x, y, width, height, border ?? color);
    if (border) fill(image, x + 1, y + 1, width - 2, height - 2, color);
  },
});

export const gap = (height: number): Block => ({ height, draw: () => {} });

/** A picture with soft colours and some noise. */
export const photo = (seed: number, height: number, { x = LEFT, width = 200 }: { x?: number; width?: number } = {}): Block => ({
  height,
  draw: (image, y) => {
    const rand = random(seed);
    const [a, b, c] = [rand() * 6, rand() * 6, 20 + rand() * 30];
    for (let r = 0; r < height; r++) for (let k = 0; k < width; k++) {
      const wave = Math.sin(a + k / c) * Math.cos(b + r / c);
      fill(image, x + k, y + r, 1, 1, [120 + 90 * wave + rand() * 12, 120 + 60 * wave + r / 3, 170 - 60 * wave]);
    }
  },
});

/** Several things at the same height. */
export const row = (...blocks: Block[]): Block => ({ height: Math.max(...blocks.map(({ height }) => height)), draw: (image, y) => blocks.forEach((block) => block.draw(image, y)) });

/** Draws blocks below each other, with some room between them, and tells where each of them begins. */
export function page(blocks: Block[], { width = 400, room = 16, ground = [255, 255, 255] }: { width?: number; room?: number; ground?: Rgb } = {}): Pixels & { tops: number[] } {
  const tops: number[] = [];
  let y = room;
  for (const { height } of blocks) {
    tops.push(y);
    y += height + (height > 0 ? room : 0);
  }
  const image = blank(width, y, ground);
  for (const [k, block] of blocks.entries()) block.draw(image, tops[k]);
  return { ...image, tops };
}

/** Whether a box is about this one. */
export const isAbout = (found: Rect | null, x: number, y: number, w: number, h: number, off = 4): boolean => found !== null && [found.x - x, found.y - y, found.x + found.w - x - w, found.y + found.h - y - h].every((one) => Math.abs(one) <= off);

/** A box whose edges can be in the middle of a pixel. Then only a part of it gets the colour, as with letters. */
export function ink(image: Pixels, x: number, y: number, w: number, h: number, color: Rgb = [30, 30, 34]): void {
  const part = (at: number, from: number, to: number): number => Math.max(0, Math.min(at + 1, to) - Math.max(at, from));
  for (let r = Math.max(0, Math.floor(y)); r < Math.min(image.height, y + h); r++) for (let c = Math.max(0, Math.floor(x)); c < Math.min(image.width, x + w); c++) {
    const [i, share] = [(r * image.width + c) * 4, part(c, x, x + w) * part(r, y, y + h)];
    for (let k = 0; k < 3; k++) image.data[i + k] = Math.round(image.data[i + k] * (1 - share) + color[k] * share);
  }
}

/** Gives every pixel in a box as much of a colour as there is of something in it. `isIn` tells whether a point belongs to that. */
export function cover(image: Pixels, box: Rect, isIn: (x: number, y: number) => boolean, color: Rgb = [30, 30, 34]): void {
  for (let r = Math.max(0, Math.floor(box.y)); r < Math.min(image.height, box.y + box.h); r++) for (let c = Math.max(0, Math.floor(box.x)); c < Math.min(image.width, box.x + box.w); c++) {
    let covered = 0;
    for (let k = 0; k < 16; k++) if (isIn(c + (k % 4) / 4 + 0.125, r + (k >> 2) / 4 + 0.125)) covered++;
    const i = (r * image.width + c) * 4;
    for (let k = 0; k < 3; k++) image.data[i + k] = Math.round(image.data[i + k] + ((color[k] - image.data[i + k]) * covered) / 16);
  }
}

/** Gives a colour to everything in a box that is below a line. A pixel gets as much of it as there is of it in its column. */
function below(image: Pixels, box: Rect, lineAt: (x: number) => number, color: Rgb): void {
  for (let x = 0; x < box.w; x++) for (let y = 0; y < box.h; y++) {
    const [i, share] = [((box.y + y) * image.width + box.x + x) * 4, Math.max(0, Math.min(1, y + 1 - lineAt(x)))];
    for (let k = 0; k < 3; k++) image.data[i + k] = Math.round(image.data[i + k] + (color[k] - image.data[i + k]) * share);
  }
}

/** A picture of a sky, a chain of hills and the grass in front of them, 340 pixels wide. It has so many rows, and takes 200 pixels on a page. */
export const hills = (rows: number, high: number, long: number): Block => ({
  height: 200,
  draw: (image, y) => {
    const [box, step] = [{ x: 30, y, w: 340, h: rows }, 180 / rows];
    fill(image, box.x, box.y, box.w, box.h, [125, 180, 230]);
    below(image, box, (x) => (60 - high * Math.sin(x / long)) / step, [230, 160, 90]);
    below(image, box, (x) => (120 + high * Math.cos(x / long / 1.3)) / step, [60, 130, 80]);
  },
});

/** A wave between two parts of a page. All of it can be a fraction of a pixel further `down`. */
export const wave = (high: number, long: number, down = 0): Block => ({
  height: 60,
  draw: (image, y) => below(image, { x: 0, y, w: image.width, h: 60 }, (x) => 25 + down - high * Math.cos((x - 90) / long), [99, 102, 241]),
});

/** One letter, made of some strokes. Where two of them meet, there is no more ink than elsewhere. */
export function glyph(image: Pixels, strokes: [x: number, y: number, w: number, h: number][], color?: Rgb): void {
  cover(image, around(strokes.map(([x, y, w, h]) => ({ x, y, w, h }))), (u, v) => strokes.some(([x, y, w, h]) => u > x && u < x + w && v > y && v < y + h), color);
}

/** Letters are one word if they are not further apart than this. */
const WORD = 8;

/** Letters that look like real ones: strokes as wide as a pixel and a half, at any fraction of a pixel. With a smaller `step`, they are one word. */
export const letters = (seed: number, { x = LEFT, count = 12, color, step = 9.25 }: { x?: number; count?: number; color?: Rgb; step?: number } = {}): Block => ({
  height: 14,
  draw: (image, y) => {
    const rand = random(seed);
    for (let n = 0, at = x; n < count; n++, at += step) {
      const high = 9 + Math.floor(rand() * 5);
      const isWord = step < WORD;
      // If all letters began with a stroke, two words would have too much in common.
      const strokes: [number, number, number, number][] = [[isWord && rand() < 0.5 ? at + 4.5 : at, y + 14 - high, 1.5, high]];
      if (rand() < 0.7 || isWord) strokes.push([at, y + 14 - high + Math.floor(rand() * (high - 2)), 6, 1.5]);
      if (rand() < 0.6) strokes.push([at + 4.75, y + 7, 1.5, 7]);
      glyph(image, strokes, color);
      if (rand() < 0.3 && !isWord) at += 5;
    }
  },
});

/** One number for a colour, as the pictures have it that are compared. */
export const packed = ([r, g, b]: Rgb): number => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;

/** The colour of a pixel. */
export const colorAt = ({ data, width }: Pixels, x: number, y: number): Rgb => [data[(y * width + x) * 4], data[(y * width + x) * 4 + 1], data[(y * width + x) * 4 + 2]];
