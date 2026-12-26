import { expect, test } from 'vitest';
import { findChanges } from '../../src/compare/changes.ts';
import { alignRows, type Strip } from '../../src/compare/rows.ts';
import type { Pixels } from '../../src/core/types.ts';
import { type Block, box, gap, page, row, text } from './page.ts';

const strips = (before: Pixels, after: Pixels, thin?: number): Strip[] => alignRows(findChanges(before, after).sheet, thin);
const NOTICE = box(37, [254, 243, 199]);
const PAGE: Block[] = [text(1, 2), text(2, 4), text(3, 3), text(4, 5)];
const before = page(PAGE);

/** Every row of both pages has to be there once, and in its order. */
function expectAll(all: Strip[], before: Pixels, after: Pixels): void {
  for (const [side, { height }] of [['before', before], ['after', after]] as const) {
    let at = 0;
    for (const strip of all) {
      if (strip[side] === null) continue;
      expect(strip[side]).toBe(at);
      at += strip.rows;
    }
    expect(at).toBe(height);
  }
}

test('rows of a page that has not changed stand beside each other', () => {
  expect(strips(before, page(PAGE))).toEqual([{ before: 0, after: 0, rows: before.height }]);
});

test('beside something new, there is nothing', () => {
  const after = page([PAGE[0], NOTICE, ...PAGE.slice(1)]);
  const all = strips(before, after);
  expectAll(all, before, after);
  expect(all).toHaveLength(3);
  expect(all[1]).toMatchObject({ before: null, rows: 53 });
  // It is there, or a little above or below, where there is nothing on both.
  expect(Math.abs(all[1].after! - after.tops[1])).toBeLessThanOrEqual(16);
});

test('beside something that is gone as well', () => {
  const all = strips(page([PAGE[0], NOTICE, ...PAGE.slice(1)]), before);
  expect(all.map(({ before, after, rows }) => [before === null, after === null, rows])).toEqual([[false, false, expect.any(Number)], [false, true, 53], [false, false, expect.any(Number)]]);
});

test('something that has become something else stands beside it', () => {
  const after = page([PAGE[0], text(9, 6), ...PAGE.slice(2)]);
  const all = strips(before, after);
  expectAll(all, before, after);
  const at = (row: number): number | undefined => all.map(({ before, after, rows }) => (before !== null && after !== null && row >= after && row < after + rows ? row - after + before : undefined)).find((one) => one !== undefined);
  // The first line of it, and everything behind it.
  expect(at(after.tops[1] + 8)).toBe(before.tops[1] + 8);
  expect(at(after.tops[2])).toBe(before.tops[2]);
  expect(at(after.tops[3])).toBe(before.tops[3]);
});

test('if only one of two columns has moved, the one with more in it counts', () => {
  const [menu, much] = [text(20, 3, { x: 20, width: 80 }), text(21, 12, { x: 140, width: 240 })];
  const beside = (...right: Block[]): Block => ({ height: 400, draw: (image, y) => {
    menu.draw(image, y);
    for (const block of right) {
      block.draw(image, y);
      y += block.height + 10;
    }
  } });
  const [from, to] = [page([beside(much)]), page([beside(box(37, [254, 243, 199], { x: 140, width: 240 }), much)])];
  const all = strips(from, to);
  expectAll(all, from, to);
  expect(all.find(({ before }) => before === null)?.rows).toBe(47);
});

test('a few rows more or less are where there is nothing in any column', () => {
  const [left, right] = [text(5, 6, { width: 150 }), text(6, 6, { x: 200, width: 150 })];
  const taller: Block = { height: 144, draw: (image, y) => right.draw(image, y + 2) };
  const [from, to] = [page([row(left, right), gap(10), text(7, 6)]), page([row(left, taller), gap(12), text(7, 6)])];
  const thin = strips(from, to, 4).find(({ rows, before }) => rows <= 4 && before === null)!;
  const { width, data } = to;
  const isEmpty = (y: number): boolean => data.subarray(y * width * 4, (y + 1) * width * 4).every((value) => value === 255);
  expect(isEmpty(thin.after!)).toBe(true);
});
