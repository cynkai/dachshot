import type { Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { turned } from '../../bench/load.ts';
import { readPng } from '../../bench/png-read.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, line, page as makePage, random, screen, sheet, swiped } from '../pictures.ts';
import { add, clickPicture, download, openSave, png, press, size, type Upload, useBrowser } from './app.ts';

const { open, problems } = useBrowser();
/** A page that continues to the side, which is one that continues downwards seen along its diagonal. */
const [ACROSS, ALONG] = [700, 520];
const chrome = { top: 70, bottom: 40 };
const VISIBLE = ALONG - chrome.top - chrome.bottom;
const content = makePage(21, ACROSS, 4000);
const shoot = (scrolls: number[]): Promise<Upload[]> => Promise.all(scrolls.map((y, k) => png(turned(screen(content, y, ALONG, chrome)), `side-${k}.png`)));

const differs = (a: Pixels, b: Pixels): number => {
  if (a.width !== b.width || a.height !== b.height) return Infinity;
  let n = 0;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) n++;
  return n;
};
const fact = (page: Page): Promise<string | null> => page.locator('.fact').first().textContent();

describe('screenshots that continue to the side', () => {
  it('are recognised, put in order and joined, to the last pixel', async () => {
    const page = await open();
    await add(page, await shoot([620, 0, 900, 300]));
    expect(await page.textContent('.toast p')).toBe('These continue to the side, so they are side by side now.');
    expect(await fact(page)).toBe('Every join is certain.');
    const total = chrome.top + 900 + VISIBLE + chrome.bottom;
    expect(await size(page)).toEqual([total, ACROSS]);
    await openSave(page);
    const whole = screen(content, 0, total, chrome);
    expect(differs(readPng((await download(page)).bytes), turned(whole))).toBe(0);

    // Two files are cut from left to right.
    await page.locator('.save-dialog').getByRole('button', { name: 'More' }).click();
    await page.waitForFunction(() => document.querySelector('.save-state .file')?.textContent?.startsWith('2 images'));
  });

  it('show the bars above and below them only once', async () => {
    const page = await open({ viewport: { width: 390, height: 844 } });
    const table = sheet(5, 16, 17);
    const chrome = { top: 86, bottom: 64 };
    // One at a time. Nobody knows yet where the first one belongs.
    for (const [clock, x] of [0, 170, 330, 510].entries()) {
      await add(page, [await png(swiped(table, x, 390, { ...chrome, clock }, 110), `${clock}.png`)]);
      await page.waitForFunction((n) => document.querySelectorAll('.join').length === n, clock);
    }
    expect(await page.locator('.strip[data-turned]').count()).toBe(1);
    expect(await size(page)).toEqual([900, chrome.top + table.height + chrome.bottom]);
    await openSave(page);
    const result = readPng((await download(page)).bytes);
    const whole = swiped(table, 0, 900, chrome);
    const part = (image: Pixels, x0: number, y0: number, x1: number, y1: number): number[] => {
      const out: number[] = [];
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) out.push(image.data[(y * image.width + x) * 4]);
      return out;
    };
    // The whole table is there, and nothing else is above and below it.
    const inside = [0, chrome.top + 2, 900, chrome.top + table.height - 2] as const;
    expect(part(result, ...inside)).toEqual(part(whole, ...inside));
    for (const [from, to] of [[0, chrome.top - 8], [chrome.top + table.height + 8, result.height]]) expect(new Set(part(result, 391, from, 900, to)).size).toBeLessThanOrEqual(2);
  });

  it('can be cut, hidden from and looked at like all others', async () => {
    const page = await open();
    await add(page, await shoot([0, 300, 620]));
    await press(page, 'Cut');
    await clickPicture(page, 330, 350);
    await page.waitForFunction(() => document.querySelectorAll('.cut-line').length === 1);
    const at = Number(await page.locator('.cut-line').getAttribute('aria-valuenow'));
    expect(Math.abs(at - 330)).toBeLessThan(ACROSS * 0.13);
    await page.locator('.cut-line').focus();
    await page.keyboard.press('ArrowRight');
    expect(Number(await page.locator('.cut-line').getAttribute('aria-valuenow'))).toBe(at + 1);
    await press(page, 'Remove left');
    await page.waitForFunction((w) => !document.querySelector('.measure')?.textContent?.startsWith(w), (chrome.top + 620 + VISIBLE + chrome.bottom).toLocaleString('en'));
    expect(await size(page)).toEqual([620 + VISIBLE + chrome.bottom + chrome.top - at - 1, ACROSS]);
    await page.getByRole('button', { name: 'Undo' }).first().click();
    await press(page, 'Done');

    // One pixel to the side, the text no longer fits.
    await page.locator('[data-join="1"]').click();
    const says = (what: string): Promise<unknown> => page.waitForFunction((wanted) => new RegExp(wanted).test(document.querySelector('.join-agreement')?.textContent ?? ''), what);
    await says('^(9[5-9]|100)% match$');
    await page.getByRole('button', { name: 'Right one pixel' }).click();
    await says('^[0-8]?[0-9]% match$');
    await page.getByRole('button', { name: 'Left one pixel' }).click();
    await says('^(9[5-9]|100)% match$');
  });
});

