import type { Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { readPng } from '../../bench/png-read.ts';
import type { Pixels } from '../../src/core/types.ts';
import { page as makePage, screen } from '../pictures.ts';
import { add, clickPicture, download, openSave, png, press, type Upload, useBrowser } from './app.ts';

const { open, problems } = useBrowser();
const [WIDTH, HEIGHT] = [390, 844];
const chrome = { top: 80, bottom: 60 };
const VISIBLE = HEIGHT - chrome.top - chrome.bottom;
const MARK = Math.round(WIDTH * 0.05);
const content = makePage(5, WIDTH, 9000);
const shoot = (scrolls: number[]): Promise<Upload[]> => Promise.all(scrolls.map((y, k) => png(screen(content, y, HEIGHT, chrome), `shot-${k}.png`)));
const TOTAL = chrome.top + 1480 + VISIBLE + chrome.bottom;

const size = async (page: Page): Promise<number[]> => (await page.textContent('.measure'))!.split('×').map((part) => Number(part.replace(/\D/g, '')));

/** Opens four joined screenshots and taps them at rows of the finished picture. Says where the lines went. */
async function cutting(rows: number[]): Promise<{ page: Page; lines: number[] }> {
  const page = await open();
  await add(page, await shoot([0, 480, 1000, 1480]));
  expect(await size(page)).toEqual([WIDTH, TOTAL]);
  await press(page, 'Cut');
  for (const [k, y] of rows.entries()) {
    await clickPicture(page, 200, y);
    await page.waitForFunction((n) => document.querySelectorAll('.cut-line').length === n, k + 1);
  }
  const lines = await page.locator('.cut-line').evaluateAll((all) => all.map((line) => Number(line.getAttribute('aria-valuenow'))));
  lines.forEach((y, k) => expect(Math.abs(y - rows[k])).toBeLessThan(WIDTH * 0.25));
  return { page, lines };
}

async function saved(page: Page): Promise<Pixels> {
  await press(page, 'Done');
  await openSave(page);
  return readPng((await download(page)).bytes);
}

/** Rows of the result that differ from the original page. */
function wrongRows(result: Pixels, from: number, rows: number, contentRow: number, left = 0): number {
  let wrong = 0;
  for (let y = 0; y < rows; y++) {
    const mine = result.data.subarray((from + y) * result.width * 4, (from + y + 1) * result.width * 4);
    const real = content.data.subarray(((contentRow + y) * WIDTH + left) * 4, ((contentRow + y) * WIDTH + left + result.width) * 4);
    if (mine.some((v, i) => v !== real[i])) wrong++;
  }
  return wrong;
}

describe('cutting', () => {
  it('keeps only what is between two lines', async () => {
    const { page, lines } = await cutting([1500, 600]);
    await press(page, 'Keep only this');
    await page.waitForSelector('.toast');
    const [from, to] = lines.sort((a, b) => a - b);
    expect(await size(page)).toEqual([WIDTH, to - from]);
    const result = await saved(page);
    expect([result.width, result.height]).toEqual([WIDTH, to - from]);
    expect(wrongRows(result, 0, to - from, from - chrome.top)).toBe(0);
  });

  it('marks the spot where something was taken out, and puts it back', async () => {
    const { page, lines } = await cutting([700, 1300]);
    const [from, to] = lines;
    await press(page, 'Remove');
    await page.waitForSelector('.toast');
    expect(await size(page)).toEqual([WIDTH, TOTAL - (to - from) + MARK]);
    const result = await saved(page);
    expect(wrongRows(result, chrome.top, from - chrome.top, 0)).toBe(0);
    expect(wrongRows(result, from + MARK, 300, to - chrome.top)).toBe(0);
    await page.locator('.save-dialog').getByRole('button', { name: 'Close' }).click();

    await page.locator('.join-cut').click();
    expect(await page.textContent('.toast p')).toBe('Something was taken out here.');
    await page.getByRole('button', { name: 'Put back' }).click();
    await page.waitForFunction((rows) => document.querySelector('.measure')?.textContent?.includes(rows), TOTAL.toLocaleString('en'));
    expect(await page.locator('.strip .mark').count()).toBe(0);
  });

  it('takes the top bar along when everything above goes, unless somebody wants to keep it', async () => {
    const { page, lines } = await cutting([900]);
    await press(page, 'Remove above');
    await page.waitForSelector('.toast');
    expect(await size(page)).toEqual([WIDTH, TOTAL - lines[0]]);
    await page.getByRole('button', { name: 'Keep the top bar' }).click();
    await expect.poll(async () => Math.abs((await size(page))[1] - (TOTAL - lines[0] + chrome.top))).toBeLessThanOrEqual(8);
    // The bar is followed by the content, without a mark. That is what the screen looks like when it is scrolled there.
    expect(await page.locator('.strip .mark').count()).toBe(0);
    for (let n = 0; n < 2; n++) await page.getByRole('button', { name: 'Undo' }).first().click();
    await page.waitForFunction((rows) => document.querySelector('.measure')?.textContent?.includes(rows), TOTAL.toLocaleString('en'));
  });

  it('never hides screenshots that are added after a cut', async () => {
    const { page, lines } = await cutting([1200]);
    await press(page, 'Remove below');
    await page.waitForSelector('.toast');
    expect(await size(page)).toEqual([WIDTH, lines[0]]);
    await press(page, 'Done');
    await add(page, [await png(screen(content, 2000, HEIGHT, chrome), 'later.png')]);
    await page.waitForFunction(() => document.querySelector('.words h1')?.textContent === '5 screenshots joined');
    // Up to the line as before, a mark for what was taken out, and everything that is new.
    expect(await size(page)).toEqual([WIDTH, lines[0] + MARK + (2000 - 1480)]);
    expect(await page.locator('.join-cut').count()).toBe(1);
  });

  it('cuts off the sides', async () => {
    const page = await open();
    await add(page, await shoot([0, 480]));
    await press(page, 'Cut');
    const strip = (await page.locator('.strip').boundingBox())!;
    const pull = async (side: string, by: number): Promise<void> => {
      const grip = (await page.locator(`.side-${side} .side-grip`).boundingBox())!;
      const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + (by * strip.width) / WIDTH, y, { steps: 4 });
      await page.mouse.up();
    };
    await pull('left', 60);
    await pull('right', -25);
    await page.waitForFunction(() => Number(document.querySelector('.side-right .side-grip')?.getAttribute('aria-valuenow')) > 0);
    const [left, right] = await page.locator('.side-grip').evaluateAll((all) => all.map((grip) => Number(grip.getAttribute('aria-valuenow'))));
    expect(Math.abs(left - 60)).toBeLessThanOrEqual(1);
    expect(Math.abs(right - 25)).toBeLessThanOrEqual(1);
    const result = await saved(page);
    expect([result.width, result.height]).toEqual([WIDTH - left - right, chrome.top + 480 + VISIBLE + chrome.bottom]);
    expect(wrongRows(result, chrome.top, 480 + VISIBLE, 0, left)).toBe(0);
  });

  it('can be done with the keyboard', async () => {
    const { page, lines } = await cutting([800]);
    await page.locator('.cut-line').focus();
    for (const key of ['ArrowDown', 'ArrowDown', 'PageUp']) await page.keyboard.press(key);
    expect(await page.locator('.cut-line').getAttribute('aria-valuenow')).toBe(String(lines[0] - 38));
    await page.locator('.side-left .side-grip').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('.side-left .side-grip')?.getAttribute('aria-valuenow') === '2');
    expect(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.side)).toBe('left');
    await page.locator('.cut-line').focus();
    await page.keyboard.press('Delete');
    expect(await page.locator('.cut-line').count()).toBe(0);
  });
});

it('reported no errors along the way', () => {
  expect(problems).toEqual([]);
});
