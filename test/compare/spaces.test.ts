import { describe, expect, test } from 'vitest';
import { grow } from '../../src/compare/grow.ts';
import { findPaper } from '../../src/compare/paper.ts';
import { findParts } from '../../src/compare/parts.ts';
import { around, Sheet } from '../../src/compare/sheet.ts';
import type { Slack } from '../../src/compare/slack.ts';
import { type Cause, findSpaces, gapsAlong, unexplained } from '../../src/compare/spaces.ts';
import type { Pixels } from '../../src/core/types.ts';
import { type Block, box, gap, isAbout, letters, page, photo, row, text } from './page.ts';

const PAGE = [text(1, 2), text(2, 4), text(3, 3), text(4, 2)];
const NOTICE = box(37, [254, 243, 199]);
/** Nothing can be off anywhere. */
const TIGHT: Slack = { first: Infinity, start: Infinity, isLoose: () => false, isMoved: () => false };

function sheetOf(before: Pixels, after: Pixels): Sheet {
  const sheet = new Sheet(before, after);
  findParts(sheet);
  grow(sheet);
  findPaper(sheet);
  return sheet;
}
const spaces = (before: Block[], after: Block[], causes: Cause[] = [], slack = TIGHT): ReturnType<typeof findSpaces> => findSpaces(sheetOf(page(before), page(after)), causes, slack, 1);
/** Letters begin some rows below the top of a line, and not all of them in the same one. */
const isClose = (row: number, top: number): boolean => row >= top && row < top + 16;
/** Something new that has moved everything below it. */
const cause = (after: ReturnType<typeof page>, k: number, by: number): Cause => ({ before: null, after: { x: 20, y: after.tops[k], w: 360, h: by - 16 }, up: 0, down: by, left: 0, right: 0 });

describe('what has moved in another way than what is before it', () => {
  test('begins at a gap', () => {
    const [before, after] = [page(PAGE), page([...PAGE.slice(0, 2), gap(30), ...PAGE.slice(2)])];
    const gaps = gapsAlong(sheetOf(before, after), 150, true, () => 0);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ from: 0, to: 46, isMarked: false });
    expect(gaps[0].start).toBeGreaterThan(after.tops[1]);
    expect(gaps[0].start).toBeLessThan(after.tops[2]);
    expect(isClose(gaps[0].end, after.tops[3])).toBe(true);
  });

  test('is behind something that has changed if there is something in between', () => {
    const gaps = gapsAlong(sheetOf(page(PAGE), page([...PAGE.slice(0, 2), NOTICE, ...PAGE.slice(2)])), 150, true, () => 0);
    expect(gaps).toEqual([expect.objectContaining({ from: 0, to: 53, isMarked: true })]);
  });

  test('is behind something that is gone as well', () => {
    const gaps = gapsAlong(sheetOf(page([...PAGE.slice(0, 2), NOTICE, ...PAGE.slice(2)]), page(PAGE)), 150, true, () => 0);
    expect(gaps).toEqual([expect.objectContaining({ from: 0, to: -53, isMarked: true })]);
  });

  test('is the end of a page that has got longer', () => {
    const [before, after] = [page(PAGE), page([...PAGE, gap(30)])];
    expect(gapsAlong(sheetOf(before, after), 150, true, () => 0)).toEqual([expect.objectContaining({ from: 0, to: 46, end: after.height })]);
  });

  test('is not there if a few pixels in other words look the same by chance', () => {
    const after = page([PAGE[0], text(9, 4), ...PAGE.slice(2)]);
    const sheet = sheetOf(page(PAGE), after);
    const by = sheet.shift(0, 5);
    const rows = [8, 9, 10, 11].map((y) => after.tops[1] + y);
    for (const y of rows) for (let x = 100; x < 200; x++) sheet.after.by[y * after.width + x] = by;
    const columns = Array.from({ length: 80 }, (_, k) => 110 + k).filter((x) => rows.some((y) => sheet.isThing(sheet.after, y * after.width + x)));
    expect(columns.length).toBeGreaterThan(20);
    for (const x of columns) expect(gapsAlong(sheet, x, true, () => 0).map(({ to }) => to), `column ${x}`).not.toContain(5);
  });

  test('does not count if it is no further away than it can be', () => {
    const sheet = sheetOf(page(PAGE), page([...PAGE.slice(0, 2), { height: 1, draw: () => {} }, ...PAGE.slice(2)]));
    // There are 17 more: the block and the room around it.
    expect(gapsAlong(sheet, 150, true, () => 17)).toEqual([]);
    expect(gapsAlong(sheet, 150, true, () => 16)).toHaveLength(1);
  });
});

