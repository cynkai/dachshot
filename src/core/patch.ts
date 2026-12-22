import type { Rect } from './plan.ts';
import type { Pixels } from './types.ts';

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type Component = Box & { filled: number };

/** Edge strengths that are tried in turn: the usual one, one for noisy photos of text, one for faint things. */
const EDGES = [18, 34, 8];

/** Height of an ordinary letter that is not a small one, as a part of the width of a phone. */
const LETTER = 12.5 / 390;

/** Whether a screenshot is so tall that only a phone can have made it. */
export const isPhone = ({ width, height }: { width: number; height: number }): boolean => height > width / 0.6;

/**
 * How wide a phone would be on which things have the same size as here. On a phone, that is the width
 * of the screenshot. A computer or a tablet can have any width, but text is about as large on all of
 * them. So this looks at the letters: shapes that stand next to others of their kind on one line.
 */
export function phoneWidth(image: Pixels): number {
  const { width, height } = image;
  if (isPhone(image)) return width;
  const boxes = components(busyCells(luminance(image, 0, height), width, 1, width, height, 30), width, height)
    .filter((b) => tall(b) >= 5 && tall(b) <= width * 0.05 && wide(b) <= tall(b) * 2 && wide(b) >= tall(b) * 0.15)
    .sort((a, b) => a.y1 - b.y1 || a.x0 - b.x0);
  const heights: number[] = [];
  boxes.forEach((a, k) => {
    for (let n = k + 1; n < boxes.length && boxes[n].y1 - a.y1 <= tall(a) * 0.1; n++) {
      const b = boxes[n];
      const gap = Math.max(b.x0 - a.x1, a.x0 - b.x1);
      if (gap < 0 || gap > tall(a) * 0.6 || tall(b) > tall(a) * 1.7 || tall(a) > tall(b) * 1.7) continue;
      heights.push(tall(a), tall(b));
      break;
    }
  });
  // Something that is wider than tall is no phone, unless a piece of it was cut out.
  if (heights.length < (width > height ? 8 : 16)) return width;
  heights.sort((a, b) => a - b);
  return Math.min(width, heights[Math.floor(heights.length * 0.7)] / LETTER);
}

/** What several screenshots say about that together. Large letters in a photo can make a single one seem to be larger than it is, but hardly anything makes it seem smaller. */
export function commonPhoneWidth(widths: number[]): number {
  return [...widths].sort((a, b) => a - b)[Math.floor((widths.length - 1) / 3)];
}

/**
 * Works out what a person means when they tap at a point: a line of text, a profile picture, a
 * bubble or a photo. Returns null when there is nothing near.
 */
export function pick(image: Pixels, x: number, y: number, phone = image.width): Rect | null {
  const { width, height } = image;
  const cell = Math.max(1, Math.round(phone / 540));
  const top = Math.max(0, Math.round(y - phone * 0.6));
  const bottom = Math.min(height, Math.round(y + phone * 0.6));
  const brightness = luminance(image, top, bottom);
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil((bottom - top) / cell);
  let fallback: Box | null = null;
  for (const edge of EDGES) {
    const boxes = components(busyCells(brightness, width, cell, cols, rows, edge), cols, rows);
    const found = choose(boxes, cols, phone / cell, x / cell, (y - top) / cell);
    if (!found) continue;
    if (found.sure) return beginning(image, toRect(found.box, found.pad), x);
    fallback ??= found.box;
  }
  return fallback && toRect(fallback, 1);

  function toRect(box: Box, pad: number): Rect {
    const x0 = Math.max(0, (box.x0 - pad) * cell);
    const y0 = Math.max(0, top + (box.y0 - pad) * cell);
    return { x: x0, y: y0, w: Math.min(width, (box.x1 + pad) * cell) - x0, h: Math.min(height, top + (box.y1 + pad) * cell) - y0 };
  }
}

/**
 * A line can begin with a name and go on in another colour, for example with the time. Returns only
 * the beginning if that is what was tapped, and otherwise all of it.
 */