describe('pictures that have nothing in common', () => {
  /** Two notes with the same name on both, and different text below it. */
  const note = (seed: number, height: number): Pixels => {
    const image = blank(300, height, [250, 248, 240]);
    line(image, random(900), 24, 40, 90, 14, [60, 70, 90]);
    for (let k = 0; k < 6; k++) line(image, random(seed + k), 24, 90 + k * 34, 150 + ((seed * 13 + k * 29) % 90), 14);
    return image;
  };
  const [left, right] = [note(10, 400), note(50, 400)];

  it('are joined as they are, or side by side', async () => {
    const page = await open();
    await add(page, [await png(left, '1.png'), await png(right, '2.png')]);
    expect(await fact(page)).toBe('None of them overlap.');
    // What is the same on both could be a bar of an app, and is there only once.
    expect((await size(page))[1]).toBeLessThan(700);
    await page.getByRole('button', { name: 'Join them as they are' }).click();
    // Now all of both is there, without a mark between them.
    await page.waitForFunction(() => document.querySelectorAll('.strip .mark').length === 0);
    expect(await size(page)).toEqual([300, 800]);
    expect(await fact(page)).toBe('None of them overlap.');

    // What is hidden stays hidden when they are moved.
    await press(page, 'Hide');
    await clickPicture(page, 60, 47);
    await page.waitForFunction(() => document.querySelector('.toast p')?.textContent === 'Hidden in 2 places.');
    await press(page, 'Done');
    await press(page, 'Order');
    await page.locator('.order-dialog label', { hasText: 'Side by side' }).click();
    await page.waitForSelector('.strip[data-turned]');
    expect(await size(page)).toEqual([600, 400]);
    await page.keyboard.press('Escape');
    await openSave(page);
    const result = readPng((await download(page)).bytes);
    const ink = (x0: number, y0: number, w: number, h: number): number => {
      let n = 0;
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (result.data[(y * result.width + x) * 4] < 70) n++;
      return n;
    };
    for (const x of [20, 318]) {
      expect(ink(x, 38, 100, 18), `the name at ${x}`).toBe(0);
      expect(ink(x, 88, 100, 200), `the text below ${x}`).toBeGreaterThan(200);
    }
  });

  it('are as high as each other when they are side by side', async () => {
    const page = await open();
    await add(page, [await png(note(10, 800), '1.png'), await png(note(50, 400), '2.png')]);
    await press(page, 'Order');
    await page.locator('.order-dialog label', { hasText: 'Side by side' }).click();
    await page.waitForSelector('.strip[data-turned]');
    // The lower one grows to twice its size.
    expect(await size(page)).toEqual([900, 800]);
  });
});

it('reported no errors along the way', () => {
  expect(problems).toEqual([]);
});
