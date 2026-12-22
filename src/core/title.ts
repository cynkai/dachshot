import { type Box, busyCells, components, luminance, tall, wide } from './patch.ts';
import type { Rect } from './plan.ts';
import type { Pixels } from './types.ts';

/** The middle of the line with the clock is above this part of the width of a phone, on a phone and on everything that is wider. */
const CLOCK = { phone: 0.1, wide: 0.04 };
/** The title is above this one. Whatever is further down is something else, for example a notice. */
const DEEPEST = { phone: 0.3, wide: 0.27 };

/**
 * The row at which the bar above a chat ends, or 0. With several screenshots, that is known from what
 * stays in its place. This is for a single one: a line runs from one side to the other there.
 */
export function endOfBar(pixels: Pixels, phone: number): number {
  let end = 0;
  for (let y = Math.round(phone * 0.1); y < Math.min(pixels.height - 1, phone * 0.36); y++) {
    // Compression works in blocks, so its traces begin a few rows before the line does.
    if (end > 0 && y > end + phone * 0.012) break;
    if (isLine(pixels, y)) end = y + 1;
  }
  return end;
}

/** The same for the bar below a chat: the row at which it begins, or the end of the screenshot. Between two comments, there can be a line as well. */
export function startOfBar(pixels: Pixels, phone: number): number {
  const { height } = pixels;
  let start = height;
  for (let y = Math.round(height - phone * 0.04); y > height - phone * 0.4 && y > 0; y--) {
    if (start < height && y < start - phone * 0.012) break;
    if (isLine(pixels, y)) start = y + 1;
  }
  return start;
}

/** Whether something else begins below a row, from one side to the other. */
function isLine({ width, data }: Pixels, y: number): boolean {
  const step = Math.max(1, Math.round(width / 200));
  let [other, count] = [0, 0];
  for (let x = 0; x < width; x += step, count++) {
    const p = (y * width + x) * 4;
    if ([0, 1, 2].some((c) => Math.abs(data[p + width * 4 + c] - data[p + c]) > 3)) other++;
  }
  return other > count * 0.92;
}

/**
 * Finds what the bar above a chat says about it: its title, the line below that, and a picture. That
 * is where the name of the other person is if there are only two. `end` is the row at which the bar
 * ends, and `phone` how wide a phone would be on which things have the same size as here.
 */
export function titleIn(pixels: Pixels, end: number, phone: number): Rect[] {
  const { width } = pixels;
  // There can be a line at the end of the bar. It is so close to the letters that it would look like a part of them.
  const height = Math.min(pixels.height, Math.round(end - phone * 0.006));
  const kind = phone < width ? 'wide' : 'phone';
  if (height < phone * 0.05) return [];
  const cell = Math.max(1, Math.round(phone / 540));
  const [cols, rows] = [Math.ceil(width / cell), Math.ceil(height / cell)];
  const boxes = components(busyCells(luminance(pixels, 0, height), width, cell, cols, rows, 24), cols, rows);
  const unit = phone / cell;
  const middle = (b: Box): number => (b.y0 + b.y1) / 2;
  const isTitle = (b: Box): boolean => middle(b) > unit * CLOCK[kind] && middle(b) < unit * DEEPEST[kind];

  const pictures = boxes.filter((b) => isTitle(b) && wide(b) > unit * 0.06 && wide(b) < unit * 0.16 && wide(b) / tall(b) > 0.85 && wide(b) / tall(b) < 1.18 && isFilled(pixels, b, cell));
  const letters = boxes.filter((b) => tall(b) <= unit * 0.065 && wide(b) <= unit * 0.3 && !pictures.some((p) => b.x0 >= p.x0 && b.x1 <= p.x1 && b.y0 >= p.y0 && b.y1 <= p.y1));
  const lines: Box[] = [];
  for (const first of letters.filter(isTitle).sort((a, b) => a.x0 - b.x0)) {
    const line = lines.find((l) => middle(first) > l.y0 - tall(l) * 0.2 && middle(first) < l.y1 + tall(l) * 0.2 && first.x0 - l.x1 < Math.max(tall(l), tall(first)) * 0.8 && first.x1 > l.x0);
    if (!line) lines.push({ ...first });
    else Object.assign(line, { x0: Math.min(line.x0, first.x0), y0: Math.min(line.y0, first.y0), x1: Math.max(line.x1, first.x1), y1: Math.max(line.y1, first.y1) });
  }
  // At both ends of the bar there are arrows, numbers of unread messages and other buttons.
  const isText = (l: Box): boolean => {
    const isButton = wide(l) < tall(l) * 1.35 || (l.x1 < unit * 0.15 && l.x0 < unit * 0.06) || (l.x0 > cols - unit * 0.22 && wide(l) < unit * 0.16);
    return tall(l) > unit * 0.014 && !isButton;
  };
  return [...lines.filter(isText), ...pictures].map((b) => {
    const pad = Math.max(1, Math.round(tall(b) * 0.12));
    const [x, y] = [Math.max(0, (b.x0 - pad) * cell), Math.max(0, (b.y0 - pad) * cell)];
    return { x, y, w: Math.min(width, (b.x1 + pad) * cell) - x, h: Math.min(height, (b.y1 + pad) * cell) - y };
  });
}

/** Buttons are drawn with lines. Of a picture, hardly anything has the colour of the bar. */
function isFilled({ width, data }: Pixels, box: Box, cell: number): boolean {
  const at = (x: number, y: number): number[] => [0, 1, 2].map((c) => data[(Math.floor(y) * width + Math.floor(x)) * 4 + c]);
  const ground = at(Math.max(0, box.x0 * cell - 2 * cell), ((box.y0 + box.y1) / 2) * cell);
  let painted = 0;
  for (let row = 0; row < 12; row++) {
    for (let col = 0; col < 12; col++) {
      const [x, y] = [box.x0 + wide(box) * (0.2 + (0.6 * col) / 11), box.y0 + tall(box) * (0.2 + (0.6 * row) / 11)];
      if (at(x * cell, y * cell).some((v, c) => Math.abs(v - ground[c]) > 20)) painted++;
    }
  }
  return painted > 144 * 0.7;
}