describe('more room between two things', () => {
  test('is found where it is', () => {
    const after = [...PAGE.slice(0, 2), gap(30), ...PAGE.slice(2)];
    const found = spaces(PAGE, after);
    expect(found).toHaveLength(1);
    const [{ before: from, after: to, kind }] = found;
    expect(kind).toBe('space');
    expect(to.h - from.h).toBe(46);
    const { tops } = page(after);
    expect([to.y >= tops[1] + 80, isClose(to.y + to.h, tops[3])]).toEqual([true, true]);
  });

  test('is found where there is less of it as well', () => {
    const found = spaces([...PAGE.slice(0, 2), gap(30), ...PAGE.slice(2)], PAGE);
    expect(found).toHaveLength(1);
    expect(found[0].before.h - found[0].after.h).toBe(46);
  });

  test('is nothing if something new has made it', () => {
    const [first, ...others] = PAGE;
    const after = [first, NOTICE, ...others];
    expect(spaces(PAGE, after, [cause(page(after), 1, 53)])).toEqual([]);
  });

  test('is still there if something new has only made a part of it', () => {
    const after = [PAGE[0], NOTICE, PAGE[1], gap(30), ...PAGE.slice(2)];
    const found = spaces(PAGE, after, [cause(page(after), 1, 53)]);
    expect(found).toHaveLength(1);
    expect(found[0].after.h - found[0].before.h).toBe(46);
  });

  test('can be a pixel', () => {
    const more = (height: number): Block => ({ height, draw: text(9, 2).draw });
    const [before, after] = [[PAGE[0], more(48), ...PAGE.slice(1)], [PAGE[0], more(49), ...PAGE.slice(1)]];
    expect(spaces(before, after)).toHaveLength(1);
    // Not below something that has changed: there, everything can be off by one.
    expect(spaces(before, after, [], { ...TIGHT, first: 0 })).toEqual([]);
  });

  test('can be between two things in a line', () => {
    const pair = (x: number): Block => row(letters(5, { count: 10 }), photo(6, 30, { x, width: 90 }));
    const found = spaces([PAGE[0], pair(200), PAGE[1]], [PAGE[0], pair(230), PAGE[1]]);
    expect(found).toHaveLength(1);
    expect(found[0].kind).toBe('moved');
    expect(found[0].after.x - found[0].before.x).toBe(30);
  });
});

describe('a page that is shorter than the window', () => {
  const inWindow = (blocks: Block[]): ReturnType<typeof page> => page([...blocks, gap(600 - page(blocks).height - 16)]);
  const found = (after: Block[], causes: Cause[] = []): ReturnType<typeof findSpaces> => findSpaces(sheetOf(inWindow(PAGE), inWindow(after)), causes, TIGHT, 1);

  test('has less room at its end if there is more somewhere else', () => {
    const all = found([...PAGE.slice(0, 2), gap(30), ...PAGE.slice(2)]);
    expect(all).toHaveLength(1);
    expect(all[0].after.h - all[0].before.h).toBe(46);
    expect(all[0].after.y).toBeLessThan(300);
  });

  test('has less room there as well if something is new', () => {
    const after = [PAGE[0], NOTICE, ...PAGE.slice(1)];
    expect(found(after, [cause(page(after), 1, 53)])).toEqual([]);
  });

  test('can have something at its end that is further down than everything else', () => {
    const last = (more: number): Block => ({ height: 50, draw: (image, y) => photo(7, 40, { x: 100, width: 60 }).draw(image, y + more) });
    const [before, after] = [inWindow([...PAGE, last(0)]), inWindow([NOTICE, ...PAGE, last(4)])];
    const found = findSpaces(sheetOf(before, after), [cause(after, 0, 53)], { ...TIGHT, first: 0 }, 1);
    expect(found).toHaveLength(1);
    expect(isAbout(found[0].before, 100, before.tops[4], 60, 40, 1)).toBe(true);
    expect(isAbout(found[0].after, 100, after.tops[5] + 4, 60, 40, 1)).toBe(true);
  });
});

describe('something that stands elsewhere', () => {
  const card = (y: number, height = 120): Block => ({ height, draw: (image, top) => { box(60, [226, 240, 255], { width: 160 }).draw(image, top + y); letters(8, { x: 36, count: 12 }).draw(image, top + y + 20); } });
  const long = (y: number): Block => row(card(y), text(7, 5, { x: 220, width: 150 }));

  test('has moved if what is below it has not', () => {
    const [before, after] = [[PAGE[0], long(0), PAGE[1]], [PAGE[0], long(24), PAGE[1]]];
    const found = spaces(before, after);
    expect(found).toHaveLength(1);
    const top = page(after).tops[1];
    expect(found[0].kind).toBe('moved');
    expect(isAbout(found[0].before, 20, top, 160, 60)).toBe(true);
    expect(isAbout(found[0].after, 20, top + 24, 160, 60)).toBe(true);
  });

  test('can be a pixel further, and that counts if there is no reason for it', () => {
    const [before, after] = [[PAGE[0], long(10), PAGE[1]], [PAGE[0], long(11), PAGE[1]]];
    expect(spaces(before, after)).toHaveLength(1);
    expect(spaces(before, after, [], { ...TIGHT, first: 0 })).toEqual([]);
  });
});

