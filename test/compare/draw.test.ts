import { describe, expect, test } from 'vitest';
import { type Change, findChanges } from '../../src/compare/changes.ts';
import { draw } from '../../src/compare/draw.ts';
import type { Pixels } from '../../src/core/types.ts';
import type { Rgb } from '../pictures.ts';
import { type Block, box, colorAt, page, text } from './page.ts';

const [RED, GREEN, BLUE, AMBER]: Rgb[] = [[214, 48, 49], [22, 143, 78], [44, 98, 214], [201, 123, 0]];
const NOTICE = box(37, [254, 243, 199]);
const PAGE: Block[] = Array.from({ length: 12 }, (_, k) => text(k, 3));
const before = page(PAGE);
const GUTTER = 16;

const drawn = (after: Pixels, scale = 1, from: Pixels = before): { image: Pixels; changes: Change[] } => {
  const found = findChanges(from, after, scale);
  return { image: draw(found, scale), changes: found.changes };
};
const isIt = (p: Rgb, q: Rgb): boolean => p.every((value, k) => Math.abs(value - q[k]) <= 1);
/** How many pixels in some columns have a colour. */
function count(image: Pixels, color: Rgb, from = 0, to = image.width): number {
  let n = 0;
  for (let y = 0; y < image.height; y++) for (let x = from; x < to; x++) if (isIt(colorAt(image, x, y), color)) n++;
  return n;
}
/** The rows in which a colour is. */
const rowsWith = (image: Pixels, color: Rgb, from = 0, to = image.width): number[] => Array.from({ length: image.height }, (_, y) => y).filter((y) => Array.from({ length: to - from }, (_, k) => from + k).some((x) => isIt(colorAt(image, x, y), color)));

test('both pages are beside each other, with what is the same at the same height', () => {
  const { image } = drawn(page([...PAGE.slice(0, 2), NOTICE, ...PAGE.slice(2)]));
  expect(image.width).toBe(400 + GUTTER + 400);
  // The line above it and the one below it stand at the same height on both sides.
  const inkAt = (from: number): string => Array.from({ length: image.height }, (_, y) => (Array.from({ length: 300 }, (_, x) => colorAt(image, from + 20 + x, y)).some(([r]) => r < 200) ? '#' : '.')).join('');
  const [left, right] = [inkAt(0), inkAt(416)];
  const [notice] = rowsWith(image, GREEN, 416);
  expect(left.slice(0, notice - 24)).toBe(right.slice(0, notice - 24));
  expect(left.slice(notice + 70)).toBe(right.slice(notice + 70));
});

test('what is new has a green frame, what is gone a red one', () => {
  const after = page([...PAGE.slice(0, 2), NOTICE, ...PAGE.slice(2)]);
  const [added, removed] = [drawn(after).image, drawn(before, 1, after).image];
  expect([count(added, GREEN, 0, 400), count(added, RED)]).toEqual([0, 0]);
  expect(count(added, GREEN, 416)).toBeGreaterThan(2 * 2 * (360 + 37));
  expect([count(removed, RED, 416), count(removed, GREEN)]).toEqual([0, 0]);
  expect(count(removed, RED, 0, 400)).toBeGreaterThan(2 * 2 * (360 + 37));
});

test('what has become something else has both', () => {
  const { image } = drawn(page([...PAGE.slice(0, 2), text(40, 3), ...PAGE.slice(3)]));
  expect(count(image, RED, 0, 400)).toBeGreaterThan(500);
  expect(count(image, GREEN, 416)).toBeGreaterThan(500);
});

test('what has moved is blue, and more room is amber', () => {
  const card = box(60, [30, 90, 200], { width: 120 });
  const aside = box(60, [30, 90, 200], { x: 220, width: 120 });
  const moved = drawn(page([PAGE[0], aside, ...PAGE.slice(1)]), 1, page([PAGE[0], card, ...PAGE.slice(1)]));
  expect(moved.changes.map(({ kind }) => kind)).toEqual(['moved']);
  expect(count(moved.image, BLUE, 0, 400)).toBeGreaterThan(300);
  expect(count(moved.image, BLUE, 416)).toBeGreaterThan(300);
  const space = drawn(page([...PAGE.slice(0, 2), { ...PAGE[2], height: PAGE[2].height + 9 }, ...PAGE.slice(3)]));
  expect(space.changes.map(({ kind }) => kind)).toEqual(['space']);
  expect(count(space.image, AMBER, 416)).toBeGreaterThan(300);
});

