import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import type { Pixels } from '../../src/core/types.ts';
import { JpegWriter } from '../../src/encode/jpeg.ts';
import { PngWriter } from '../../src/encode/png.ts';
import { capture, stitch } from '../../src/node/index.ts';
import { readJpeg } from '../../src/node/jpeg.ts';
import { readPng } from '../../src/node/png.ts';
import { readable, stitchShots } from '../../src/node/stitch.ts';
import { blank, page, screen } from '../pictures.ts';

const [WIDTH, HEIGHT] = [390, 844];
const BARS = { top: 80, bottom: 60 };
const VISIBLE = HEIGHT - BARS.top - BARS.bottom;
const content = page(5, WIDTH, 9000);
const shot = (y: number): Pixels => screen(content, y, HEIGHT, BARS);
/** The page as one screen that is as long as it takes. */
const whole = (end: number): Pixels => screen(content, 0, BARS.top + end + VISIBLE + BARS.bottom, BARS);

async function png(image: Pixels, profile?: Uint8Array): Promise<Uint8Array> {
  const writer = new PngWriter(image.width, image.height, profile);
  await writer.write(new Uint8ClampedArray(image.data));
  return new Uint8Array(await (await writer.finish()).arrayBuffer());
}

const folder = mkdtempSync(join(tmpdir(), 'dachshot-test-'));
afterAll(() => rmSync(folder, { recursive: true }));

const same = (a: Pixels, b: Pixels): boolean => a.width === b.width && a.height === b.height && Buffer.compare(Buffer.from(a.data), Buffer.from(b.data)) === 0;

describe('stitch', () => {
  test('joins screenshots in any order, to the pixel', async () => {
    const long = await stitch(await Promise.all([1480, 0, 1000, 480, 2050].map((y) => png(shot(y)))));
    expect(long).toMatchObject({ width: WIDTH, height: 2050 + HEIGHT, direction: 'down', order: [1, 3, 2, 0, 4], leftOut: [], isCertain: true, isApart: false });
    expect(long.joins.map(({ upper, lower, state }) => [upper, lower, state])).toEqual([[1, 3, 'certain'], [3, 2, 'certain'], [2, 0, 'certain'], [0, 4, 'certain']]);
    expect(same(readPng(await long.png()), whole(2050))).toBe(true);
  });

  test('takes names, addresses of files, bytes and pixels', async () => {
    const file = join(folder, 'first one.png');
    writeFileSync(file, await png(shot(0)));
    const second = await png(shot(480));
    const long = await stitch([file, second.buffer as ArrayBuffer, shot(1000), pathToFileURL(file)]);
    expect(long).toMatchObject({ height: 1000 + HEIGHT, isCertain: true });
    // The last one is the first one again.
    expect(long.leftOut).toHaveLength(1);
  });

  test('says where something is missing, and what nobody can be sure of', async () => {
    const long = await stitch([shot(0), shot(1500)]);
    expect(long).toMatchObject({ isCertain: false, isApart: true });
    expect(long.joins).toMatchObject([{ upper: 0, lower: 1, state: 'gap' }]);
    const without = await stitch([shot(0), shot(1500)], { marks: false });
    expect(without.height).toBeLessThan(long.height);
  });

  test('cuts between two lines, into pieces that a model can see', async () => {
    const shots = Array.from({ length: 14 }, (_, k) => shot(k * 500));
    const long = await stitch(shots);
    expect(long.isCertain).toBe(true);
    const pieces = (await long.pieces()).map(readPng);
    expect(pieces.length).toBe(3);
    for (const { height } of pieces) expect(height).toBeLessThanOrEqual(2576);
    expect(pieces.reduce((sum, { height }) => sum + height, 0)).toBe(long.height);
    // Where it is cut, there is nothing to cut through.
    for (const { width, data } of pieces.slice(1)) expect(new Set(Array.from({ length: width - 40 }, (_, x) => data[(x + 20) * 4])).size).toBe(1);
    expect((await long.pieces(5, 'jpeg')).map((piece) => readJpeg(piece).width)).toEqual(Array(5).fill(WIDTH));
  });

  test('keeps the colours of a better screen, if all of them come from it', async () => {
    const profile = new Uint8Array(500).fill(3);
    const long = await stitch([await png(shot(0), profile), await png(shot(480), profile)]);
    expect(readPng(await long.png()).profile).toEqual(profile);
    expect(readJpeg(await long.jpeg()).profile).toEqual(profile);
    const mixed = await stitch([await png(shot(0), profile), await png(shot(480))]);
    expect(readPng(await mixed.png()).profile).toBeNull();
  });

  test('saves a PDF, with one page or with sheets', async () => {
    const long = await stitch([shot(0), shot(480), shot(1000)]);
    const pages = async (paper?: 'long' | 'a4'): Promise<number> => Buffer.from(await long.pdf(paper)).toString('latin1').match(/\/Type *\/Page\b/g)!.length;
    expect(await pages()).toBe(1);
    // 562 rows of it fit on a sheet.
    expect(await pages('a4')).toBe(Math.ceil((1000 + HEIGHT) / 562));
  });

  test('reads JPEGs of phones as well', async () => {
    const files = await Promise.all([0, 480, 1000].map(async (y) => {
      const writer = new JpegWriter(WIDTH, HEIGHT, 85);
      await writer.write(new Uint8ClampedArray(shot(y).data));
      return new Uint8Array(await (await writer.finish()).arrayBuffer());
    }));
    expect(await stitch(files)).toMatchObject({ height: 1000 + HEIGHT, isCertain: true });
  });

  test('tells how far it is, and stops when it is told to', async () => {
    const seen: number[] = [];
    await stitch([shot(0), shot(480), shot(1000)], { onProgress: (share) => seen.push(share) });
    expect(seen.at(-1)).toBeCloseTo(1);
    expect(seen).toEqual(seen.toSorted((a, b) => a - b));
    await expect(stitch([shot(0), shot(480)], { signal: AbortSignal.abort(new Error('Enough')) })).rejects.toThrow('Enough');
  });

  test('says which one it cannot read', async () => {
    await expect(stitch([])).rejects.toThrow('no screenshots');
    await expect(stitch([shot(0), new Uint8Array([1, 2, 3])])).rejects.toThrow('Screenshot 2: This is neither a PNG nor a JPEG');
    await expect(stitch([join(folder, 'nothing.png')])).rejects.toThrow('nothing.png');
    await expect(stitch([{ width: 10, height: 10, data: new Uint8ClampedArray(9) }])).rejects.toThrow('10 x 10 pixels');
  });
});

