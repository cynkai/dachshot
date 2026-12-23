import { describe, expect, it } from 'vitest';
import { fringed, throughVideo } from '../../bench/video.ts';
import { stepBetween } from '../../src/core/step.ts';
import { toStrip } from '../../src/core/strip.ts';
import type { Pixels, Strip } from '../../src/core/types.ts';
import { blank, fill, line, numbered, page, random, type Rgb, screen } from '../pictures.ts';

const [WIDTH, HEIGHT] = [360, 640];
const chrome = { top: 60, bottom: 50 };
const strip = (image: Pixels): Strip => toStrip(image, 2);
const at = (content: Pixels, y: number): Strip => strip(screen(content, y, HEIGHT, chrome));

/** Something with a lot of detail, which looks the same every time. */
function photo(image: Pixels, y: number, height: number): void {
  const rand = random(77);
  for (let row = 0; row < height; row += 4) for (let x = 16; x < WIDTH - 16; x += 4) fill(image, x, y + row, 4, 4, [rand() * 255, rand() * 255, rand() * 255]);
}

/** Posts one below the other. Each has its own words, but all of them have the same photo. */
const POST = 400;
function feed(posts: number): Pixels {
  const image = blank(WIDTH, posts * POST);
  for (let k = 0; k < posts; k++) {
    const rand = random(200 + k);
    line(image, rand, 60, k * POST + 20, 120);
    for (let n = 0; n < 3; n++) line(image, rand, 16, k * POST + 56 + n * 24, 200 + rand() * 120);
    photo(image, k * POST + 140, 180);
    line(image, rand, 16, k * POST + 340, 90);
    fill(image, 0, k * POST + 385, WIDTH, 6, [235, 237, 240]);
  }
  return image;
}

/** A log, or another long list in which hardly anything changes from one line to the next. */
function log(entries: number): Pixels {
  // At 125 %, a line is as high as this.
  const image = blank(1260, Math.ceil(entries * 51.25));
  for (let k = 0; k < entries; k++) {
    const y = Math.round(k * 51.25);
    if (k % 5 === 4) fill(image, 0, y, 1260, 50, [232, 240, 255]);
    line(image, random(400 + k), 25, y + 16, 36);
    for (let n = 0; n <= (k * 7) % 4; n++) line(image, random(3), 60 + n * 250, y + 16, 240);
    fill(image, 0, y + 50, 1260, 1, [204, 204, 221]);
  }
  return image;
}

/** Lines that repeat themselves after a few of them, and differ only by a word at the beginning. */
function repeating(seed: number): Pixels {
  const rand = random(seed);
  const high = [28, 34, 41, 51.25, 66.5][Math.floor(rand() * 5)];
  const period = 1 + Math.floor(rand() * 6);
  const part = 12 + rand() * 40;
  const colours: Rgb[] = rand() < 0.5 ? [[200, 30, 30], [20, 90, 220], [10, 130, 60], [30, 30, 34], [150, 60, 180]] : [[30, 30, 34]];
  const image = blank(1260, 4200);
  for (let k = 0; k * high < 4150; k++) {
    const y = Math.round(k * high);
    const colour = colours[(k % period) % colours.length];
    if (k % 5 === 4 && seed % 3 === 0) fill(image, 0, y, 1260, Math.ceil(high) - 1, [232, 240, 255]);
    line(image, random(seed * 1000 + k), 25, y + 8, part, 14, colour);
    for (let n = 0; n <= (k * 7) % period; n++) line(image, random(seed), 90 + n * 200, y + 8, 190, 14, colour);
    if (seed % 2) fill(image, 0, y + Math.ceil(high) - 1, 1260, 1, [204, 204, 221]);
  }
  return image;
}

