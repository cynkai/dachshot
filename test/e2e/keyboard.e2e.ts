import type { Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { page as makePage, screen, sheet, swiped } from '../pictures.ts';
import { add, png, size, useBrowser } from './app.ts';

const { open, problems } = useBrowser();
const content = makePage(12, 390, 4000);
const shots = await Promise.all([0, 420, 860].map((y, k) => png(screen(content, y, 844, { top: 80, bottom: 60 }), `${k}.png`)));

/** Goes on with Tab until a button has the focus, or back with Shift, and presses it. */
async function goTo(page: Page, name: string, key: 'Tab' | 'Shift+Tab' = 'Tab'): Promise<void> {
  for (let n = 0; n < 40; n++) {
    await page.keyboard.press(key);
    if (await page.evaluate((wanted) => (document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent) === wanted, name)) {
      await page.keyboard.press('Enter');
      return;
    }
  }
  throw new Error(`There is no way to get to ${name}`);
}
const focused = (page: Page): Promise<string | null | undefined> => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent);
/** Where the keyboard points at in the finished picture. */
const aim = async (page: Page): Promise<number[]> => {
  const [width, height] = await size(page);
  return page.evaluate(([w, h]) => {
    const [point, strip] = ['.aim:not(.selection)', '.strip'].map((name) => document.querySelector(name)!.getBoundingClientRect());
    return [((point.left - strip.left) / strip.width) * w, ((point.top - strip.top) / strip.height) * h];
  }, [width, height]);
};
/** Moves with the arrow keys until a place in the finished picture is reached. */
async function moveTo(page: Page, x: number, y: number): Promise<void> {
  const [width] = await size(page);
  const step = 8 * (width / (await page.locator('.strip').boundingBox())!.width);
  const [from, down] = await aim(page);
  for (const [by, forward, back] of [[x - from, 'ArrowRight', 'ArrowLeft'], [y - down, 'ArrowDown', 'ArrowUp']] as const) {
    for (let n = Math.round(Math.abs(by) / step); n > 0; n--) await page.keyboard.press(by > 0 ? forward : back);
  }
}

describe('without a mouse and without a finger', () => {
  it('something can be cut out', async () => {
    const page = await open();
    await add(page, shots);
    const [, before] = await size(page);
    await goTo(page, 'Cut');
    expect(await page.textContent('.toast p')).toBe('Move with the arrow keys and press Enter where the picture should be cut.');
    await moveTo(page, 200, 500);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.cut-line').length === 1);
    await moveTo(page, 200, 900);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.cut-line').length === 2);
    const [from, to] = await page.locator('.cut-line').evaluateAll((lines) => lines.map((line) => Number(line.getAttribute('aria-valuenow'))));
    expect([Math.abs(from - 500) < 50, Math.abs(to - 900) < 50]).toEqual([true, true]);
    await goTo(page, 'Remove', 'Shift+Tab');
    await page.waitForFunction((h) => !document.querySelector('.measure')?.textContent?.includes(h), before.toLocaleString('en'));
    expect(before - (await size(page))[1]).toBeGreaterThan(300);
    // Back to where it started.
    await page.keyboard.press('Escape');
    expect(await focused(page)).toBe('Cut');

    // Undo stays where it is, as long as there is something to undo.
    await goTo(page, 'Undo');
    await page.waitForFunction((h) => document.querySelector('.measure')?.textContent?.includes(h), before.toLocaleString('en'));
    expect(await focused(page)).toBe('Redo');
  });

  it('something can be hidden', async () => {
    const page = await open();
    await page.click('.drop .link');
    await page.waitForSelector('body[data-stage=ready]');
    const [width] = await size(page);
    await goTo(page, 'Hide');
    expect(await page.textContent('.toast p')).toBe('Move with the arrow keys and press Enter to hide what is there. Hold Shift to select an area.');
    // The picture of the first person.
    await moveTo(page, width * 0.084, width * 0.361);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.toast p')?.textContent === 'Hidden in 5 places.');
    // The same place again offers to show it.
    await page.keyboard.press('Enter');
    await goTo(page, 'Show again');
    await page.waitForFunction(() => document.querySelectorAll('.cover').length === 0);

    await page.locator('.strip').focus();
    await moveTo(page, width * 0.2, width * 0.6);
    await page.keyboard.down('Shift');
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown']) await page.keyboard.press(key);
    await page.keyboard.up('Shift');
    const area = (await page.locator('.selection').boundingBox())!;
    expect([Math.round(area.width), Math.round(area.height)]).toEqual([40, 24]);
    // Escape only gives up the area at first.
    await page.keyboard.press('Escape');
    expect(await page.locator('.selection').count()).toBe(0);
    expect(await page.locator('.strip[data-mode=hide]').count()).toBe(1);
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('Shift+PageDown');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.cover').length > 0);
    await page.keyboard.press('Escape');
    expect(await focused(page)).toBe('Hide');
    expect(await page.locator('.aim').count()).toBe(0);
  });

  it('works to the side as well', async () => {
    const page = await open();
    const table = sheet(5, 16, 17);
    await add(page, await Promise.all([0, 170, 330].map((x, k) => png(swiped(table, x, 390, { top: 86, bottom: 64 }), `${k}.png`))));
    await page.waitForSelector('.strip[data-turned]');
    await goTo(page, 'Cut');
    await moveTo(page, 440, 100);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.cut-line').length === 1);
    expect(Math.abs(Number(await page.locator('.cut-line').getAttribute('aria-valuenow')) - 440)).toBeLessThan(60);
  });

  it('nothing gets in the way of those who scroll with the keyboard but point with a mouse', async () => {
    const page = await open({ viewport: { width: 1200, height: 500 } });
    await add(page, shots);
    await page.locator('.actions').getByRole('button', { name: 'Cut' }).click();
    await page.locator('.strip').click({ position: { x: 100, y: 200 } });
    await page.waitForFunction(() => document.querySelectorAll('.cut-line').length === 1);
    expect(await page.locator('.aim').count()).toBe(0);
    const before = await page.evaluate(() => scrollY);
    await page.keyboard.press('PageDown');
    await page.waitForFunction((y) => scrollY > y, before);
    expect(await page.locator('.aim').count()).toBe(0);
  });
});

it('reported no errors along the way', () => {
  expect(problems).toEqual([]);
});
