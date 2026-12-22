import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { page as makePage, screen } from '../pictures.ts';
import { add, address, clickPicture, download, openSave, png, press, size, useBrowser } from './app.ts';
import { serve } from './server.ts';

const { open, problems } = useBrowser();
const PREFIX = 'kept-by-dachshot-';
const content = makePage(9, 390, 5000);
const shots = await Promise.all([0, 400, 850].map((y, k) => png(screen(content, y, 844, { top: 80, bottom: 60 }), `${k}.png`)));

/** The names of all copies on this device, and everything they consist of. */
const copies = (page: Page): Promise<{ name: string; entries: { address: string; start: number[] }[] }[]> =>
  page.evaluate(async (prefix) => {
    const found = [];
    for (const name of (await caches.keys()).filter((n) => n.startsWith(prefix))) {
      const cache = await caches.open(name);
      const entries = await Promise.all((await cache.keys()).map(async ({ url }) => ({ address: new URL(url).pathname, start: [...new Uint8Array(await (await cache.match(url))!.arrayBuffer())].slice(0, 64) })));
      found.push({ name, entries });
    }
    return found;
  }, PREFIX);
/** Only the names. Opening a copy that is just being removed would make a new one. */
const names = (page: Page): Promise<string[]> => page.evaluate(async (prefix) => (await caches.keys()).filter((name) => name.startsWith(prefix)), PREFIX);
/** Waits until everything on the screen has been written down, which is when nothing has changed for a while. */
async function written(page: Page, pictures: number): Promise<void> {
  await expect.poll(async () => (await copies(page)).map(({ entries }) => entries.length), { timeout: 8000 }).toEqual([pictures + 1]);
  let before = '';
  await expect.poll(async () => {
    const now = JSON.stringify(await copies(page));
    const isSame = now === before;
    before = now;
    return isSame;
  }, { interval: 400, timeout: 8000 }).toBe(true);
}

describe('when the page is loaded again', () => {
  it('everything is as it was', async () => {
    const page = await open();
    await add(page, shots);
    await press(page, 'Hide');
    await clickPicture(page, 100, 300);
    await page.waitForFunction(() => document.querySelectorAll('.cover').length > 0);
    await press(page, 'Done');
    await press(page, 'Cut');
    await clickPicture(page, 200, 1100);
    await page.waitForFunction(() => document.querySelectorAll('.cut-line').length === 1);
    await press(page, 'Remove below');
    await press(page, 'Done');
    const before = await size(page);
    await openSave(page);
    const file = await download(page);
    await written(page, 3);

    await page.reload();
    await page.waitForSelector('.strip');
    await page.waitForFunction(() => document.querySelector('.toast p')?.textContent === 'Your work is back.');
    expect(await size(page)).toEqual(before);
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
    await openSave(page);
    expect((await download(page)).bytes.equals(file.bytes)).toBe(true);
    await page.keyboard.press('Escape');

    // It goes on from there, even after several times.
    await add(page, [await png(screen(content, 1300, 844, { top: 80, bottom: 60 }), '3.png')]);
    await page.waitForFunction(() => document.querySelector('.words h1')?.textContent === '4 screenshots joined');
    await written(page, 4);
    await page.reload();
    await page.waitForFunction(() => document.querySelector('.words h1')?.textContent === '4 screenshots joined');
  });

  it('nothing comes back that was removed', async () => {
    const page = await open();
    await add(page, shots);
    await written(page, 3);
    await page.getByRole('button', { name: 'Start over' }).click();
    await page.waitForSelector('.drop');
    await expect.poll(() => names(page)).toEqual([]);
    // Until it is brought back.
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
    await page.waitForSelector('.strip');
    await written(page, 3);
    await page.getByRole('button', { name: 'Start over' }).click();
    await expect.poll(() => names(page)).toEqual([]);
    await page.reload();
    await page.waitForSelector('.drop');
    expect(await page.locator('.toast').count()).toBe(0);
  });

  it('does not try for ever if that breaks it', async () => {
    const page = await open();
    await add(page, shots.slice(0, 2));
    await written(page, 2);
    await page.evaluate(() => {
      const ticket = JSON.parse(sessionStorage.getItem('dachshot-work')!);
      sessionStorage.setItem('dachshot-work', JSON.stringify({ ...ticket, tries: 2 }));
    });
    await page.reload();
    await page.waitForFunction(() => document.querySelector('.toast p')?.textContent === 'Your work could not be brought back.');
    expect(await page.locator('.drop').count()).toBe(1);
    await expect.poll(() => names(page)).toEqual([]);
    await add(page, shots.slice(0, 2));
    await written(page, 2);
  });
});

