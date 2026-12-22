import { describe, expect, test } from 'vitest';
import { findEverybody } from '../../src/core/everybody.ts';
import type { Rect } from '../../src/core/plan.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill, line, random } from '../pictures.ts';

describe('finding everybody beside a list of other chats', () => {
  const ROWS = [40, 160, 280, 400, 520];

  /** A window 900 pixels wide. Pictures of 40 pixels stand right beside the list. */
  function shot(x: number, border: number | null): Pixels {
    const image = blank(900, 640);
    for (let k = 0; k < 15; k++) line(image, random(700 + k), 20, 14 + k * 42, 150, 14, [90, 94, 100]);
    if (border !== null) fill(image, border, 0, 1, 640, [214, 217, 222]);
    for (const [k, y] of ROWS.entries()) {
      fill(image, x, y, 40, 40, [90 + ((k * 61) % 130), 80 + ((k * 97) % 120), 200]);
      line(image, random(900 + k), x + 13, y + 12, 24, 16, [255, 255, 255]);
      line(image, random(500 + k), x + 52, y + 1, 90, 14, [30, 110, 190]);
      line(image, random(600 + k), x + 52, y + 24, 260, 14);
    }
    return image;
  }

  const facesIn = async (image: Pixels, left: number): Promise<Rect[]> => {
    const { people } = await findEverybody([{ image: 0, top: 0, bottom: 0, start: 0, pixels: () => image }], 400, { left, right: 0 });
    return people.flatMap(({ faces }) => faces.map(({ rect }) => rect)).sort((a, b) => a.y - b.y);
  };

  test.each([
    ['ends before the pictures', 256, 250],
    ['is said to be a little wider than it is', 262, 265],
  ])('hides all of every picture if the list %s', async (_, x, left) => {
    const faces = await facesIn(shot(x, null), left);
    expect(faces).toHaveLength(ROWS.length);
    for (const [k, { x: from, y, w, h }] of faces.entries()) {
      expect([from <= x, y <= ROWS[k], from + w >= x + 40, y + h >= ROWS[k] + 40]).toEqual([true, true, true, true]);
      expect(w).toBeLessThan(50);
    }
  });

  test('does not look beyond the line at which the list ends', async () => {
    const faces = await facesIn(shot(262, 249), 250);
    expect(faces).toHaveLength(ROWS.length);
    for (const { x } of faces) expect(Math.abs(x - 261)).toBeLessThanOrEqual(3);
  });
});
