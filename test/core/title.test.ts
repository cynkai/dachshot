import { describe, expect, it } from 'vitest';
import { endOfBar, startOfBar, titleIn } from '../../src/core/title.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill, line, random } from '../pictures.ts';

/** The upper part of a chat on a phone: a clock, a way back, a title with a second line and buttons. */
function bar({ picture = false }: { picture?: boolean } = {}): Pixels {
  const image = blank(400, 700, [214, 224, 232]);
  fill(image, 0, 0, 400, 92, [250, 250, 250]);
  fill(image, 0, 91, 400, 1, [210, 212, 216]);
  line(image, random(1), 28, 18, 40, 13);
  fill(image, 340, 18, 28, 12, [30, 30, 34]);
  // An arrow and the number of unread messages.
  line(image, random(2), 12, 56, 26, 14);
  if (picture) fill(image, 54, 48, 36, 36, [90, 130, 170]);
  const x = picture ? 102 : 130;
  line(image, random(3), x, 50, 120, 15);
  line(image, random(4), x, 72, 100, 10, [120, 122, 128]);
  // A magnifying glass and three lines.
  for (const [w, h, dx, dy] of [[14, 2, 0, 0], [2, 14, 0, 0], [2, 14, 12, 0], [14, 2, 0, 12]]) fill(image, 330 + dx, 58 + dy, w, h, [30, 30, 34]);
  for (const dy of [0, 6, 12]) fill(image, 366, 58 + dy, 16, 2, [30, 30, 34]);
  // The chat itself.
  fill(image, 60, 130, 200, 36, [255, 255, 255]);
  line(image, random(5), 72, 140, 160, 14);
  return image;
}

describe('the title of a chat', () => {
  it('is found with the line below it, but without clock and buttons', () => {
    const found = titleIn(bar(), 92, 400).sort((a, b) => a.y - b.y);
    expect(found).toHaveLength(2);
    expect(found[0].x).toBeLessThanOrEqual(130);
    expect(found[0].x + found[0].w).toBeGreaterThan(225);
    expect(found.every(({ x, y, w, h }) => x >= 126 && y > 44 && x + w < 262 && y + h <= 92)).toBe(true);
  });

  it('includes the picture of the group', () => {
    const found = titleIn(bar({ picture: true }), 92, 400);
    expect(found).toHaveLength(3);
    const { x, y, w, h } = found.find((r) => r.w < 50)!;
    expect([x <= 54, y <= 48, x + w >= 90, y + h >= 84]).toEqual([true, true, true, true]);
  });

  it('is nothing if there is no bar', () => {
    expect(titleIn(bar(), 0, 400)).toEqual([]);
    expect(titleIn(blank(400, 700), 92, 400)).toEqual([]);
  });
});

describe('where the bars are', () => {
  it('is known from a single screenshot', () => {
    const shot = bar();
    fill(shot, 0, 620, 400, 80, [250, 250, 250]);
    fill(shot, 0, 620, 400, 1, [210, 212, 216]);
    line(shot, random(6), 30, 650, 120, 14, [150, 150, 156]);
    expect(Math.abs(endOfBar(shot, 400) - 92)).toBeLessThanOrEqual(1);
    expect(Math.abs(startOfBar(shot, 400) - 621)).toBeLessThanOrEqual(1);
  });

  it('is at both ends of the screenshot if there are none', () => {
    expect([endOfBar(blank(400, 700), 400), startOfBar(blank(400, 700), 400)]).toEqual([0, 700]);
  });
});
