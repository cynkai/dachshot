import type { Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { readPng } from '../../src/node/png.ts';
import { STRIPES } from '../../src/core/stripes.ts';
import type { Pixels } from '../../src/core/types.ts';
import { page as makePage, screen, sheet } from '../pictures.ts';
import { download, openSave, png, press, size, useBrowser } from './app.ts';

const { open, problems } = useBrowser();
const [WIDTH, HEIGHT] = [640, 700];
const chrome = { top: 60, bottom: 50 };
const VISIBLE = HEIGHT - chrome.top - chrome.bottom;
const content = makePage(21, WIDTH, 5000);

/** Where the page is at which second. In between, it glides like after a push at the wheel. */
type Way = [second: number, row: number][];

interface Scene {
  /** Whether somebody has scrolled to the end, and some time has passed since then. */
  scrolled: boolean;
  stream: MediaStream;
  begin(): () => number;
}

/**
 * Gives the page a clock in seconds for what somebody does in the other window. With a dozen other pages beside it, a
 * browser may get through a few screens a second only. Nobody can follow what goes by in between, so the clock waits:
 * it never goes on by more than this before the page has looked again.
 */
const STRIDE = 0.12;
const bringClock = (page: Page): Promise<void> =>
  page.evaluate((stride) => {
    const { postMessage } = MessagePort.prototype;
    (window as unknown as Scene).begin = () => {
      let [time, seen, last] = [0, 0, performance.now()];
      // This is how the page hands over every screen that it has looked at.
      MessagePort.prototype.postMessage = function (...message: unknown[]): void {
        seen = time;
        Reflect.apply(postMessage, this, message);
      };
      return () => {
        const now = performance.now();
        time = Math.min(time + (now - last) / 1000, seen + stride);
        last = now;
        return time;
      };
    };
  }, STRIDE);

/**
 * Makes the browser believe that somebody chooses a window. What is in that window is drawn here, and scrolled as told.
 * With `isOwn`, it is the window of the page itself: that is in it at first and at last, and in between the page is hidden.
 * The other tab takes a while until it is there. `back` is when somebody comes back to the page once more in between.
 */
async function pretend(page: Page, way: Way, isOwn = false, back = [0, 0]): Promise<void> {
  await bringClock(page);
  const long: Pixels = { width: WIDTH, height: chrome.top + content.height + chrome.bottom, data: screen(content, 0, chrome.top + content.height + chrome.bottom, chrome).data };
  const source = `data:image/png;base64,${(await png(long, '')).buffer.toString('base64')}`;
  await page.evaluate(
    async ({ source, way, size: [width, height], bars, isOwn, back, stripes }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [width, height];
      const pen = canvas.getContext('2d')!;
      const drawOwn = (): void => {
        pen.fillStyle = '#dfe9f3';
        pen.fillRect(0, 0, width, height);
        pen.fillStyle = '#1c2630';
        pen.font = '20px sans-serif';
        // It wears its stripes, as the real one does by now.
        pen.fillStyle = '#bfcedb';
        if (document.querySelector('.stripes')) stripes.reduce((y, tall, k) => (k % 2 === 0 && pen.fillRect(0, y, width, tall * 2), y + tall * 2), 0);
        pen.fillStyle = '#1c2630';
        for (let k = 0; k < 12; k++) pen.fillText(`Dachshot ${'is watching '.repeat(1 + (k % 3))}`, 30 + (k % 4) * 9, 60 + k * 47);
        // The page shows what it sees. So it sees itself, and in there itself once more.
        const mirror = document.querySelector<HTMLVideoElement>('.watch video');
        if (mirror) pen.drawImage(mirror, 330, 180, 280, 306);
        pen.fillText(document.querySelector('.work-text')?.textContent ?? '', 380, 530);
      };
      const draw = (row: number): void => {
        const middle = height - bars.top - bars.bottom;
        pen.drawImage(image, 0, bars.top + row, width, middle, 0, bars.top, width, middle);
        pen.drawImage(image, 0, 0, width, bars.top, 0, 0, width, bars.top);
        pen.drawImage(image, 0, image.height - bars.bottom, width, bars.bottom, 0, height - bars.bottom, width, bars.bottom);
      };
      const at = (time: number): number => {
        let y = way[0][1];
        for (const [start, row] of way) if (time > start) y += (row - y) * (1 - Math.max(0, 1 - (time - start) / 0.5) ** 3);
        return Math.round(y);
      };
      const scene = window as unknown as Scene;
      MediaDevices.prototype.getDisplayMedia = async () => {
        const clock = scene.begin();
        draw(at(0));
        scene.stream = canvas.captureStream(30);
        const step = (): void => {
          const time = clock() - (isOwn ? 1 : 0);
          const isAway = time > 0 && time < way[way.length - 1][0] + 1.2 && !(time > back[0] && time < back[1]);
          const isHidden = isAway || (time > -0.7 && time <= 0);
          if (isOwn) Object.defineProperty(document, 'hidden', { configurable: true, get: () => isHidden });
          if (isOwn && !isAway) drawOwn();
          else draw(at(time));
          scene.scrolled = time > way[way.length - 1][0] + (isOwn ? 2 : 0.8);
          if (scene.stream.active) requestAnimationFrame(step);
        };
        step();
        return scene.stream;
      };
    },
    { source, way, size: [WIDTH, HEIGHT], bars: chrome, isOwn, back, stripes: STRIPES },
  );
}

const scrolled = async (page: Page): Promise<void> => void (await page.waitForFunction(() => (window as unknown as Scene).scrolled));
const DOWN: Way = [[0, 200], [0.6, 520], [1.2, 940], [1.8, 1400], [2.4, 1900]];

describe('capturing a window', () => {
  it('makes one long image of what goes by in it', async () => {
    const page = await open();
    await pretend(page, DOWN);
    await page.getByRole('button', { name: 'Capture a window' }).click();
    await page.waitForSelector('.watch video');
    expect(await page.textContent('.words h1')).toBe('Now scroll through that window');
    await scrolled(page);
    // Whoever looks at another tab sees at least that.
    await page.waitForFunction(() => /^● 2,\d\d\d pixels so far/.test(document.title));
    await page.getByRole('button', { name: 'Done' }).click();
    await page.waitForSelector('body[data-stage=ready]');
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
    expect(await page.title()).not.toContain('●');
    expect(await size(page)).toEqual([WIDTH, chrome.top + 1700 + VISIBLE + chrome.bottom]);

    await openSave(page);
    const result = readPng((await download(page)).bytes);
    let wrong = 0;
    for (let y = 0; y < 1700 + VISIBLE; y++) {
      let apart = 0;
      for (let x = 0; x < WIDTH; x++) apart += Math.abs(result.data[((y + chrome.top) * WIDTH + x) * 4 + 1] - content.data[((y + 200) * WIDTH + x) * 4 + 1]);
      if (apart / WIDTH > 6) wrong++;
    }
    expect(wrong).toBe(0);
  });

  it('ends when the browser is told to stop, and finds out that the page was scrolled up', async () => {
    const page = await open();
    await pretend(page, [[0, 1600], [0.6, 1200], [1.2, 750], [1.8, 300]]);
    await page.getByRole('button', { name: 'Capture a window' }).click();
    await scrolled(page);
    await page.evaluate(() => {
      const { stream } = window as unknown as Scene;
      // The button of the browser ends the track without asking the page. Firefox keeps an event to itself that comes from here.
      for (const track of stream.getTracks()) {
        track.dispatchEvent(new Event('ended'));
        track.stop();
      }
    });
    await page.waitForSelector('body[data-stage=ready]');
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
    expect(await size(page)).toEqual([WIDTH, chrome.top + 1300 + VISIBLE + chrome.bottom]);
  });

  it('takes no picture of itself when somebody scrolls in another tab of the same window', async () => {
    const page = await open();
    await pretend(page, DOWN, true);
    await page.getByRole('button', { name: 'Capture a window' }).click();
    await scrolled(page);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.waitForSelector('body[data-stage=ready]');
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
    expect(await size(page)).toEqual([WIDTH, chrome.top + 1700 + VISIBLE + chrome.bottom]);
  });

  it('can be looked at in between, and says nothing about what it has seen twice', async () => {
    const page = await open();
    await pretend(page, [[0, 200], [0.6, 520], [2.8, 940]], true, [1.6, 2.4]);
    await page.getByRole('button', { name: 'Capture a window' }).click();
    await scrolled(page);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.waitForSelector('body[data-stage=ready]');
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
    expect(await size(page)).toEqual([WIDTH, chrome.top + 740 + VISIBLE + chrome.bottom]);
  });

  it.each([
    ['as most browsers call it', 'monitor', ''],
    ['as Firefox calls it', undefined, 'Primary Monitor'],
  ])('asks for a window when somebody chooses the whole screen, %s', async (_, surface, label) => {
    const page = await open();
    await page.evaluate(
      ([surface, label]) => {
        MediaDevices.prototype.getDisplayMedia = async () => {
          const canvas = document.createElement('canvas');
          canvas.getContext('2d')!.fillRect(0, 0, 9, 9);
          const stream = canvas.captureStream(30);
          const [track] = stream.getVideoTracks();
          Object.defineProperty(track, 'getSettings', { value: () => ({ displaySurface: surface }) });
          Object.defineProperty(track, 'label', { value: label });
          (window as unknown as Scene).stream = stream;
          return stream;
        };
      },
      [surface, label] as const,
    );
    await page.getByRole('button', { name: 'Capture a window' }).click();
    await page.waitForSelector('.toast:has-text("Choose only the window")');
    expect(await page.evaluate(() => (window as unknown as Scene).stream.active)).toBe(false);
    expect(await page.locator('.drop').count()).toBe(1);
  });

  it('fills a gap when a part is captured once more', async () => {
    const page = await open();
    // From 200 to 2900 in no time. Nobody can follow that.
    await pretend(page, [[0, 200], [0.5, 500], [1, 500], [1.1, 500]]);
    await page.getByRole('button', { name: 'Capture a window' }).click();
    await scrolled(page);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.waitForSelector('body[data-stage=ready]');
    const [, first] = await size(page);
    expect(first).toBe(chrome.top + 300 + VISIBLE + chrome.bottom);

    await pretend(page, [[0, 1500], [0.5, 1900]]);
    await press(page, 'Capture');
    await scrolled(page);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.waitForSelector('body[data-stage=ready]');
    expect(await page.textContent('.facts')).toContain('Something may be missing in one place');

    await pretend(page, [[0, 450], [0.5, 900], [1, 1300], [1.5, 1550]]);
    await press(page, 'Capture');
    await scrolled(page);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.waitForSelector('body[data-stage=ready]');
    expect(await page.textContent('.facts')).toContain('Every join is certain.');
    expect((await size(page))[1]).toBe(chrome.top + 1700 + VISIBLE + chrome.bottom);
  });

  it('follows a page that is scrolled to the side', async () => {
    const page = await open();
    const table = sheet(5, 30, 18);
    const source = `data:image/png;base64,${(await png(table, '')).buffer.toString('base64')}`;
    await bringClock(page);
    await page.evaluate(
      async ({ source, size: [width, height] }) => {
        const image = new Image();
        image.src = source;
        await image.decode();
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [width, height];
        const pen = canvas.getContext('2d')!;
        const scene = window as unknown as Scene;
        MediaDevices.prototype.getDisplayMedia = async () => {
          const stream = canvas.captureStream(30);
          const clock = scene.begin();
          const step = (): void => {
            const time = clock();
            // Three pushes, with a rest after each of them.
            const pushes = Math.min(3, Math.floor(time / 0.8));
            const part = Math.min(1, (time / 0.8 - pushes) / 0.5);
            const x = pushes === 3 ? 1260 : Math.round((pushes + (time < 0.4 ? 0 : 1 - (1 - part) ** 2)) * 420);
            pen.drawImage(image, x, 0, width, height, 0, 0, width, height);
            scene.scrolled = time > 3;
            if (stream.active) requestAnimationFrame(step);
          };
          step();
          return stream;
        };
      },
      { source, size: [900, table.height] },
    );
    await page.getByRole('button', { name: 'Capture a window' }).click();
    await scrolled(page);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.waitForSelector('body[data-stage=ready]');
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
    expect(await size(page)).toEqual([1260 + 900, table.height]);
  });

  it('can be cancelled, or never begin', async () => {
    const page = await open();
    await pretend(page, DOWN);
    await page.getByRole('button', { name: 'Capture a window' }).click();
    await page.waitForSelector('.watch');
    expect(await page.locator('.stripes').count()).toBe(1);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.waitForSelector('.drop');
    expect(await page.locator('.stripes').count()).toBe(0);
    expect(await page.evaluate(() => (window as unknown as Scene).stream.active)).toBe(false);

    await page.evaluate(() => {
      MediaDevices.prototype.getDisplayMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
    });
    await page.getByRole('button', { name: 'Capture a window' }).click();
    expect(await page.locator('.toast').allTextContents()).toEqual([]);
    await page.evaluate(() => {
      MediaDevices.prototype.getDisplayMedia = () => Promise.reject(new DOMException('Permission denied by system', 'NotAllowedError'));
    });
    await page.getByRole('button', { name: 'Capture a window' }).click();
    await page.waitForSelector('.toast:has-text("not allowed to see other windows")');

    // Everything still works afterwards.
    await page.click('.drop .link');
    await page.waitForSelector('body[data-stage=ready]');
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
  });

  it('is not offered on a phone', async () => {
    const page = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: process.env.BROWSER !== 'firefox' });
    expect(await page.getByRole('button', { name: 'Capture a window' }).count()).toBe(0);
    expect(await page.textContent('.drop')).toContain('A screen recording works too.');
  });
});

it('reported no errors along the way', () => {
  expect(problems).toEqual([]);
});
