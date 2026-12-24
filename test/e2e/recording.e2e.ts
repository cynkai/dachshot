import type { Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { readPng } from '../../src/node/png.ts';
import type { Pixels } from '../../src/core/types.ts';
import { page as makePage, screen } from '../pictures.ts';
import { download, openSave, png, size, useBrowser } from './app.ts';

const { open, problems } = useBrowser();
const [WIDTH, HEIGHT] = [390, 844];
const chrome = { top: 80, bottom: 60 };
const VISIBLE = HEIGHT - chrome.top - chrome.bottom;
const END = 1500;
const content = makePage(8, WIDTH, END + VISIBLE);

/** Where the page is at which second. In between, it moves like after a flick with a finger. */
const SWIPES: [second: number, row: number][] = [[0.5, 420], [1.6, 950], [2.7, END]];
const SECONDS = 4.1;

/**
 * Records a page that is being scrolled, in real time, and gives the file to the app. Recordings that
 * a browser makes do not know how long they are, which is the hardest kind to read. After `busy`
 * seconds, nothing new is recorded until the very end, as on a device that has too much to do.
 */
async function record(page: Page, swipes: typeof SWIPES, seconds: number, busy = seconds): Promise<void> {
  const long: Pixels = { width: WIDTH, height: HEIGHT + END, data: screen(content, 0, HEIGHT + END, chrome).data };
  long.data.set(content.data, chrome.top * WIDTH * 4);
  const source = `data:image/png;base64,${(await png(long, '')).buffer.toString('base64')}`;
  await page.evaluate(
    async ({ source, swipes, seconds, busy, size: [width, height], bars }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [width, height];
      const pen = canvas.getContext('2d')!;
      const at = (time: number): number => {
        let y = 0;
        for (const [start, row] of swipes) if (time > start) y += (row - y) * (1 - Math.max(0, 1 - (time - start) / 0.7) ** 3);
        return Math.round(y);
      };
      const draw = (time: number): void => {
        const middle = height - bars.top - bars.bottom;
        pen.drawImage(image, 0, bars.top + at(time), width, middle, 0, bars.top, width, middle);
        pen.drawImage(image, 0, 0, width, bars.top, 0, 0, width, bars.top);
        pen.drawImage(image, 0, image.height - bars.bottom, width, bars.bottom, 0, height - bars.bottom, width, bars.bottom);
      };
      draw(0);
      const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm', videoBitsPerSecond: 8_000_000 });
      const parts: Blob[] = [];
      recorder.ondataavailable = (event) => parts.push(event.data);
      const stopped = new Promise((resolve) => (recorder.onstop = resolve));
      recorder.start();
      const started = performance.now();
      await new Promise<void>((resolve) => {
        const step = (): void => {
          const time = (performance.now() - started) / 1000;
          if (time < busy || time >= seconds) draw(time);
          if (time < seconds) requestAnimationFrame(step);
          // Until the last picture has arrived, also on a busy machine. The recording ends with it, however long that takes.
          else setTimeout(resolve, 1000);
        };
        step();
      });
      recorder.stop();
      await stopped;
      const files = new DataTransfer();
      files.items.add(new File(parts, 'recording.webm', { type: 'video/webm' }));
      const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
      input.files = files.files;
      input.dispatchEvent(new Event('change'));
    },
    { source, swipes, seconds, busy, size: [WIDTH, HEIGHT], bars: chrome },
  );
}

// WebKit on Linux has no MediaRecorder, and plays videos in another way than Safari does.
describe.skipIf(process.env.BROWSER === 'webkit')('a screen recording', () => {
  it('becomes one long image', async () => {
    const page = await open();
    await record(page, SWIPES, SECONDS);
    await page.waitForSelector('body[data-stage=ready]');
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
    await openSave(page);
    const result = readPng((await download(page)).bytes);
    expect(result.width).toBe(WIDTH);
    expect(Math.abs(result.height - (chrome.top + END + VISIBLE + chrome.bottom))).toBeLessThanOrEqual(3);
    // The video is compressed, so this only asks whether every part of the page is where it belongs.
    let wrong = 0;
    for (let y = 0; y < content.height; y++) {
      const apart = Math.min(...[-3, -2, -1, 0, 1, 2, 3].map((shift) => rowDistance(result, y + chrome.top + shift, content, y)));
      if (apart > 24) wrong++;
    }
    expect(wrong).toBeLessThan(content.height * 0.02);
  });

  it.each([['', 0], [', also if that is shown late', 250]])('loses nothing that is only on its last picture%s', async (_, late) => {
    const page = await open();
    await page.evaluate(showLastLate, late);
    await record(page, SWIPES, 3.6, 2.6);
    await page.waitForSelector('body[data-stage=ready]');
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
    const [, height] = await size(page);
    expect(Math.abs(height - (chrome.top + END + VISIBLE + chrome.bottom))).toBeLessThanOrEqual(3);
  });

  it('is not used when nothing moves in it', async () => {
    const page = await open();
    await record(page, [], 1.2);
    await page.waitForSelector('.toast p');
    expect(await page.textContent('.toast p')).toBe('No scrolling was found in this recording.');
    expect(await page.locator('.drop').count()).toBe(1);
  });
});

/** As on a busy device: whoever goes to the end of a recording still sees the picture before for a while, although the browser says that it is there. */
function showLastLate(late: number): void {
  if (late === 0) return;
  let [until, before]: [number, HTMLCanvasElement | null] = [0, null];
  const { get, set } = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!;
  const { drawImage } = CanvasRenderingContext2D.prototype;
  const { requestVideoFrameCallback } = HTMLVideoElement.prototype;
  const wait = (then: () => void): unknown => (performance.now() < until ? setTimeout(() => wait(then), 10) : then());
  Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
    get,
    set(this: HTMLVideoElement, time: number) {
      if (time === this.duration) {
        before = document.createElement('canvas');
        [before.width, before.height] = [this.videoWidth, this.videoHeight];
        Reflect.apply(drawImage, before.getContext('2d'), [this, 0, 0]);
        until = Infinity;
        this.addEventListener('seeked', () => (until = performance.now() + late), { once: true });
      }
      set!.call(this, time);
    },
  });
  CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, source: CanvasImageSource, ...rest: number[]) {
    Reflect.apply(drawImage, this, [source instanceof HTMLVideoElement && performance.now() < until ? before : source, ...rest]);
  } as typeof drawImage;
  HTMLVideoElement.prototype.requestVideoFrameCallback = function (then) {
    return requestVideoFrameCallback.call(this, (...about) => wait(() => then(...about)));
  };
}

/** Mean difference between two rows of pixels. */
function rowDistance(a: Pixels, ya: number, b: Pixels, yb: number): number {
  if (ya < 0 || ya >= a.height) return Infinity;
  let sum = 0;
  for (let x = 0; x < WIDTH; x++) for (let c = 0; c < 3; c++) sum += Math.abs(a.data[(ya * WIDTH + x) * 4 + c] - b.data[(yb * WIDTH + x) * 4 + c]);
  return sum / WIDTH / 3;
}

it('reported no errors along the way', () => {
  expect(problems).toEqual([]);
});
