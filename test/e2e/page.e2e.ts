import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromiumShell, launch } from '../../bench/browser.ts';
import type { Pixels } from '../../src/core/types.ts';
import { capture, capturePage, type PageOptions } from '../../src/node/index.ts';
import { readPng } from '../../src/node/png.ts';
import { ROWS, servePages } from '../node/pages.ts';
import { rowsOn } from '../node/rows.ts';

// For an address, this brings its own way to talk to a browser, and only one kind of browser understands it.
const { BROWSER = 'chromium' } = process.env;
if (BROWSER === 'chromium') process.env.CHROME_PATH ??= chromiumShell();

const all = [...Array(ROWS).keys()];

/** Where two pictures are not the same. */
function difference(a: Pixels, b: Pixels): string {
  if (a.width !== b.width || a.height !== b.height) return `${a.width} x ${a.height}, not ${b.width} x ${b.height}`;
  let [count, left, right, top, bottom] = [0, a.width, 0, a.height, 0];
  for (let p = 0; p < a.data.length; p += 4) {
    if (a.data[p] === b.data[p] && a.data[p + 1] === b.data[p + 1] && a.data[p + 2] === b.data[p + 2]) continue;
    const [x, y] = [(p / 4) % a.width, Math.floor(p / 4 / a.width)];
    [count, left, right, top, bottom] = [count + 1, Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)];
  }
  return count === 0 ? 'none' : `${count} pixels, columns ${left} to ${right}, rows ${top} to ${bottom}`;
}

let address: (name: string) => string;
let stop: () => void;
beforeAll(async () => {
  ({ address, stop } = await servePages());
});
afterAll(() => stop());

describe.runIf(BROWSER === 'chromium').concurrent('a whole web page', () => {
  it.each<[string, string, PageOptions]>([
    ['a plain one', 'plain', {}],
    ['in a small window', 'plain', { width: 700, height: 500, scale: 2 }],
    ['on a phone', 'plain', { phone: true }],
    ['on a phone that it was not made for', 'wide', { phone: true }],
    ['with bars that stay', 'sticky', {}],
    ['that scrolls inside of itself', 'messenger', {}],
    ['that only draws what can be seen', 'virtual', {}],
    ['that gets longer', 'endless', {}],
    ['with a picture that comes late', 'late', {}],
    ['with a banner that is hidden', 'banner', { hide: 'aside' }],
    ['with a menu on one side and a list on the other one', 'docs', {}],
    ['with a header that gets lower', 'pinned', {}],
    ['that asks for more and has to wait for it', 'feed', {}],
    ['that only stops at certain places', 'snap', {}],
    ['that fades in', 'fading', {}],
    ['with requests that are never answered', 'never', {}],
    ['with a banner over an app', 'overlaid', {}],
  ])('%s', async (_, name, options) => {
    const long = await capturePage(address(name), options);
    const rows = rowsOn(readPng(await long.png()));
    expect(rows.map(({ row }) => row)).toEqual(all);
    // Every row is as high as the others: nothing was cut or doubled inside of one.
    const heights = rows.map(({ high }) => high);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
    expect(long.isCertain).toBe(true);
  });

  it('shows what goes along with the reader once', async () => {
    const { width, height, data } = readPng(await (await capturePage(address('docs'))).png());
    /** On which rows a column of the picture has that colour: the first one, and how many. */
    const where = (x: number, colour: number[]): number[] => {
      const rows = [...Array(height).keys()].filter((y) => colour.every((value, c) => data[(y * width + x) * 4 + c] === value));
      return [rows[0], rows.length];
    };
    expect(height).toBe(60 + ROWS * 64 + 300);
    expect(where(1000, [1, 2, 3])).toEqual([0, 60]);
    expect(where(190, [200, 220, 240])).toEqual([60, 740]);
    // One line of it is marked, and that is 22 pixels high.
    expect(where(width - 5, [240, 220, 200])).toEqual([60, 740 - 22]);
    // In front of the page, and only at its end.
    const banner = readPng(await (await capturePage(address('banner'))).png());
    expect(banner.height).toBe(ROWS * 64);
    const isBanner = (y: number): boolean => [0xff, 0xdd, 0x88].every((value, c) => banner.data[(y * banner.width + 900) * 4 + c] === value);
    expect([...Array(banner.height).keys()].filter(isBanner)).toEqual([...Array(300).keys()].map((y) => banner.height - 320 + y));
  });

  it('is the same as in one very high window', async () => {
    const [whole, ...others] = await Promise.all([capturePage(address('plain'), { height: ROWS * 64 }), ...['plain', 'snap', 'fading'].map((name) => capturePage(address(name)))]);
    expect(whole.order).toHaveLength(1);
    const { width, height, data } = readPng(await whole.png());
    expect([width, height]).toEqual([1280, ROWS * 64]);
    for (const long of others) {
      expect(long.order.length).toBeGreaterThan(5);
      expect(Buffer.compare(Buffer.from(readPng(await long.png()).data), Buffer.from(data))).toBe(0);
    }
  });

  it('can be short, dark, or a file', async () => {
    expect(await capturePage(address('short'))).toMatchObject({ width: 1280, height: 800, order: [0] });
    const folder = mkdtempSync(join(tmpdir(), 'dachshot-page-'));
    try {
      writeFileSync(join(folder, 'dark.html'), '<!doctype html><style>:root{color-scheme:light dark}body{height:2000px;background:light-dark(#fff,#123456)}</style>');
      const { data } = readPng(await (await capturePage(pathToFileURL(join(folder, 'dark.html')).href, { dark: true })).png());
      expect([...data.slice(0, 3)]).toEqual([0x12, 0x34, 0x56]);
    } finally {
      rmSync(folder, { recursive: true });
    }
  });

  it('stops when it has enough, and says what went wrong', async () => {
    const counts: number[] = [];
    const long = await capturePage(address('plain'), { most: 3, onScreenshot: (count) => counts.push(count) });
    expect([long.order.length, counts]).toEqual([3, [1, 2, 3]]);
    await expect(capturePage(address('plain'), { scroller: '#nothing' })).rejects.toThrow('Nothing on the page fits #nothing');
    await expect(capturePage('http://127.0.0.1:9/')).rejects.toThrow('could not be opened');
    await expect(capturePage(address('plain'), { signal: AbortSignal.abort() })).rejects.toThrow('aborted');
  });

  it('gets in where only members do, and says so if it is not let in', async () => {
    const long = await capturePage(address('members'), { cookies: { session: 'a=b' } });
    expect(rowsOn(readPng(await long.png()))).toHaveLength(20);
    expect(long.status).toBe(200);
    expect((await capturePage(address('members'))).status).toBe(403);
    const gate = await capturePage(address('gate'));
    expect(rowsOn(readPng(await gate.png()))).toHaveLength(3);
    expect(gate.status).toBe(200);
  });

  it('is not mixed up with what a site shows instead of it', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'dachshot-refused-'));
    const dachshot = (name: string, ...options: string[]): Promise<{ code: number; out: string }> =>
      new Promise((done) => {
        execFile(process.execPath, ['src/node/cli.ts', address(name), '-o', join(folder, `${name}.png`), ...options], (error, out) => done({ code: error ? Number(error.code) : 0, out }));
      });
    try {
      const [members, nothing, short] = await Promise.all([dachshot('members', '--strict'), dachshot('nothing', '--json'), dachshot('short', '--json', '--strict')]);
      expect(members.code).toBe(2);
      expect(members.out).toMatch(/from 1 screenshot\nThe site answered with 403, so this may be something else than the page\. .*https:\/\/cynkai\.github\.io\/dachshot\/\n$/);
      expect([nothing.code, JSON.parse(nothing.out)]).toEqual([0, expect.objectContaining({ status: 404, certain: false })]);
      expect(short.code).toBe(0);
      expect(JSON.parse(short.out)).not.toHaveProperty('status');
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});

