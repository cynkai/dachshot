import { describe, expect, it } from 'vitest';
import { Aligner } from '../../src/core/layout.ts';
import { areaAround, findMarks, measureThumb, type Thumb } from '../../src/core/scrollbar.ts';
import { toStrip } from '../../src/core/strip.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill, line, page, random, type Rgb, screen } from '../pictures.ts';

const [WIDTH, HEIGHT] = [720, 800];
const chrome = { top: 60, bottom: 50 };
const ROWS = [200, 640, 1090, 1500];
const content = page(17, WIDTH, 6000);

interface Bar {
  x: number;
  w: number;
  h: number;
  thumb: Rgb;
  /** Without a track, the thumb floats above the page. */
  track?: Rgb;
}

const topOf = (row: number): number => chrome.top + 20 + Math.round(row * 0.11);

/** Screenshots of a page with a scroll bar. */
function shots(bar: Bar | null, show = content, rows = ROWS): Pixels[] {
  return rows.map((row, k) => {
    const image = screen(show, row, HEIGHT, { ...chrome, clock: k });
    if (!bar) return image;
    if (bar.track) fill(image, bar.x - 2, chrome.top, bar.w + 4, HEIGHT - chrome.top - chrome.bottom, bar.track);
    fill(image, bar.x, topOf(row), bar.w, bar.h, bar.thumb);
    return image;
  });
}

function crop({ width, height, data }: Pixels, left: number, w: number): Pixels {
  const out = blank(w, height);
  for (let y = 0; y < height; y++) out.data.set(data.subarray((y * width + left) * 4, (y * width + left + w) * 4), y * w * 4);
  return out;
}

function find(images: Pixels[]): (Thumb | null)[] {
  const strips = images.map((image) => toStrip(image));
  const { bars, joins } = new Aligner(strips).arrange();
  const marks = findMarks(strips, bars, joins);
  return images.map((image, i) => {
    if (!marks[i]) return null;
    const { left, width } = areaAround(marks[i], strips[i].group, image.width);
    return measureThumb(crop(image, left, width), left, marks[i], strips[i].group);
  });
}

describe('finding the scroll bar', () => {
  it('finds the thumb in its track, to the pixel', () => {
    const bar: Bar = { x: 705, w: 11, h: 90, thumb: [150, 152, 155], track: [241, 241, 241] };
    const found = find(shots(bar));
    found.forEach((thumb, k) => {
      expect(thumb).toMatchObject({ x: 705, w: 11, y: topOf(ROWS[k]), h: 90 });
      // The row that will be drawn over it shows nothing but the track.
      const image = shots(bar)[k];
      expect(image.data[(thumb!.empty! * WIDTH + 710) * 4]).toBe(241);
    });
  });

  it('finds one in the dark as well', () => {
    const found = find(shots({ x: 706, w: 10, h: 60, thumb: [79, 79, 79], track: [30, 30, 30] }));
    expect(found.every((thumb) => thumb?.h === 60)).toBe(true);
  });

  it('finds one that floats above lines of the page', () => {
    const list = blank(WIDTH, 6000);
    const rand = random(4);
    for (let y = 0; y < 6000; y += 44) {
      line(list, rand, 20, y + 14, 200 + rand() * 380);
      fill(list, 0, y + 43, WIDTH, 1, [215, 218, 222]);
    }
    const found = find(shots({ x: 708, w: 8, h: 100, thumb: [120, 120, 122] }, list));
    found.forEach((thumb, k) => {
      expect(thumb?.empty).toBeNull();
      // The column before it, from which it will be painted over, must not be a part of it.
      expect(thumb!.x).toBeLessThanOrEqual(708);
      expect(thumb!.x).toBeGreaterThan(700);
      expect(thumb!.x + thumb!.w).toBeGreaterThanOrEqual(716);
      expect([thumb!.y, thumb!.h]).toEqual([topOf(ROWS[k]), 100]);
    });
  });

  it('finds nothing where there is none', () => {
    expect(find(shots(null))).toEqual([null, null, null, null]);
  });

  it('leaves alone what belongs to the page', () => {
    // A mark beside every tenth paragraph looks like a thumb, but moves along with the text.
    const marked = { ...content, data: new Uint8ClampedArray(content.data) };
    for (let y = 300; y < 6000; y += 700) fill(marked, 706, y, 8, 80, [120, 120, 122]);
    expect(find(shots(null, marked))).toEqual([null, null, null, null]);
  });

  it('leaves alone what stays where it is', () => {
    const images = shots(null);
    for (const image of images) fill(image, 700, 300, 12, 90, [40, 90, 200]);
    expect(find(images)).toEqual([null, null, null, null]);
  });

  it('needs more than one screenshot', () => {
    const bar: Bar = { x: 705, w: 11, h: 90, thumb: [150, 152, 155], track: [241, 241, 241] };
    expect(find(shots(bar, content, [500]))).toEqual([null]);
    // Two of the same place prove nothing either.
    expect(findMarks([], [], [])).toEqual({});
  });
});
