import { describe, expect, test } from 'vitest';
import { across, areasOf, boxOf, groupsOf, neighboursOf, nextThing } from '../../src/compare/areas.ts';
import { grow } from '../../src/compare/grow.ts';
import { findParts } from '../../src/compare/parts.ts';
import { CHANGED, Sheet, type Side } from '../../src/compare/sheet.ts';
import type { Rect } from '../../src/core/plan.ts';
import { blank, fill } from '../pictures.ts';
import { box, letters, page, text } from './page.ts';

const at = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
function mark(side: Side, ...boxes: Rect[]): void {
  for (const { x, y, w, h } of boxes) for (let r = y; r < y + h; r++) side.state.fill(CHANGED, r * side.width + x, r * side.width + x + w);
}
/** The boxes that these marks on a blank page become. */
function areas(...boxes: Rect[]): Rect[] {
  const { before } = new Sheet(blank(800, 800), blank(1, 1));
  mark(before, ...boxes);
  return areasOf(before).sort((p, q) => p.y - q.y || p.x - q.x);
}

describe('marks that belong together', () => {
  test('are one box if they touch or almost touch', () => {
    expect(areas(at(10, 10, 5, 5), at(17, 10, 5, 5))).toEqual([at(10, 10, 12, 5)]);
    expect(areas(at(10, 10, 5, 5), at(12, 16, 5, 5))).toEqual([at(10, 10, 7, 11)]);
    expect(areas(at(10, 10, 5, 5), at(300, 300, 5, 5))).toHaveLength(2);
  });

  test('are the words of a line, but not two columns', () => {
    expect(areas(at(10, 10, 30, 14), at(50, 10, 40, 14), at(100, 12, 30, 12))).toEqual([at(10, 10, 120, 14)]);
    expect(areas(at(10, 10, 30, 14), at(60, 10, 40, 14))).toHaveLength(2);
  });

  test('are the lines of a paragraph, but not two paragraphs', () => {
    expect(areas(at(10, 10, 300, 14), at(10, 26, 280, 14), at(10, 42, 90, 14))).toEqual([at(10, 10, 300, 46)]);
    expect(areas(at(10, 10, 300, 14), at(10, 50, 280, 14))).toHaveLength(2);
    // They are not below each other.
    expect(areas(at(10, 10, 90, 14), at(120, 26, 90, 14))).toHaveLength(2);
  });

  test('are high things only if they are right beside each other', () => {
    expect(areas(at(10, 10, 100, 200), at(150, 10, 100, 200))).toHaveLength(2);
    expect(areas(at(10, 10, 100, 200), at(114, 10, 100, 200))).toHaveLength(1);
  });

  test('are parts of a line with something else between them, but not with a gap', () => {
    const { before } = new Sheet(page([letters(1, { x: 0, count: 40 })], { room: 0 }), blank(1, 1));
    mark(before, at(0, 0, 40, 14), at(150, 0, 40, 14));
    expect(areasOf(before)).toEqual([at(0, 0, 190, 14)]);
    const { before: empty } = new Sheet(blank(400, 14), blank(1, 1));
    mark(empty, at(0, 0, 40, 14), at(150, 0, 40, 14));
    expect(areasOf(empty)).toHaveLength(2);
  });

  test('can be very many', () => {
    const dots = Array.from({ length: 4000 }, (_, k) => at((k % 100) * 8, Math.floor(k / 100) * 16, 1, 1));
    expect(areas(...dots)).toHaveLength(4000);
  });
});

test('no marks, no box', () => {
  expect(areas()).toEqual([]);
  expect(boxOf([])).toBeNull();
  expect(boxOf([at(1, 2, 3, 4), at(10, 1, 1, 1)])).toEqual(at(1, 1, 10, 5));
});

