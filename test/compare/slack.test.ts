import { describe, expect, test } from 'vitest';
import { type Group, groupsOf } from '../../src/compare/areas.ts';
import { grow } from '../../src/compare/grow.ts';
import { findPaper } from '../../src/compare/paper.ts';
import { findParts } from '../../src/compare/parts.ts';
import { CHANGED, SAME, Sheet, type Side, STRETCHED } from '../../src/compare/sheet.ts';
import { compareStill, slackOf } from '../../src/compare/slack.ts';
import type { Rect } from '../../src/core/plan.ts';
import type { Pixels } from '../../src/core/types.ts';
import { fill, type Rgb } from '../pictures.ts';
import { type Block, box, letters, page, photo, row, text } from './page.ts';

const NOTICE = box(37, [254, 243, 199]);
const PAGE: Block[] = [text(1, 2), text(2, 4), text(3, 3), text(4, 5)];

function sheetOf(before: Pixels, after: Pixels): { sheet: Sheet; groups: Group[] } {
  const sheet = new Sheet(before, after);
  findParts(sheet);
  grow(sheet);
  findPaper(sheet);
  return { sheet, groups: groupsOf(sheet) };
}
const slackBetween = (before: Pixels, after: Pixels, scale = 1): ReturnType<typeof slackOf> => {
  const { sheet, groups } = sheetOf(before, after);
  return slackOf(sheet, groups, scale);
};
const before = page(PAGE);
/** Letters do not all begin in the first row of a line. */
const isClose = (row: number, expected: number): boolean => row >= expected - 1 && row < expected + 5;

describe('where things can be a little different', () => {
  test('is nowhere if nothing has changed', () => {
    const { first, start, isLoose, isMoved } = slackBetween(before, page(PAGE));
    expect([first, start]).toEqual([Infinity, Infinity]);
    for (let y = 0; y < before.height; y++) expect([isLoose(y), isMoved(y)]).toEqual([false, false]);
  });

  test('begins with the first thing that has changed, or is not where it was', () => {
    const after = page([PAGE[0], NOTICE, ...PAGE.slice(1)]);
    const { first, start } = slackBetween(before, after);
    expect(first).toBe(after.tops[1]);
    // What was there before is further down now.
    expect(isClose(start, before.tops[1] + 5)).toBe(true);
  });

  test('is what is beside something new, and much more around something that has become something else', () => {
    const added = slackBetween(before, page([PAGE[0], NOTICE, ...PAGE.slice(1)]));
    expect([72, 90, 110, 140, 200].map(added.isLoose)).toEqual([true, true, true, false, false]);
    const long = Array.from({ length: 12 }, (_, k) => text(k, 3));
    const { isLoose } = slackBetween(page(long), page([long[0], text(50, 3), ...long.slice(2)]));
    expect([104, 500, 700].map(isLoose)).toEqual([true, true, false]);
    // With two pixels for one of the page, it is twice as much.
    expect(slackBetween(page(long), page([long[0], text(50, 3), ...long.slice(2)]), 2).isLoose(700)).toBe(true);
  });

  test('is seen in the rows where something has gone to the side', () => {
    const aside = (x: number): Block => ({ height: 14, draw: (image, y) => { letters(1, { x: 20, count: 5 }).draw(image, y); letters(2, { x, count: 14 }).draw(image, y); } });
    const after = page([...PAGE.slice(0, 2), aside(231), ...PAGE.slice(2)]);
    const { isMoved, start } = slackBetween(page([...PAGE.slice(0, 2), aside(200), ...PAGE.slice(2)]), after);
    expect(isMoved(after.tops[2] + 7)).toBe(true);
    expect([after.tops[1] + 30, after.tops[3] + 30].map(isMoved)).toEqual([false, false]);
    expect(start).toBe(Infinity);
  });

  test('begins at the highest of several things that stood in the same line, if some have gone a pixel further than others', () => {
    const [left, right] = [photo(5, 40, { width: 80 }), photo(6, 40, { x: 200, width: 80 })];
    const lower: Block = { height: 40, draw: (image, y) => { left.draw(image, y + 1); right.draw(image, y); } };
    const [from, to] = [page([lower, PAGE[1]]), page([box(43, [254, 243, 199]), row(left, right), PAGE[1]])];
    expect(slackBetween(from, to).start).toBe(from.tops[0]);
  });

  test('begins at the border of a box, not at what is in it, even if one hardly sees it', () => {
    for (const color of [[120, 130, 150], [246, 246, 246]] as const) {
      const card: Block = { height: 100, draw: (image, y) => { box(100, [255, 255, 255], { border: [...color] }).draw(image, y); text(7, 2).draw(image, y + 40); } };
      const [from, to] = [page([PAGE[0], card, PAGE[1]]), page([NOTICE, PAGE[0], card, PAGE[1]])];
      // Only the card has moved.
      const without = page([PAGE[0], { height: 20, draw: () => {} }, card, PAGE[1]]);
      expect(isClose(slackBetween(from, without).start, from.tops[1])).toBe(true);
      expect(isClose(slackBetween(from, to).start, from.tops[0] + 5)).toBe(true);
    }
  });
});

