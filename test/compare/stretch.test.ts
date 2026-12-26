import { expect, test } from 'vitest';
import { grow } from '../../src/compare/grow.ts';
import { findPaper } from '../../src/compare/paper.ts';
import { findParts } from '../../src/compare/parts.ts';
import { Sheet } from '../../src/compare/sheet.ts';
import { stretchOf } from '../../src/compare/stretch.ts';
import { fill, type Rgb } from '../pictures.ts';
import { type Block, gap, page, text } from './page.ts';

/** From one text to the next one, the ground goes over from one colour into another one. */
const gradient = (height: number, [from, to]: [Rgb, Rgb] = [[250, 250, 250], [90, 120, 250]]): Block => ({
  height,
  draw: (image, y) => {
    for (let k = 0; k < height; k++) fill(image, 0, y + k, 400, 1, [0, 1, 2].map((n) => from[n] + ((to[n] - from[n]) * k) / height) as Rgb);
  },
});
const shown = (block: Block): ReturnType<typeof page> => page([text(1, 2), block, text(2, 3)], { room: 0 });
function stretch(before: Block, after: Block): { explains: ((y: number) => boolean) | null } {
  const [from, to] = [shown(before), shown(after)];
  const sheet = new Sheet(from, to);
  findParts(sheet);
  grow(sheet);
  findPaper(sheet);
  const isStretched = stretchOf(sheet, { x: 100, y: to.tops[1] + 40, w: 80, h: after.height - 80 });
  return { explains: isStretched && ((y) => isStretched((to.tops[1] + y) * 400 + 140)) };
}

test('a gradient that is longer has the same colours further down', () => {
  const { explains } = stretch(gradient(200), gradient(260));
  expect([50, 130, 200].map((y) => explains!(y))).toEqual([true, true, true]);
});

test('and one that is shorter has them further up', () => {
  const { explains } = stretch(gradient(260), gradient(200));
  expect([50, 100, 150].map((y) => explains!(y))).toEqual([true, true, true]);
});

test('another gradient does not', () => {
  const { explains } = stretch(gradient(200), gradient(260, [[250, 250, 250], [250, 90, 120]]));
  expect([50, 130, 200].map((y) => explains!(y))).toEqual([false, false, false]);
});

test('if there is as much room as before, nothing is stretched', () => {
  expect(stretch(gradient(200), gradient(200, [[250, 250, 250], [250, 90, 120]])).explains).toBeNull();
  expect(stretch(gap(200), gap(200)).explains).toBeNull();
});
