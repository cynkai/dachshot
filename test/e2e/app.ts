import { readFile } from 'node:fs/promises';
import type { Browser, BrowserContext, BrowserContextOptions, Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, inject } from 'vitest';
import { launch } from '../../bench/browser.ts';
import type { Pixels } from '../../src/core/types.ts';
import { PngWriter } from '../../src/encode/png.ts';

export const address = inject('address');

export interface Upload {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/** One browser per test file. Every page starts without any memory of the others. */
export function useBrowser(): { open: (options?: BrowserContextOptions, path?: string) => Promise<Page>; problems: string[] } {
  let browser: Browser;
  const contexts: BrowserContext[] = [];
  const problems: string[] = [];
  beforeAll(async () => {
    browser = await launch();
  });
  // A dozen open pages with pictures and service workers are a lot to close at once.
  afterEach(async () => {
    for (const context of contexts.splice(0)) await context.close();
  });
  afterAll(() => browser.close());
  const open = async (options: BrowserContextOptions = {}, path = '?lang=en'): Promise<Page> => {
    // While the dog still grows, its lower end cannot be clicked.
    const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, reducedMotion: 'reduce', ...options });
    contexts.push(context);
    context.on('weberror', (error) => {
      const { message } = error.error();
      // Leaving a page while it still loads one of its own pictures is nothing to complain about, but WebKit does.
      if (!/^ttp:\/\/\S+ due to access control checks\.$/.test(message)) problems.push(message);
    });
    context.on('console', (message) => {
      if (message.type() === 'error') problems.push(`${message.text()} (${message.location().url}:${message.location().lineNumber})`);
    });
    const page = await context.newPage();
    await page.goto(address + path);
    await page.waitForSelector('.drop, .strip');
    return page;
  };
  return { open, problems };
}

export async function png(image: Pixels, name: string): Promise<Upload> {
  const writer = new PngWriter(image.width, image.height);
  await writer.write(new Uint8ClampedArray(image.data));
  return { name, mimeType: 'image/png', buffer: Buffer.from(await (await writer.finish()).arrayBuffer()) };
}

export async function add(page: Page, files: Upload[]): Promise<void> {
  await page.setInputFiles('input[type=file]', files);
  await page.waitForSelector('body[data-stage=ready]');
}

/** Presses one of the buttons below the headline. */
export const press = (page: Page, name: string): Promise<void> => page.locator('.actions, .tools').getByRole('button', { name }).click();

export async function openSave(page: Page, format?: 'PNG' | 'JPEG' | 'PDF'): Promise<void> {
  await press(page, 'Save');
  if (format) await page.locator('.save-dialog label', { hasText: format }).click();
}

export async function download(page: Page): Promise<{ name: string; bytes: Buffer }> {
  const button = page.locator('.save-dialog footer button', { hasText: 'Download' });
  await page.waitForSelector('.save-dialog footer button:has-text("Download"):not(:disabled)');
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

/** Width and height of the finished picture. */
export const size = async (page: Page): Promise<number[]> => (await page.textContent('.measure'))!.split('×').map((part) => Number(part.replace(/\D/g, '')));

/** Clicks on the finished picture, at a place given in its own pixels. */
export async function clickPicture(page: Page, x: number, y: number): Promise<void> {
  const strip = page.locator('.strip');
  const [width, height] = await size(page);
  await strip.evaluate(
    (e, [across, down]) => {
      const box = e.getBoundingClientRect();
      e.closest('.dog')!.scrollLeft += box.left + box.width * across - innerWidth / 2;
      scrollTo(0, box.top + scrollY + box.height * down - innerHeight / 2);
    },
    [x / width, y / height],
  );
  const box = (await strip.boundingBox())!;
  await page.mouse.click(box.x + (x / width) * box.width, box.y + (y / height) * box.height);
}
