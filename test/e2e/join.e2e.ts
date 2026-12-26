import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readPng } from '../../src/node/png.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, checklist, fill, line, numbered, page as makePage, random, screen } from '../pictures.ts';
import { add, clickPicture, download, openSave, png, press, size, type Upload, useBrowser } from './app.ts';

const { open, problems } = useBrowser();
const [WIDTH, HEIGHT] = [390, 844];
const chrome = { top: 80, bottom: 60 };
const VISIBLE = HEIGHT - chrome.top - chrome.bottom;
const content = makePage(5, WIDTH, 9000);
const shoot = (scrolls: number[], from = content): Promise<Upload[]> => Promise.all(scrolls.map((y, k) => png(screen(from, y, HEIGHT, chrome), `shot-${k}.png`)));

/** The picture that should come out: both bars once, and everything in between. */
function expected(from: Pixels, first: number, last: number): Pixels {
  const image = screen(from, 0, chrome.top + last - first + VISIBLE + chrome.bottom, chrome);
  const row = WIDTH * 4;
  image.data.set(from.data.subarray(first * row, (last + VISIBLE) * row), chrome.top * row);
  return image;
}

const differs = (a: Pixels, b: Pixels): number => {
  if (a.width !== b.width || a.height !== b.height) return Infinity;
  let n = 0;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) n++;
  return n;
};