function beginning({ width, data }: Pixels, line: Rect, x: number): Rect {
  const { h, w } = line;
  // A picture is no line.
  if (w < h * 1.8) return line;
  const at = (col: number, row: number): number => ((line.y + row) * width + line.x + col) * 4;
  const ground = [0, 1, 2].map((c) => {
    const counts = new Uint32Array(256);
    for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) counts[data[at(col, row) + c]]++;
    return counts.indexOf(Math.max(...counts));
  });
  const away = (a: ArrayLike<number>, b: ArrayLike<number>, from = 0): number => Math.hypot(a[from] - b[0], a[from + 1] - b[1], a[from + 2] - b[2]);
  const columns = Array.from({ length: w }, (_, col) => Math.max(...Array.from({ length: h }, (__, row) => away(data, ground, at(col, row)))));
  const faint = Math.max(...columns) * 0.2;
  /** Words, each with the colour of its strokes. Their edges are mixed with the ground. */
  const words: { from: number; to: number; colour: number[]; count: number }[] = [];
  for (let col = 0; col < w; col++) {
    if (columns[col] <= faint) continue;
    const last = words[words.length - 1];
    if (last && col - last.to < Math.max(2, h * 0.14)) last.to = col + 1;
    else words.push({ from: col, to: col + 1, colour: [0, 0, 0], count: 0 });
  }
  for (const word of words) {
    const most = Math.max(...columns.slice(word.from, word.to));
    for (let col = word.from; col < word.to; col++) {
      for (let row = 0; row < h; row++) {
        const p = at(col, row);
        if (away(data, ground, p) < most * 0.75) continue;
        for (let c = 0; c < 3; c++) word.colour[c] += data[p + c];
        word.count++;
      }
    }
  }
  const mean = (list: typeof words): number[] => {
    const count = list.reduce((sum, word) => sum + word.count, 0);
    return [0, 1, 2].map((c) => list.reduce((sum, word) => sum + word.colour[c], 0) / Math.max(1, count));
  };
  let best = { at: 0, score: 0 };
  for (let k = 1; k < words.length; k++) {
    const [first, rest] = [mean(words.slice(0, k)), mean(words.slice(k))];
    const score = away(first, rest) / Math.max(away(first, ground), away(rest, ground));
    if (score > best.score) best = { at: k, score };
  }
  // A single picture at the end, such as a smiling face, belongs to the words before it.
  if (best.score < 0.3 || words[words.length - 1].to - words[best.at].from < h * 1.3) return line;
  const [end, next] = [words[best.at - 1].to, words[best.at].from];
  if (x - line.x > (end + next) / 2) return line;
  return { ...line, w: Math.min(w, end + Math.round(Math.min((next - end) / 2, h * 0.15))) };
}

/** All sizes are measured by the width of a phone, given in cells like everything else. */
function choose(boxes: Component[], cols: number, phone: number, x: number, y: number): { box: Box; pad: number; sure: boolean } | null {
  const usable = boxes.filter((b) => wide(b) <= cols * 0.94 && tall(b) <= phone * 1.1);
  const around = usable.filter((b) => x >= b.x0 && x < b.x1 && y >= b.y0 && y < b.y1).sort((p, q) => area(p) - area(q));
  // A small round or square outline is a profile picture, whatever is drawn inside it.
  const isBadge = (b: Box): boolean => wide(b) > phone * 0.05 && wide(b) < phone * 0.22 && wide(b) / tall(b) > 0.8 && wide(b) / tall(b) < 1.25;
  const badge = around.find(isBadge);
  if (badge) return { box: badge, pad: 1, sure: true };

  let seed: Component | null = null;
  let nearest = phone * 0.05;
  for (const b of usable) {
    // The outline of a bubble surrounds its text. It is only meant when the tap is close to it.
    const hollow = b.filled < 0.12 && around.includes(b);
    const distance = hollow ? Math.min(x - b.x0, b.x1 - x, y - b.y0, b.y1 - y) : outside(b, x, y);
    if (distance < nearest || (distance === nearest && seed && area(b) < area(seed))) {
      nearest = distance;
      seed = b;
    }
  }
  const tallest = phone * 0.07;
  if (seed && tall(seed) <= tallest) {
    // Nothing in the picture next to a name is a part of the name. Two letters that touch are not as tall as a picture.
    const badges = usable.filter((b) => isBadge(b) && tall(b) > phone * 0.065);
    const letters = usable.filter((b) => !badges.some((o) => b.x0 >= o.x0 && b.x1 <= o.x1 && b.y0 >= o.y0 && b.y1 <= o.y1));
    const line = growLine(seed, letters, tallest);
    if (line) return { box: line, pad: Math.max(1, Math.round(tall(line) * 0.12)), sure: true };
  }
  const box = seed && tall(seed) > tallest ? seed : around[0];
  return box ? { box, pad: 1, sure: false } : null;
}

