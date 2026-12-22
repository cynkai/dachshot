import { describe, expect, it } from 'vitest';
import { readPng } from '../../bench/png-read.ts';
import type { Pixels } from '../../src/core/types.ts';
import { desktop, page as makePage } from '../pictures.ts';
import { add, clickPicture, download, openSave, png, press, useBrowser } from './app.ts';

const { open, problems } = useBrowser();
const [WIDTH, HEIGHT, MENU] = [700, 700, 240];
const content = makePage(9, WIDTH, 5000);
const TOTAL = 1400 + HEIGHT;
/** Four screens in the wrong order. Another entry of the menu is highlighted on each. */
const screens = [2, 0, 3, 1].map((k) => desktop(content, [0, 450, 900, 1400][k], HEIGHT, { left: MENU, now: k }));

const wrong = (a: Pixels, b: Pixels, left = 0): number => {
  let n = 0;
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) for (let c = 0; c < 3; c++) if (a.data[(y * a.width + x) * 4 + c] !== b.data[(y * b.width + x + left) * 4 + c]) n++;
  return n;
};

describe('on a computer', () => {
  it('shows a menu beside the page only once', async () => {
    const page = await open();
    await add(page, await Promise.all(screens.map((s, k) => png(s, `${k}.png`))));
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
    await openSave(page);
    const result = readPng((await download(page)).bytes);
    expect([result.width, result.height]).toEqual([MENU + WIDTH, TOTAL]);
    // As if the window had been that high.
    expect(wrong(result, desktop(content, 0, TOTAL, { left: MENU }))).toBe(0);

    // Whoever wants to can see it as it was.
    await page.locator('.save-dialog label', { hasText: 'Sidebar only once' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.patch').length === 0);
    const raw = readPng((await download(page)).bytes);
    expect(wrong(raw, desktop(content, 0, TOTAL, { left: MENU }))).toBeGreaterThan(10_000);
  });

  it('hides an entry of the menu, and takes the menu away', async () => {
    const page = await open();
    await add(page, await Promise.all(screens.map((s, k) => png(s, `${k}.png`))));
    await press(page, 'Hide');
    await clickPicture(page, 60, 20 + 5 * 34 + 7);
    await page.waitForFunction(() => document.querySelector('.toast p')?.textContent === 'Hidden.');
    // Below the menu there is nothing.
    await clickPicture(page, 60, 1500);
    await page.waitForFunction(() => document.querySelector('.toast p')?.textContent?.startsWith('Nothing to hide'));
    await press(page, 'Done');
    await openSave(page);
    const result = readPng((await download(page)).bytes);
    const clean = desktop(content, 0, TOTAL, { left: MENU });
    let ink = 0;
    for (let y = 20 + 5 * 34; y < 34 + 5 * 34; y++) for (let x = 16; x < 180; x++) if (clean.data[(y * clean.width + x) * 4] < 60 && result.data[(y * clean.width + x) * 4] < 60) ink++;
    expect(ink).toBe(0);
    await page.locator('.save-dialog').getByRole('button', { name: 'Close' }).click();

    await press(page, 'Cut');
    await press(page, 'Cut off the sidebar');
    await page.waitForFunction((w) => Math.abs(parseInt(document.querySelector('.measure')!.textContent!) - w) < 10, WIDTH);
    await press(page, 'Done');
    await openSave(page);
    const rest = readPng((await download(page)).bytes);
    expect(rest.height).toBe(TOTAL);
    expect(wrong(rest, clean, clean.width - rest.width)).toBe(0);
  });
});

it('reported no errors along the way', () => {
  expect(problems).toEqual([]);
});