describe('stitch, if it is known where the screenshots are from', () => {
  const nothing = blank(WIDTH, HEIGHT);

  test('goes by that where there is nothing to see', async () => {
    // Between the second and the third one, nobody can tell for certain how far it went.
    const long = await stitchShots([0, 500, 1000, 1500].map((y, k) => ({ screenshot: nothing, landmark: { stretch: k < 2 ? 'before' : 'after', y, isSure: true } })));
    expect(long.joins.map(({ state }) => state)).toEqual(['certain', 'check', 'certain']);
    expect(long.height).toBe(1500 + HEIGHT);
  });

  test('looks for itself if that cannot be right', async () => {
    const long = await stitchShots([0, 480, 1000].map((y) => ({ screenshot: shot(y), landmark: { stretch: 'page', y: y * 5 } })));
    expect(long).toMatchObject({ height: 1000 + HEIGHT, isCertain: true });
  });

  test('keeps to it if looking finds less', async () => {
    // Something is missing in the middle. What comes after that looks the same as the beginning, but is somewhere else.
    const long = await stitchShots([0, 500, 3000, 3500].map((y) => ({ screenshot: shot(y % 3000), landmark: { stretch: 'page', y, isSure: true } })));
    expect(long.joins.map(({ state }) => state)).toEqual(['certain', 'gap', 'certain']);
    expect(long.leftOut).toEqual([]);
  });
});

describe('capture', () => {
  /** Something that scrolls, and does not stand still at once. */
  function phone(end: number, step = 400) {
    let [y, seen, looks] = [0, 0, 0];
    return {
      look: () => {
        looks++;
        seen += Math.sign(y - seen) * Math.min(Math.abs(y - seen), 250);
        return png(shot(seen));
      },
      scroll: () => {
        y = Math.min(end, y + step);
      },
      back: () => {
        y = Math.max(0, y - 700);
      },
      position: () => seen,
      get looks() {
        return looks;
      },
    };
  }

  test('scrolls until nothing new comes', async () => {
    const counts: number[] = [];
    const long = await capture(phone(2100), { onScreenshot: (count) => counts.push(count) });
    expect(same(readPng(await long.png()), whole(2100))).toBe(true);
    expect(counts).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect([long.isCertain, long.goesOn]).toEqual([true, undefined]);
  });

  test('finds out by itself how far it went', async () => {
    const { look, scroll } = phone(1500);
    expect(await capture({ look, scroll })).toMatchObject({ height: 1500 + HEIGHT, isCertain: true });
  });

  test('stops in time, and goes back to the top first if it should', async () => {
    const screen = phone(4000);
    expect(await capture(screen, { most: 3 })).toMatchObject({ height: 800 + HEIGHT, goesOn: true });
    expect(await capture(screen, { most: 2, fromTop: true })).toMatchObject({ height: 400 + HEIGHT });
  });

  test('does not wait forever for something that always moves', async () => {
    let k = 0;
    const long = await capture({ look: () => png(page(k++, WIDTH, HEIGHT)), scroll: () => {} }, { most: 2, patience: 50 });
    expect(long.joins).toHaveLength(1);
  });
});

test.each([[390, 2576], [1170, 2576], [1280, 2576], [2560, 1456], [5152, 2912]])('a picture that is %i wide can be %i long', (width, rows) => {
  expect(readable(width)).toBe(rows);
});
