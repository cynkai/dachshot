import type { Pixels } from '../src/core/types.ts';

export type Rgb = [number, number, number];

/** Small seeded generator, so that a failing test fails the same way every time. */
export function random(seed: number): () => number {
  let s = Math.imul(seed + 1, 0x9e3779b1) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function blank(width: number, height: number, color: Rgb = [255, 255, 255]): Pixels {
  const image = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  fill(image, 0, 0, width, height, color);
  return image;
}

export function fill(image: Pixels, left: number, top: number, w: number, h: number, [r, g, b]: Rgb): void {
  const [x, y] = [Math.round(left), Math.round(top)];
  for (let row = Math.max(0, y); row < Math.min(image.height, y + h); row++) {
    for (let col = Math.max(0, x); col < Math.min(image.width, x + w); col++) {
      const p = (row * image.width + col) * 4;
      image.data[p] = r;
      image.data[p + 1] = g;
      image.data[p + 2] = b;
      image.data[p + 3] = 255;
    }
  }
}

/** Draws one line of something that looks like text: strokes of different heights, grouped into words. */
export function line(image: Pixels, rand: () => number, x: number, y: number, width: number, size = 14, color: Rgb = [30, 30, 34]): void {
  const end = x + width;
  while (x < end - size) {
    for (let letters = 2 + Math.floor(rand() * 7); letters > 0 && x < end - size; letters--) {
      const top = Math.floor(rand() * size * 0.35);
      const tall = size - top - Math.floor(rand() * size * 0.2);
      fill(image, x, y + top, 2, tall, color);
      if (rand() < 0.7) fill(image, x, y + top + Math.floor(rand() * (tall - 2)), Math.floor(size * 0.5), 2, color);
      if (rand() < 0.5) fill(image, x + Math.floor(size * 0.4), y + top, 2, tall, color);
      x += Math.floor(size * 0.65);
    }
    x += Math.floor(size * 0.35);
  }
}

/** A long page of paragraphs, a few of them inside coloured boxes. */
export function page(seed: number, width: number, height: number): Pixels {
  const rand = random(seed);
  const image = blank(width, height);
  let y = 12;
  while (y < height - 20) {
    const lines = 1 + Math.floor(rand() * 5);
    if (rand() < 0.3) fill(image, 8, y - 8, width - 16, lines * 24 + 12, [225 + rand() * 25, 230, 235 + rand() * 20]);
    for (let n = 0; n < lines; n++) line(image, rand, 16, y + n * 24, (width - 32) * (0.35 + rand() * 0.65));
    y += lines * 24 + 20 + Math.floor(rand() * 30);
  }
  return image;
}

/** A list whose entries, 120 rows each, differ only by a small number. */
export function numbered(width: number, entries: number): Pixels {
  const image = blank(width, entries * 120);
  for (let k = 0; k < entries; k++) {
    line(image, random(7), 20, 20 + k * 120, 220);
    line(image, random(8), 20, 50 + k * 120, 280);
    line(image, random(100 + k), width - 60, 20 + k * 120, 40);
  }
  return image;
}

/** A list in which every line says the same. All that tells one from another is whether it is ticked. */
export function checklist(seed: number, width: number, entries: number, high = 44): Pixels {
  const rand = random(seed);
  const image = blank(width, entries * high);
  for (let k = 0; k < entries; k++) {
    fill(image, 20, k * high + 12, 16, 16, [120, 124, 130]);
    fill(image, 22, k * high + 14, 12, 12, rand() < 0.5 ? [30, 110, 220] : [255, 255, 255]);
    line(image, random(9), 52, k * high + 13, 240);
    fill(image, 0, (k + 1) * high - 1, width, 1, [215, 218, 222]);
  }
  return image;
}

export interface Chrome {
  top?: number;
  bottom?: number;
  /** Changes the digits of the clock in the status bar. */
  clock?: number;
  /** Fills the bottom bar with keys. */
  keyboard?: boolean;
}

/** What a phone shows when the page is scrolled to `scroll`, with a title bar and a tab bar around it. */
export function screen(content: Pixels, scroll: number, height: number, chrome: Chrome = {}): Pixels {
  const { top = 0, bottom = 0 } = chrome;
  const { width } = content;
  const shot = blank(width, height);
  for (let y = top; y < height - bottom; y++) {
    const from = scroll + y - top;
    if (from >= 0 && from < content.height) shot.data.set(content.data.subarray(from * width * 4, (from + 1) * width * 4), y * width * 4);
  }
  return drawBars(shot, chrome);
}

export interface Slider {
  /** Rows of the whole page. */
  of: number;
  /** Part of the page that the thumb stands for. Without it, that is as much as the screen shows. */
  long?: number;
  /** Without a track, the thumb lies above the page. */
  track?: Rgb;
  thumb?: Rgb;
}

/** The same with a scroll bar at the right, eight columns wide, that moves as far as a real one does. */
export function scrolled(content: Pixels, scroll: number, height: number, chrome: Chrome, { of, long, track = [241, 241, 243], thumb = [150, 152, 155] }: Slider): Pixels {
  const { top = 0, bottom = 0 } = chrome;
  const shot = screen(content, scroll, height, chrome);
  const visible = height - top - bottom;
  const tall = Math.max(20, Math.round(visible * (long ?? visible / of)));
  fill(shot, shot.width - 12, top, 12, visible, track);
  fill(shot, shot.width - 10, top + Math.round((scroll / (of - visible)) * (visible - tall)), 8, tall, thumb);
  return shot;
}

/** What a phone shows of a page that is scrolled to the side. The first `first` columns of it stay where they are. */
export function swiped(content: Pixels, scroll: number, width: number, chrome: Chrome = {}, first = 0): Pixels {
  const { top = 0, bottom = 0 } = chrome;
  const shot = blank(width, top + content.height + bottom);
  for (let y = 0; y < content.height; y++) {
    const [from, to] = [y * content.width, (top + y) * width];
    shot.data.set(content.data.subarray((from + scroll) * 4, (from + Math.min(content.width, scroll + width)) * 4), to * 4);
    shot.data.set(content.data.subarray(from * 4, (from + first) * 4), to * 4);
  }
  return drawBars(shot, chrome);
}

/** A table with other text in every cell. The first column is as wide as the others. */
export function sheet(seed: number, columns: number, rows: number, cell = 110): Pixels {
  const rand = random(seed);
  const image = blank(columns * cell, rows * 34);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      if (y === 0 || x === 0) fill(image, x * cell, y * 34, cell, 34, [238, 241, 245]);
      line(image, rand, x * cell + 10, y * 34 + 10, 40 + rand() * (cell - 55));
      fill(image, (x + 1) * cell - 1, y * 34, 1, 34, [215, 220, 226]);
    }
    fill(image, 0, (y + 1) * 34 - 1, image.width, 1, [215, 220, 226]);
  }
  return image;
}

