import { describe, expect, test } from 'vitest';
import { average, type Cover, paintCovers, SOLID, tileColor, tileSize } from '../../src/core/cover.ts';
import { NO_BARS } from '../../src/core/align.ts';
import { compare, DIFFERENCE, findSame, makePatch, phoneWidth, pick, searchable } from '../../src/core/patch.ts';
import { buildPlan } from '../../src/core/plan.ts';
import { NO_COLUMNS } from '../../src/core/sides.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill, line, random, withNoise } from '../pictures.ts';

/** A chat with three people. Person 1 writes at 60, 360 and 560. */
function chat(): Pixels {
  const image = blank(540, 800);
  const name = (who: number, y: number, width = 60): void => line(image, random(who), 90, y, width, 12, [60, 60, 70]);
  const picture = (who: number, y: number): void => {
    const rand = random(who * 100);
    fill(image, 20, y, 50, 50, [200, 120 + who * 20, 90]);
    for (let n = 0; n < 12; n++) fill(image, 20 + Math.floor(rand() * 40), y + Math.floor(rand() * 40), 10, 10, [rand() * 255, rand() * 255, rand() * 255]);
  };
  [1, 2, 3, 1, 2, 1].forEach((who, n) => {
    const y = 60 + n * 100;
    picture(who, y);
    name(who, y);
    fill(image, 90, y + 22, 300, 44, [228, 232, 240]);
    line(image, random(50 + n), 104, y + 36, 260, 16);
  });
  return image;
}

describe('tapping', () => {
  const image = chat();

  test('takes the whole name, and only the name', () => {
    const rect = pick(image, 110, 166)!;
    expect(rect.x).toBeLessThanOrEqual(90);
    expect(rect.x + rect.w).toBeGreaterThanOrEqual(135);
    expect(rect.x + rect.w).toBeLessThan(170);
    expect(rect.y).toBeGreaterThanOrEqual(154);
    expect(rect.y + rect.h).toBeLessThanOrEqual(180);
  });

  test('takes a line of text without its bubble', () => {
    const rect = pick(image, 200, 104)!;
    expect(rect.w).toBeGreaterThan(200);
    expect(rect.w).toBeLessThan(290);
    expect(rect.h).toBeLessThan(26);
  });

  test('takes the whole profile picture', () => {
    const rect = pick(image, 45, 85)!;
    expect(rect.x).toBeLessThanOrEqual(20);
    expect(rect.y).toBeLessThanOrEqual(60);
    expect(rect.x + rect.w).toBeGreaterThanOrEqual(70);
    expect(rect.y + rect.h).toBeGreaterThanOrEqual(110);
    expect(rect.w).toBeLessThan(60);
  });

  test('measures by the letters on a computer, where a screen can have any width', () => {
    // The same chat in the corner of a screen that is four times as wide.
    const wide = blank(2160, 1200);
    for (let y = 0; y < image.height; y++) wide.data.set(image.data.subarray(y * 540 * 4, (y + 1) * 540 * 4), y * 2160 * 4);
    expect(phoneWidth(image)).toBeGreaterThan(300);
    const phone = phoneWidth(wide);
    expect(phone / 540).toBeGreaterThan(0.6);
    expect(phone / 540).toBeLessThan(1.7);
    for (const [x, y] of [[45, 85], [110, 166], [200, 104]]) expect(pick(wide, x, y, phone)).toEqual(pick(image, x, y));
    // Measured by the width of the screen, everything seems to be tiny.
    expect(pick(wide, 45, 85)!.w).not.toBe(pick(image, 45, 85)!.w);
  });

  test('takes nothing from an empty spot', () => {
    expect(pick(image, 500, 760)).toBeNull();
    expect(pick(blank(200, 200), 100, 100)).toBeNull();
  });
});

