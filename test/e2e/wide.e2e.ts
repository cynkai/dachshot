import { describe, expect, it } from 'vitest';
import { readPng } from '../../bench/png-read.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, desktop, fill, line, page as makePage, random, type Rgb, screen } from '../pictures.ts';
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

  it('leaves nothing of the scroll bar', async () => {
    const thumb = (k: number): number => 40 + k * 90;
    const pictures = [0, 1, 2, 3].map((k) => {
      const image = desktop(content, k * 420, HEIGHT, { left: MENU });
      fill(image, MENU + WIDTH - 17, 0, 17, HEIGHT, [241, 241, 241]);
      fill(image, MENU + WIDTH - 15, thumb(k), 13, 110, [193, 193, 193]);
      return image;
    });
    // To take a picture of the page, a style is added that the page would not allow otherwise.
    const page = await open({ bypassCSP: true });
    await add(page, await Promise.all(pictures.map((s, k) => png(s, `${k}.png`))));
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
    await openSave(page);
    const result = readPng((await download(page)).bytes);
    const whole = desktop(content, 0, 3 * 420 + HEIGHT, { left: MENU });
    fill(whole, MENU + WIDTH - 17, 0, 17, whole.height, [241, 241, 241]);
    expect(wrong(result, whole)).toBe(0);
    await page.locator('.save-dialog').getByRole('button', { name: 'Close' }).click();

    // What can be seen on the page is the same: grey from top to bottom, in the middle of every thumb.
    const strip = page.locator('.strip');
    const seen = readPng(await strip.screenshot());
    const [across, down] = [seen.width / whole.width, seen.height / whole.height];
    for (const k of [0, 1, 2, 3]) {
      const p = (Math.round((k * 420 + thumb(k) + 55) * down) * seen.width + Math.round((MENU + WIDTH - 9) * across)) * 4;
      expect(seen.data[p], `thumb ${k}`).toBeGreaterThan(236);
    }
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

  it('hides everybody in a chat, and offers to take the list of other chats away', async () => {
    const colors: Rgb[] = [[200, 90, 70], [70, 130, 200], [150, 70, 190]];
    const chat = blank(WIDTH, 1500);
    for (let k = 0; k < 19; k++) {
      const y = 20 + k * 76;
      fill(chat, 16, y, 40, 40, colors[k % 3]);
      line(chat, random(900 + (k % 3)), 29, y + 11, 24, 16, [255, 255, 255]);
      line(chat, random(500 + (k % 3)), 70, y, 70, 11, [110, 118, 126]);
      line(chat, random(600 + k), 70, y + 22, 260, 15);
    }
    const page = await open();
    await add(page, await Promise.all([0, 400, 800].map((y, k) => png(desktop(chat, y, HEIGHT, { left: MENU, now: k }), `${k}.png`))));
    await press(page, 'Hide');
    await press(page, 'All profile pictures and names');
    await page.waitForFunction(() => document.querySelector('.toast p')?.textContent?.startsWith('3 people hidden in 38 places.'));
    await page.locator('.toast').getByRole('button', { name: 'Cut off the sidebar' }).click();
    await page.waitForFunction((w) => Math.abs(parseInt(document.querySelector('.measure')!.textContent!) - w) < 10, WIDTH);
    await press(page, 'Done');
    await openSave(page);
    const result = readPng((await download(page)).bytes);
    // Nothing of the white letters and of the names is left.
    let ink = 0;
    const shift = WIDTH - result.width;
    for (let k = 0; k < 19; k++) {
      for (let y = 20 + k * 76; y < 32 + k * 76; y++) for (let x = 70; x < 140; x++) if (chat.data[(y * WIDTH + x) * 4] < 130 && result.data[(y * result.width + x - shift) * 4] < 130) ink++;
    }
    expect(ink).toBeLessThan(40);
  });
});

describe('comments below an article', () => {
  it('lose everybody in them, although they are in the middle of the window', async () => {
    /** A page with a wide margin. Whoever answers stands further to the right, and below every name is a date. */
    const list = Array.from({ length: 13 }, (_, k) => ({ x: k % 4 === 0 ? 300 : 340 + ((k * 7) % 3) * 20, y: 30 + k * 130 }));
    const whole = blank(1100, 1800);
    for (const [k, { x, y }] of list.entries()) {
      fill(whole, x, y, 32, 32, [90 + ((k * 61) % 130), 80 + ((k * 97) % 120), 90 + ((k * 37) % 140)]);
      line(whole, random(900 + k), x + 9, y + 8, 24, 16, [255, 255, 255]);
      line(whole, random(500 + k), x + 46, y + 1, 90 + ((k * 23) % 50), 14);
      line(whole, random(600 + k), x + 46, y + 21, 90, 11, [150, 154, 160]);
      for (const n of [0, 1]) line(whole, random(700 + k * 2 + n), x, y + 48 + n * 22, 260 + ((k * 31) % 120), 14);
    }
    const page = await open();
    await add(page, await Promise.all([0, 420, 900].map((y, k) => png(screen(whole, y, HEIGHT), `${k}.png`))));
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
    await press(page, 'Hide');
    await press(page, 'All profile pictures and names');
    await page.waitForFunction(() => document.querySelector('.toast p')?.textContent?.includes('people hidden in'));
    await press(page, 'Done');
    await openSave(page);
    const result = readPng((await download(page)).bytes);
    const ink = (image: Pixels, left: number, top: number, w: number, h: number): number => {
      let n = 0;
      for (let y = top; y < top + h; y++) for (let x = left; x < left + w; x++) if (image.data[(y * image.width + x) * 4] < 60) n++;
      return n;
    };
    for (const [k, { x, y }] of list.entries()) {
      if (y + 60 > result.height) continue;
      expect(ink(whole, x + 46, y, 150, 16), 'the name as it was').toBeGreaterThan(60);
      expect(ink(result, x + 46, y, 150, 16), `name ${k}`).toBe(0);
      // What they say is still there.
      expect(ink(result, x, y + 46, 400, 40)).toBe(ink(whole, x, y + 46, 400, 40));
    }
  });
});

it('reported no errors along the way', () => {
  expect(problems).toEqual([]);
});
