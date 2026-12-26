import { describe, expect, test } from 'vitest';
import { groupsOf } from '../../src/compare/areas.ts';
import { grow } from '../../src/compare/grow.ts';
import { findPaper } from '../../src/compare/paper.ts';
import { findParts } from '../../src/compare/parts.ts';
import { CHANGED, Sheet, SLIGHT } from '../../src/compare/sheet.ts';
import { explain, findSlight, looksAlike, squaresOf, waysAround, waysElsewhere } from '../../src/compare/slight.ts';
import { findWords } from '../../src/compare/words.ts';
import type { Pixels } from '../../src/core/types.ts';
import { fill, type Rgb } from '../pictures.ts';
import { type Block, box, cover, letters, packed, page, text } from './page.ts';

const PAGE = [text(1, 2), text(2, 4)];
const INK: Rgb = [30, 30, 34];

function sheetOf(before: Pixels, after: Pixels): Sheet {
  const sheet = new Sheet(before, after);
  findParts(sheet);
  grow(sheet);
  findPaper(sheet);
  return sheet;
}
/** What is said about something between two texts that is drawn in another way. With `isNew`, nothing of it has been found so far. */
function between(before: Block, after: Block, scale = 1, isNew = false): { slight: number; changed: number } {
  const pages = [before, after].map((block) => page([PAGE[0], block, PAGE[1]]));
  const sheet = sheetOf(pages[0], pages[1]);
  if (isNew) for (const { px, state, by, width } of [sheet.before, sheet.after]) for (let i = pages[0].tops[1] * width; i < pages[0].tops[2] * width; i++) if (px[i] !== packed([255, 255, 255])) [state[i], by[i]] = [CHANGED, 0];
  const { slight } = findSlight(sheet, findWords(sheet, scale), scale);
  if (slight.length > 0) expect(sheet.after.state.includes(SLIGHT) || sheet.before.state.includes(SLIGHT)).toBe(true);
  const count = [sheet.before, sheet.after].reduce((sum, { state }) => sum + state.reduce((sum, state) => sum + Number(state === CHANGED), 0), 0);
  return { slight: slight.length, changed: count };
}
/** Letters that begin at a fraction of a pixel. */
const word = (x: number, color?: Rgb): Block => letters(7, { x, count: 10, color });
/** A round thing that begins at a fraction of a pixel. */
const dot = (x: number, y: number, size = 12): Block => ({ height: 30, draw: (image, top) => cover(image, { x: 60, y: top, w: 60, h: 30 }, (u, v) => Math.hypot(u - 60 - x, v - top - y) < size) });

/** A picture with so many rows, that needs as much room as before. */
const picture = (rows: number, height = 90): Block => ({
  height,
  draw: (image, y) => {
    for (let r = 0; r < rows; r++) for (let x = 0; x < 200; x++) {
      const wave = Math.sin(x / 5) * Math.cos((r * 80) / rows / 4);
      fill(image, 40 + x, y + r, 1, 1, [120 + 90 * wave, 120 + 60 * wave, 170 - 60 * wave]);
    }
  },
});

