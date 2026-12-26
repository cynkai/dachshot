import { describe, expect, test } from 'vitest';
import { grow } from '../../src/compare/grow.ts';
import { findPaper } from '../../src/compare/paper.ts';
import { findParts } from '../../src/compare/parts.ts';
import { CHANGED, PAPER, SAME, Sheet, type Side, STRETCHED, UNKNOWN } from '../../src/compare/sheet.ts';
import type { Pixels } from '../../src/core/types.ts';
import { fill, type Rgb } from '../pictures.ts';
import { type Block, box, gap, page, text } from './page.ts';

const NOTICE = box(37, [254, 243, 199]);
const PAGE = [text(1, 2), text(2, 4), text(3, 3)];

function known(before: Pixels, after: Pixels): { sheet: Sheet; shades: number; states: (side: Side, x: number, y: number, w: number, h: number) => number[] } {
  const sheet = new Sheet(before, after);
  findParts(sheet);
  grow(sheet);
  const shades = findPaper(sheet);
  return {
    sheet,
    shades,
    states: ({ state, width }, x, y, w, h) => [...new Set(Array.from({ length: h }, (_, r) => [...state.subarray((y + r) * width + x, (y + r) * width + x + w)]).flat())].sort(),
  };
}

test('everything is known afterwards', () => {
  const { sheet } = known(page(PAGE), page([PAGE[0], NOTICE, ...PAGE.slice(1)]));
  for (const { state } of [sheet.before, sheet.after]) expect(state.includes(UNKNOWN)).toBe(false);
});

describe('something new', () => {
  test('has changed, and what is around it is only paper', () => {
    const after = page([PAGE[0], NOTICE, ...PAGE.slice(1)]);
    const { sheet, shades, states } = known(page(PAGE), after);
    expect(states(sheet.after, 20, after.tops[1], 360, 37)).toEqual([CHANGED]);
    expect(states(sheet.after, 0, after.tops[1] - 8, 400, 7)).not.toContain(CHANGED);
    expect(states(sheet.after, 0, after.tops[1] + 38, 400, 7)).not.toContain(CHANGED);
    expect(sheet.before.state.includes(CHANGED)).toBe(false);
    expect(shades).toBe(0);
  });

  test('can be a line that has nearly the colour of what is beside it', () => {
    const card = (border: Rgb): Block => box(60, [255, 255, 255], { border });
    const [before, after] = [page([PAGE[0], card([255, 255, 255]), PAGE[1]]), page([PAGE[0], card([248, 248, 248]), PAGE[1]])];
    const { sheet, states } = known(before, after);
    expect(states(sheet.after, 40, after.tops[1], 300, 1)).toEqual([CHANGED]);
    expect(states(sheet.after, 40, after.tops[1] + 2, 300, 50)).not.toContain(CHANGED);
  });

  test('can be a line that nobody can tell from what is beside it on either picture', () => {
    // The line around a box has the colour of the page first, and then that of the box.
    const [ground, white]: Rgb[] = [[238, 240, 244], [255, 255, 255]];
    const shown = (line: Rgb): ReturnType<typeof page> => page([PAGE[0], { height: 60, draw: (image, y) => { fill(image, 20, y, 360, 60, line); fill(image, 25, y + 5, 350, 50, white); } }, PAGE[1]], { ground });
    const [before, after] = [shown(ground), shown(white)];
    const sheet = new Sheet(before, after);
    // What is in the box and what is around it has not moved, and that is all that is known.
    for (const side of [sheet.before, sheet.after]) for (const [y, h] of [[0, 70], [105, 10], [150, after.height - 150]]) {
      side.state.fill(SAME, y * 400, (y + h) * 400);
      side.by.fill(sheet.shift(0, 0), y * 400, (y + h) * 400);
    }
    findPaper(sheet);
    for (const { state } of [sheet.before, sheet.after]) {
      const row = (y: number): Set<number> => new Set(state.subarray(y * 400 + 40, y * 400 + 340));
      for (const y of [0, 4, 55, 59]) expect(row(after.tops[1] + y)).toEqual(new Set([CHANGED]));
      for (const y of [-2, 6, 20, 53, 61]) expect(row(after.tops[1] + y)).toEqual(new Set([PAPER]));
    }
  });

  test('can be a shadow without any edge', () => {
    const shadow = (image: Pixels, y: number, dark: number): void => {
      for (let k = 0; k < 40; k++) fill(image, 60, y + k, 200, 1, Array(3).fill(255 - dark * (1 - Math.abs(k - 20) / 20)) as Rgb);
    };
    const blocks = [PAGE[0], gap(60), PAGE[1]];
    const [before, after] = [page(blocks), page(blocks)];
    shadow(after, after.tops[1] + 10, 24);
    const { sheet, states } = known(before, after);
    expect(states(sheet.after, 100, after.tops[1] + 26, 100, 8)).toEqual([CHANGED]);
    expect(states(sheet.after, 100, after.tops[1], 100, 8)).not.toContain(CHANGED);
  });
});