/** Adds the other letters and words of a line, starting from one letter. Gives up if it is no line. */
function growLine(start: Box, boxes: Box[], tallest: number): Box | null {
  const box = { ...start };
  const left = new Set(boxes);
  let letter = tall(start);
  for (let changed = true; changed; ) {
    changed = false;
    const h = tall(box);
    const gapX = Math.max(tallest * 0.22, h * 0.85);
    const gapY = h * 0.12;
    for (const b of left) {
      // The first one can be a flat stroke in the middle of a letter.
      if (tall(b) > Math.max(h * 1.6, tallest * 0.6)) continue;
      const near = b.x0 < box.x1 + gapX && b.x1 > box.x0 - gapX && b.y0 < box.y1 + gapY && b.y1 > box.y0 - gapY;
      if (!near) continue;
      // Once there is a whole letter, neither a speck nor the edge of a bubble above or below it is a part of the line.
      if (h >= 8 && (Math.max(wide(b), tall(b)) <= Math.max(2, h * 0.14) || (tall(b) < h * 0.3 && (b.y0 >= box.y1 || b.y1 <= box.y0)))) continue;
      left.delete(b);
      letter = Math.max(letter, tall(b));
      if (b.x0 >= box.x0 && b.x1 <= box.x1 && b.y0 >= box.y0 && b.y1 <= box.y1) continue;
      box.x0 = Math.min(box.x0, b.x0);
      box.y0 = Math.min(box.y0, b.y0);
      box.x1 = Math.max(box.x1, b.x1);
      box.y1 = Math.max(box.y1, b.y1);
      if (tall(box) > tallest) return null;
      changed = true;
    }
  }
  // Traces of compression between two lines can connect them. No line is much taller than its tallest letter.
  return tall(box) > letter * 1.4 ? null : box;
}

export function luminance({ width, data }: Pixels, top: number, bottom: number): Uint8Array {
  const out = new Uint8Array(width * (bottom - top));
  for (let i = 0, p = top * width * 4; i < out.length; i++, p += 4) out[i] = (19595 * data[p] + 38470 * data[p + 1] + 7471 * data[p + 2] + 32768) >>> 16;
  return out;
}

export function busyCells(brightness: Uint8Array, width: number, cell: number, cols: number, rows: number, edge: number): Uint8Array {
  const busy = new Uint8Array(cols * rows);
  const height = brightness.length / width;
  for (let y = 0; y < height - 1; y++) {
    const row = Math.floor(y / cell) * cols;
    for (let x = 0; x < width - 1; x++) {
      const i = y * width + x;
      const gx = brightness[i + 1] - brightness[i];
      const gy = brightness[i + width] - brightness[i];
      if (gx > edge || gx < -edge || gy > edge || gy < -edge) busy[row + Math.floor(x / cell)] = 1;
    }
  }
  return busy;
}

export function components(busy: Uint8Array, cols: number, rows: number): Component[] {
  return areasOf(busy, 1, cols, rows, 1).map(({ x0, y0, x1, y1, count }) => ({ x0, y0, x1, y1, filled: count / ((x1 - x0) * (y1 - y0)) }));
}

/** Cells that touch each other: where they are, how many there are, and in which parts of the rows, each with its first cell and the one after its last. */
export interface Area extends Box {
  count: number;
  runs: number[];
}

/**
 * Puts all cells together that have the same value and touch each other, in the order in which they
 * begin. With a reach of 1, a corner is enough. This goes from row to row instead of from cell to cell,
 * because most of a screenshot is empty.
 */
