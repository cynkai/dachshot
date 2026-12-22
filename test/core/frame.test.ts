import { describe, expect, test } from 'vitest';
import { crop, stripOf } from '../../bench/hand.ts';
import { findSpots, isBetter, isGood, type Print, type Table, takePrint, type Tried, waysToLay } from '../../src/core/frame.ts';
import { Aligner, type Join } from '../../src/core/layout.ts';
import { inPixels } from '../../src/core/sides.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, desktop, fill, page, withNoise } from '../pictures.ts';

const print = ({ width, height, data }: Pixels): Print => takePrint(width, height, (from, to) => data.subarray(from * width * 4, to * width * 4));

/** A page with a margin of 60 on both sides, on a screen that is somewhere else all around it. */
const [WIDTH, MARGIN] = [520, 60];
const text = page(77, WIDTH - 2 * MARGIN, 4000);
const content = blank(WIDTH, text.height);
for (let y = 0; y < text.height; y++) content.data.set(text.data.subarray(y * text.width * 4, (y + 1) * text.width * 4), (y * WIDTH + MARGIN) * 4);

/** Rectangles that somebody has drawn around the page: left, top, width and height. */
const drawn: [number, number, number, number][] = [
  [31, 0, 460, 640],
  [40, 410, 441, 652],
  [22, 850, 470, 631],
  [35, 1240, 452, 660],
];
const shots = drawn.map(([x, y, w, h]) => crop(content, x, y, w, h));

describe('pictures that were cut out by hand', () => {
  test('are found to the right or left of each other, to the pixel', () => {
    const { spots } = findSpots(shots.map(print));
    expect(spots.map((spot) => spot?.left)).toEqual([9, 18, 0, 13]);
  });

  test('are found in spite of noise', () => {
    const { spots } = findSpots(shots.map((shot, k) => print(withNoise(shot, k, 12))));
    expect(spots.map((spot) => spot?.left)).toEqual([9, 18, 0, 13]);
  });

  test('begin and end at the same place where there is nothing to lose', () => {
    const prints = shots.map(print);
    const [table] = waysToLay(prints);
    // All of them show what is between columns 40 and 481. What is beyond that is blank.
    expect(table).toMatchObject({ width: 441, uneven: { left: 0, right: 0 }, rows: [640, 652, 631, 660] });
    expect(table.spans.map(({ left, width }) => [left, width])).toEqual([[-9, 460], [0, 441], [-18, 470], [-5, 452]]);
    const { order, joins } = new Aligner(shots.map((shot, k) => stripOf(crop(shot, -table.spans[k].left, 0, table.width, shot.height), table.margins[k]))).arrange();
    expect(order).toEqual([0, 1, 2, 3]);
    expect(joins.map((j) => [j.offset, j.confidence])).toEqual([[410, 'exact'], [440, 'exact'], [390, 'exact']]);
  });

  test('keep what only some of them show at the sides', () => {
    const lined = { ...content, data: content.data.slice() };
    // Something else is on the screen left of the page.
    for (let y = 0; y < 4000; y += 9) fill(lined, 26, y, 3, 4, [20, 20, 20]);
    const [table] = waysToLay(drawn.map(([x, y, w, h]) => print(crop(lined, x, y, w, h))));
    expect(table).toMatchObject({ width: 459, uneven: { left: 18, right: 0 } });
    expect(table.spans[2]).toMatchObject({ left: 0, width: 470 });
    expect(table.margins.every(({ left }) => left === 18)).toBe(true);
  });

  test('are not taken for that if they are the same picture at other sizes', () => {
    const smaller = (shot: Pixels, part: number): Pixels => {
      const [width, height] = [Math.round(shot.width * part), Math.round(shot.height * part)];
      const out = blank(width, height);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) out.data[(y * width + x) * 4 + c] = shot.data[(Math.floor(y / part) * shot.width + Math.floor(x / part)) * 4 + c];
      return out;
    };
    const whole = [0, 400].map((y) => crop(content, 0, y, WIDTH, 640));
    expect(waysToLay([whole[0], smaller(whole[1], 0.7)].map(print))).toEqual([]);
  });

  test('are left alone if they have nothing in common, or all show the full width', () => {
    const photo = (seed: number, width: number): Pixels => withNoise(blank(width, 400, [128, 128, 128]), seed, 90);
    expect(waysToLay([photo(1, 300), photo(2, 340), shots[0]].map(print))).toEqual([]);
    // Only the bars at both ends were cut off here.
    expect(waysToLay([crop(content, 0, 0, WIDTH, 600), crop(content, 0, 380, WIDTH, 550)].map(print))).toEqual([]);
    expect(waysToLay([print(content)])).toEqual([]);
  });
});

describe('windows that were cut out by hand', () => {
  const MENU = 180;
  const windows = [0, 380, 790, 1150].map((y, k) => desktop(text, y, 700, { left: MENU, now: k }));
  // The rectangle goes around the menu as well, and begins higher or lower each time.
  const rectangles = [[6, 9], [0, 0], [11, 4], [3, 17]];
  const cut = windows.map((image, k) => crop(image, rectangles[k][0], rectangles[k][1], image.width - rectangles[k][0], 700 - rectangles[k][1] - k));

  test('are laid so that what does not scroll is on top of itself', () => {
    const { spots, hasTops } = findSpots(cut.map(print));
    expect(hasTops).toBe(true);
    expect(spots).toEqual(rectangles.map(([left, top]) => ({ left, top })));
  });

  test('are joined with one menu beside them', () => {
    const [table] = waysToLay(cut.map(print));
    expect(table.spans.map(({ top }) => top)).toEqual([9, 0, 4, 17]);
    const placed = cut.map((image, k) => {
      const canvas = blank(table.width, image.height);
      const { left } = table.spans[k];
      for (let y = 0; y < image.height; y++) canvas.data.set(image.data.subarray((y * image.width + Math.max(0, -left)) * 4, (y + 1) * image.width * 4), (y * table.width + Math.max(0, left)) * 4);
      return canvas;
    });
    const strips = placed.map((image, k) => stripOf(image, table.margins[k]));
    const { joins } = new Aligner(strips).arrange();
    // Every picture counts its own rows, whatever part of it was compared.
    expect(joins.map((j) => j.offset)).toEqual([380 - 9, 410 + 4, 360 + 13]);
    expect(joins.map((j) => j.confidence)).toEqual(['exact', 'exact', 'exact']);
    for (const { still, upper } of joins) expect(Math.abs(inPixels(still, strips[upper], table.width).left!.width - MENU)).toBeLessThanOrEqual(11);
  });
});

describe('ways to lay the pictures', () => {
  const tried = (confidences: Join['confidence'][], isLevel = false, hasStill = false): Tried => ({ joins: confidences.map((confidence) => ({ confidence }) as Join), table: { isLevel } as Table, aligner: { hasStill } as Aligner });

  test('are better the more certain joins they lead to', () => {
    expect(isBetter(tried(['exact', 'exact']), tried(['exact', 'check']))).toBe(true);
    expect(isBetter(tried(['exact', 'check']), tried(['exact', 'none']))).toBe(false);
    expect([isGood(tried(['exact', 'exact'])), isGood(tried(['exact', 'check']))]).toEqual([true, false]);
  });

  test('are worth nothing if they go by something that is not there', () => {
    expect(isBetter(tried(['exact']), tried(['exact'], true, false))).toBe(true);
    expect(isBetter(tried(['exact']), tried(['exact'], true, true))).toBe(false);
    expect([isGood(tried(['exact'], true, false)), isGood(tried(['exact'], true, true))]).toEqual([false, true]);
  });
});
