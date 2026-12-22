import type { Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { crop } from '../../bench/hand.ts';
import { readPng } from '../../bench/png-read.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, desktop, fill, line, page as makePage, random } from '../pictures.ts';
import { add, clickPicture, download, openSave, png, press, size, type Upload, useBrowser } from './app.ts';

const { open, problems } = useBrowser();

/** A page with a margin of 50 at both sides, as somebody sees it in a window. */
const [WIDTH, MARGIN] = [600, 50];
const text = makePage(13, WIDTH - 2 * MARGIN, 5000);
const content = blank(WIDTH, text.height);
for (let y = 0; y < text.height; y++) content.data.set(text.data.subarray(y * text.width * 4, (y + 1) * text.width * 4), (y * WIDTH + MARGIN) * 4);

type Drawn = [left: number, top: number, width: number, height: number];
const cutOut = (from: Pixels, drawn: Drawn[]): Promise<Upload[]> => Promise.all(drawn.map(([x, y, w, h], k) => png(crop(from, x, y, w, h), `cut-${k}.png`)));
/** Four rectangles around the page. No two of them are alike. */
const RECTANGLES: Drawn[] = [
  [24, 20, 553, 640],
  [31, 470, 540, 655],
  [18, 930, 566, 628],
  [27, 1330, 549, 660],
];

const wrong = (a: Pixels, b: Pixels): number => {
  if (a.width !== b.width || a.height !== b.height) return Infinity;
  let n = 0;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) n++;
  return n;
};
const saved = async (page: Page): Promise<Pixels> => {
  await openSave(page);
  const result = readPng((await download(page)).bytes);
  await page.locator('.save-dialog').getByRole('button', { name: 'Close' }).click();
  return result;
};
const says = (page: Page, what: string): Promise<unknown> => page.waitForFunction((wanted) => document.querySelector('.toast p')?.textContent?.startsWith(wanted), what);

describe('pictures that were cut out by hand', () => {
  it('are joined in any order, to the last pixel', async () => {
    const page = await open();
    const files = await cutOut(content, RECTANGLES);
    await add(page, [files[2], files[0], files[3], files[1]]);
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
    // The margins are blank, so all of it begins and ends where every picture does.
    expect(wrong(await saved(page), crop(content, 31, 20, 540, 1970))).toBe(0);
  });

  it('show at the sides what all of them have, and everything if somebody asks for it', async () => {
    const page = await open();
    // Beside the page is something else. Not every rectangle takes in as much of it.
    const lined = { ...content, data: content.data.slice() };
    for (let y = 0; y < content.height; y += 6) fill(lined, 26, y, 3, 3, [200, 30, 30]);
    await add(page, await cutOut(lined, RECTANGLES));
    expect(await page.textContent('.facts')).toBe('Every join is certain.At the sides, only what all of them show was kept. Show all of it');
    expect(await size(page)).toEqual([540, 1970]);
    await page.getByRole('button', { name: 'Show all of it' }).click();
    await page.waitForFunction(() => document.querySelector('.facts')?.textContent === 'Every join is certain.');
    expect(await size(page)).toEqual([553, 1970]);
    const all = await saved(page);
    const red = (from: number, to: number): number => {
      let n = 0;
      for (let y = from; y < to; y++) for (let x = 0; x < 14; x++) if (all.data[(y * all.width + x) * 4 + 1] === 30) n++;
      return n;
    };
    // The first and the third one show it, the second one ends before.
    expect(red(0, 440)).toBeGreaterThan(200);
    expect(red(1130, 1300)).toBeGreaterThan(80);

    // The same button as for everything else that was cut away brings the straight sides back.
    await press(page, 'Cut');
    await press(page, 'Make the sides even');
    await page.waitForFunction(() => document.querySelector('.measure')?.textContent?.startsWith('540'));
    await press(page, 'Done');
    expect(wrong(await saved(page), crop(lined, 31, 20, 540, 1970))).toBe(0);
  });

  it('keep hidden what is hidden when one comes in that reaches further to the left', async () => {
    const page = await open();
    const named = { ...content, data: content.data.slice() };
    for (const y of [300, 900, 1500]) {
      fill(named, 0, y - 6, WIDTH, 40, [255, 255, 255]);
      line(named, random(4242), 70, y, 120, 16);
    }
    fill(named, 6, 0, 2, content.height, [90, 90, 200]);
    const files = await cutOut(named, [...RECTANGLES.slice(0, 2), [2, 930, 582, 628], RECTANGLES[3]]);
    await add(page, files.slice(0, 2));
    await press(page, 'Hide');
    await clickPicture(page, 100, 300 - 20 + 8);
    await says(page, 'Hidden in 2 places.');
    await press(page, 'Done');
    await add(page, files.slice(2));
    await page.waitForFunction(() => document.querySelectorAll('.join').length === 3);
    const result = await saved(page);
    const ink = (image: Pixels, left: number, y: number): number => {
      let n = 0;
      for (let row = y; row < y + 16; row++) for (let x = left; x < left + 120; x++) if (image.data[(row * image.width + x) * 4] < 60) n++;
      return n;
    };
    for (const y of [300, 900, 1500]) {
      expect(ink(named, 70, y), 'the name as it was').toBeGreaterThan(100);
      expect(ink(result, 70 - 31, y - 20), `the name at ${y}`).toBe(0);
    }
    // Everything else is where it was.
    expect(ink(result, 70 - 31, 100 - 20)).toBe(ink(named, 70, 100));
  });

  it('show a menu only once that is on all of them', async () => {
    const page = await open();
    const MENU = 200;
    const drawn: Drawn[] = [[8, 11, 690, 640], [0, 0, 700, 660], [14, 6, 684, 648]];
    const windows = [0, 390, 800].map((y, k) => desktop(text, y, 680, { left: MENU, now: k }));
    await add(page, await Promise.all(windows.map((image, k) => png(crop(image, ...drawn[k]), `window-${k}.png`))));
    expect(await page.locator('.fact').first().textContent()).toBe('Every join is certain.');
    const result = await saved(page);
    const whole = desktop(text, 0, 800 + 6 + 648, { left: MENU });
    expect(wrong(result, crop(whole, 14, 11, 684, 800 + 6 + 648 - 11))).toBe(0);
  });
});

it('reported no errors along the way', () => {
  expect(problems).toEqual([]);
});
