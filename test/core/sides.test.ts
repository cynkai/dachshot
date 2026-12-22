import { describe, expect, test } from 'vitest';
import { Aligner, type Layout } from '../../src/core/layout.ts';
import { inPixels, type Still } from '../../src/core/sides.ts';
import { toStrip } from '../../src/core/strip.ts';
import type { Pixels } from '../../src/core/types.ts';
import { turned } from '../../bench/load.ts';
import { blank, desktop, fill, line, page, random, screen, sheet, swiped } from '../pictures.ts';

const content = page(41, 640, 6000);
const HEIGHT = 640;

function arrange(shots: Pixels[], isTurned = false): Layout & { widths: [number, number][] } {
  const strips = shots.map((s) => toStrip(s));
  const layout = new Aligner(strips, undefined, isTurned).arrange();
  const widths = layout.joins.map(({ still }): [number, number] => {
    const { left, right }: Still = inPixels(still, strips[0], shots[0].width);
    return [left?.width ?? 0, right?.width ?? 0];
  });
  return { ...layout, widths };
}

/** A page on which nearly all lines end long before the right edge. */
function ragged(width: number, usual: number): Pixels {
  const image = blank(width, 6000);
  const rand = random(17);
  for (let k = 0; k < 240; k++) if (k % 5 !== 4) line(image, rand, 16, 10 + k * 25, k % 13 === 3 ? width - 24 : usual * (0.5 + rand() * 0.5));
  return image;
}

describe('columns beside the content', () => {
  test('are found, however much is highlighted in them', () => {
    const { joins, widths } = arrange([0, 420, 800, 1230].map((y, k) => desktop(content, y, HEIGHT, { left: 220, right: 180, now: k })));
    expect(joins.map((j) => [j.offset, j.confidence])).toEqual([[420, 'exact'], [380, 'exact'], [430, 'exact']]);
    for (const [left, right] of widths) {
      expect(Math.abs(left - 220)).toBeLessThanOrEqual(9);
      expect(Math.abs(right - 180)).toBeLessThanOrEqual(9);
    }
    // What fills the space below comes from a row without any text.
    expect(joins[0].still.left!.empty).toBeGreaterThan(20 + 8 * 34 + 14);
  });

  test('are still there on both sides of a gap', () => {
    const { joins, widths } = arrange([0, 420, 2600, 3000].map((y) => desktop(content, y, HEIGHT, { left: 220 })));
    expect(joins.map((j) => j.confidence)).toEqual(['exact', 'none', 'exact']);
    for (const [left] of widths) expect(Math.abs(left - 220)).toBeLessThanOrEqual(9);
  });

  test('may start further down the page', () => {
    // The column at the right scrolls with the page at first, and then stops. Its share of the detail is large.
    const at: [number, number][] = [[0, 0], [400, 300], [820, 300], [1250, 300]];
    const { order, joins, widths, duplicates } = arrange(at.map(([y, moved]) => desktop(content, y, HEIGHT, { right: 300, moved })));
    expect([order, duplicates]).toEqual([[0, 1, 2, 3], []]);
    expect(joins.map((j) => [j.offset, j.confidence])).toEqual([[400, 'exact'], [420, 'exact'], [430, 'exact']]);
    expect(widths[0]).toEqual([0, 0]);
    for (const [, right] of widths.slice(1)) expect(Math.abs(right - 300)).toBeLessThanOrEqual(12);
  });

  test('never take anything of the page with them', () => {
    // Nothing separates the page from the text beside it.
    const long = ragged(640, 400);
    const { joins, widths } = arrange([0, 420, 800, 1230].map((y) => desktop(long, y, HEIGHT, { left: 200, right: 180, plain: true })));
    expect(joins.map((j) => j.offset)).toEqual([420, 380, 430]);
    let last = 0;
    for (let i = 0; i < long.data.length; i += 4) if (long.data[i] < 100) last = Math.max(last, (i / 4) % 640);
    for (const [left, right] of widths) {
      expect(left).toBeGreaterThan(140);
      expect(left).toBeLessThanOrEqual(200 + 16);
      expect(right).toBeGreaterThan(140);
      expect(right).toBeLessThan(180 + 640 - last);
    }
  });

  test('are nothing that only floats above the page', () => {
    const wide = ragged(1000, 700);
    const shots = [0, 420, 800, 1230].map((y) => {
      const shot = screen(wide, y, HEIGHT);
      for (let k = 0; k < 9; k++) {
        fill(shot, 860, 190 + k * 48, 130, 40, [235, 250, 240]);
        line(shot, random(60 + k), 870, 203 + k * 48, 110);
      }
      return shot;
    });
    expect(arrange(shots).widths).toEqual([[0, 0], [0, 0], [0, 0]]);
  });

  test('are no rows of equal icons', () => {
    // A list that is scrolled by whole rows looks the same at its left side every time.
    const list = blank(900, 6000);
    for (let k = 0; k < 150; k++) {
      fill(list, 20, k * 40 + 8, 24, 24, [80, 140, 230]);
      fill(list, 26, k * 40 + 14, 12, 6, [255, 255, 255]);
      line(list, random(k), 70, k * 40 + 13, 200 + (k % 7) * 60);
    }
    const { joins, widths } = arrange([0, 400, 760].map((y) => screen(list, y, HEIGHT)));
    expect(joins.map((j) => j.offset)).toEqual([400, 360]);
    expect(widths).toEqual([[0, 0], [0, 0]]);
  });

  test('are the bars above and below a page that goes on to the side', () => {
    const table = sheet(5, 16, 17);
    const chrome = { top: 86, bottom: 64 };
    // The clock goes on. The first column of the table may stay, too.
    for (const first of [0, 110]) {
      const shots = [0, 170, 330, 510].map((x, clock) => turned(swiped(table, x, 390, { ...chrome, clock }, first)));
      const { joins, widths } = arrange(shots, true);
      expect(joins.map((j) => [j.offset, j.confidence])).toEqual([[170, 'exact'], [160, 'exact'], [180, 'exact']]);
      for (const [above, below] of widths) {
        expect(Math.abs(above - chrome.top)).toBeLessThanOrEqual(8);
        expect(Math.abs(below - chrome.bottom)).toBeLessThanOrEqual(8);
      }
    }
  });

  test('leave the same screen out that was taken again a minute later', () => {
    const table = sheet(5, 16, 17);
    const shots = [0, 170, 170, 170, 170].map((x, clock) => turned(swiped(table, x, 390, { top: 86, bottom: 64, clock })));
    const { joins, duplicates } = arrange(shots, true);
    expect(joins.map((j) => [j.offset, j.confidence])).toEqual([[170, 'exact']]);
    expect(duplicates).toEqual([2, 3, 4]);
  });

  test('are not looked for on a phone', () => {
    const narrow = page(3, 360, 4000);
    expect(arrange([0, 500, 1000].map((y) => screen(narrow, y, 780, { top: 60, bottom: 50 }))).widths).toEqual([[0, 0], [0, 0]]);
  });
});
