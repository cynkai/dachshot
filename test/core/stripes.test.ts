import { describe, expect, it } from 'vitest';
import { STRIPES, wearsStripes } from '../../src/core/stripes.ts';
import { toStrip } from '../../src/core/strip.ts';
import type { Pixels, Strip } from '../../src/core/types.ts';
import { blank, fill, numbered, page, type Rgb, screen, sheet } from '../pictures.ts';

const [WIDTH, HEIGHT] = [1440, 900];
const strip = (image: Pixels): Strip => toStrip(image, 8);

/** Draws the band as a browser does. Where a stripe covers a row only in part, that has a colour in between. */
function wear(image: Pixels, top: number, unit: number, dark: Rgb, light: Rgb, left = 0, width = image.width): Pixels {
  const total = STRIPES.reduce((sum, tall) => sum + tall, 0) * unit;
  for (let y = Math.floor(top); y < top + total; y++) {
    let [share, at] = [0, top];
    for (const [k, tall] of STRIPES.entries()) {
      if (k % 2 === 0) share += Math.max(0, Math.min(y + 1, at + tall * unit) - Math.max(y, at));
      at += tall * unit;
    }
    fill(image, left, y, width, 1, light.map((value, c) => Math.round(value + (dark[c] - value) * share)) as Rgb);
  }
  return image;
}

const LIGHT: [Rgb, Rgb] = [[191, 206, 219], [223, 233, 241]];
const DARK: [Rgb, Rgb] = [[57, 73, 86], [18, 26, 33]];

describe('the band that the watching page wears', () => {
  it.each([
    ['as it is', 0, 2],
    ['below the bars of a browser', 87, 2],
    ['on a screen with twice as many pixels', 174, 4],
    ['at 125 %', 108.75, 2.5],
    ['at 150 %', 130.5, 3],
    ['at 90 %', 87, 1.8],
    ['at 67 %', 87, 1.34],
    ['at 200 % on such a screen', 180, 8],
  ])('is seen %s', (_, top, unit) => {
    for (const [dark, light] of [LIGHT, DARK]) expect(wearsStripes(strip(wear(screen(page(3, WIDTH, 3000), 200, HEIGHT, { top: 80 }), top, unit, dark, light)))).toBe(true);
  });

  it('is seen on a page that has something beside it', () => {
    const image = screen(page(3, WIDTH, 3000), 200, HEIGHT, { top: 80 });
    expect(wearsStripes(strip(wear(image, 87, 2, ...LIGHT, 420, 700)))).toBe(true);
  });

  it('is seen beside a dialog', () => {
    const image = wear(screen(page(3, WIDTH, 3000), 200, HEIGHT, { top: 80 }), 87, 2, ...LIGHT);
    fill(image, 290, 60, 860, 500, [250, 250, 250]);
    expect(wearsStripes(strip(image))).toBe(true);
  });

  it('is not seen where there is none', () => {
    const lines = blank(WIDTH, HEIGHT);
    for (let y = 40; y < HEIGHT; y += 44) fill(lines, 0, y, WIDTH, 1, [215, 218, 222]);
    const striped = blank(WIDTH, HEIGHT);
    for (let y = 0; y < HEIGHT; y += 8) fill(striped, 0, y, WIDTH, 4, [200, 210, 220]);
    const others = [page(3, WIDTH, HEIGHT), page(8, WIDTH, HEIGHT), numbered(WIDTH, 8), sheet(4, 12, 26), screen(page(5, WIDTH, 3000), 700, HEIGHT, { top: 80, bottom: 60, keyboard: true }), lines, striped];
    expect(others.map((image) => wearsStripes(strip(image)))).toEqual(others.map(() => false));
  });
});
