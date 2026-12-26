import { describe, expect, test } from 'vitest';
import { edges, grow } from '../../src/compare/grow.ts';
import { SAME, Sheet, UNKNOWN } from '../../src/compare/sheet.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill, type Rgb } from '../pictures.ts';
import { box, page, text } from './page.ts';

const INK: Rgb = [30, 30, 34];

/** Lets one pixel of the second picture that is known to be the same grow, and gives back what is known then. */
function grown(before: Pixels, after: Pixels, [x, y]: [number, number], [dx, dy]: [number, number] = [0, 0]): { sheet: Sheet; isSame: (x: number, y: number) => boolean; shiftAt: (x: number, y: number) => [number, number] } {
  const sheet = new Sheet(before, after);
  const by = sheet.shift(dx, dy);
  const [here, there] = [y * after.width + x, (y - dy) * before.width + x - dx];
  sheet.after.state[here] = sheet.before.state[there] = SAME;
  sheet.after.by[here] = sheet.before.by[there] = by;
  grow(sheet);
  const at = (x: number, y: number): number => y * after.width + x;
  return { sheet, isSame: (x, y) => sheet.after.state[at(x, y)] === SAME, shiftAt: (x, y) => { const { dx, dy } = sheet.shifts[sheet.after.by[at(x, y)]]; return [dx, dy]; } };
}
const count = ({ state }: Sheet['after'], wanted: number): number => state.reduce((sum, state) => sum + Number(state === wanted), 0);

test('edges are pixels that have something unknown beside them', () => {
  const { after } = new Sheet(blank(5, 5), blank(5, 5));
  after.state.fill(SAME);
  expect(edges(after, SAME)).toEqual([]);
  after.state[12] = UNKNOWN;
  expect(edges(after, SAME)).toEqual([7, 11, 13, 17]);
  // Not from the end of one row to the beginning of the next one.
  after.state[12] = SAME;
  after.state[5] = UNKNOWN;
  expect(edges(after, SAME)).toEqual([0, 6, 10]);
});

describe('what is known to be the same', () => {
  const PAGE = [text(1, 2), text(2, 3)];

  test('grows over everything that is', () => {
    const { sheet } = grown(page(PAGE), page(PAGE), [2, 2]);
    expect([count(sheet.before, UNKNOWN), count(sheet.after, UNKNOWN)]).toEqual([0, 0]);
  });

  test('grows in the way that it has moved, up to the end of the pictures', () => {
    const [before, after] = [page(PAGE), page([box(20, [254, 243, 199]), ...PAGE])];
    const { sheet, shiftAt } = grown(before, after, [2, 50], [0, 36]);
    expect(shiftAt(200, 80)).toEqual([0, 36]);
    expect(count(sheet.before, UNKNOWN)).toBe(0);
    // What is above it was nowhere on the first picture.
    expect(sheet.after.state.subarray(0, 36 * 400).every((state) => state === UNKNOWN)).toBe(true);
  });

  test('does not go around something else', () => {
    const [before, after] = [blank(60, 60), blank(60, 60)];
    fill(after, 20, 20, 10, 10, INK);
    const { sheet, isSame } = grown(before, after, [2, 2]);
    expect(isSame(25, 25)).toBe(false);
    expect(count(sheet.after, UNKNOWN)).toBe(100);
  });

  test('does not take single strokes that two letters have in common', () => {
    const [before, after] = [blank(60, 60), blank(60, 60)];
    for (const image of [before, after]) fill(image, 20, 20, 2, 10, INK);
    // Only one of them has more of them right beside that.
    for (const x of [17, 23]) fill(before, x, 20, 2, 10, [200, 40, 40]);
    const { isSame } = grown(before, after, [2, 2]);
    expect([isSame(20, 25), isSame(21, 24), isSame(19, 25)]).toEqual([false, false, false]);
    expect(isSame(12, 25)).toBe(true);
  });

  test('is a border that is up to three pixels further as well', () => {
    const line = (y: number, w = 30): Pixels => {
      const image = blank(60, 60);
      fill(image, 10, y, w, 1, INK);
      return image;
    };
    expect(grown(line(20), line(21), [2, 2]).shiftAt(20, 21)).toEqual([0, 1]);
    expect(grown(line(20), line(17), [2, 2]).shiftAt(20, 17)).toEqual([0, -3]);
    expect(grown(line(20), line(24), [2, 2]).isSame(20, 24)).toBe(false);
    // Between two things that are different, that is not long enough to be a border.
    const [before, after] = [line(20, 9), line(21, 9)];
    for (const [image, light] of [[before, 200], [after, 100]] as const) for (const x of [4, 19]) fill(image, x, 15, 6, 12, [light, light, light]);
    expect(grown(before, after, [2, 2]).isSame(14, 21)).toBe(false);
    const { sheet } = grown(line(20), line(21), [2, 2]);
    const by = sheet.after.by[21 * 60 + 20];
    // It still counts as one with what is beside it.
    expect(sheet.shifts[by].base).toBe(sheet.after.by[2 * 60 + 2]);
  });

  test('can be a border at the side, too', () => {
    const line = (x: number): Pixels => {
      const image = blank(60, 60);
      fill(image, x, 10, 1, 30, INK);
      return image;
    };
    expect(grown(line(20), line(22), [2, 2]).shiftAt(22, 20)).toEqual([2, 0]);
  });
});
