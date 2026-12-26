import { describe, expect, test } from 'vitest';
import { findChanges } from '../../src/compare/changes.ts';
import { leaveOut } from '../../src/compare/steady.ts';
import type { Pixels } from '../../src/core/types.ts';
import { fill } from '../pictures.ts';
import { type Block, box, isAbout, letters, page, photo, row, text } from './page.ts';

const NOTICE = box(37, [254, 243, 199]);
const PAGE: Block[] = [text(1, 2), text(2, 4), text(3, 3), text(4, 2)];
/** Something that says another thing every time. */
const clock = (time: number, x = 200): Block => row(letters(900, { x: 20, count: 6 }), letters(1000 + time, { x, count: 5 }));
const at = (time: number, ...blocks: Block[]): Pixels & { tops: number[] } => page([clock(time), ...blocks]);

/** What is left if one of the two pictures was taken twice. */
function left(before: Pixels, after: Pixels, again: Pixels, isBefore = false): ReturnType<typeof leaveOut> {
  return leaveOut(findChanges(before, after), findChanges(isBefore ? before : after, again), isBefore, 1, () => (isBefore ? findChanges(again, after) : findChanges(before, again)));
}

describe('what a page does by itself', () => {
  test('is no change', () => {
    const { changes, unsteady } = left(at(1, ...PAGE), at(2, ...PAGE), at(3, ...PAGE));
    expect(changes).toEqual([]);
    expect(unsteady).toHaveLength(1);
    expect(isAbout(unsteady[0], 200, 16, 46, 14, 8)).toBe(true);
  });

  test('does not hide what has changed', () => {
    const [before, after, again] = [at(1, ...PAGE), at(2, PAGE[0], NOTICE, ...PAGE.slice(1)), at(3, PAGE[0], NOTICE, ...PAGE.slice(1))];
    for (const { changes } of [left(before, after, again), left(after, before, again, true)]) {
      expect(changes).toHaveLength(1);
      expect(isAbout(changes[0].before ?? changes[0].after, 20, after.tops[2], 360, 37)).toBe(true);
    }
  });

  test('can be seen from either picture', () => {
    const [before, after] = [at(1, ...PAGE), at(2, ...PAGE)];
    expect(left(before, after, at(3, ...PAGE), true).changes).toEqual([]);
    // Only the first page changes by itself, and that is known.
    expect(left(before, after, at(2, ...PAGE), true).changes).toEqual([]);
  });

  test('is where it would be if it is only on one of the pictures', () => {
    const empty: Block = { height: 14, draw: letters(900, { x: 20, count: 6 }).draw };
    const [before, after] = [page([NOTICE, clock(1), ...PAGE]), page([empty, ...PAGE])];
    const { changes } = left(page([clock(1), ...PAGE]), after, page([clock(2), ...PAGE]), true);
    expect(changes).toEqual([]);
    expect(left(before, after, page([NOTICE, clock(2), ...PAGE]), true).changes.map(({ kind }) => kind)).toEqual(['removed']);
  });
});

describe('something that is only there now and then', () => {
  const some: Block[] = [letters(910, { count: 10 }), text(11, 2)];
  const between = (...blocks: Block[]): Pixels => page([...PAGE.slice(0, 2), ...blocks, ...PAGE.slice(2)]);

  test('is no change, even if it is more than one', () => {
    expect(left(between(...some), between(), between(...some)).changes).toEqual([]);
    expect(left(between(), between(...some), between(...some), true).changes).toEqual([]);
  });

  test('is no change if something else stands there until it comes', () => {
    expect(left(between(...some), between(letters(920, { count: 5 })), between(...some)).changes).toEqual([]);
  });

  test('does not hide what is gone for good', () => {
    const { changes } = left(between(...some, text(12, 3)), between(), between(...some));
    expect(changes.map(({ kind }) => kind)).toEqual(['removed']);
    // Above it, and with something else in between.
    expect(left(between(text(12, 3), ...some), between(letters(920, { count: 5 })), between(...some)).changes).toHaveLength(1);
  });

  test('does not hide what is new', () => {
    const { changes } = left(between(...some), between(letters(920, { count: 5 }), text(12, 3)), between(...some, text(12, 3)));
    expect(changes).toHaveLength(1);
    expect(changes[0].after!.h).toBeGreaterThan(40);
  });
});

test('a page that does nothing by itself leaves nothing out', () => {
  const [before, after] = [at(1, ...PAGE), at(2, ...PAGE)];
  const found = findChanges(before, after);
  const { changes, unsteady } = leaveOut(found, findChanges(after, after), false, 1, () => {
    throw new Error('There is no need to look once more');
  });
  expect(changes).toEqual(found.changes);
  expect(changes.length).toBeGreaterThan(0);
  expect(unsteady).toEqual([]);
});

test('all of a word changes by itself if one letter does', () => {
  /** Digits that are as close to each other as in most fonts. */
  const time = (digits: string): Block => ({ height: 14, draw: (image, y) => {
    for (const [k, digit] of [...digits].entries()) {
      fill(image, 200 + k * 8, y, 6, 14, [30, 30, 34]);
      fill(image, 202 + k * 8, y + 1 + Number(digit), 4, 3, [255, 255, 255]);
    }
  } });
  const [before, after] = [page([time('195959'), ...PAGE]), page([time('200001'), ...PAGE])];
  // A moment later, only the last digit is another one.
  const { changes, unsteady } = left(before, after, page([time('200008'), ...PAGE]));
  expect(changes).toEqual([]);
  expect(isAbout(unsteady[0], 200, 16, 46, 14)).toBe(true);
});

test('something that is far away from it, or much larger, is no part of it', () => {
  const [before, after, again] = [page([clock(1), photo(5, 100), ...PAGE]), page([clock(2), photo(6, 100), ...PAGE]), page([clock(3), photo(6, 100), ...PAGE])];
  const { changes, unsteady } = left(before, after, again);
  expect(changes).toHaveLength(1);
  expect(isAbout(changes[0].after, 20, 46, 200, 100, 12)).toBe(true);
  expect(unsteady).toHaveLength(1);
});

test('of a change that is only partly where something happens, the rest is left', () => {
  // Words beside the clock have changed as well, so both are one thing.
  const beside = (words: number, time: number): Block => ({ height: 14, draw: (image, y) => { letters(words, { x: 20, count: 18 }).draw(image, y); letters(1000 + time, { x: 240, count: 5 }).draw(image, y); } });
  const [before, after, again] = [page([beside(70, 1), ...PAGE]), page([beside(71, 2), ...PAGE]), page([beside(71, 3), ...PAGE])];
  const { changes } = left(before, after, again);
  expect(changes.length).toBeGreaterThan(0);
  for (const { after } of changes) expect(after!.x).toBeLessThan(210);
});
