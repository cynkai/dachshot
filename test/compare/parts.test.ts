import { expect, test } from 'vitest';
import { grow } from '../../src/compare/grow.ts';
import { findParts } from '../../src/compare/parts.ts';
import { survey } from '../../src/compare/samples.ts';
import { SAME, Sheet, UNKNOWN } from '../../src/compare/sheet.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill } from '../pictures.ts';
import { type Block, box, letters, page, photo, row, text } from './page.ts';

function partsOf(before: Pixels, after: Pixels): Sheet {
  const sheet = new Sheet(before, after);
  findParts(sheet);
  return sheet;
}
/** Which way a place of the second picture has moved, or null if nobody knows. */
function wayAt({ after, shifts }: Sheet, x: number, y: number): [number, number] | null {
  const by = after.by[y * after.width + x];
  return by === 0 ? null : [shifts[by].dx, shifts[by].dy];
}
/** All ways in a box, the most common one first. */
function waysIn(sheet: Sheet, x: number, y: number, w: number, h: number): string[] {
  const counts = new Map<string, number>();
  for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) counts.set(String(wayAt(sheet, c, r)), (counts.get(String(wayAt(sheet, c, r))) ?? 0) + 1);
  return [...counts].sort((p, q) => q[1] - p[1]).map(([way]) => way);
}
const WORDS: Block[] = Array.from({ length: 10 }, (_, k) => letters(k, { count: 30 }));
const NOTICE = box(37, [254, 243, 199]);

test('a page that has not changed is the same everywhere', () => {
  const sheet = partsOf(page(WORDS), page(WORDS));
  expect(waysIn(sheet, 24, 24, 200, 280)).toEqual(['0,0']);
  expect(sheet.after.state.every((state, i) => (state === SAME) === sheet.after.by[i] > 0)).toBe(true);
});

test('what is below something new is the same as before, only further down', () => {
  const after = page([WORDS[0], NOTICE, ...WORDS.slice(1)]);
  const sheet = partsOf(page(WORDS), after);
  expect(waysIn(sheet, 24, after.tops[0], 200, 14)[0]).toBe('0,0');
  expect(waysIn(sheet, 24, after.tops[4], 200, 14)).toEqual(['0,53']);
  expect(waysIn(sheet, 24, after.tops[1] + 8, 200, 16)).toEqual(['null']);
});

test('every pixel of one picture belongs to no more than one of the other one', () => {
  const sheet = partsOf(page([text(1), text(1), text(1), text(2)]), page([text(1), text(1), text(2)]));
  const seen = new Set<number>();
  for (let j = 0; j < sheet.after.by.length; j++) {
    const by = sheet.after.by[j];
    if (by === 0) continue;
    const i = (Math.floor(j / 400) - sheet.shifts[by].dy) * 400 + (j % 400) - sheet.shifts[by].dx;
    expect(seen.has(i)).toBe(false);
    seen.add(i);
    expect(sheet.before.by[i]).toBe(by);
  }
  expect(seen.size).toBe(sheet.before.by.filter((by) => by > 0).length);
});

test('two columns can go different ways', () => {
  const [left, right] = [letters(1, { count: 12 }), letters(2, { x: 220, count: 12 })];
  const both = (down: number): Block => ({ height: 200, draw: (image, y) => { for (let k = 0; k < 5; k++) { left.draw(image, y + k * 24); right.draw(image, y + k * 31 + down); } } });
  const sheet = partsOf(page([both(0)]), page([both(26)]));
  expect(waysIn(sheet, 24, 40, 100, 60)[0]).toBe('0,0');
  expect(waysIn(sheet, 224, 50, 100, 60)[0]).toBe('0,26');
});

test('something short that looks the same somewhere else is only a chance', () => {
  /** Letters that stand on the right and further down afterwards, and other ones at their old place. */
  const known = (count: number, scale: number): boolean => {
    const [own, other] = [letters(3, { x: 60, count, step: 7.25 }), letters(4, { x: 60, count, step: 7.25 })];
    const spot = (blocks: [Block, number, number][]): Block => ({ height: 90, draw: (image, y) => { for (const [block, right, down] of blocks) block.draw({ ...image, data: image.data.subarray(right * 4) }, y + down); } });
    const sheet = new Sheet(page([WORDS[0], spot([[own, 0, 20]]), WORDS[1]]), page([WORDS[0], spot([[other, 0, 20], [own, 170, 50]]), WORDS[1]]));
    findParts(sheet, scale);
    return waysIn(sheet, 232, 40 + 6 + 50, 5, 10).includes('170,30');
  };
  expect([known(5, 1), known(12, 1)]).toEqual([false, true]);
  // In a picture with more pixels for each one of the page, everything has more corners.
  expect([known(12, 2), known(20, 2)]).toEqual([false, true]);
});