describe('joining', () => {
  it('turns shuffled screenshots into the original page, to the last pixel', async () => {
    const page = await open();
    await add(page, await shoot([1480, 0, 1000, 480, 2050]));
    expect(await page.textContent('.words h1')).toBe('5 screenshots joined');
    expect(await page.textContent('.facts')).toBe('Every join is certain.');
    await openSave(page);
    expect(await page.locator('.thanks').count()).toBe(0);
    const { name, bytes } = await download(page);
    expect(name).toMatch(/^dachshot-\d{8}-\d{4}\.png$/);
    expect(differs(readPng(bytes), expected(content, 0, 2050))).toBe(0);
    // Only now does it ask for something, too.
    expect(await page.locator('.thanks a').getAttribute('href')).toBe('https://github.com/cynkai/dachshot');
  });

  it('makes files of every kind, without ever using a large canvas', async () => {
    const page = await open();
    await page.waitForFunction(() => document.querySelector('.drop'));
    const [worker] = page.workers();
    // Phones refuse large canvases, so this records the largest one.
    await worker.evaluate(() => {
      const Canvas = self.OffscreenCanvas;
      const seen = self as unknown as { largest: number };
      seen.largest = 0;
      self.OffscreenCanvas = class extends Canvas {
        constructor(w: number, h: number) {
          super(w, h);
          seen.largest = Math.max(seen.largest, w * h);
        }
      };
    });
    const scrolls = Array.from({ length: 16 }, (_, k) => k * 500);
    await add(page, await shoot(scrolls));
    const rows = chrome.top + 7500 + VISIBLE + chrome.bottom;
    expect(await page.textContent('.measure')).toBe(`${WIDTH} × ${rows.toLocaleString('en')} pixels`);

    await openSave(page, 'JPEG');
    const jpeg = await download(page);
    expect(jpeg.name).toMatch(/\.jpg$/);
    const wanted = await png(expected(content, 0, 7500), '');
    const error = await page.evaluate(
      async ([a, b]) => {
        const pixels = async (data: string, y: number): Promise<Uint8ClampedArray> => {
          const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]), 0, y, 390, 400);
          const g = new OffscreenCanvas(390, 400).getContext('2d')!;
          g.drawImage(bitmap, 0, 0);
          return g.getImageData(0, 0, 390, 400).data;
        };
        let sum = 0;
        for (const y of [0, 4000, 7800]) {
          const [p, q] = [await pixels(a, y), await pixels(b, y)];
          for (let i = 0; i < p.length; i++) sum += (p[i] - q[i]) ** 2;
        }
        return Math.sqrt(sum / (3 * 390 * 400 * 4));
      },
      [jpeg.bytes.toString('base64'), wanted.buffer.toString('base64')],
    );
    expect(error).toBeLessThan(4);

    await page.locator('.save-dialog label', { hasText: 'PDF' }).click();
    await page.waitForFunction(() => /pages/.test(document.querySelector('.save-state .file')?.textContent ?? ''));
    const pages = Number.parseInt((await page.textContent('.save-state .file'))!, 10);
    const pdf = await download(page);
    expect(pdf.bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.bytes.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g)).toHaveLength(pages);

    await page.locator('.save-dialog label', { hasText: 'PNG' }).click();
    for (let n = 0; n < 3; n++) await page.getByRole('button', { name: 'More' }).click();
    await page.waitForFunction(() => /^4 images/.test(document.querySelector('.save-state .file')?.textContent ?? ''));
    const archive = await download(page);
    expect(archive.name).toMatch(/\.zip$/);
    const parts = unzip(archive.bytes).map(readPng);
    expect(parts).toHaveLength(4);
    expect(parts.reduce((sum, p) => sum + p.height, 0)).toBe(rows);
    const together = { width: WIDTH, height: rows, data: Buffer.concat(parts.map((p) => Buffer.from(p.data.buffer))) };
    expect(differs(together, expected(content, 0, 7500))).toBe(0);

    expect(await worker.evaluate(() => (self as unknown as { largest: number }).largest)).toBeLessThan(2_000_000);
  });

  it('says where something is missing, and lets a person decide', async () => {
    const page = await open();
    await add(page, await shoot([0, 450, 2600, 3000]));
    await page.locator('.fact-gap').click();
    await page.waitForSelector('.join-dialog');
    expect(await page.textContent('.join-dialog h2')).toBe('Between 2 and 3');
    expect(await page.textContent('.join-state')).toContain('No overlap was found');
    expect(await page.locator('.strip .mark').count()).toBe(1);
    // There is nothing to mark once somebody has said that nothing is missing.
    await page.getByRole('button', { name: 'Nothing is missing' }).click();
    await page.waitForSelector('.join-dialog', { state: 'detached' });
    expect(await page.textContent('.facts')).toBe('You have checked every join that was not certain.');
    expect(await page.locator('.strip .mark').count()).toBe(0);
    await page.getByRole('button', { name: 'Undo' }).first().click();
    await page.waitForSelector('.fact-gap');
    expect(await page.locator('.strip .mark').count()).toBe(1);
    // It can also be left out of the picture. The warning stays.
    await openSave(page);
    await page.locator('.save-dialog label', { hasText: 'Mark where parts are missing' }).click();
    expect(await page.locator('.strip .mark').count()).toBe(0);
    expect(await page.locator('.fact-gap').count()).toBe(1);
  });

  it('reads the order and the size of a gap off the scroll bar', async () => {
    const page = await open();
    const list = checklist(3, WIDTH, 200);
    // Mixed up, and every line says the same. Only the scroll bar tells what is further down.
    const scrolls = [6100, 1290, 900, 6480];
    const [most, tall] = [list.height - VISIBLE, Math.round((VISIBLE * VISIBLE) / list.height)];
    const shots = scrolls.map((y, k) => {
      const image = screen(list, y, HEIGHT, chrome);
      fill(image, WIDTH - 14, chrome.top, 14, VISIBLE, [241, 241, 241]);
      fill(image, WIDTH - 12, chrome.top + Math.round((y / most) * (VISIBLE - tall)), 10, tall, [170, 172, 176]);
      return png(image, `list-${k}.png`);
    });
    await add(page, await Promise.all(shots));
    await page.locator('.fact-gap').click();
    await page.waitForSelector('.join-dialog');
    expect(await page.textContent('.join-dialog h2')).toBe('Between 2 and 3');
    const [, screens] = /about ([\d.]+) times what fits on the screen/.exec((await page.textContent('.join-state'))!)!;
    expect(Math.abs(Number(screens) - (6100 - 1290 - VISIBLE) / VISIBLE)).toBeLessThan(0.3);
    await page.keyboard.press('Escape');
    await openSave(page);
    await page.locator('.save-dialog label', { hasText: 'Mark where parts are missing' }).click();
    // Both parts have the right length: from 900 to 1290, and from 6100 to 6480.
    const [, high] = await size(page);
    expect(Math.abs(high - (chrome.top + 390 + VISIBLE + 380 + VISIBLE + chrome.bottom))).toBeLessThanOrEqual(2);
  });

  it('lets a join be moved by hand', async () => {
    const page = await open();
    await add(page, await shoot([0, 500]));
    await page.locator('.join-exact').click();
    expect(await page.textContent('.join-state')).toBe('These two fit exactly.');
    await page.getByRole('button', { name: 'Down one pixel' }).click();
    await page.waitForFunction(() => document.querySelector('.join-state')?.textContent !== 'These two fit exactly.');
    await page.locator('.join-dialog').getByRole('button', { name: 'Close' }).click();
    expect(await page.textContent('.facts')).toBe('Every join is certain.');

    // Dropped close to where it belongs, the picture jumps into place.
    await page.locator('.join-exact').click();
    for (let n = 0; n < 5; n++) await page.locator('.meet').press('PageDown');
    const box = (await page.locator('.meet').boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - (97 * box.width) / WIDTH, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelector('.join-state')?.textContent === 'These two fit exactly.');
  });

  it('keeps a picture where it was dropped, however quickly that is confirmed', async () => {
    const page = await open();
    await add(page, await shoot([0, 500]));
    await page.locator('.join-exact').click();
    // Confirms in the very moment in which the picture is let go.
    await page.locator('.meet').evaluate((view) => view.addEventListener('pointerup', () => document.querySelector<HTMLElement>('.join-dialog .primary')!.click()));
    const box = (await page.locator('.meet').boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + (130 * box.width) / WIDTH, { steps: 5 });
    await page.mouse.up();
    await page.waitForSelector('.join-dialog', { state: 'detached' });
    const height = Number((await page.textContent('.measure'))!.split('×')[1].replace(/\D/g, ''));
    expect(Math.abs(height - (chrome.top + 630 + VISIBLE + chrome.bottom))).toBeLessThanOrEqual(1);
  });

  it('goes through all other positions again and again', async () => {
    const page = await open();
    await add(page, await shoot([0, 300], numbered(WIDTH, 25)));
    await page.locator('.join').click();
    const place = (): Promise<string> => page.locator('.meet-lower').evaluate((e) => (e as HTMLElement).style.transform + (e.closest('.apart') ? ' apart' : ''));
    const seen = [await place()];
    for (let n = 0; n < 12; n++) {
      await page.getByRole('button', { name: 'Another position' }).click();
      await page.waitForFunction((before) => (document.querySelector('.meet-lower') as HTMLElement).style.transform !== before, seen[seen.length - 1]);
      seen.push(await place());
    }
    const different = new Set(seen).size;
    expect(different).toBeGreaterThan(2);
    expect(seen.map((one) => seen.indexOf(one))).toEqual(seen.map((_, k) => k % different));
  });

  it('closes a dialog after a click beside it, but not after one on its edge', async () => {
    const page = await open();
    await add(page, await shoot([0, 500]));
    await openSave(page);
    const dialog = page.locator('.save-dialog');
    const box = (await dialog.boundingBox())!;
    await page.mouse.click(box.x + 8, box.y + box.height / 2);
    expect(await dialog.isVisible(), 'after a click on the edge').toBe(true);
    // Pressed inside and let go outside, for example while selecting text.
    await page.mouse.move(box.x + 60, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x - 60, box.y + 40, { steps: 4 });
    await page.mouse.up();
    expect(await dialog.isVisible(), 'after dragging out of it').toBe(true);
    await page.mouse.click(box.x - 60, box.y + 40);
    await page.waitForSelector('.save-dialog', { state: 'detached' });
  });

  it('changes the order and takes screenshots out', async () => {
    const page = await open();
    await add(page, await shoot([0, 300, 550]));
    await press(page, 'Order');
    const list = page.locator('.order-dialog .shots > li');
    expect(await list.count()).toBe(3);
    await page.getByRole('button', { name: 'Remove: Screenshot 2' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.order-dialog .shots > li').length === 2);
    await page.locator('.order-dialog').getByRole('button', { name: 'Close' }).click();
    // Screenshots 1 and 3 still share a little.
    expect(await page.textContent('.words h1')).toBe('2 screenshots joined');
    expect(await page.textContent('.measure')).toBe(`${WIDTH} × ${(chrome.top + 550 + VISIBLE + chrome.bottom).toLocaleString('en')} pixels`);

    // What was taken out does not come back with the next screenshot.
    await add(page, [await png(screen(content, 1000, HEIGHT, chrome), 'later.png')]);
    await page.waitForFunction(() => document.querySelector('.words h1')?.textContent === '3 screenshots joined');
    for (let n = 0; n < 2; n++) await page.getByRole('button', { name: 'Undo' }).click();
    await page.waitForFunction(() => document.querySelector('.measure')?.textContent?.startsWith('390 ×') && document.querySelectorAll('.strip .slice').length === 3);
    expect(await page.getByRole('button', { name: 'Undo' }).isDisabled()).toBe(true);
  });
});