describe('what is the same', () => {
  const after = page([...PAGE.slice(0, 2), NOTICE, ...PAGE.slice(2)]);
  const { image } = drawn(after);

  test('is pale, and what is not has its own colours', () => {
    const { tops } = after;
    const top = rowsWith(image, GREEN, 416)[0];
    // Somewhere in the notice, below the colour that is laid over it.
    const [r, g, b] = colorAt(image, 416 + 200, top + 40);
    expect([r > 190, g > 200, b > 150, b < 200]).toEqual([true, true, true, true]);
    const darkest = (from: number, to: number): number => Math.min(...Array.from({ length: (to - from) * 300 }, (_, k) => colorAt(image, 416 + 20 + (k % 300), from + Math.floor(k / 300))[0]));
    expect(darkest(Math.max(0, top - 50), top - 26)).toBeGreaterThan(120);
    expect(tops).toHaveLength(13);
  });

  test('is left out where it is far away from everything else', () => {
    expect(image.height).toBeLessThan(before.height / 2);
    // Where the jagged line is, there is something that is neither page.
    expect(drawn(page([NOTICE, ...PAGE])).image.height).toBeLessThan(300);
  });

  test('is not left out for a few rows', () => {
    const after = page([NOTICE, PAGE[0]]);
    expect(drawn(after, 1, page([PAGE[0]])).image.height).toBe(24 + after.height);
  });
});

test('where one page has nothing, there are stripes', () => {
  const { image } = drawn(page([...PAGE.slice(0, 2), NOTICE, ...PAGE.slice(2)]));
  const [plain, stripe]: Rgb[] = [[236, 240, 244], [226, 231, 237]];
  expect(count(image, plain, 0, 400)).toBe(53 * 200);
  expect(count(image, stripe, 0, 400)).toBe(53 * 200);
  expect(count(image, stripe, 416)).toBe(0);
});

test('frames have the number of the change, and numbers are not on top of each other', () => {
  const dots = (...at: number[]): Block => ({ height: 14, draw: (image, y) => { for (const x of at) box(14, [30, 90, 200], { x, width: 20 }).draw(image, y); } });
  const { image, changes } = drawn(page([PAGE[0], dots(40, 200, 340), ...PAGE.slice(1)]), 1, page([PAGE[0], dots(), ...PAGE.slice(1)]));
  expect(changes.length).toBeGreaterThan(1);
  const [first] = rowsWith(image, GREEN, 416);
  /** Columns of labels: long runs of green in the row where they begin to be as wide as they are. */
  const runs: number[] = [];
  for (let x = 416, n = 0; x <= image.width; x++) {
    if (x < image.width && isIt(colorAt(image, x, first + 3), GREEN)) n++;
    else if (n > 0) [runs[runs.length], n] = [n, 0];
  }
  expect(runs).toHaveLength(changes.length);
  for (const run of runs) expect(run).toBeGreaterThanOrEqual(16);
});

test('with two pixels for one of the page, everything is twice as large', () => {
  const twice = ({ width, height, data }: Pixels): Pixels => {
    const [px, out] = [new Uint32Array(data.slice().buffer), new Uint32Array(width * height * 4)];
    for (let y = 0; y < height * 2; y++) for (let x = 0; x < width * 2; x++) out[y * width * 2 + x] = px[(y >> 1) * width + (x >> 1)];
    return { width: width * 2, height: height * 2, data: new Uint8ClampedArray(out.buffer) };
  };
  const after = page([...PAGE.slice(0, 2), NOTICE, ...PAGE.slice(2)]);
  const [one, two] = [drawn(after).image, drawn(twice(after), 2, twice(before)).image];
  expect([two.width, two.height]).toEqual([one.width * 2, one.height * 2]);
  // The jagged line is the only thing that is not just larger.
  let other = 0;
  for (let y = 0; y < one.height; y += 3) for (let x = 0; x < one.width; x += 3) if (!colorAt(two, 2 * x, 2 * y).every((value, k) => Math.abs(value - colorAt(one, x, y)[k]) < 90)) other++;
  expect(other).toBeLessThan((one.width * one.height) / 9 / 50);
});

test('pages of different sizes are drawn as they are', () => {
  const wide = page([...PAGE.slice(0, 2), NOTICE, ...PAGE.slice(2)], { width: 440 });
  const { image } = drawn(wide);
  expect(image.width).toBe(400 + GUTTER + 440);
  expect(() => drawn(page([]), 1, page([NOTICE]))).not.toThrow();
});