describe('in a line', () => {
  const pair = (x: number): Block => row(photo(5, 60, { width: 120 }), letters(6, { x, count: 12 }));
  const [before, after] = [page([PAGE[0], pair(200), PAGE[1]]), page([PAGE[0], pair(201), PAGE[1]])];
  const across = (slack: Partial<Slack>): number => findSpaces(sheetOf(before, after), [], { ...TIGHT, ...slack }, 1).length;

  test('everything has to be where it was, even if something is above it', () => {
    expect(across({})).toBeGreaterThan(0);
    expect(across({ first: 0 })).toBeGreaterThan(0);
  });

  test('but not beside something that has changed', () => {
    expect(across({ isLoose: () => true })).toBe(0);
  });

  test('something can be further to the side and further down', () => {
    const beside = (x: number): Block => row(letters(5, { count: 10 }), photo(6, 30, { x, width: 90 }));
    const [before, after] = [page([PAGE[0], beside(200), PAGE[1]]), page([NOTICE, PAGE[0], beside(230), PAGE[1]])];
    const found = findSpaces(sheetOf(before, after), [cause(after, 0, 53)], { ...TIGHT, first: 0 }, 1);
    expect(found).toHaveLength(1);
    expect(found[0].kind).toBe('moved');
    expect(isAbout(found[0].before, 200, before.tops[1], 90, 30)).toBe(true);
    expect(isAbout(found[0].after, 230, after.tops[2], 90, 30)).toBe(true);
  });
});

describe('gaps', () => {
  const gapAt = (start: number, from: number, to: number, isMarked = false): ReturnType<typeof gapsAlong>[number] => ({ from, to, start, end: start + 10, sure: start, isMarked, off: 0, side: 0 });
  const reason = (start: number, from: number | null, to: number | null): Parameters<typeof unexplained>[1][number] => ({ from, to, before: null, after: { start, end: start + 5, first: 0, last: 100 } });

  test('are explained by what is in them', () => {
    expect(unexplained([gapAt(100, 0, 20)], [])).toHaveLength(1);
    expect(unexplained([gapAt(100, 0, 20, true)], [])).toEqual([]);
    expect(unexplained([gapAt(100, 0, 20)], [reason(102, 0, 20)])).toEqual([]);
    expect(unexplained([gapAt(100, 0, 20)], [reason(102, 0, 30)])).toHaveLength(1);
    // It is somewhere else.
    expect(unexplained([gapAt(100, 0, 20)], [reason(300, 0, 20)])).toHaveLength(1);
  });

  test('are explained together if something leads from the first to the last of them', () => {
    const gaps = [gapAt(100, 0, 12), gapAt(200, 12, 20), gapAt(300, 20, 60)];
    expect(unexplained(gaps, [reason(102, 0, 20)])).toEqual([gaps[2]]);
    expect(unexplained(gaps, [reason(102, 0, 60)])).toEqual([]);
    // What comes before it has nothing to do with it.
    expect(unexplained(gaps, [reason(202, 12, 60)])).toEqual([gaps[0]]);
  });

  test('are explained if something is longer and the room behind it is shorter', () => {
    expect(unexplained([gapAt(100, 0, 20, true), gapAt(200, 20, 0)], [])).toEqual([]);
    expect(unexplained([gapAt(100, 0, 20), gapAt(200, 20, 0)], [])).toHaveLength(2);
  });

  test('are not explained by something that nobody knows more about, unless it is right there', () => {
    const gaps = [gapAt(100, 0, 20), gapAt(200, 20, 50)];
    expect(unexplained(gaps, [reason(202, null, 50)])).toEqual([gaps[0]]);
    expect(unexplained(gaps, [reason(202, 20, null)])).toEqual([gaps[0]]);
  });
});

test('boxes around what has moved do not reach further than that', () => {
  const [found] = spaces(PAGE, [...PAGE.slice(0, 3), gap(20), PAGE[3]]);
  const whole = around([found.before, found.after]);
  expect([whole.x >= 0, whole.x + whole.w <= 400]).toEqual([true, true]);
});