describe('what is beside something', () => {
  const [before, after] = [page([text(1, 2), text(2, 2), text(3, 2)]), page([text(1, 2), box(30, [254, 243, 199]), text(2, 2), text(3, 2)])];
  const sheet = new Sheet(before, after);
  findParts(sheet);
  grow(sheet);
  const notice = at(20, after.tops[1], 360, 30);

  test('says how far it has moved', () => {
    const [here, there] = [neighboursOf(sheet, false, notice), neighboursOf(sheet, true, at(20, before.tops[1] - 10, 360, 4))];
    expect([here.up, here.down].map(String)).toEqual(['0', '-46']);
    expect([there.up, there.down].map(String)).toEqual(['0', '46']);
  });

  test('is the next line with something on it', () => {
    expect(nextThing(sheet, false, notice, true, 1, 100)).toMatchObject({ line: expect.any(Number), by: -46 });
    expect(nextThing(sheet, false, notice, true, 1, 100)!.line - after.tops[2]).toBeLessThan(12);
    // Not further away than one looks.
    expect(nextThing(sheet, false, notice, true, 1, 10)).toBeNull();
    expect(nextThing(sheet, false, notice, false, -1, 100)).toBeNull();
  });

  test('is not what a small part of a line says if nobody knows the rest of it', () => {
    const [from, to] = [page([text(1, 2), text(2, 2)]), page([text(1, 2), box(30, [254, 243, 199]), text(2, 2)])];
    const row = to.tops[1] + 35;
    fill(to, 20, row, 360, 1, [190, 200, 210]);
    const own = new Sheet(from, to);
    findParts(own);
    grow(own);
    /** What is said below the notice if so many pixels of the line were taken for those of another one. */
    const down = (count: number): number => {
      for (const y of [row, row + 1]) own.after.by.fill(own.shift(-3, 90), y * 400 + 100, y * 400 + 100 + count);
      return neighboursOf(own, false, at(20, to.tops[1], 360, 30)).down!;
    };
    expect([down(0), down(20), down(200)]).toEqual([-46, -46, -90]);
  });

  test('says where it would be on the other picture', () => {
    expect(across(sheet, false, notice)).toEqual(at(20, after.tops[1], 360, 0));
    expect(across(sheet, true, at(20, before.tops[2], 300, 48))).toEqual(at(20, after.tops[3], 300, 48));
  });

  test('never leads out of the picture', () => {
    const { x, y, w, h } = across(sheet, false, at(0, after.height - 2, 400, 2));
    expect(y + h).toBeLessThanOrEqual(before.height);
    expect(x + w).toBeLessThanOrEqual(400);
  });
});

describe('boxes on both pictures', () => {
  /** Two pages with the same text at both sides of whatever is marked. */
  function marked(before: Rect[], after: Rect[]): Sheet {
    const both = page([text(1, 2), box(100, [255, 255, 255]), text(2, 2)]);
    const sheet = new Sheet(both, page([text(1, 2), box(100, [255, 255, 255]), text(2, 2)]));
    findParts(sheet);
    mark(sheet.before, ...before);
    mark(sheet.after, ...after);
    return sheet;
  }

  test('are a group if they are at the same place', () => {
    expect(groupsOf(marked([at(40, 100, 50, 20)], [at(45, 102, 60, 20)]))).toEqual([{ before: [at(40, 100, 50, 20)], after: [at(45, 102, 60, 20)] }]);
  });

  test('are two if they are not, or only one of them counts the height', () => {
    const sheet = marked([at(40, 100, 50, 20)], [at(240, 100, 60, 20)]);
    expect(groupsOf(sheet)).toEqual([{ before: [at(40, 100, 50, 20)], after: [] }, { before: [], after: [at(240, 100, 60, 20)] }]);
    expect(groupsOf(sheet, true)).toHaveLength(1);
  });

  test('are one group if one box touches several', () => {
    expect(groupsOf(marked([at(40, 100, 200, 20)], [at(40, 100, 50, 20), at(190, 100, 50, 20)]))).toMatchObject([{ before: [at(40, 100, 200, 20)], after: [{ x: 40 }, { x: 190 }] }]);
  });
});

test('a line that has something in it is not cut where a letter ends', () => {
  const image = page([letters(4, { x: 0, count: 40 })], { room: 0 });
  fill(image, 60, 0, 30, 14, [255, 255, 255]);
  const { before } = new Sheet(image, blank(1, 1));
  mark(before, at(0, 0, 40, 14), at(150, 0, 40, 14));
  expect(areasOf(before)).toHaveLength(2);
});