export function areasOf(cells: Uint8Array, value: 0 | 1, cols: number, rows: number, reach: 0 | 1): Area[] {
  const from: number[] = [];
  const to: number[] = [];
  const parent: number[] = [];
  const rootOf = (k: number): number => {
    while (parent[k] !== k) k = parent[k] = parent[parent[k]];
    return k;
  };
  let before = 0;
  for (let y = 0; y < rows; y++) {
    const first = from.length;
    const end = (y + 1) * cols;
    let above = before;
    for (let i = y * cols; i < end; i++) {
      if (cells[i] !== value) continue;
      const start = i;
      while (i < end && cells[i] === value) i++;
      const k = from.length;
      from.push(start);
      to.push(i);
      parent.push(k);
      while (above < first && to[above] + cols <= start - reach) above++;
      for (let n = above; n < first && from[n] + cols < i + reach; n++) {
        const p = rootOf(n);
        const q = rootOf(k);
        if (p < q) parent[q] = p;
        else parent[p] = q;
      }
    }
    before = first;
  }
  const areas: Area[] = [];
  const places = new Int32Array(from.length).fill(-1);
  for (let k = 0; k < from.length; k++) {
    const root = rootOf(k);
    const y = Math.floor(from[k] / cols);
    const x0 = from[k] - y * cols;
    const x1 = to[k] - y * cols;
    if (places[root] < 0) {
      places[root] = areas.length;
      areas.push({ x0, x1, y0: y, y1: y + 1, count: 0, runs: [] });
    }
    const area = areas[places[root]];
    if (x0 < area.x0) area.x0 = x0;
    if (x1 > area.x1) area.x1 = x1;
    area.y1 = y + 1;
    area.count += x1 - x0;
    area.runs.push(from[k], to[k]);
  }
  return areas;
}

function outside(b: Box, x: number, y: number): number {
  return Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
}

export function wide(b: Box): number {
  return b.x1 - b.x0;
}

export function tall(b: Box): number {
  return b.y1 - b.y0;
}

function area(b: Box): number {
  return wide(b) * tall(b);
}

interface Part extends Box {
  /** Contrast: the sum of squared differences to the average colour. */
  energy: number;
}

/** A piece of a screenshot that is searched for elsewhere. */
export interface Patch {
  /** The part that gets hidden, relative to the part that is compared. */
  inner: Rect;
  w: number;
  h: number;
  /** Smoothed colours, three values per pixel. */
  rgb: Float32Array;
  /** The patch is compared in parts about as wide as one letter, so that one different letter shows. */
  parts: Part[];
  /** A few telling pixels that are checked first. */
  anchors: { x: number; y: number; v: number }[];
  /** How far an anchor may be off. */
  slack: number;
}

/** Share of a letter that may differ. The same name in a resized or compressed picture stays below. */
export const DIFFERENCE = 0.12;