test('large shapes are found as well, though they have hardly any corners', () => {
  const shapes = [text(1, 3), text(2, 5), text(3, 4)];
  const [before, after] = [page(shapes), page([NOTICE, ...shapes, NOTICE])];
  expect(survey(new Sheet(before, after).before).samples.count).toBe(0);
  const sheet = partsOf(before, after);
  for (const k of [1, 2, 3]) expect(waysIn(sheet, 24, after.tops[k] + 8, 200, 48)).toEqual(['0,53']);
});

test('things can be a pixel higher or lower than what is above them', () => {
  const sheet = partsOf(page(WORDS), page([...WORDS.slice(0, 5), { ...WORDS[5], height: 15 }, ...WORDS.slice(6)]));
  const before = page(WORDS);
  expect(waysIn(sheet, 24, before.tops[7] + 1, 200, 12)).toEqual(['0,1']);
  // It belongs to the way that everything else has gone, or the other way around.
  const [a, b] = [sheet.after.by[before.tops[2] * 400 + 40], sheet.after.by[(before.tops[7] + 4) * 400 + 40]];
  expect(sheet.shifts[a].base).toBe(sheet.shifts[b].base);
});

test('a few pixels that are a little darker do not stop it, but they are not the same', () => {
  const [before, after] = [page([photo(1, 120)]), page([photo(1, 120)])];
  fill(after, 60, 60, 1, 1, [90, 90, 90]);
  const sheet = partsOf(before, after);
  expect(wayAt(sheet, 60, 60)).toBeNull();
  expect(wayAt(sheet, 80, 60)).toEqual([0, 0]);
  expect(waysIn(sheet, 24, 90, 160, 40)).toEqual(['0,0']);
});

test('two pictures that have nothing in common have no parts in common', () => {
  const sheet = partsOf(page([photo(1, 200, { x: 0, width: 400 })], { room: 0 }), page([photo(2, 200, { x: 0, width: 400 })], { room: 0 }));
  expect(sheet.after.state.filter((state) => state !== UNKNOWN).length).toBeLessThan(400);
});

test('pictures can have different sizes, and be very small', () => {
  const after = page([...WORDS, ...WORDS], { width: 440 });
  expect(waysIn(partsOf(page(WORDS), after), 24, 60, 200, 100)[0]).toBe('0,0');
  for (const [w, h] of [[1, 1], [3, 200], [200, 3]]) expect(() => partsOf(blank(w, h), blank(h, w))).not.toThrow();
});

test('what is the same grows up to the first pixel that is not', () => {
  const [before, after] = [page([row(text(1, 3), NOTICE)]), page([row(text(1, 3), NOTICE)])];
  fill(after, 101, 30, 13, 9, [255, 0, 0]);
  const sheet = partsOf(before, after);
  grow(sheet);
  for (let y = 0; y < after.height; y++) for (let x = 0; x < 400; x++) {
    const isInside = x >= 101 && x < 114 && y >= 30 && y < 39;
    if (isInside || Math.min(Math.abs(x - 101), Math.abs(x - 113)) > 5) expect(wayAt(sheet, x, y) !== null, `${x},${y}`).toBe(!isInside);
  }
});

test('the border of a box can be up to three pixels away from what is in it', () => {
  const card = (more: number): Block => ({ height: 90, draw: (image, y) => { box(90 + more, [240, 246, 252], { border: [160, 170, 185] }).draw(image, y); text(5, 3).draw(image, y + 8); } });
  for (const [more, isKnown] of [[2, true], [3, true], [5, false]] as const) {
    const [before, after] = [page([card(0), text(6, 1)]), page([card(more), text(6, 1)])];
    const sheet = partsOf(before, after);
    grow(sheet);
    const border = (after.tops[0] + 89 + more) * 400 + 200;
    expect(sheet.after.by[border] > 0 && sheet.shifts[sheet.after.by[border]].dy === more, `${more} more`).toBe(isKnown);
  }
});