describe('how far a page has moved', () => {
  it('is certain for small steps and for large ones', () => {
    const content = page(41, WIDTH, 4000);
    for (const by of [1, 3, 40, 200, 430]) {
      expect(stepBetween(at(content, 700), at(content, 700 + by))).toMatchObject({ by, isSure: true });
      expect(stepBetween(at(content, 700 + by), at(content, 700))).toMatchObject({ by: -by, isSure: true });
    }
  });

  it('is certain although a video has only one colour for every two rows', () => {
    const content = log(100);
    const seen = (y: number): Strip => toStrip(throughVideo(fringed(screen(content, y, 1576, chrome))), 7);
    const start = seen(1000);
    // Wherever letters have coloured edges, nothing is the same to the last pixel after an odd number of rows.
    for (const by of [37, 125, 250, 375, 625]) {
      const next = seen(1000 + by);
      expect(stepBetween(start, next)).toMatchObject({ by, isSure: true });
      expect(stepBetween(next, start)).toMatchObject({ by: -by, isSure: true });
    }
  });

  // All of them went wrong at some time.
  it.each([
    [7, 1576, [223, -340]],
    [10, 900, [133, 266, 61]],
    [15, 1576, [865, 45, -119]],
    [17, 1576, [317, -298]],
    [18, 900, [-375, -289, 290]],
    [22, 900, [-209, 209]],
    [103, 1576, [219, 14]],
    [105, 1576, [-785, 752]],
    [110, 900, [-394, 16]],
    [121, 1576, [623, -553]],
    [129, 1576, [405, -771, -299]],
  ])('is never certain and wrong in a list that repeats itself: %d', (seed, rows, steps) => {
    const content = repeating(seed);
    const seen = (y: number): Strip => toStrip(throughVideo(fringed(screen(content, y, rows, chrome))), 7);
    const start = seen(1100);
    for (const by of steps) {
      const step = stepBetween(start, seen(1100 + by));
      if (step?.isSure) expect(Math.abs(step.by - by)).toBeLessThanOrEqual(1);
    }
  });

  it('knows between which rows it scrolls', () => {
    const content = page(41, WIDTH, 4000);
    const [top, bottom] = stepBetween(at(content, 700), at(content, 760))!.area!;
    expect(Math.abs(top - chrome.top)).toBeLessThan(20);
    expect(Math.abs(bottom - (HEIGHT - chrome.bottom))).toBeLessThan(20);
  });

  it('is not mistaken for the way to the same photo in another post', () => {
    const content = feed(8);
    for (const by of [30, 90, 150]) expect(stepBetween(at(content, 500), at(content, 500 + by))).toMatchObject({ by, isSure: true });
    // Further than what one screen shows. Only the photos look as if they belonged together.
    for (const by of [2 * POST - 30, 2 * POST, 2 * POST + 60]) expect(stepBetween(at(content, 420), at(content, 420 + by))?.isSure).not.toBe(true);
  });

  it('is in doubt if another way explains everything, and this one does not', () => {
    // Ten entries further down, everything but the numbers looks as if the list had gone up a little.
    const list = numbered(720, 60);
    const seen = (y: number): Strip => toStrip(screen(list, y, 640, { top: 60, bottom: 50 }));
    for (const by of [1240, 1260, 1280]) expect(stepBetween(seen(0), seen(by))?.isSure).not.toBe(true);
    for (const by of [40, 80, 160]) expect(stepBetween(seen(0), seen(by))).toMatchObject({ by, isSure: true });
  });

  it('is in doubt when nothing but a photo is left on both screens', () => {
    const [before, after] = [0, 1].map((k) => {
      const image = page(50 + k, WIDTH, HEIGHT);
      photo(image, k === 0 ? HEIGHT - chrome.bottom - 90 : chrome.top, 90);
      return screen(image, 0, HEIGHT, {});
    });
    // The first one ends with the upper half of a photo, and the second one begins with the same.
    for (const image of [before, after]) for (const [y, height] of [[0, chrome.top], [HEIGHT - chrome.bottom, chrome.bottom]]) fill(image, 0, y, WIDTH, height, [245, 245, 247]);
    expect(stepBetween(strip(before), strip(after))?.isSure).not.toBe(true);
  });

  it('is nothing when there is nothing in common', () => {
    expect(stepBetween(at(page(1, WIDTH, 800), 0), at(page(2, WIDTH, 800), 0))?.isSure).not.toBe(true);
    expect(stepBetween(at(page(1, WIDTH, 800), 0), strip(blank(WIDTH, 700)))).toBeNull();
  });
});
