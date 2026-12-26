import { describe, expect, test } from 'vitest';
import type { Group } from '../../src/compare/areas.ts';
import { findMoved } from '../../src/compare/moved.ts';
import { CHANGED, SAME, Sheet, type Side } from '../../src/compare/sheet.ts';
import type { Rect } from '../../src/core/plan.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill } from '../pictures.ts';
import { letters, photo } from './page.ts';

const at = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
/** A picture with some things at certain places. */
function shown(...things: [draw: (image: Pixels, y: number) => void, y: number][]): Pixels {
  const image = blank(400, 300);
  for (const [draw, y] of things) draw(image, y);
  return image;
}
const word = (seed: number, x: number, count = 10) => letters(seed, { x, count, step: 7.25 }).draw;

/** Everything in these boxes is marked, as if nothing was known about it. */
function sheetOf(before: Pixels, after: Pixels, groups: Group[]): Sheet {
  const sheet = new Sheet(before, after);
  const mark = (side: Side, boxes: Rect[]): void => {
    for (const { x, y, w, h } of boxes) for (let r = y; r < y + h; r++) side.state.fill(CHANGED, r * side.width + x, r * side.width + x + w);
  };
  for (const { before, after } of groups) {
    mark(sheet.before, before);
    mark(sheet.after, after);
  }
  return sheet;
}

describe('something that is gone at one place and new at another one', () => {
  test('has moved if it looks the same', () => {
    const groups = [{ before: [at(20, 20, 74, 14)], after: [] }, { before: [], after: [at(220, 120, 74, 14)] }];
    const sheet = sheetOf(shown([word(1, 20), 20]), shown([word(1, 220), 120]), groups);
    expect(findMoved(sheet, groups, 1)).toEqual([{ before: at(20, 20, 74, 14), after: at(220, 120, 74, 14) }]);
    // It is not a change of its own any more.
    expect(groups).toEqual([{ before: [], after: [] }, { before: [], after: [] }]);
  });

  test('has not if it is something else', () => {
    const groups = [{ before: [at(20, 20, 74, 14)], after: [] }, { before: [], after: [at(220, 120, 74, 14)] }];
    const sheet = sheetOf(shown([word(1, 20), 20]), shown([word(2, 220), 120]), groups);
    expect(findMoved(sheet, groups, 1)).toEqual([]);
    expect(groups[0].before).toHaveLength(1);
  });

  test('has not if it has got larger', () => {
    const groups = [{ before: [at(20, 20, 74, 14)], after: [] }, { before: [], after: [at(220, 120, 104, 14)] }];
    expect(findMoved(sheetOf(shown([word(1, 20), 20]), shown([word(1, 220, 14), 120]), groups), groups, 1)).toEqual([]);
  });

  test('can have taken the line above it along, and not the one below', () => {
    const rule = (image: Pixels, y: number): void => fill(image, 20, y, 300, 1, [200, 200, 208]);
    const groups = [{ before: [at(20, 12, 300, 1), at(20, 20, 74, 14)], after: [] }, { before: [], after: [at(20, 120, 74, 14), at(20, 142, 300, 1)] }];
    const sheet = sheetOf(shown([rule, 12], [word(1, 20), 20], [rule, 142]), shown([rule, 12], [word(1, 20), 120], [rule, 142]), groups);
    expect(findMoved(sheet, groups, 1)).toEqual([{ before: at(20, 20, 74, 14), after: at(20, 120, 74, 14) }]);
  });

  test('can look the same as something that has gone there from another place', () => {
    const groups = [{ before: [at(20, 20, 74, 14)], after: [] }, { before: [], after: [at(220, 120, 74, 14)] }];
    const sheet = sheetOf(shown([word(1, 20), 20], [word(1, 220), 200]), shown([word(1, 220), 120]), groups);
    const by = sheet.shift(0, -80);
    for (let y = 120; y < 134; y++) for (let x = 220; x < 294; x++) [sheet.after.state[y * 400 + x], sheet.after.by[y * 400 + x]] = [SAME, by];
    expect(findMoved(sheet, groups, 1)).toHaveLength(1);
  });

  test('is too small to tell if it is only a dot', () => {
    const dot = (x: number) => (image: Pixels, y: number): void => fill(image, x, y, 6, 6, [30, 30, 34]);
    const groups = [{ before: [at(20, 20, 6, 6)], after: [] }, { before: [], after: [at(220, 120, 6, 6)] }];
    expect(findMoved(sheetOf(shown([dot(20), 20]), shown([dot(220), 120]), groups), groups, 1)).toEqual([]);
  });

  test('can have marks around it that are a little larger or smaller', () => {
    const groups = [{ before: [at(18, 20, 77, 14)], after: [] }, { before: [], after: [at(220, 119, 75, 16)] }];
    expect(findMoved(sheetOf(shown([word(1, 20), 20]), shown([word(1, 220), 120]), groups), groups, 1)).toHaveLength(1);
  });
});

test('two things that have changed places have both moved', () => {
  const picture = (seed: number, x: number) => photo(seed, 60, { x, width: 80 }).draw;
  const [left, right] = [at(20, 20, 80, 60), at(220, 20, 80, 60)];
  const groups = [{ before: [left], after: [left] }, { before: [right], after: [right] }];
  const sheet = sheetOf(shown([picture(1, 20), 20], [picture(2, 220), 20]), shown([picture(2, 20), 20], [picture(1, 220), 20]), groups);
  expect(findMoved(sheet, groups, 1)).toEqual([{ before: left, after: right }, { before: right, after: left }]);
});

test('what still looks nearly the same at its own place has not gone to another one', () => {
  // Two equal things, and one of them is only drawn half a pixel further.
  const [first, second] = [at(20, 20, 75, 14), at(20, 120, 75, 14)];
  const groups = [{ before: [first], after: [first] }, { before: [second], after: [second] }];
  const sheet = sheetOf(shown([word(1, 20), 20], [word(1, 20), 120]), shown([word(1, 20.5), 20], [word(1, 20), 120]), groups);
  sheet.before.by.fill(sheet.shift(0, 0));
  sheet.after.by.fill(sheet.shift(0, 0));
  expect(findMoved(sheet, groups, 1)).toEqual([]);
});

test('what has gone the same way together is one thing', () => {
  const things = (x: number, y: number): [(image: Pixels, y: number) => void, number][] => [[word(1, x), y], [word(2, x, 14), y + 24]];
  const boxes = (x: number, y: number): Rect[] => [at(x, y, 74, 14), at(x, y + 24, 103, 14)];
  const groups = [...boxes(20, 20).map((box) => ({ before: [box], after: [] as Rect[] })), ...boxes(220, 150).map((box) => ({ before: [] as Rect[], after: [box] }))];
  expect(findMoved(sheetOf(shown(...things(20, 20)), shown(...things(220, 150)), groups), groups, 1)).toEqual([{ before: at(20, 20, 103, 38), after: at(220, 150, 103, 38) }]);
});
