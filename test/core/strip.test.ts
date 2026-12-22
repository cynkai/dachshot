import { expect, test } from 'vitest';
import { columnGroup, commonWidth, toStrip } from '../../src/core/strip.ts';
import { blank, fill } from '../pictures.ts';

test('keeps every row and averages columns down to about 360', () => {
  expect(columnGroup(320)).toBe(1);
  expect(columnGroup(1080)).toBe(3);
  expect(columnGroup(1440)).toBe(4);
  const strip = toStrip(blank(1080, 50));
  expect([strip.cols, strip.rows]).toEqual([360, 50]);
});

test('uses perceived brightness', () => {
  const image = blank(4, 1, [0, 0, 0]);
  fill(image, 0, 0, 1, 1, [255, 0, 0]);
  fill(image, 1, 0, 1, 1, [0, 255, 0]);
  fill(image, 2, 0, 1, 1, [0, 0, 255]);
  fill(image, 3, 0, 1, 1, [255, 255, 255]);
  expect([...toStrip(image, 1).data]).toEqual([76, 150, 29, 255]);
});

test('averages the columns of a group and ignores leftovers', () => {
  const image = blank(5, 2, [0, 0, 0]);
  fill(image, 1, 0, 1, 2, [200, 200, 200]);
  const strip = toStrip(image, 2);
  expect(strip.cols).toBe(2);
  expect([...strip.data]).toEqual([100, 0, 100, 0]);
});

test('goes with the width most images have, and with the larger one in doubt', () => {
  expect(commonWidth([1080, 720, 1080])).toBe(1080);
  expect(commonWidth([720, 1080])).toBe(1080);
  expect(commonWidth([1440, 720, 720])).toBe(720);
});