describe('what is kept', () => {
  it('can only be read by the tab that it belongs to', async () => {
    const page = await open();
    await add(page, shots);
    await written(page, 3);
    const other = await page.context().newPage();
    await other.goto(`${address}?lang=en`);
    await other.waitForSelector('.drop');
    expect(await other.evaluate(() => sessionStorage.length)).toBe(0);
    // Neither pictures nor text, wherever one looks.
    const [{ entries }] = await copies(other);
    expect(entries.map((e) => e.address).sort()).toEqual(['/1', '/2', '/3', '/doc']);
    for (const { start } of entries) expect(String.fromCharCode(...start)).not.toMatch(/PNG|IHDR|format|doc/);

    // A tab that was duplicated knows the key, but must not get in the way of the first one.
    const [copy] = await Promise.all([page.waitForEvent('popup'), page.evaluate((url) => void window.open(url), `${address}?lang=en`)]);
    await copy.waitForSelector('.drop');
    await add(copy, shots.slice(0, 2));
    await expect.poll(async () => (await copies(copy)).map((c) => c.entries.length).sort()).toEqual([3, 4]);
    await page.reload();
    await page.waitForFunction(() => document.querySelector('.words h1')?.textContent === '3 screenshots joined');
  });

  it('is still there when the page goes away in the middle of writing', async () => {
    const page = await open();
    await add(page, shots);
    await written(page, 3);
    await press(page, 'Cut');
    await clickPicture(page, 200, 1100);
    await page.waitForFunction(() => document.querySelectorAll('.cut-line').length === 1);
    // In the same moment as the last change.
    await page.evaluate(() => {
      [...document.querySelectorAll<HTMLElement>('.tools button')].find((button) => button.textContent === 'Remove below')!.click();
      setTimeout(() => location.reload());
    });
    await page.waitForFunction(() => document.querySelector('.toast p')?.textContent === 'Your work is back.');
    expect(await page.textContent('.words h1')).toBe('3 screenshots joined');
  });

  it('is removed a day after the tab was closed', async () => {
    const page = await open();
    // The page would remove everything that does not look finished. So this happens in another tab. That one
    // stays open: in a private window, WebKit forgets what is in a cache as soon as nobody uses it any more.
    const other = await page.context().newPage();
    await other.goto(`${address}icon.svg`);
    await other.evaluate(async (prefix) => {
      const used = [];
      for (const [name, age] of [['old', 25], ['new', 2]] as const) {
        const cache = await caches.open(prefix + name);
        await cache.put('/doc', new Response('?', { headers: { 'X-Time': String(Date.now() - age * 3_600_000) } }));
        used.push(cache);
      }
      Object.assign(window, { used });
    }, PREFIX);
    await page.reload();
    await page.waitForSelector('.drop');
    await expect.poll(async () => (await copies(page)).map(({ name }) => name)).toEqual([`${PREFIX}new`]);
  });
});

describe('a new version', () => {
  it('can be used at once, without losing anything', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'dachshot-'));
    await cp('dist', folder, { recursive: true });
    const server = await serve(folder);
    try {
      const page = await open();
      await page.goto(`${server.address}?lang=en`);
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
      await page.reload();
      await add(page, shots);
      await written(page, 3);
      expect(await page.locator('.update').count()).toBe(0);
      const version = (): Promise<string[]> => page.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith('dachshot-')));
      const [old] = await version();

      const file = join(folder, 'sw.js');
      await writeFile(file, (await readFile(file, 'utf8')).replaceAll(old.replace('dachshot-', ''), 'newer'));
      // In Firefox, this can still be going on when the page is loaded again, and then it fails.
      await page.evaluate(() => navigator.serviceWorker.ready.then((registration) => void registration.update().catch(() => {})));
      await page.locator('.update').click();
      await page.waitForFunction(() => document.querySelector('.toast p')?.textContent === 'Your work is back.');
      expect(await page.textContent('.words h1')).toBe('3 screenshots joined');
      expect(await version()).toEqual(['dachshot-newer']);
      expect(await page.locator('.update').count()).toBe(0);
    } finally {
      await server.stop();
      await rm(folder, { recursive: true });
    }
  });
});

it('reported no errors along the way', () => {
  expect(problems).toEqual([]);
});