describe('something that is only drawn a fraction of a pixel further', () => {
  test('is nothing to see', () => {
    for (const more of [0.25, 0.5, 0.75]) {
      expect(between(word(40), word(40 + more)).changed, `a word ${more} further`).toBe(0);
      expect(between(dot(20, 15), dot(20, 15 + more)).changed, `a dot ${more} further down`).toBe(0);
    }
  });

  test('is a small arrow that is half a pixel lower, together with everything around it', () => {
    const arrow = (more: number): Block => ({ height: 30, draw: (image, top) => cover(image, { x: 180, y: top, w: 30, h: 30 }, (u, v) => v > top + 8 + more && Math.abs(u - 195) < 7.5 - (v - top - 8 - more), [68, 68, 68]) });
    const notice = box(49, [254, 243, 199]);
    for (const more of [0.25, 0.5]) {
      const [before, after] = [page([PAGE[0], arrow(0), PAGE[1]]), page([notice, PAGE[0], arrow(more), PAGE[1]])];
      const isFound = (sheet: Sheet): boolean => {
        findSlight(sheet, [], 1.5);
        return sheet.before.state.includes(CHANGED);
      };
      expect(isFound(sheetOf(before, after)), `${more} further down`).toBe(false);
      // Slanted edges look the same one pixel further to the side, so everything around it can have been taken for something that has gone there.
      const sheet = sheetOf(before, after);
      const wrong = sheet.shifts.push({ dx: -1, dy: 65, base: sheet.shifts.length, isFlow: false }) - 1;
      for (const [{ by, state, width }, top] of [[sheet.before, before.tops[1]], [sheet.after, after.tops[2]]] as const) for (let y = top; y < top + 30; y++) for (let x = 170; x < 220; x++) if (state[y * width + x] !== CHANGED) by[y * width + x] = wrong;
      expect(isFound(sheet), `${more} further down, and seen in the wrong place`).toBe(false);
    }
  });

  test('is a picture as well that is drawn again in another size', () => {
    // It is higher than any word.
    const { slight, changed } = between(picture(180, 190), picture(181, 190));
    expect(slight).toBeGreaterThan(0);
    expect(changed).toBe(0);
  });
});

test('something is not only drawn further if one part of it has gone up and the other one down', () => {
  /** Two dots of a drawing that begin at these rows. */
  const dots = (y: number, below: number): Block => ({ height: 60, draw: (image, top) => { for (const at of [y, below]) dot(20, 10, 4).draw(image, top + at); } });
  expect(between(dots(6, 20), dots(7, 21), 1, true).changed).toBe(0);
  expect(between(dots(6, 20), dots(5, 21), 1, true).changed).toBeGreaterThan(8);
});

describe('something else', () => {
  test('is another word', () => {
    expect(between(word(40), letters(8, { x: 40, count: 10 })).changed).toBeGreaterThan(50);
  });

  test('is another colour, even if it is not very different', () => {
    expect(between(word(40), word(40, [60, 30, 34])).changed).toBeGreaterThan(50);
    expect(between(word(40), word(40.5, [90, 30, 34])).changed).toBeGreaterThan(50);
  });

  test('is a line with another colour', () => {
    const line = (color: Rgb): Block => ({ height: 20, draw: (image, top) => fill(image, 40, top + 5, 200, 1, color) });
    expect(between(line(INK), line([120, 120, 124])).changed).toBeGreaterThan(100);
  });

  test('is a round thing that is larger', () => {
    expect(between(dot(20, 15, 12), dot(20, 15, 13.5)).changed).toBeGreaterThan(20);
  });
});

test('the last row of a picture is only a part of one of the page if there is no whole number of pixels for one', () => {
  const [before, after] = [page(PAGE), page(PAGE)];
  fill(after, 0, after.height - 1, 400, 1, [200, 200, 200]);
  const slight = (scale: number): number => findSlight(sheetOf(before, after), [], scale).slight.length;
  expect([slight(1), slight(1.5), slight(2)]).toEqual([0, 1, 0]);
});

