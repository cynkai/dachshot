import { describe, expect, it } from 'vitest';
import { Aligner, type Join } from '../../src/core/layout.ts';
import { findHandles, findMarks } from '../../src/core/scrollbar.ts';
import { toStrip } from '../../src/core/strip.ts';
import { chooseThumbs, measureThumb, type Thumb } from '../../src/core/thumb.ts';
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
function shots(bar: Bar | null, show = content, rows = ROWS, topOf = (row: number): number => chrome.top + 20 + Math.round(row * 0.11)): Pixels[] {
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

function find(images: Pixels[], change = (joins: Join[]): Join[] => joins): (Thumb | null)[] {
  const strips = images.map((image) => toStrip(image));
  const { bars, joins } = new Aligner(strips).arrange();
  const marks = findMarks(strips, bars, change(joins));
  const ways = Object.entries(marks).map(([i, list]) => [i, measureThumb(list, strips[Number(i)].group, images[0].width, (left, width) => crop(images[Number(i)], left, width))]);
  const thumbs = chooseThumbs(Object.fromEntries(ways));
  return images.map((_, i) => thumbs[i] ?? null);
}

/** Lines of text with a rule below each of them, and stripes behind some if wanted. */
function lines(stripe?: Rgb): Pixels {
  const list = blank(WIDTH, 6000);
  const rand = random(4);
  for (let y = 0; y < 6000; y += 44) {
    if (stripe && (y / 44) % 3 === 0) fill(list, 0, y, WIDTH, 43, stripe);
    line(list, rand, 20, y + 14, 200 + rand() * 380);
    fill(list, 0, y + 43, WIDTH, 1, [215, 218, 222]);
  }
  return list;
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
    const found = find(shots({ x: 708, w: 8, h: 100, thumb: [120, 120, 122] }, lines()));
    found.forEach((thumb, k) => {
      expect(thumb?.empty).toBeNull();
      // The column before it, from which it will be painted over, must not be a part of it.
      expect(thumb!.x).toBeLessThanOrEqual(708);
      expect(thumb!.x).toBeGreaterThan(700);
      expect(thumb!.x + thumb!.w).toBeGreaterThanOrEqual(716);
      expect([thumb!.y, thumb!.h]).toEqual([topOf(ROWS[k]), 100]);
    });
  });

  it('finds it right below the title bar, and right above the lower one', () => {
    // From the first row of a page to the last one, as most people scroll.
    const rows = [0, 440, 900, 1310];
    const room = HEIGHT - chrome.top - chrome.bottom - 90;
    const at = (row: number): number => chrome.top + Math.round((row / 1310) * room);
    const bar: Bar = { x: 705, w: 11, h: 90, thumb: [150, 152, 155] };
    for (const track of [[241, 241, 241] as Rgb, undefined]) {
      const found = find(shots({ ...bar, track }, lines(), rows, at));
      expect(found.map((thumb) => thumb && [thumb.y, thumb.h])).toEqual(rows.map((row) => [at(row), 90]));
    }
  });

  it('finds it below a dark title bar', () => {
    // At the very top of a light page, the column beside it changes more than the thumb does.
    const rows = [0, 440, 900];
    const at = (row: number): number => chrome.top + Math.round(row * 0.11);
    const images = shots({ x: 706, w: 10, h: 90, thumb: [193, 193, 193] }, lines(), rows, at);
    for (const image of images) fill(image, 0, 0, WIDTH, chrome.top, [35, 52, 68]);
    expect(find(images).map((thumb) => thumb && [thumb.y, thumb.h])).toEqual(rows.map((row) => [at(row), 90]));
  });

  it('finds it beside the header of a page', () => {
    // The header stays where it is, and the scroll bar begins as high up as the header does.
    const rows = [0, 380, 800];
    const at = (row: number): number => chrome.top + Math.round(row * 0.11);
    const images = shots({ x: 705, w: 11, h: 90, thumb: [150, 152, 155], track: [241, 241, 241] }, content, rows, at);
    for (const image of images) {
      fill(image, 0, chrome.top, 703, 50, [40, 70, 130]);
      line(image, random(3), 20, chrome.top + 18, 200, 14, [255, 255, 255]);
    }
    const found = find(images);
    expect(found.map((thumb) => thumb && [thumb.x, thumb.w, thumb.y, thumb.h])).toEqual(rows.map((row) => [705, 11, at(row), 90]));
    for (const [k, thumb] of found.entries()) expect(images[k].data[(thumb!.empty! * WIDTH + 710) * 4]).toBe(241);
  });

  it('finds it above the header of a page', () => {
    // On a phone, the header is as wide as the screen.
    const rows = [0, 380, 800];
    const at = (row: number): number => chrome.top + 4 + Math.round(row * 0.11);
    const images = shots(null, content, rows);
    for (const [k, image] of images.entries()) {
      fill(image, 0, chrome.top, WIDTH, 60, [40, 70, 130]);
      line(image, random(3), 20, chrome.top + 18, 200, 14, [255, 255, 255]);
      fill(image, 708, at(rows[k]), 8, 90, [150, 152, 155]);
    }
    const found = find(images);
    expect(found.map((thumb) => thumb && [thumb.y, thumb.h])).toEqual(rows.map((row) => [at(row), 90]));
    // What is beside it has to be drawn over it. A row from below would leave a gap in the header.
    expect(found[0]!.empty).toBeNull();
  });

  it('finds a tall one on two screenshots of a short page', () => {
    // More than half of the page is on the screen, so the thumb covers many rows on both of them.
    const rows = [0, 460];
    const at = (row: number): number => chrome.top + Math.round(row * 0.6);
    for (const track of [[241, 241, 241] as Rgb, undefined]) {
      const found = find(shots({ x: 705, w: 11, h: 412, thumb: [150, 152, 155], track }, lines(), rows, at));
      expect(found.map((thumb) => thumb && [thumb.y, thumb.h])).toEqual(rows.map((row) => [at(row), 412]));
    }
  });

  it('is not misled by what begins right below it', () => {
    // On one of the screenshots, there is a gap between two cards just where the thumb ends.
    const cards = lines();
    fill(cards, 0, 1090 + topOf(1090) - chrome.top + 100, WIDTH, 34, [226, 229, 235]);
    const found = find(shots({ x: 708, w: 8, h: 100, thumb: [120, 120, 122] }, cards));
    expect(found.map((thumb) => thumb && [thumb.y, thumb.h])).toEqual(ROWS.map((row) => [topOf(row), 100]));
  });

  it('finds it on compressed screenshots', () => {
    // JPEG leaves traces around every edge. At the end of the page, there is a clean row only further up.
    const rows = [0, 440, 900, 1310];
    const at = (row: number): number => chrome.top + Math.round((row / 1310) * (HEIGHT - chrome.top - chrome.bottom - 90));
    const images = shots({ x: 705, w: 11, h: 90, thumb: [150, 152, 155], track: [241, 241, 241] }, content, rows, at);
    const rand = random(31);
    for (const [k, { data }] of images.entries()) {
      for (const edge of [at(rows[k]), at(rows[k]) + 90]) {
        for (let y = Math.max(chrome.top, edge - 6); y < Math.min(HEIGHT - chrome.bottom, edge + 6); y++) {
          const most = 6 - Math.abs(y - edge) / 2;
          for (let p = (y * WIDTH + 703) * 4; p < (y * WIDTH + 718) * 4; p++) if (p % 4 < 3) data[p] += (rand() * 2 - 1) * most;
        }
      }
    }
    const found = find(images);
    expect(found.map((thumb) => thumb && [thumb.x, thumb.w])).toEqual(rows.map(() => [705, 11]));
    for (const [k, thumb] of found.entries()) {
      expect(Math.abs(thumb!.y - at(rows[k]))).toBeLessThanOrEqual(8);
      expect(Math.abs(thumb!.y + thumb!.h - at(rows[k]) - 90)).toBeLessThanOrEqual(8);
      expect(thumb!.empty).not.toBeNull();
      expect(Math.abs(images[k].data[(thumb!.empty! * WIDTH + 710) * 4] - 241)).toBeLessThanOrEqual(3);
    }
  });

  it('finds one that floats above stripes', () => {
    const found = find(shots({ x: 706, w: 10, h: 100, thumb: [170, 170, 172] }, lines([215, 225, 250])));
    expect(found.map((thumb) => thumb && [thumb.y, thumb.h])).toEqual(ROWS.map((row) => [topOf(row), 100]));
  });

  it('finds a thin one on a wide screen', () => {
    // Five columns of the screen are compared as one, and the thumb covers only one of those as a whole.
    const wide = page(23, 1920, 2200);
    const rows = [100, 540, 990];
    const images = rows.map((row, k) => {
      const image = screen(wide, row, HEIGHT, { ...chrome, clock: k });
      fill(image, 1911, topOf(row), 7, 100, [120, 120, 122]);
      return image;
    });
    const found = find(images);
    expect(found.map((thumb) => thumb && [thumb.y, thumb.h])).toEqual(rows.map((row) => [topOf(row), 100]));
    for (const thumb of found) expect([thumb!.x <= 1911, thumb!.x > 1905, thumb!.x + thumb!.w >= 1918]).toEqual([true, true, true]);
  });

  it('finds it although one of the joins is wrong', () => {
    const bar: Bar = { x: 705, w: 11, h: 90, thumb: [150, 152, 155], track: [241, 241, 241] };
    const found = find(shots(bar), (joins) => joins.map((join, k) => (k === 2 ? { ...join, offset: join.offset + 330, confidence: 'check' } : join)));
    expect(found.map((thumb) => thumb?.y)).toEqual(ROWS.map((row) => topOf(row)));
  });

  it('is not content with the mark in a table of contents', () => {
    // The scroll bar is between the page and the contents.
    const images = shots({ x: 600, w: 11, h: 90, thumb: [150, 152, 155], track: [241, 241, 241] });
    images.forEach((image, k) => {
      fill(image, 613, chrome.top, WIDTH - 613, HEIGHT - chrome.top - chrome.bottom, [255, 255, 255]);
      // It says which chapter is being read, so it goes down as well.
      fill(image, 640, topOf(ROWS[k]) + 30, 6, 30, [30, 90, 200]);
    });
    expect(find(images).map((thumb) => thumb?.x)).toEqual([600, 600, 600, 600]);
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

  it('leaves alone what only seems to move', () => {
    // It stays where it is, but its upper end looks a little different on one of the screenshots.
    const images = shots(null);
    images.forEach((image, k) => fill(image, 700, k === 3 ? 304 : 300, 12, k === 3 ? 296 : 300, [40, 90, 200]));
    expect(find(images)).toEqual([null, null, null, null]);
  });

  it('leaves alone a line that goes down with the page', () => {
    // As in a table of contents, but without a scroll bar beside it.
    const images = shots(null);
    images.forEach((image, k) => {
      fill(image, 600, chrome.top, WIDTH - 600, HEIGHT - chrome.top - chrome.bottom, [255, 255, 255]);
      fill(image, 620, topOf(ROWS[k]), 3, 60, [30, 90, 200]);
    });
    expect(find(images)).toEqual([null, null, null, null]);
  });

  it('leaves alone the ends of two bubbles', () => {
    // Both are right at the end of the page, as tall as each other, and further down on the second screenshot.
    const chat = blank(WIDTH, 2400, [240, 242, 245]);
    const rand = random(12);
    for (let y = 20; y < 2400; y += 70) {
      const isMine = y === 160 || y === 790;
      if (!isMine) fill(chat, 10, y, 300, 50, [255, 255, 255]);
      else fill(chat, 420, y, 294, 50, [47, 124, 246]);
      line(chat, rand, isMine ? 432 : 22, y + 18, 270, 14, isMine ? [255, 255, 255] : [30, 30, 34]);
    }
    expect(find(shots(null, chat, [0, 520]))).toEqual([null, null]);
  });

  it('leaves alone the end of a picture', () => {
    // On the last screenshot, only the lower part of it is left, and it looks the same everywhere at its right end.
    const drawn = { ...content, data: new Uint8ClampedArray(content.data) };
    fill(drawn, 16, 1330, 689, 250, [255, 255, 255]);
    for (let x = 16; x < 690; x += 9) fill(drawn, x, 1330, 9, 250, [(x * 7) % 256, (x * 13) % 256, (x * 29) % 256]);
    fill(drawn, 690, 1330, 13, 250, [235, 40, 160]);
    expect(find(shots(null, drawn))).toEqual([null, null, null, null]);
  });

  it('needs more than one screenshot', () => {
    const bar: Bar = { x: 705, w: 11, h: 90, thumb: [150, 152, 155], track: [241, 241, 241] };
    expect(find(shots(bar, content, [500]))).toEqual([null]);
    // Two of the same place prove nothing either.
    expect(findMarks([], [], [])).toEqual({});
  });
});

