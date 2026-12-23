import { type Browser, chromium, type Page } from 'playwright-core';
import { afterEach, describe, expect, it } from 'vitest';
import { readPng } from '../../../src/node/png.ts';
import type { Pixels } from '../../../src/core/types.ts';
import { address, download, openSave, size } from '../app.ts';

const TITLE = 'A long page';
const [WIDTH, HEIGHT] = [900, 700];
const rows = Array.from({ length: 160 }, (_, k) => `<p>${k} ${'The dog walks along the river. '.repeat(1 + ((k * 7) % 4))}</p>`).join('');
const LONG = `<!doctype html><title>${TITLE}</title><style>body{margin:0;font:16px/1.5 sans-serif}h1{position:fixed;top:0;margin:0;width:100%;height:50px;background:#234;color:#fff}p{margin:0;padding:8px 20px;border-bottom:1px solid #ccd}p:nth-child(5n){background:#e8f0ff}div{padding-top:50px}</style><h1>Notes</h1><div>${rows}</div>`;

const browsers: Browser[] = [];
afterEach(async () => {
  for (const browser of browsers.splice(0)) await browser.close();
});

/** Chrome asks somebody to choose. Here it takes whatever has the right title. */
async function launch(...args: string[]): Promise<Browser> {
  const browser = await chromium.launch({ channel: 'chrome', headless: false, args });
  browsers.push(browser);
  return browser;
}

/** Turns the wheel, now and then with a pause, and says how far the page has come. */
async function scroll(page: Page): Promise<number> {
  await page.bringToFront();
  await page.mouse.move(450, 400);
  // Nobody begins at once, or leaves as soon as the page stands still. And a machine without a graphics card is slow to tell what is in a window.
  await page.waitForTimeout(1000);
  for (let k = 0; k < 24; k++) {
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(k % 8 === 7 ? 500 : 90);
  }
  await page.waitForTimeout(1500);
  return page.evaluate(() => scrollY);
}

/** Opens the page itself. */
async function start(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 800 } })).newPage();
  await page.goto(`${address}?lang=en`);
  return page;
}

/** Makes the page know whether it can be seen. Here, every tab believes that it is in front. */
const hide = (page: Page, isHidden: boolean): Promise<unknown> => page.evaluate((value) => Object.defineProperty(document, 'hidden', { configurable: true, get: () => value }), isHidden);

/**
 * Captures the other page. `seen` is how much of it can be seen at a time: Chrome puts a bar above a tab that is
 * being shared. `wait` is how many milliseconds a tab takes until it is there after somebody has gone to it.
 */
async function capture(page: Page, other: Page, wait = 0): Promise<{ end: number; seen: number }> {
  await page.getByRole('button', { name: 'Capture a window' }).click();
  await page.waitForFunction(() => document.querySelector<HTMLVideoElement>('.watch video')?.videoWidth);
  // The dialog in which somebody has chosen a window takes a moment to go away, and nobody can leave this page before that.
  await page.waitForTimeout(1000);
  const isBehind = page.context() === other.context();
  if (isBehind) await hide(page, true);
  await page.waitForTimeout(wait);
  const end = await scroll(other);
  if (isBehind) await hide(page, false);
  await page.bringToFront();
  const seen = await page.evaluate(() => document.querySelector<HTMLVideoElement>('.watch video')!.videoHeight);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.waitForSelector('body[data-stage=ready]');
  expect(await page.textContent('.facts')).toBe('Every join is certain.');
  return { end, seen };
}

/** The page in one piece, as Chrome draws it when the window is that tall. */
async function whole(page: Page, height: number): Promise<Pixels> {
  await page.setViewportSize({ width: WIDTH, height });
  await page.evaluate(() => scrollTo(0, 0));
  return readPng(await page.screenshot());
}

/** How many rows are not what they should be. A video keeps brightness to within a few steps, and letters on a window have other edges than on a screenshot. A single row too far, it would be ten times as much. */
function wrongRows(result: Pixels, expected: Pixels): number {
  let wrong = 0;
  for (let y = 0; y < expected.height; y++) {
    let apart = 0;
    for (let x = 0; x < WIDTH; x++) apart += Math.abs(result.data[(y * result.width + x) * 4 + 1] - expected.data[(y * WIDTH + x) * 4 + 1]);
    if (apart / WIDTH > 8) wrong++;
  }
  return wrong;
}

/** A video has an even number of rows. If a window has one more, Chrome squeezes it, and everything gets a little shorter: a row for every screen, at most. */
const SQUEEZED = 8;
function expectHeight(height: number, expected: number): void {
  expect(height).toBeLessThanOrEqual(expected);
  expect(height).toBeGreaterThanOrEqual(expected - SQUEEZED);
}

describe('capturing', () => {
  it('makes one long image of another tab', async () => {
    const browser = await launch(`--auto-select-tab-capture-source-by-title=${TITLE}`);
    const other = await (await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT } })).newPage();
    await other.setContent(LONG);
    const page = await start(browser);
    const { end, seen } = await capture(page, other);
    // The tab can be a little wider than the page in it.
    const [width, height] = await size(page);
    expect(width).toBeGreaterThanOrEqual(WIDTH);
    expectHeight(height, end + seen);
    await openSave(page);
    const result = readPng((await download(page)).bytes);
    if (height === end + seen) expect(wrongRows(result, await whole(other, height))).toBe(0);
  });

  // Without something that manages windows, there are none to choose from. At 125 %, as most small computers with
  // Windows have it, every notch of the wheel is an odd number of rows.
  it.skipIf(!process.env.WINDOWS).each([1, 1.25])('makes one long image of the window of another program at a scale of %d', async (scale) => {
    const large = `--force-device-scale-factor=${scale}`;
    const browser = await launch(`--auto-select-window-capture-source-by-title=${TITLE}`, large);
    const other = await (await (await launch(large)).newContext(scale === 1 ? { viewport: { width: WIDTH, height: HEIGHT } } : { viewport: null })).newPage();
    await other.setContent(LONG);
    const page = await start(browser);
    const { end, seen } = await capture(page, other);
    // Around the page, there is the window of the program.
    const [width, height] = await size(page);
    expect(width).toBeGreaterThanOrEqual(WIDTH);
    expectHeight(height, Math.round(end * scale) + seen);
    expect(seen).toBeGreaterThan(HEIGHT);
  });

  it.skipIf(!process.env.WINDOWS).each([
    ['is there at once', 0],
    ['takes its time', 1200],
  ])('makes one long image of another tab that %s when somebody chooses the window that both are in', async (_, wait) => {
    const browser = await launch('--auto-select-window-capture-source-by-title=Dachshot');
    const page = await start(browser);
    const other = await page.context().newPage();
    await other.setContent(LONG);
    await page.bringToFront();
    const { end, seen } = await capture(page, other, wait);
    expectHeight((await size(page))[1], end + seen);
    expect(seen).toBeGreaterThan(HEIGHT);
  });
});