describe.concurrent('a page of Playwright', () => {
  const withPage = async (use: (page: Page) => Promise<void>, options = {}): Promise<void> => {
    const browser = await launch();
    try {
      await use(await browser.newPage({ viewport: { width: 900, height: 700 }, ...options }));
    } finally {
      await browser.close();
    }
  };

  /** A page is told that it was scrolled right before it is drawn anew. If a machine is busy, that takes a while. */
  const drawn = (page: Page): Promise<unknown> => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

  it.each(['docs', 'messenger', 'virtual', 'overlaid', 'snap'])('is photographed, and is as before afterwards: %s', async (name) => {
    await withPage(async (page) => {
      await page.goto(address(name));
      // Somebody has already read a part of it.
      await page.evaluate(() => (document.querySelector('main') ?? document.documentElement).scrollTo(0, 832));
      await page.evaluate(() => document.documentElement.scrollTo(0, 832));
      await drawn(page);
      const [content, picture] = [await page.content(), readPng(await page.screenshot())];
      const long = await capturePage(page);
      const rows = rowsOn(readPng(await long.png()));
      expect(rows.map(({ row }) => row)).toEqual(all);
      expect(long).toMatchObject({ width: 1800, isCertain: true });
      await drawn(page);
      expect(await page.content()).toBe(content);
      expect(difference(readPng(await page.screenshot()), picture)).toBe('none');
    }, { deviceScaleFactor: 2 });
  });

  it('is waited for', async () => {
    await withPage(async (page) => {
      await page.goto(address('feed'));
      expect(rowsOn(readPng(await (await capturePage(page)).png())).map(({ row }) => row)).toEqual(all);
      await expect(capturePage(page, { scroller: '#nothing' })).rejects.toThrow('Nothing on the page fits #nothing');
      // Somebody who writes JavaScript can get this wrong.
      await expect(capturePage(page, { phone: true } as object)).rejects.toThrow('phone is for an address');
    });
  });

  it('can also be scrolled by hand', async () => {
    await withPage(async (page) => {
      await page.goto(address('messenger'));
      await page.mouse.move(500, 300);
      const long = await capture({ look: () => page.screenshot(), scroll: () => page.mouse.wheel(0, 350) });
      expect(rowsOn(readPng(await long.png())).map(({ row }) => row)).toEqual(all);
      expect(long.isCertain).toBe(true);
    });
  });
});