test('below the end of a page that is shorter than the window, there is nothing, and it does not matter how much of that', () => {
  const inWindow = (blocks: Block[]): ReturnType<typeof page> => page([...blocks, gap(600 - page(blocks).height - 16)]);
  const [short, long] = [inWindow(PAGE), inWindow([PAGE[0], NOTICE, ...PAGE.slice(1)])];
  expect([short.height, long.height]).toEqual([600, 600]);
  for (const [before, after] of [[short, long], [long, short]]) {
    const { sheet, states } = known(before, after);
    for (const side of [sheet.before, sheet.after]) expect(states(side, 0, 360, 400, 240)).not.toContain(CHANGED);
  }
  // Something else down there is new.
  const other = inWindow([PAGE[0], NOTICE, ...PAGE.slice(1)]);
  fill(other, 0, 420, 400, 180, [20, 24, 36]);
  const { sheet, states } = known(short, other);
  expect(states(sheet.after, 0, 420, 400, 180)).toEqual([CHANGED]);
});

test('an area with a slightly other colour is one, and noise in it is none', () => {
  const card = (light: number): Block => box(64, [light, light, light]);
  const { sheet, shades, states } = known(page([PAGE[0], card(240), PAGE[1]]), page([PAGE[0], card(241), PAGE[1]]));
  expect(states(sheet.after, 32, 88, 300, 40)).toEqual([CHANGED]);
  expect(shades).toBe(0);
  // A picture can be a little lighter without being another one.
  const photo = (more: number): Block => ({ height: 64, draw: (image, y) => { for (let r = 0; r < 64; r++) for (let x = 20; x < 220; x++) fill(image, x, y + r, 1, 1, Array(3).fill(128 + Math.round(60 * Math.sin(x / 7) * Math.cos(r / 5)) + more) as Rgb); } });
  expect(known(page([PAGE[0], photo(0), PAGE[1]]), page([PAGE[0], photo(2), PAGE[1]])).shades).toBe(1);
});

test('a gradient that is only longer is stretched, and another one has changed', () => {
  const ground = (height: number, last: Rgb): Block => ({ height, draw: (image, y) => { for (let k = 0; k < height; k++) fill(image, 0, y + k, 400, 1, [0, 1, 2].map((n) => 250 + ((last[n] - 250) * k) / height) as Rgb); } });
  const shown = (block: Block): ReturnType<typeof page> => page([PAGE[0], block, PAGE[1]], { room: 0 });
  const before = shown(ground(200, [150, 170, 250]));
  const at = [40, before.tops[1] + 120, 300, 16] as const;
  const longer = known(before, shown(ground(250, [150, 170, 250])));
  expect(longer.states(longer.sheet.after, ...at)).toContain(STRETCHED);
  expect(longer.states(longer.sheet.after, ...at)).not.toContain(CHANGED);
  const other = known(before, shown(ground(200, [250, 150, 170])));
  expect(other.states(other.sheet.after, ...at)).toEqual([CHANGED]);
  const same = known(before, shown(ground(200, [150, 170, 250])));
  expect(same.states(same.sheet.after, ...at)).not.toContain(CHANGED);
  expect([SAME, PAPER]).toEqual(expect.arrayContaining(same.states(same.sheet.after, ...at)));
});