describe('finding the handle before it is known how the screenshots belong together', () => {
  const MIXED = [1090, 200, 4100, 640, 2900];
  const bar: Bar = { x: 705, w: 11, h: 90, thumb: [150, 152, 155], track: [241, 241, 241] };
  const handles = (images: Pixels[]) => {
    const strips = images.map((image) => toStrip(image));
    return findHandles(strips, new Aligner(strips).bars, 0);
  };
  const middles = (rows: number[], h: number): number[] => rows.map((row) => topOf(row) + h / 2);

  it('finds it in any order, and far apart from each other', () => {
    for (const [show, look] of [[content, bar], [lines(), { ...bar, track: undefined }], [lines([215, 225, 250]), { x: 708, w: 8, h: 90, thumb: [120, 120, 122] }]] as [Pixels, Bar][]) {
      const found = handles(shots(look, show, MIXED));
      expect(found?.isAtEnd).toBe(true);
      expect(found?.height).toBeCloseTo(90, 0);
      found!.at.forEach((at, k) => expect(Math.abs(at - middles(MIXED, 90)[k])).toBeLessThanOrEqual(1));
    }
  });

  it('finds a small one of a very long page', () => {
    expect(handles(shots({ ...bar, h: 12 }, content, MIXED))?.at).toEqual(middles(MIXED, 12));
  });

  it('finds one that is about to fade away', () => {
    // On a Mac, it gets lighter and lighter as soon as nobody scrolls.
    const images = shots(null, lines(), MIXED);
    images.forEach((image, k) => fill(image, 708, topOf(MIXED[k]), 8, 90, [120 + k * 28, 120 + k * 28, 122 + k * 28]));
    const found = handles(images);
    found!.at.forEach((at, k) => expect(Math.abs(at - middles(MIXED, 90)[k])).toBeLessThanOrEqual(1));
  });

  it('finds it between the page and something else', () => {
    const images = shots({ ...bar, x: 560 }, content, MIXED);
    for (const image of images) {
      fill(image, 573, chrome.top, WIDTH - 573, HEIGHT - chrome.top - chrome.bottom, [250, 250, 251]);
      for (let k = 0; k < 12; k++) line(image, random(400 + k), 590, chrome.top + 24 + k * 50, 110);
    }
    expect(handles(images)?.at).toEqual(middles(MIXED, 90));
  });

  it('wants to see it on all of them, and just as tall', () => {
    const [one, two, ...others] = shots(bar, content, MIXED);
    expect(handles([one, two, ...others, ...shots(null, content, [900])])).toBeNull();
    // Another page is not as long, so its thumb is taller.
    expect(handles([one, two, ...shots({ ...bar, h: 120 }, content, [2900])])).toBeNull();
    expect(handles([one])).toBeNull();
  });

  it('finds nothing where there is none', () => {
    expect(handles(shots(null, content, MIXED))).toBeNull();
    // It stays where it is.
    const images = shots(null, content, MIXED);
    for (const image of images) fill(image, 700, 300, 12, 90, [40, 90, 200]);
    expect(handles(images)).toBeNull();
  });

  it('is not misled by the end of a bubble, or of a picture', () => {
    const post = (y: number, picture: boolean): Pixels => {
      const image = shots(null, content, [y * 7])[0];
      fill(image, 400, y - 20, WIDTH - 400, 180, [255, 255, 255]);
      if (picture) for (let x = 420; x < WIDTH - 4; x += 12) fill(image, x, y, 12, 90, [(x * 7) % 200, (x * 13) % 200, (x * 29) % 200]);
      else fill(image, 420, y, WIDTH - 424, 90, [47, 124, 246]);
      if (!picture) line(image, random(y), 432, y + 30, 250, 14, [255, 255, 255]);
      return image;
    };
    for (const picture of [false, true]) expect(handles([post(200, picture), post(500, picture)])).toBeNull();
  });
});