describe('hiding', () => {
  it('hides a name everywhere at once, and nothing of it is left in the file', async () => {
    // The same name above every message, and another one that is nearly as long.
    const chat = blank(WIDTH, 3000, [236, 240, 243]);
    const name = (y: number, seed: number): void => line(chat, random(seed), 30, y, 70, 14, [70, 80, 92]);
    const rand = random(8);
    const ys = Array.from({ length: 24 }, (_, k) => 20 + k * 120);
    ys.forEach((y, k) => {
      name(y, k % 3 === 2 ? 501 : 500);
      line(chat, rand, 30, y + 34, 200 + rand() * 100, 14);
      line(chat, rand, 30, y + 60, 100 + rand() * 180, 14);
    });
    const page = await open();
    await add(page, await shoot([0, 480, 960, 1440], chat));
    await press(page, 'Hide');
    await clickPicture(page, 60, chrome.top + ys[3] + 7);
    const visible = ys.filter((y, k) => k % 3 !== 2 && y + 14 < 1440 + VISIBLE).length;
    await page.waitForFunction((n) => document.querySelector('.toast')?.textContent?.startsWith(`Hidden in ${n} places.`), visible);
    await press(page, 'Done');

    await openSave(page);
    const result = readPng((await download(page)).bytes);
    const original = expected(chat, 0, 1440);
    const inkLeft = (y: number): number => {
      let n = 0;
      for (let row = chrome.top + y; row < chrome.top + y + 14; row++) {
        for (let x = 30; x < 100; x++) {
          const p = (row * WIDTH + x) * 4;
          if (original.data[p] < 120 && result.data[p] === original.data[p] && result.data[p + 1] === original.data[p + 1]) n++;
        }
      }
      return n;
    };
    for (const [k, y] of ys.entries()) {
      if (y + 14 >= 1440 + VISIBLE) continue;
      if (k % 3 === 2) expect(inkLeft(y), `the other name at ${y}`).toBeGreaterThan(50);
      else expect(inkLeft(y), `the name at ${y}`).toBe(0);
    }
  });

  it('does not lose a click if something changes while a button is being pressed', async () => {
    const page = await open();
    await add(page, await shoot([0, 480, 960]));
    await press(page, 'Hide');
    await clickPicture(page, 100, 300);
    // Not before the search for more of it has ended, because nothing else may change here than what this test changes.
    await page.waitForFunction(() => document.querySelector('.toast p')?.textContent?.startsWith('Hidden'));
    await press(page, 'Done');
    const box = (await page.locator('.actions').getByRole('button', { name: 'Save' }).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelectorAll('.strip .cover').length === 0);
    await page.mouse.up();
    await page.waitForSelector('.save-dialog');
    // What has changed is shown as soon as the button is let go.
    expect(await page.locator('.history button').first().isDisabled()).toBe(true);
    await page.keyboard.press('Escape');
    // WebKit takes a moment to close it, and until then, the dialog gets whatever is pressed.
    await page.waitForSelector('.save-dialog', { state: 'detached' });
    // Letting go somewhere else is no click, and does not keep the page from changing either.
    await page.mouse.down();
    await page.keyboard.press('Control+Shift+z');
    await page.waitForFunction(() => document.querySelectorAll('.strip .cover').length > 0);
    await page.mouse.move(5, 5);
    await page.mouse.up();
    await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('.history button')!.disabled);
    expect(await page.locator('.save-dialog').count()).toBe(0);
  });

  it('hides the title of a chat without touching the messages', async () => {
    const page = await open();
    await add(page, await shoot([0, 480, 960]));
    await press(page, 'Hide');
    // All three screenshots have the same title, but only the first one is shown.
    await clickPicture(page, WIDTH / 2, chrome.top - 17);
    await page.waitForFunction(() => document.querySelector('.toast p')?.textContent === 'Hidden.');
    expect(await page.locator('.strip .cover').count()).toBe(1);
  });

  it('hides everybody in a chat at once, in the sample of every language', async () => {
    const found = await Promise.all(
      ['en', 'ko', 'ja', 'zh'].map(async (language) => {
        const page = await open({}, `?lang=${language}`);
        await page.click('.drop .link');
        await page.waitForSelector('body[data-stage=ready]');
        await page.locator('.actions .to-hide').click();
        await page.locator('.tools > button').click();
        await page.waitForFunction(() => /\d/.test(document.querySelector('.toast p')?.textContent ?? ''));
        const numbers = (await page.textContent('.toast p'))!.match(/\d+/g)!.map(Number);
        numbers.push(await page.locator('.strip .cover').count());
        // Undo brings everybody back.
        await page.locator('.toast button').click();
        await page.waitForFunction(() => document.querySelectorAll('.strip .cover').length === 0);
        return numbers.sort((a, b) => a - b);
      }),
    );
    // Three people, who begin to speak twelve times. The title of the chat is hidden with them.
    expect(found).toEqual(Array(4).fill([3, 24, 25]));
  });

  it('finds an initial on a plain colour at once, in the sample of every language', async () => {
    const found = await Promise.all(
      ['en', 'ko', 'ja', 'zh'].map(async (language) => {
        const page = await open({}, `?lang=${language}`);
        await page.click('.drop .link');
        await page.waitForSelector('body[data-stage=ready]');
        await page.locator('.actions .to-hide').click();
        const [width] = await size(page);
        await clickPicture(page, width * 0.084, width * 0.361);
        await page.waitForFunction(() => /\d/.test(document.querySelector('.toast p')?.textContent ?? ''));
        return Number(/\d+/.exec((await page.textContent('.toast p'))!));
      }),
    );
    expect(found).toEqual([5, 5, 5, 5]);
  });
});

it('reported no errors along the way', () => {
  expect(problems).toEqual([]);
});

/** Unpacks an archive the way any other program would. */
function unzip(bytes: Buffer): Buffer[] {
  const files: Buffer[] = [];
  let at = bytes.readUInt32LE(bytes.length - 6);
  while (bytes.readUInt32LE(at) === 0x02014b50) {
    const [method, size] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 20)];
    const [nameLength, extra, comment] = [bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32)];
    const local = bytes.readUInt32LE(at + 42);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const data = bytes.subarray(start, start + size);
    files.push(method === 0 ? data : inflateRawSync(data));
    at += 46 + nameLength + extra + comment;
  }
  return files;
}