function drawBars(shot: Pixels, { top = 0, bottom = 0, clock = 0, keyboard = false }: Chrome): Pixels {
  const { width, height } = shot;
  if (top) {
    fill(shot, 0, 0, width, top, [245, 245, 248]);
    line(shot, random(1000 + clock), 10, 5, 40, 10);
    line(shot, random(77), width / 2 - 50, Math.max(18, top - 24), 100, 14);
    fill(shot, 0, top - 1, width, 1, [200, 200, 205]);
  }
  if (bottom) {
    fill(shot, 0, height - bottom, width, bottom, [250, 250, 250]);
    fill(shot, 0, height - bottom, width, 1, [200, 200, 205]);
    for (let n = 0; n < 4; n++) line(shot, random(90 + n), 20 + n * (width / 4), height - bottom + 14, 30, 14);
    for (let y = height - bottom + 44; keyboard && y < height - 40; y += 46) {
      for (let x = 6; x < width - 28; x += 32) {
        fill(shot, x, y, 27, 38, [214, 217, 222]);
        line(shot, random(x * 7 + y), x + 6, y + 12, 24, 14);
      }
    }
  }
  return shot;
}

/** Lays see-through bars over both ends: what is below them is faint and blurred. */
export function glass(shot: Pixels, top: number, bottom: number): Pixels {
  const { width, height, data } = shot;
  const out = new Uint8ClampedArray(data);
  for (let y = 0; y < height; y++) {
    if (y >= top && y < height - bottom) continue;
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let d = -8; d <= 8; d++) sum += data[(Math.max(0, Math.min(height - 1, y + d)) * width + x) * 4 + c];
        out[(y * width + x) * 4 + c] = 0.45 * (sum / 17) + 0.55 * 235;
      }
    }
  }
  const glazed = { width, height, data: out };
  line(glazed, random(5), 30, 30, 90, 14);
  line(glazed, random(6), 40, height - bottom + 30, 220, 14);
  return glazed;
}

/** Changes every channel by up to `amount`, like a lossy format does. */
export function withNoise(image: Pixels, seed: number, amount: number): Pixels {
  const rand = random(seed);
  const data = new Uint8ClampedArray(image.data);
  for (let i = 0; i < data.length; i++) if (i % 4 !== 3) data[i] += Math.round((rand() * 2 - 1) * amount);
  return { width: image.width, height: image.height, data };
}

export interface Beside {
  left?: number;
  right?: number;
  /** Which entry of the menu is highlighted. */
  now?: number;
  /** Rows by which the right column has been scrolled. */
  moved?: number;
  /** Without colours and lines of their own, the columns are nothing but text beside the page. */
  plain?: boolean;
}

/** What a computer shows when the page is scrolled to `scroll`: a menu at the left and more links at the right, which stay where they are. */
export function desktop(content: Pixels, scroll: number, height: number, { left = 0, right = 0, now = 0, moved = 0, plain = false }: Beside = {}): Pixels {
  const width = left + content.width + right;
  const shot = blank(width, height);
  for (let y = 0; y < height && scroll + y < content.height; y++) shot.data.set(content.data.subarray((scroll + y) * content.width * 4, (scroll + y + 1) * content.width * 4), (y * width + left) * 4);
  if (left) {
    if (!plain) fill(shot, 0, 0, left, height, [243, 244, 247]);
    if (!plain) fill(shot, 0, 12 + now * 34, left - 1, 30, [220, 228, 245]);
    for (let k = 0; k < 9; k++) line(shot, random(300 + k), 16, 20 + k * 34, left - 60, 14);
    if (!plain) fill(shot, left - 1, 0, 1, height, [205, 208, 214]);
  }
  if (right) {
    if (!plain) fill(shot, width - right, 0, right, height, [250, 250, 251]);
    for (let k = 0; k < 30; k++) line(shot, random(400 + k), width - right + 16, 24 + k * 40 - moved, right - 40, 14);
    if (!plain) fill(shot, width - right, 0, 1, height, [215, 218, 222]);
  }
  return shot;
}