/** Cuts a patch out. Returns null when it is too plain to be recognised elsewhere. */
export function makePatch(image: Pixels, rect: Rect): Patch | null {
  if (rect.w < 4 || rect.h < 4) return null;
  // The empty space beside a name belongs to it: without that, "Kim" would also be found in "Kimberly".
  const { x, y, w, h } = withMargin(image, rect);
  const rgb = new Float32Array(w * h * 3);
  const { width, height, data } = image;
  for (let row = 0; row < h; row++) {
    const above = y + row > 0 ? -width * 4 : 0;
    const below = y + row < height - 1 ? width * 4 : 0;
    for (let col = 0; col < w; col++) {
      const p = ((y + row) * width + x + col) * 4;
      for (let c = 0; c < 3; c++) rgb[(row * w + col) * 3 + c] = (data[p + c + above] + 2 * data[p + c] + data[p + c + below]) / 4;
    }
  }
  const mean = average(rgb, w, { x0: 0, x1: w, y0: 0, y1: h });
  const count = Math.max(1, Math.round(w / (h * 0.9)));
  const parts = Array.from({ length: count }, (_, k): Part => {
    const box = { x0: Math.ceil((k * w) / count), x1: Math.ceil(((k + 1) * w) / count), y0: 0, y1: h };
    return { ...box, energy: energy(rgb, w, box, mean) };
  });
  const total = parts.reduce((sum, part) => sum + part.energy, 0);
  // Too plain: less than the contrast of a single small letter.
  if (total < 150 * 40 * 40) return null;
  // Empty parts would make every speck look like a big difference.
  for (const part of parts) part.energy = Math.max(part.energy, (total / count) * 0.6);
  if (rect.w < rect.h * 1.3) {
    // Profile pictures of two people can be the same but for the initial in the middle.
    const side = (from: number, length: number): [number, number] => [Math.round(from + length * 0.2), Math.round(from + length * 0.8)];
    const [x0, x1] = side(rect.x - x, rect.w);
    const [y0, y1] = side(0, h);
    const box = { x0, x1, y0, y1 };
    parts.push({ ...box, energy: Math.max(energy(rgb, w, box, average(rgb, w, box)), area(box) * 3 * 20 * 20) });
  }

  const light = new Float32Array(w * h);
  for (let i = 0; i < light.length; i++) light[i] = brightness(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
  const middle = brightness(mean[0], mean[1], mean[2]);
  const order = Array.from({ length: w * h }, (_, i) => i).sort((p, q) => Math.abs(light[q] - middle) - Math.abs(light[p] - middle));
  // Light and dark ones take turns. With light ones alone, every empty light area would pass the first check.
  const bright = spread(order.filter((i) => light[i] > middle), w, h);
  const dark = spread(order.filter((i) => light[i] <= middle), w, h);
  const anchors = [0, 1, 2, 3, 4].flatMap((k) => [bright[k], dark[k]]).filter((i) => i !== undefined);
  const contrast = Math.abs(light[order[0]] - middle);
  return {
    inner: { x: rect.x - x, y: rect.y - y, w: rect.w, h: rect.h },
    w,
    h,
    rgb,
    parts,
    anchors: anchors.map((i) => ({ x: i % w, y: Math.floor(i / w), v: light[i] })),
    slack: Math.max(12, Math.min(52, contrast * 0.4)),
  };
}

function average(rgb: Float32Array, w: number, box: Box): number[] {
  const sum = [0, 0, 0];
  for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) for (let c = 0; c < 3; c++) sum[c] += rgb[(y * w + x) * 3 + c];
  return sum.map((v) => v / area(box));
}

function energy(rgb: Float32Array, w: number, box: Box, mean: number[]): number {
  let sum = 0;
  for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) for (let c = 0; c < 3; c++) sum += (rgb[(y * w + x) * 3 + c] - mean[c]) ** 2;
  return sum;
}

/** Takes up to five of the first quarter of the given pixels, as far apart as possible. */
function spread(pixels: number[], w: number, h: number): number[] {
  const taken: number[] = [];
  const apart = (p: number, q: number): number => Math.hypot((p % w) - (q % w), Math.floor(p / w) - Math.floor(q / w));
  for (let spacing = Math.max(w, h) / 3; taken.length < 5 && spacing > 0.7; spacing /= 2) {
    for (let k = 0; k < pixels.length * 0.25 && taken.length < 5; k++) if (taken.every((p) => apart(p, pixels[k]) >= spacing)) taken.push(pixels[k]);
  }
  return taken;
}

