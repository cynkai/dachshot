import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromiumShell, launch } from '../../bench/browser.ts';
import type { Pixels } from '../../src/core/types.ts';
import { capture, capturePage, type PageOptions } from '../../src/node/index.ts';
import { inside } from '../../src/node/inside.ts';
import { readPng } from '../../src/node/png.ts';
import { ROWS, servePages } from '../node/pages.ts';
import { picturesOn, rowsOn } from '../node/rows.ts';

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
    ['that begins at its end and counts backwards', 'backwards', {}],
    ['that loads what is older at its top', 'older', {}],
    ['that gets longer', 'endless', {}],
    ['with a picture that comes late', 'late', {}],
    ['with a banner that is hidden', 'banner', { hide: 'aside' }],
    ['with a menu on one side and a list on the other one', 'docs', {}],
    ['with a header that gets lower', 'pinned', {}],
    ['that asks for more and has to wait for it', 'feed', {}],
    ['that asks for more, and for other things in vain', 'noisy', {}],
    ['that only stops at certain places', 'snap', {}],
    ['that fades in', 'fading', {}],
    ['with requests that are never answered', 'never', {}],
    ['with a banner over an app', 'overlaid', {}],
    ['that is an app inside of a component', 'component', {}],
    ['that is an app and takes a while', 'tardy', {}],
    ['with a Map and a Set of its own', 'replaced', {}],
    ['that is an app with a menu beside it', 'rooms', {}],
    ['that asks something first', 'asks', {}],
    ['that asks something in the middle of it', 'interrupts', {}],
    ['that shows something else first', 'intro', {}],
    ['with pictures that wait beside the screen', 'carousel', {}],
    ['in a frame', 'framed', {}],
    ['in one of several frames', 'frames', {}],
  ])('%s', async (_, name, options) => {
    const long = await capturePage(address(name), options);
    const rows = rowsOn(readPng(await long.png()));
    expect(rows.map(({ row }) => row)).toEqual(all);
    // Every row is as high as the others: nothing was cut or doubled inside of one.
    const heights = rows.map(({ high }) => high);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
    expect([long.isCertain, long.goesOn]).toEqual([true, undefined]);
  });

  it('shows what goes along with the reader once', async () => {
    const [docs, rooms, frames] = await Promise.all(['docs', 'rooms', 'frames'].map(async (name) => readPng(await (await capturePage(address(name))).png())));
    /** On which rows a column of the picture has that colour: the first one, and how many. */
    const where = ({ width, height, data }: Pixels, x: number, colour: number[]): number[] => {
      const rows = [...Array(height).keys()].filter((y) => colour.every((value, c) => data[(y * width + x) * 4 + c] === value));
      return [rows[0], rows.length];
    };
    expect(docs.height).toBe(60 + ROWS * 64 + 300);
    expect(where(docs, 1000, [1, 2, 3])).toEqual([0, 60]);
    expect(where(docs, 190, [200, 220, 240])).toEqual([60, 740]);
    // One line of it is marked, and that is 22 pixels high.
    expect(where(docs, docs.width - 5, [240, 220, 200])).toEqual([60, 740 - 22]);
    // Beside an app, it is the same.
    expect(rooms.height).toBe(60 + ROWS * 64 + 90);
    expect(where(rooms, 1000, [1, 2, 3])).toEqual([0, 60]);
    expect(where(rooms, 190, [200, 220, 240])).toEqual([0, 750]);
    expect(where(rooms, 190, [240, 220, 200])).toEqual([750, 50]);
    expect(where(rooms, 1000, [250, 200, 60])).toEqual([rooms.height - 80, 80]);
    expect(where(frames, 200, [200, 220, 240])).toEqual([0, 800]);
  });

  it.each(['banner', 'consent', 'closed', 'insists', 'layer', 'corner', 'button'])('shows what is in front of it only at its end: %s', async (name) => {
    const { width, height, data } = readPng(await (await capturePage(address(name))).png());
    expect(height).toBe(ROWS * 64);
    const isBanner = (y: number): boolean => [0xff, 0xdd, 0x88].every((value, c) => data[(y * width + 900) * 4 + c] === value);
    expect([...Array(height).keys()].filter(isBanner)).toEqual([...Array(300).keys()].map((y) => height - 320 + y));
  });

  it('has come to rest', async () => {
    const { width, height, data } = readPng(await (await capturePage(address('returns'))).png());
    expect(height).toBe(120 + ROWS * 64);
    expect([...Array(height).keys()].filter((y) => data[(y * width + 1000) * 4] === 20 && data[(y * width + 1000) * 4 + 2] === 100)).toEqual([...Array(120).keys()]);
  });

  it('is the same every time, although everything on it moves', async () => {
    const [first, second] = [await capturePage(address('lively')), await capturePage(address('lively'))];
    expect(difference(await first.pixels(), await second.pixels())).toBe('none');
  });

  it('ends with the newest message of a chat that goes back for years', async () => {
    const long = await capturePage(address('history'), { most: 12 });
    const rows = rowsOn(readPng(await long.png())).map(({ row }) => row);
    expect(rows).toEqual(Array.from({ length: rows.length }, (_, k) => 200 - rows.length + k));
    expect([long.goesOn, long.isCertain, long.order.length]).toEqual([true, true, 11]);
  });

  it.each([
    ['on a slow connection', 'gallery', 16],
    ['that only come when somebody has already been there', 'shy', 1],
    ['that come after others that did not', 'timid', 1],
    ['of which only the beginning is there for a long time', 'begun', 1],
    ['that are large', 'photos', ROWS],
    ['that are large, where nobody can look', 'cards', ROWS],
  ])('has all pictures: those %s', async (_, name, count) => {
    expect(picturesOn(readPng(await (await capturePage(address(name))).png()))).toBe(count);
  });

  it('does not wait forever for one picture while others come in', async () => {
    expect((await capturePage(address('ticker'))).isCertain).toBe(true);
  });

  it('does not try forever to get to the top', async () => {
    expect((await capturePage(address('log'), { most: 3 })).goesOn).toBe(true);
  });

  it('has its wallpaper on both sides', async () => {
    const { width, height, data } = readPng(await (await capturePage(address('papered'))).png());
    // Below each other, both of its colours come again and again, all the way down.
    for (const x of [10, width - 10]) {
      const dark = [...Array(height).keys()].filter((y) => data[(y * width + x) * 4] === 0x11);
      expect(dark.length / height).toBeCloseTo(0.5, 1);
    }
  });

  it('is the same in a frame', async () => {
    const [framed, docs] = await Promise.all(['framed', 'docs'].map(async (name) => readPng(await (await capturePage(address(name))).png())));
    expect(difference(framed, docs)).toBe('none');
    // Of several ones, somebody can choose another one than the largest.
    expect((await capturePage(address('frames'), { scroller: 'frame' })).height).toBe(99 * 30);
  });

  it('is as long as it should be where there is nothing to see', async () => {
    const [renews, restless] = await Promise.all(['renews', 'restless'].map((name) => capturePage(address(name))));
    for (const long of [renews, restless]) {
      expect(long.height).toBe(ROWS * 64);
      expect(rowsOn(readPng(await long.png())).map(({ row }) => row)).toEqual(all.filter((row) => row < 15 || row >= 45));
    }
    // If everything was made anew once, going through the page again is enough. If that never stops, nobody can be certain.
    expect(renews.isCertain).toBe(true);
    expect(restless.joins.map(({ state }) => state)).toEqual(['certain', 'certain', 'check', 'check', 'certain', 'certain']);
  });

  it('gets no screenshot for the last few rows alone', async () => {
    // Five steps of 0.7 windows end two rows above the end of the page.
    expect(await capturePage(address('plain'), { height: 853 })).toMatchObject({ height: ROWS * 64, order: [0, 1, 2, 3, 4, 5], leftOut: [] });
  });

  it('is only photographed again if something has come in front of it', async () => {
    const all = await Promise.all(['plain', 'asks', 'interrupts'].map(async (name) => {
      const counts: number[] = [];
      await capturePage(address(name), { onScreenshot: (count) => counts.push(count) });
      return counts.join(' ');
    }));
    expect(all).toEqual(['1 2 3 4 5 6 7', '1 2 3 4 5 6 7', '1 2 3 1 2 3 4 5 6 7']);
  });

  it('is not mixed up with a menu that nobody has opened', async () => {
    const long = await capturePage(address('menus'));
    expect(rowsOn(readPng(await long.png()))).toHaveLength(16);
    expect(long.isCertain).toBe(true);
    // One that is open is still not the page. But somebody can ask for it.
    expect(await capturePage(address('book'))).toMatchObject({ height: 800, order: [0] });
    expect((await capturePage(address('book'), { scroller: 'nav' })).height).toBeGreaterThan(3000);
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
    expect([long.order.length, counts, long.goesOn]).toEqual([3, [1, 2, 3], true]);
    await expect(capturePage(address('plain'), { scroller: '#nothing' })).rejects.toThrow('Nothing on the page fits #nothing');
    await expect(capturePage('http://127.0.0.1:9/')).rejects.toThrow('could not be opened');
    await expect(capturePage(address('file'))).rejects.toThrow(`There is no page at ${address('file')}`);
    await expect(capturePage(address('circle'))).rejects.toThrow('goes on to another page again and again');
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
      const [members, nothing, refused, short, foreign, frame, leaves] = await Promise.all([dachshot('members', '--strict'), dachshot('nothing', '--json'), dachshot('refused', '--json'), dachshot('short', '--json', '--strict'), dachshot('foreign', '--strict'), dachshot('foreign', '--json'), dachshot('leaves')]);
      expect(members.code).toBe(2);
      expect(members.out).toMatch(/from 1 screenshot\nThe site answered with 403, so this may be something else than the page\. .*https:\/\/cynkai\.github\.io\/dachshot\/\n$/);
      expect([nothing.code, JSON.parse(nothing.out)]).toEqual([0, expect.objectContaining({ status: 404, certain: false })]);
      expect(JSON.parse(refused.out)).toMatchObject({ status: 403, certain: false });
      expect(JSON.parse(refused.out)).not.toHaveProperty('frame');
      expect(short.code).toBe(0);
      expect(Object.keys(JSON.parse(short.out))).toEqual(['files', 'width', 'height', 'direction', 'certain', 'order', 'joins']);
      expect(foreign.code).toBe(2);
      expect(foreign.out).toContain(`This gets all of it: dachshot ${address('plain')}`);
      expect(JSON.parse(frame.out)).toMatchObject({ certain: false, frame: address('plain') });
      // What it says is told, but cannot do anything to a terminal.
      expect(leaves.out).toMatch(/from 1 screenshot\nThe page said: "For members only \\u001b\[31m"\n$/);
      expect(rowsOn(readPng(readFileSync(join(folder, 'leaves.png'))))).toHaveLength(3);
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

  /** What can be seen, as soon as it stays the same. On a busy machine, letters can be drawn anew right after the first picture. */
  const look = async (page: Page): Promise<Pixels> => {
    for (let last = await page.screenshot(); ; ) {
      const next = await page.screenshot();
      if (next.equals(last)) return readPng(next);
      last = next;
    }
  };

  it.each(['docs', 'messenger', 'virtual', 'overlaid', 'snap', 'component', 'framed', 'insists'])('is photographed, and is as before afterwards: %s', async (name) => {
    await withPage(async (page) => {
      await page.goto(address(name));
      // Somebody has already read a part of it.
      const inner = page.frames().at(-1)!;
      await inner.evaluate(() => (document.querySelector('main') ?? document.documentElement).scrollTo(0, 832));
      await inner.evaluate(() => document.documentElement.scrollTo(0, 832));
      await drawn(page);
      const contents = (): Promise<string[]> => Promise.all(page.frames().map((frame) => frame.content()));
      const [content, picture] = [await contents(), await look(page)];
      const long = await capturePage(page);
      const rows = rowsOn(readPng(await long.png()));
      expect(rows.map(({ row }) => row)).toEqual(all);
      expect(long).toMatchObject({ width: 1800, isCertain: true });
      await drawn(page);
      expect(await contents()).toEqual(content);
      expect(difference(await look(page), picture)).toBe('none');
    }, { deviceScaleFactor: 2 });
  });

  it('goes on moving afterwards', async () => {
    await withPage(async (page) => {
      await page.goto(address('lively'));
      await page.waitForFunction(() => document.querySelector('video')!.currentTime > 0);
      /** What the box, the drawing and the video are doing, and how far they are. */
      const state = (): Promise<{ times: number[]; isMoving: boolean[] }> => page.evaluate(() => {
        const [[box], drawing, video] = [document.getAnimations(), document.querySelector('svg')!, document.querySelector('video')!];
        return { times: [Number(box.currentTime) / 1000, drawing.getCurrentTime(), video.currentTime], isMoving: [box.playState === 'running', !drawing.animationsPaused(), !video.paused && video.playbackRate === 1] };
      });
      const pictures = [await capturePage(page), await capturePage(page)];
      // WebKit does not always show the moment of the video that it has gone to.
      expect(difference(await pictures[0].pixels(), await pictures[1].pixels())).toMatch(BROWSER === 'webkit' ? /^(none|3600 pixels, columns 382 to 441, .*)$/ : /^none$/);
      const { times, isMoving } = await state();
      expect(isMoving).toEqual([true, true, true]);
      // On a busy machine, a video takes a while to go on from where it was.
      for (const [k, name] of ['the box', 'the drawing', 'the video'].entries()) {
        let time = times[k];
        for (let tries = 0; tries < 100 && time === times[k]; tries++) time = (await page.waitForTimeout(100).then(state)).times[k];
        expect(time, name).not.toBe(times[k]);
      }
    });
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

  // For some browsers, that is so much work that everything else beside it would take too long.
  it.each(['photos', 'album'])('has all pictures, also if they are large: %s', { concurrent: false }, async (name) => {
    await withPage(async (page) => {
      await page.goto(address(name));
      // By now, the places of all of them have been drawn, but they are not decoded yet.
      await drawn(page);
      expect(picturesOn(readPng(await (await capturePage(page)).png()))).toBe(ROWS);
    });
  });

  it('waits for pictures for little more than a minute in all, however large they are', async () => {
    await withPage(async (page) => {
      await page.clock.install();
      await page.goto(address('plain'));
      // For as long as somebody looks at one of them, only its beginning is there.
      await page.evaluate(() => {
        for (const row of document.querySelectorAll('.row:nth-child(3n)')) {
          const picture = new Image(40, 40);
          let [isSeen, isThere] = [false, false];
          Object.defineProperties(picture, { complete: { get: () => isThere }, naturalWidth: { get: () => 40 } });
          new IntersectionObserver(([{ isIntersecting }]) => { isThere ||= isSeen && !isIntersecting; isSeen ||= isIntersecting; }).observe(picture);
          row.append(picture);
        }
      });
      await page.evaluate(`globalThis.tools = (${inside})(null, null)`);
      // On this page, time goes by faster than here.
      const hurry = setInterval(() => page.clock.fastForward(500).catch(() => {}), 30);
      const times: number[] = [];
      for (let y = 0; y < 3000; y += 250) times.push((await page.evaluate(`(async () => { const start = performance.now(); await tools.move(${y}); return performance.now() - start; })()`)) as number);
      clearInterval(hurry);
      expect(times[0]).toBeGreaterThan(11_000);
      expect(times.at(-1)).toBeLessThan(6000);
    });
  });

  it('waits only once for a picture that no browser asks for', async () => {
    await withPage(async (page) => {
      await page.goto(address('plain'));
      await page.evaluate(() => {
        const [picture, times] = [new Image(40, 40), [0]];
        Object.defineProperty(picture, 'complete', { get: () => times.push(performance.now()) === 0 });
        document.querySelector('.row')!.append(picture);
        Object.assign(globalThis, { times });
      });
      await capturePage(page);
      // Whoever waits for it looks at it again and again.
      const times = (await page.evaluate('times')) as number[];
      const waited = times.map((time, k) => time - (times[k - 1] ?? time)).filter((time) => time < 50);
      expect(waited.reduce((a, b) => a + b)).toBeLessThan(4500);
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
