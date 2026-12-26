import { describe, expect, test } from 'vitest';
import { Shades } from '../../src/compare/shades.ts';
import { Sheet } from '../../src/compare/sheet.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill, random, type Rgb } from '../pictures.ts';

/** Two pictures at the same place, where every pixel that is not the very same is looked at. */
function shades(before: Pixels, after: Pixels): Shades {
  const sheet = new Sheet(before, after);
  const found = new Shades(sheet);
  for (let i = 0; i < sheet.after.px.length; i++) if (sheet.before.px[i] !== sheet.after.px[i]) found.add(i, i);
  return found;
}
/** A picture where every pixel has a colour that depends on where it is. */
function drawn(width: number, height: number, colorAt: (x: number, y: number) => Rgb): Pixels {
  const image = blank(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) fill(image, x, y, 1, 1, colorAt(x, y));
  return image;
}
const boxes = (found: Shades): unknown[] => found.plain().map(({ box: { x, y, w, h } }) => [x, y, w, h]);

describe('a plain area with nearly the same colour', () => {
  test('is another one if all of it is lighter', () => {
    const [before, after] = [blank(120, 80), blank(120, 80)];
    fill(before, 16, 16, 64, 32, [240, 240, 240]);
    fill(after, 16, 16, 64, 32, [241, 240, 240]);
    const found = shades(before, after);
    expect(boxes(found)).toEqual([[16, 16, 64, 32]]);
    expect(found.others(found.plain())).toBe(0);
  });

  test('does not count twice if it is not as wide as the squares that are looked at', () => {
    const [before, after] = [blank(120, 80), blank(120, 80)];
    fill(before, 19, 19, 64, 32, [240, 240, 240]);
    fill(after, 19, 19, 64, 32, [240, 240, 238]);
    const found = shades(before, after);
    expect(boxes(found)).toEqual([[24, 24, 56, 24]]);
    expect(found.others(found.plain())).toBe(0);
  });

  test('is nothing if it is only a single square', () => {
    const [before, after] = [blank(120, 80), blank(120, 80)];
    fill(after, 16, 16, 8, 8, [254, 254, 254]);
    const found = shades(before, after);
    expect(boxes(found)).toEqual([]);
    // But it is a little darker.
    expect(found.others([])).toBe(1);
  });

  test('is only a part of a gradient if that has become longer', () => {
    const gradient = (length: number): Pixels => drawn(200, 160, (_, y) => {
      const light = 250 - Math.floor((y * 40) / length);
      return [light, light, light];
    });
    expect(boxes(shades(gradient(400), gradient(440)))).toEqual([]);
  });
});

describe('something that is a little lighter or darker', () => {
  const noise = (seed: number, more: number): Pixels => {
    const rand = random(seed);
    return drawn(80, 80, (x, y) => {
      const light = Math.round(100 + 60 * Math.sin(x / 9) * Math.cos(y / 7) + rand() * 2) + (x < 40 && y < 40 ? more : 0);
      return [light, light, light];
    });
  };

  test('counts if all of it is', () => {
    expect(shades(noise(1, 0), noise(1, 2)).others([])).toBe(1);
  });

  test('does not if it is only noise', () => {
    expect(shades(noise(1, 0), noise(2, 0)).others([])).toBe(0);
  });
});