describe('finding the same thing again', () => {
  const image = chat();
  const rows = (found: { y: number }[]): number[] => found.map((r) => Math.round((r.y - 50) / 100 - 0.05));

  test.each([
    ['a clean screenshot', image],
    ['a compressed one', withNoise(image, 9, 12)],
  ])('finds every copy of a name in %s and no other name', (_, picture) => {
    const patch = makePatch(image, pick(image, 110, 66)!)!;
    expect(rows(findSame(searchable(picture), patch))).toEqual([0, 3, 5]);
  });

  test('tells profile pictures apart', () => {
    const patch = makePatch(image, pick(image, 45, 185)!)!;
    expect(rows(findSame(searchable(image), patch))).toEqual([1, 4]);
  });

  test('tells small names apart by a single short stroke, also after compression', () => {
    const list = blank(400, 260);
    for (let k = 0; k < 6; k++) {
      line(list, random(7), 60, 20 + k * 40, 64, 12, [60, 60, 70]);
      // Every other person has one more stroke in the first letter.
      if (k % 2 === 1) fill(list, 64, 24 + k * 40, 2, 3, [60, 60, 70]);
    }
    for (const [image, what] of [[list, 'as it is'], [withNoise(list, 3, 12), 'compressed']] as const) {
      const rect = pick(image, 80, 26)!;
      const patch = makePatch(image, rect)!;
      const ready = searchable(image);
      // As a part of a letter, that is so little that it could be noise.
      expect(compare(ready, patch, rect.x - patch.inner.x, rect.y + 40), what).toBeLessThan(DIFFERENCE);
      expect(findSame(ready, patch).map((r) => r.y - rect.y), what).toEqual([0, 80, 160]);
    }
  });

  describe('in a list of initials on plain colours', () => {
    /** Rows of 40 pixels: the letter is one of two shapes. */
    const people: [[number, number, number], 'L' | 'T'][] = [[[200, 110, 70], 'L'], [[200, 110, 70], 'T'], [[70, 150, 200], 'L'], [[200, 110, 70], 'L'], [[70, 150, 200], 'T'], [[200, 110, 70], 'T']];
    const list = blank(800, 1700);
    fill(list, 0, 0, 800, 1700, [236, 240, 244]);
    people.forEach(([color, letter], n) => {
      const y = 100 + n * 200;
      fill(list, 40, y, 110, 110, color);
      fill(list, letter === 'L' ? 80 : 90, y + 35, 10, 40, [255, 255, 255]);
      fill(list, 80, letter === 'L' ? y + 65 : y + 35, 30, 10, [255, 255, 255]);
      fill(list, 180, y, 500, 90, [255, 255, 255]);
    });
    const patches = [0, 1, 2].map((n) => makePatch(list, { x: 40, y: 100 + n * 200, w: 110, h: 110 })!);

    test('tells letters and colours apart', () => {
      const found = patches.map((patch) => findSame(searchable(list), patch).map((r) => (r.y - 100) / 200));
      expect(found).toEqual([[0, 3], [1, 5], [2]]);
    });

    test('rules empty areas out at first sight, light ones and dark ones', () => {
      for (const { anchors, slack } of patches) {
        for (let v = 0; v < 256; v++) expect(anchors.filter((a) => Math.abs(a.v - v) > slack).length).toBeGreaterThan(1);
      }
    });
  });

  test('does not find a short name inside a longer one', () => {
    const names = blank(400, 200);
    line(names, random(3), 20, 20, 44, 14);
    line(names, random(3), 20, 80, 44, 14);
    line(names, random(3), 20, 140, 44, 14);
    fill(names, 58, 140, 3, 14, [30, 30, 34]);
    const rect = pick(names, 30, 26)!;
    const found = findSame(searchable(names), makePatch(names, rect)!);
    expect(found.map((r) => r.y)).toEqual([rect.y, rect.y + 60]);
  });

  test('refuses to search for something with no detail', () => {
    expect(makePatch(blank(100, 100), { x: 10, y: 10, w: 40, h: 20 })).toBeNull();
    expect(makePatch(image, { x: 10, y: 10, w: 2, h: 2 })).toBeNull();
  });
});

describe('covers', () => {
  const cover: Cover = { image: 0, x: 10, y: 20, w: 40, h: 16, group: 3, style: 'mosaic', tone: [120, 130, 140] };
  const plan = buildPlan(100, [80, 80], [0, 1], [{ upper: 0, lower: 1, offset: 40, seam: 60, confidence: 'exact', alternatives: [], still: NO_COLUMNS }], [NO_BARS, NO_BARS], { topBar: true, bottomBar: true, marks: true, columns: true });
  const paint = (covers: Cover[], band: number): Uint8ClampedArray => {
    const out = new Uint8ClampedArray(plan.width * plan.height * 4).fill(255);
    for (let y = 0; y < plan.height; y += band) {
      const rows = Math.min(band, plan.height - y);
      paintCovers(out.subarray(y * 400, (y + rows) * 400), plan, covers, y, rows);
    }
    return out;
  };

  test('hides every pixel of the rectangle and nothing else', () => {
    const out = paint([{ ...cover, style: 'solid' }], 200);
    for (let y = 0; y < plan.height; y++) {
      for (let x = 0; x < 100; x++) {
        const inside = x >= 10 && x < 50 && y >= 20 && y < 36;
        expect(out[(y * 100 + x) * 4]).toBe(inside ? SOLID[0] : 255);
      }
    }
  });

  test('looks the same however the picture is cut into bands', () => {
    expect(paint([cover], 7)).toEqual(paint([cover], 200));
  });

  test('is only drawn where its own screenshot is shown', () => {
    // Image 0 ends at row 60, so the lower half of this cover belongs to a part that is not shown.
    const out = paint([{ ...cover, y: 50, h: 20, style: 'solid' }], 200);
    expect(out[(59 * 100 + 20) * 4]).toBe(SOLID[0]);
    expect(out[(60 * 100 + 20) * 4]).toBe(255);
  });

  test('a mosaic depends on the average colour only', () => {
    const colors = Array.from({ length: 10 }, (_, k) => tileColor(cover, k, 0));
    expect(new Set(colors.map(String)).size).toBeGreaterThan(6);
    expect(tileColor({ ...cover, x: 99, y: 1 }, 4, 0)).toEqual(colors[4]);
    expect(tileSize(cover)).toBe(4);
    expect(average(new Uint8Array([10, 20, 30, 255, 30, 40, 50, 255]))).toEqual([20, 30, 40]);
  });
});