describe('what is different without a reason', () => {
  /** What is found after something was drawn on the second picture, as if everything that is known about it came from a wrong guess. */
  function found(blocks: Block[], change: (image: Pixels, tops: number[]) => void, { scale = 1, first = PAGE, known }: { scale?: number; first?: Block[]; known?: { before: Rect | null; after: Rect | null }[] } = {}): { isFound: boolean; before: number; after: number; sheet: Sheet } {
    const [from, to, changed] = [page(first), page(blocks), page(blocks)];
    change(changed, changed.tops);
    const { sheet, groups } = sheetOf(from, to);
    const slack = slackOf(sheet, groups, scale);
    const count = (side: Side): number => side.state.reduce((sum, state) => sum + Number(state === CHANGED), 0);
    const [p, q] = [count(sheet.before), count(sheet.after)];
    sheet.after.px.set(new Sheet(changed, changed).after.px);
    const isFound = compareStill(sheet, slack, scale, known);
    return { isFound, before: count(sheet.before) - p, after: count(sheet.after) - q, sheet };
  }
  const nothing = { isFound: false, before: 0, after: 0 };
  const [RED, GRAY]: Rgb[] = [[255, 0, 0], [240, 240, 240]];
  const further = [NOTICE, ...PAGE];

  test('is found where nothing has moved, even if it is only one pixel', () => {
    expect(found(PAGE, () => {})).toMatchObject(nothing);
    expect(found(PAGE, (image) => fill(image, 100, 100, 3, 3, RED))).toMatchObject({ isFound: true, before: 9, after: 9 });
    expect(found(PAGE, (image) => fill(image, 390, 5, 1, 1, GRAY))).toMatchObject({ isFound: true, before: 1, after: 1 });
    // Nobody can see that.
    expect(found(PAGE, (image) => fill(image, 390, 5, 1, 1, [253, 253, 253]))).toMatchObject(nothing);
  });

  test('is found below something new as well', () => {
    expect(found(further, () => {})).toMatchObject(nothing);
    const { isFound, before, after } = found(further, (image, tops) => fill(image, 330, tops[3] + 20, 6, 6, RED));
    expect(isFound).toBe(true);
    expect([before, after]).toEqual([36, 36]);
  });

  test('is not what is one pixel higher or lower there, but two of them are', () => {
    const line = (y: number): Block => ({ height: 40, draw: (image, top) => fill(image, 20, top + y, 360, 1, [120, 130, 150]) });
    const pages = (y: number): [Block[], Block[]] => [[PAGE[0], line(10), PAGE[1]], [NOTICE, PAGE[0], line(y), PAGE[1]]];
    const moved = (y: number): ReturnType<typeof found> => {
      const [first, blocks] = pages(10);
      return found(blocks, (image, tops) => {
        fill(image, 20, tops[2] + 10, 360, 1, [255, 255, 255]);
        fill(image, 20, tops[2] + y, 360, 1, [120, 130, 150]);
      }, { first });
    };
    expect(moved(11)).toMatchObject(nothing);
    expect(moved(12).isFound).toBe(true);
    // With two pixels for one of the page, it is still one of them.
    const [first, blocks] = pages(10);
    const change = (image: Pixels, tops: number[]): void => {
      fill(image, 20, tops[2] + 10, 360, 1, [255, 255, 255]);
      fill(image, 20, tops[2] + 12, 360, 1, [120, 130, 150]);
    };
    expect(found(blocks, change, { first, scale: 2 })).toMatchObject(nothing);
  });

  test('is what is one pixel further to the side', () => {
    const bar = (x: number): Block => ({ height: 40, draw: (image, y) => fill(image, x, y, 2, 40, [30, 60, 140]) });
    const first = [PAGE[0], bar(200), PAGE[1]];
    const { isFound } = found([NOTICE, ...first], (image, tops) => {
      fill(image, 200, tops[2], 2, 40, [255, 255, 255]);
      fill(image, 201, tops[2], 2, 40, [30, 60, 140]);
    }, { first });
    expect(isFound).toBe(true);
  });

  test('is not a difference that nobody can see', () => {
    expect(found(further, (image, tops) => fill(image, 330, tops[3] + 20, 2, 2, [235, 235, 235]))).toMatchObject(nothing);
    expect(found(further, (image, tops) => fill(image, 330, tops[3] + 20, 4, 4, [235, 235, 235])).isFound).toBe(true);
  });

  test('is not looked for if there is no whole number of pixels for one of the page', () => {
    const change = (image: Pixels, tops: number[]): void => fill(image, 330, tops[3] + 20, 6, 6, RED);
    expect(found(further, change, { scale: 1.5 })).toMatchObject(nothing);
    // Where nothing has moved, everything is as it was.
    expect(found(PAGE, change, { scale: 1.5 }).isFound).toBe(true);
  });

  test('has been found already if it is said so', () => {
    const change = (image: Pixels): void => {
      fill(image, 100, 100, 3, 3, RED);
      fill(image, 300, 100, 3, 3, RED);
    };
    const [left, right] = [100, 300].map((x) => ({ x, y: 100, w: 3, h: 3 }));
    expect(found(PAGE, change, { known: [{ before: left, after: left }] })).toMatchObject({ isFound: true, before: 9, after: 9 });
    // On one of the pictures is enough, and what is right beside it belongs to it.
    expect(found(PAGE, change, { known: [{ before: left, after: null }, { before: null, after: { ...right, x: 295, w: 1 } }] })).toMatchObject(nothing);
  });

  test('is what has gone to the side if nothing has been found that could be the reason', () => {
    const button = (x: number): Block => row(box(40, [37, 99, 235], { width: 90 }), photo(5, 40, { x, width: 32 }));
    const [from, to] = [page([PAGE[0], button(35), PAGE[1]]), page([NOTICE, PAGE[0], button(38), PAGE[1]])];
    const found = (known?: { before: Rect | null; after: Rect | null }[]): boolean => {
      const { sheet, groups } = sheetOf(from, to);
      return compareStill(sheet, slackOf(sheet, groups, 1), 1, known);
    };
    const top = to.tops[2];
    // At first, the reason may still be found by somebody else.
    expect(found()).toBe(false);
    expect(found([])).toBe(true);
    expect(found([{ before: null, after: { x: 20, y: 0, w: 360, h: 37 } }])).toBe(true);
    expect(found([{ before: { x: 20, y: top - 53, w: 90, h: 40 }, after: { x: 20, y: top, w: 90, h: 40 } }])).toBe(false);
  });

  test('is nothing that can be told about pictures with different widths', () => {
    const [from, to] = [page(PAGE), page(PAGE, { width: 420 })];
    const { sheet, groups } = sheetOf(from, to);
    expect(compareStill(sheet, slackOf(sheet, groups, 1), 1)).toBe(false);
  });

  test('is a gradient that has got another colour, but not one that is only longer', () => {
    const gradient = (height: number, last: Rgb, isNew = false): Block => ({
      height,
      draw: (image, y) => {
        for (let k = 0; k < height; k++) fill(image, 20, y + k, 360, 1, [0, 1, 2].map((n) => 250 + ((last[n] - 250) * k) / height) as Rgb);
        if (isNew) box(24, [20, 60, 140], { x: 40, width: 100 }).draw(image, y + height - 40);
      },
    });
    /** What is said about a row in the middle of it. */
    const states = (block: Block): Set<number> => {
      const [from, to] = [page([PAGE[0], gradient(200, [90, 120, 250]), PAGE[1]]), page([PAGE[0], block, PAGE[1]])];
      const { sheet, groups } = sheetOf(from, to);
      compareStill(sheet, slackOf(sheet, groups, 1), 1);
      const at = (from.tops[1] + 110) * 400 + 200;
      return new Set(sheet.after.state.subarray(at, at + 100));
    };
    expect(states(gradient(200, [90, 120, 250]))).toEqual(new Set([SAME]));
    expect(states(gradient(260, [90, 120, 250], true))).toEqual(new Set([STRETCHED]));
    expect(states(gradient(200, [120, 90, 250]))).toEqual(new Set([CHANGED]));
    expect(states(gradient(260, [120, 90, 250], true))).toEqual(new Set([CHANGED]));
  });
});