function brightness(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Widens a rectangle to both sides by up to half its height, as long as nothing is drawn there. */
function withMargin(image: Pixels, rect: Rect): Rect {
  const { width, data } = image;
  const most = Math.round(Math.min(rect.h, rect.w) * 0.5);
  const plain = (x: number): boolean => {
    if (x < 0 || x >= width) return false;
    let lo = 255;
    let hi = 0;
    for (let row = 0; row < rect.h; row++) {
      const v = data[((rect.y + row) * width + x) * 4 + 1];
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    return hi - lo < 24;
  };
  let left = 0;
  let right = 0;
  while (left < most && plain(rect.x - left - 1)) left++;
  while (right < most && plain(rect.x + rect.w + right)) right++;
  return { x: rect.x - left, y: rect.y, w: rect.w + left + right, h: rect.h };
}

/** A screenshot prepared for searching: colours averaged with the pixels above and below, and their brightness. */
export interface Searchable {
  width: number;
  height: number;
  rgb: Uint8Array;
  light: Uint8Array;
}

export function searchable({ width, height, data }: Pixels): Searchable {
  const rgb = new Uint8Array(width * height * 3);
  const light = new Uint8Array(width * height);
  for (let y = 0, i = 0, o = 0; y < height; y++) {
    const above = y > 0 ? -width * 4 : 0;
    const below = y < height - 1 ? width * 4 : 0;
    for (let x = 0; x < width; x++, i++, o += 3) {
      const p = i * 4;
      const r = (data[p + above] + 2 * data[p] + data[p + below] + 2) >> 2;
      const g = (data[p + 1 + above] + 2 * data[p + 1] + data[p + 1 + below] + 2) >> 2;
      const b = (data[p + 2 + above] + 2 * data[p + 2] + data[p + 2 + below] + 2) >> 2;
      rgb[o] = r;
      rgb[o + 1] = g;
      rgb[o + 2] = b;
      light[i] = (77 * r + 150 * g + 29 * b + 128) >> 8;
    }
  }
  return { width, height, rgb, light };
}

/** Finds every place on a screenshot that shows the same thing as the patch. */
export function findSame(image: Searchable, patch: Patch): Rect[] {
  const { width, height, light } = image;
  const { w, h, slack, inner } = patch;
  const at = patch.anchors.map((a) => a.y * width + a.x);
  const lo = patch.anchors.map((a) => a.v - slack);
  const hi = patch.anchors.map((a) => a.v + slack);
  const count = at.length;
  const misses = count >= 8 ? 1 : 0;
  const hits: { x: number; y: number; difference: number }[] = [];
  for (let y = 0; y + h <= height; y++) {
    for (let x = 0, i = y * width; x + w <= width; x++, i++) {
      let missed = 0;
      for (let k = 0; k < count && missed <= misses; k++) {
        const v = light[i + at[k]];
        if (v < lo[k] || v > hi[k]) missed++;
      }
      if (missed > misses) continue;
      const difference = compare(image, patch, x, y, DIFFERENCE);
      if (difference < DIFFERENCE) hits.push({ x, y, difference });
    }
  }
  hits.sort((p, q) => p.difference - q.difference);
  const kept: typeof hits = [];
  for (const hit of hits) if (!kept.some((k) => Math.abs(k.x - hit.x) < w * 0.5 && Math.abs(k.y - hit.y) < h * 0.5)) kept.push(hit);
  return kept
    .filter(({ x, y }) => !hasOtherLetter(image, patch, x, y))
    .sort((p, q) => p.y - q.y || p.x - q.x)
    .map(({ x, y }) => ({ x: x + inner.x, y: y + inner.y, w: inner.w, h: inner.h }));
}

/** The upper or the lower rows of something, of which a bar may cover the others. */
export interface Rest {
  patch: Patch;
  rows: number;
  isUpper: boolean;
}

/** What to look for next to a bar: the upper and the lower part of a rectangle, first the largest ones. With less than that, nobody could read a name. */
export function restsOf(image: Pixels, rect: Rect): Rest[] {
  return [0.8, 0.6, 0.4].flatMap((share) => {
    const rows = Math.round(rect.h * share);
    return [true, false].flatMap((isUpper): Rest[] => {
      const patch = makePatch(image, { ...rect, h: rows, y: isUpper ? rect.y : rect.y + rect.h - rows });
      return patch ? [{ patch, rows, isUpper }] : [];
    });
  });
}

/** Finds what goes on below one of the bars, at the same distance from the side as `rect`. The bars end at the row `from` and begin at `to`. */
export function findRests(image: Searchable, rests: Rest[], { x, w, h }: Rect, from: number, to: number): Rect[] {
  // Compression mixes the last rows with the bar.
  const blur = Math.max(1, Math.round(h * 0.06));
  return [true, false].flatMap((isUpper) => {
    let best = { difference: DIFFERENCE, seen: 0 };
    for (let seen = h - 1; seen > 0; seen--) {
      const rest = rests.find((one) => one.isUpper === isUpper && one.rows <= seen - blur);
      if (!rest) continue;
      const y = isUpper ? to - seen : from + seen - rest.rows;
      for (let left = x - rest.patch.inner.x - 1; left <= x - rest.patch.inner.x + 1; left++) {
        if (y < 0 || left < 0 || y + rest.rows > image.height || left + rest.patch.w > image.width) continue;
        const difference = compare(image, rest.patch, left, y, best.difference);
        if (difference < best.difference) best = { difference, seen };
      }
    }
    return best.seen > 0 ? [{ x, w, y: isUpper ? to - best.seen : from, h: best.seen }] : [];
  });
}

/**
 * Whether one letter differs far more than all others. Letters of a few pixels can differ in a single
 * short stroke, which is not much. But compression spoils all letters alike, and does not pick one.
 */
function hasOtherLetter(image: Searchable, { rgb, w, inner }: Patch, x: number, y: number): boolean {
  const letter = Math.max(4, Math.round(inner.h * 0.75));
  if (inner.w < letter * 1.5) return false;
  const mean = average(rgb, w, { x0: inner.x, x1: inner.x + inner.w, y0: inner.y, y1: inner.y + inner.h });
  const stride = image.width * 3;
  /** For every column: how much is written there, and how much of it differs. A scaled picture can put the same text between two rows. */
  const ink = new Float64Array(inner.w);
  const apart = [0, -stride, stride].map(() => new Float64Array(inner.w));
  for (let row = Math.max(inner.y, 1 - y); row < inner.y + inner.h && y + row < image.height - 1; row++) {
    for (let col = 0; col < inner.w; col++) {
      const [p, q] = [(y + row) * stride + (x + inner.x + col) * 3, (row * w + inner.x + col) * 3];
      for (let c = 0; c < 3; c++) {
        const v = rgb[q + c];
        const here = image.rgb[p + c];
        ink[col] += (v - mean[c]) ** 2;
        apart[0][col] += (here - v) ** 2;
        apart[1][col] += ((here + image.rgb[p + c - stride]) / 2 - v) ** 2;
        apart[2][col] += ((here + image.rgb[p + c + stride]) / 2 - v) ** 2;
      }
    }
  }
  const sum = (list: Float64Array, from = 0, to = list.length): number => list.subarray(from, to).reduce((a, b) => a + b, 0);
  const [difference] = apart.sort((a, b) => sum(a) - sum(b));
  const [all, written] = [sum(difference), sum(ink)];
  let [most, rest] = [0, 0];
  for (let from = 0; from + letter <= inner.w; from++) {
    const [own, own2] = [sum(difference, from, from + letter), sum(ink, from, from + letter)];
    const share = own / Math.max(own2, ((written * letter) / inner.w) * 0.6);
    if (share > most) [most, rest] = [share, (all - own) / Math.max(1, written - own2)];
  }
  return most > 0.03 && most > 6 * Math.max(rest, 0.006);
}

/**
 * How much the patch differs at a position: 0 for identical, judged by the letter that fits worst.
 * Returns 1 as soon as any letter differs by more than `limit`. A scaled picture can put the same
 * text between two pixel rows, so positions half a row up and down are tried as well.
 */
export function compare(image: Searchable, patch: Patch, x: number, y: number, limit = 1): number {
  const { w, h, rgb } = patch;
  const step = w * h > 12000 ? 2 : 1;
  const stride = image.width * 3;
  const data = image.rgb;
  let worst = [0, 0, 0];
  for (const { x0, x1, y0, y1, energy } of patch.parts) {
    const scale = (step * step) / energy;
    let same = 0;
    let higher = 0;
    let lower = 0;
    for (let row = y0; row < y1; row += step) {
      const above = y + row > 0 ? -stride : 0;
      const below = y + row < image.height - 1 ? stride : 0;
      let p = (y + row) * stride + (x + x0) * 3;
      let q = (row * w + x0) * 3;
      for (let col = x0; col < x1; col += step, p += step * 3, q += step * 3) {
        for (let c = 0; c < 3; c++) {
          const v = rgb[q + c];
          const here = data[p + c];
          const d = here - v;
          const u = (here + data[p + c + above]) / 2 - v;
          const l = (here + data[p + c + below]) / 2 - v;
          same += d * d;
          higher += u * u;
          lower += l * l;
        }
      }
      if (Math.min(same, higher, lower) * scale > limit) return 1;
    }
    worst = [Math.max(worst[0], same * scale), Math.max(worst[1], higher * scale), Math.max(worst[2], lower * scale)];
    if (Math.min(...worst) > limit) return 1;
  }
  return Math.min(1, ...worst);
}
