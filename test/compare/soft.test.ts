import { expect, test } from 'vitest';
import { Sheet } from '../../src/compare/sheet.ts';
import { apart, isPartRow, isRedrawn } from '../../src/compare/soft.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill, type Rgb } from '../pictures.ts';
import { colorAt, ink, packed, page, photo } from './page.ts';

/** How many pixels of a part of two pictures cannot be the same place, only drawn again. */
function odd(before: Pixels, after: Pixels, x: number, y: number, w: number, h: number): number {
  const sheet = new Sheet(before, after);
  let n = 0;
  for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) if (!isRedrawn(sheet.before, sheet.after, c, r, c, r)) n++;
  return n;
}
/** The same picture, stretched to another height, as a browser does it. */
function stretched(image: Pixels, more: number): Pixels {
  const out = blank(image.width, image.height + more);
  for (let y = 0; y < out.height; y++) {
    const from = Math.max(0, Math.min(image.height - 1.001, ((y + 0.5) * image.height) / out.height - 0.5));
    const [top, share] = [Math.floor(from), from % 1];
    for (let x = 0; x < image.width; x++) {
      const [p, q] = [colorAt(image, x, top), colorAt(image, x, top + 1)];
      fill(out, x, y, 1, 1, [0, 1, 2].map((k) => Math.round(p[k] * (1 - share) + q[k] * share)) as [number, number, number]);
    }
  }
  return out;
}
const PHOTO = page([photo(3, 120, { x: 0, width: 200 })], { room: 0, width: 200 });

test('colours are as far apart as the part of them that is furthest', () => {
  expect(apart(packed([10, 20, 30]), packed([10, 20, 30]))).toBe(0);
  expect(apart(packed([10, 20, 30]), packed([13, 11, 34]))).toBe(9);
  expect(apart(packed([0, 0, 255]), packed([0, 0, 0]))).toBe(255);
});

test('a picture that has become a pixel higher is still the same one', () => {
  expect(odd(PHOTO, stretched(PHOTO, 1), 4, 4, 190, 50)).toBe(0);
});

test('another picture is not', () => {
  const other = page([photo(4, 120, { x: 0, width: 200 })], { room: 0, width: 200 });
  expect(odd(PHOTO, other, 4, 4, 190, 110)).toBeGreaterThan(190 * 110 * 0.7);
});

test('something small in it is found', () => {
  const after = stretched(PHOTO, 1);
  fill(after, 60, 40, 5, 5, [250, 20, 20]);
  expect(odd(PHOTO, after, 50, 30, 25, 25)).toBeGreaterThanOrEqual(20);
});

test('an edge can be half a pixel further, but not three', () => {
  const edge = (at: number): Pixels => {
    const image = blank(60, 60);
    ink(image, 0, 0, at, 60, [20, 60, 140]);
    return image;
  };
  expect(odd(edge(30), edge(30.5), 10, 10, 40, 40)).toBe(0);
  expect(odd(edge(30), edge(33), 10, 10, 40, 40)).toBeGreaterThan(80);
});

test('at the end of a picture, what is there counts', () => {
  expect(odd(PHOTO, PHOTO, 0, 0, 200, 120)).toBe(0);
  const after = page([photo(3, 120, { x: 0, width: 200 })], { room: 0, width: 200 });
  fill(after, 199, 119, 1, 1, [0, 0, 0]);
  fill(PHOTO, 199, 119, 1, 1, [255, 255, 255]);
  expect(odd(PHOTO, after, 199, 119, 1, 1)).toBe(1);
});

test('the last row of a drawing can be covered in part, but a border is not that thin', () => {
  const [GREEN, PALE, GRAY]: Rgb[] = [[201, 220, 180], [219, 232, 214], [150, 160, 140]];
  /** Whether the row below a drawing can be a part of it, if there is nothing on the other picture. */
  const isPart = (scale: number, color: Rgb, { rows = 1, ground = [255, 255, 255] }: { rows?: number; ground?: Rgb } = {}): boolean => {
    const [before, after] = [0, rows].map((count) => {
      const image = blank(60, 60);
      fill(image, 0, 0, 60, 60, ground);
      fill(image, 0, 0, 60, 30, GREEN);
      fill(image, 0, 30, 60, count, color);
      return image;
    });
    const sheet = new Sheet(before, after);
    return isPartRow(sheet.after, 30 * 60 + 20, sheet.before, 30 * 60 + 20, scale);
  };
  expect([1, 1.5, 2, 3].map((scale) => isPart(scale, PALE))).toEqual([false, false, true, true]);
  // A line that is darker than what is on both sides of it, or thicker.
  expect(isPart(3, GRAY)).toBe(false);
  expect(isPart(3, PALE, { rows: 2 })).toBe(false);
  // One that stands between two areas that look nearly the same.
  expect(isPart(3, [205, 224, 186], { ground: [210, 228, 192] })).toBe(false);
});
