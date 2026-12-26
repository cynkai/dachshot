import { expect, test } from 'vitest';
import { GRID, rowsOf, type Samples, survey, WINDOW } from '../../src/compare/samples.ts';
import { Sheet, type Side } from '../../src/compare/sheet.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill } from '../pictures.ts';
import { gap, letters, page, photo, text } from './page.ts';

const side = (image: Pixels): Side => new Sheet(image, blank(1, 1)).before;
const listOf = ({ x, y, print, count }: Samples): [number, number, number][] => Array.from({ length: count }, (_, k) => [x[k], y[k], print[k]]);
/** How much there is to see in a box. */
function worthOf(image: Pixels, x: number, y: number, w: number, h: number): number {
  const { cols, sums } = survey(side(image)).worth;
  const at = (c: number, r: number): number => sums[(r / GRID) * (cols + 1) + c / GRID];
  return at(x + w, y + h) - at(x, y + h) - at(x + w, y) + at(x, y);
}
const WORDS = Array.from({ length: 8 }, (_, k) => letters(k, { count: 30 }));

test('the same windows are remembered wherever they are', () => {
  const [here, there] = [page(WORDS), page([gap(37), ...WORDS])].map((image) => listOf(survey(side(image)).samples));
  expect(here.length).toBeGreaterThan(20);
  expect(there.map(([x, y, print]) => [x, y - 53, print])).toEqual(here);
});

test('there is nothing to remember on a blank page', () => {
  const { samples, worth } = survey(side(blank(400, 300)));
  expect(samples.count).toBe(0);
  expect(worth.sums.at(-1)).toBe(0);
});

test('a window is remembered with all of its pixels', () => {
  const image = page(WORDS);
  const [[x, y]] = listOf(survey(side(image)).samples);
  const has = (): boolean => listOf(survey(side(image)).samples).some(([u, v]) => u === x && v === y);
  expect(has()).toBe(true);
  // One pixel more in the last corner of it, and it is another one.
  fill(image, x + WINDOW - 1, y + WINDOW - 1, 1, 1, [1, 2, 3]);
  expect(has()).toBe(false);
});

test('there can be more samples than were expected', () => {
  const { samples } = survey(side(page([photo(1, 1000, { x: 0, width: 1200 })], { width: 1200 })));
  expect(samples.count).toBeGreaterThan(1 << 14);
  expect(samples.x.length).toBeGreaterThanOrEqual(samples.count);
});

test('a photo is not worth more than a text because it has corners everywhere', () => {
  const [noise, words] = [page([photo(1, 100)]), page(WORDS)];
  expect(worthOf(noise, 40, 40, 80, 40)).toBeLessThanOrEqual((80 * 40) / GRID ** 2 * 4);
  expect(worthOf(words, 16, 16, 200, 100)).toBeGreaterThan(100);
  expect(worthOf(words, 0, 0, 16, 200)).toBe(0);
});

test('rows are samples wherever something begins or ends', () => {
  const image = blank(200, 100);
  fill(image, 20, 10, 100, 30, [0, 0, 0]);
  const rows = listOf(rowsOf(side(image), { x: 0, y: 0, w: 200, h: 100 }));
  expect(rows.map(([, y]) => y)).toEqual([10, 40]);
  // What is beside the box does not count.
  expect(rowsOf(side(image), { x: 130, y: 0, w: 70, h: 100 }).count).toBe(0);
  expect(listOf(rowsOf(side(image), { x: 0, y: 20, w: 200, h: 80 })).map(([x, y]) => [x, y])).toEqual([[0, 40]]);
});

test('rows are the same wherever they are', () => {
  const [here, there] = [page([text(3, 4)]), page([gap(29), text(3, 4)])].map((image) => listOf(rowsOf(side(image), { x: 0, y: 0, w: 400, h: image.height })));
  expect(there.map(([, y, print]) => [y - 45, print])).toEqual(here.map(([, y, print]) => [y, print]));
});