describe('where something has gone', () => {
  const notice = box(37, [254, 243, 199]);
  const sheet = sheetOf(page([PAGE[0], picture(80), PAGE[1]]), page([notice, PAGE[0], picture(81), PAGE[1]]));
  const group = groupsOf(sheet).find(({ before, after }) => before.length > 0 && after.length > 0)!;

  test('is where everything around it has gone first', () => {
    const ways = waysAround(sheet, group.before, group.after, 1);
    expect(ways.filter(({ isWhole }) => !isWhole).map(({ dx, dy }) => [dx, dy])).toContainEqual([0, 53]);
    // Boxes can be drawn one pixel of the page further, and that is two of the picture if there are two for each.
    const down = (scale: number): number => Math.max(...waysAround(sheet, group.before, group.after, scale).map(({ dy }) => dy));
    expect(down(2)).toBe(down(1) + 1);
  });

  test('is right if it looks the same there', () => {
    const [good, bad] = [[{ dx: 0, dy: 53 }], [{ dx: 0, dy: 40 }]];
    for (const own of [group, { ...group, after: [] }, { ...group, before: [] }]) {
      expect(looksAlike(sheet, squaresOf(sheet, own), good, 1)).toBe(true);
      expect(looksAlike(sheet, squaresOf(sheet, own), bad, 1)).toBe(false);
    }
  });

  test('is elsewhere if everything around it has gone another way', () => {
    expect(waysElsewhere(sheet, group, 1)({ dx: 0, dy: 53 })).toBe(false);
    expect(waysElsewhere(sheet, group, 1)({ dx: 0, dy: 0 })).toBe(true);
    expect(waysElsewhere(sheet, group, 1)({ dx: 0, dy: 50 })).toBe(true);
    // With two pixels for one of the page, everything can be a little more off.
    expect(waysElsewhere(sheet, group, 2)({ dx: 0, dy: 50 })).toBe(false);
  });

  test('is as far to the side as what is above and below it if nothing is beside it', () => {
    const line = { before: [], after: [{ x: 0, y: sheet.after.height - 120, w: 400, h: 1 }] };
    expect([0, 3].map((dx) => waysElsewhere(sheet, line, 1)({ dx, dy: 53 }))).toEqual([false, true]);
  });

  test('is the way that explains most of it', () => {
    const squares = squaresOf(sheet, group);
    // Every mark is in one of them.
    expect(squares.flatMap(({ isBefore, marked }) => (isBefore ? marked : [])).sort((p, q) => p - q)).toEqual([...sheet.before.state.keys()].filter((i) => sheet.before.state[i] === CHANGED));
    const found = squares.map((square) => explain(sheet, square, [{ dx: 0, dy: 30 }, { dx: 0, dy: 53 }, { dx: 9, dy: 53 }], 1));
    expect(found.filter(({ way }) => way?.dx === 0 && way.dy === 53).length).toBeGreaterThan(found.length * 0.9);
    expect(found.reduce((sum, { off }) => sum + off, 0)).toBeLessThan(120);
  });
});

describe('a drawing that is a fraction of a pixel further', () => {
  /** Eight round things in a row. One of them can have another colour, or all of them. */
  const drawing = (more: number, colorOf = (_k: number): Rgb => INK): Block => ({
    height: 40,
    draw: (image, top) => {
      for (let k = 0; k < 8; k++) cover(image, { x: 30 + k * 40, y: top, w: 40, h: 40 }, (u, v) => Math.hypot(u - 50 - k * 40, v - top - 19 - more) < 17, colorOf(k));
    },
  });
  const RED: Rgb = [200, 40, 40];
  const left = (before: Block, after: Block): number[] => {
    const sheet = sheetOf(page([PAGE[0], before, PAGE[1]]), page([PAGE[0], after, PAGE[1]]));
    findSlight(sheet, [], 1);
    return [sheet.before, sheet.after].flatMap(({ state, width }) => {
      const columns = [...state.keys()].filter((i) => state[i] === CHANGED).map((i) => i % width);
      return columns.length > 0 ? [Math.min(...columns), Math.max(...columns)] : [];
    });
  };

  test('is not a change', () => {
    expect(left(drawing(0), drawing(0.4))).toEqual([]);
  });

  test('is one where something in it is different, and nowhere else', () => {
    const columns = left(drawing(0), drawing(0.4, (k) => (k === 5 ? RED : INK)));
    expect(columns).toHaveLength(4);
    for (const x of columns) expect(Math.abs(x - 250)).toBeLessThanOrEqual(24);
  });

  test('is one as a whole if most of it is different', () => {
    const [from, to] = left(drawing(0), drawing(0.4, (k) => (k % 4 < 3 ? RED : INK)));
    expect(to - from).toBeGreaterThan(280);
  });
});
