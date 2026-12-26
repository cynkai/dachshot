import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Pixels } from '../../src/core/types.ts';
import { read } from '../../src/node/arguments.ts';
import type { Look } from '../../src/node/chrome.ts';
import { diff } from '../../src/node/diff.ts';
import { stitch } from '../../src/node/index.ts';
import { readJpeg } from '../../src/node/jpeg.ts';
import { capturePage, type PageOptions } from '../../src/node/page.ts';
import { readPng } from '../../src/node/png.ts';
import type { LongImage } from '../../src/node/stitch.ts';
import { box, page, photo, row, text } from '../compare/page.ts';
import { pngOf } from '../png.ts';

// What a browser does with these pages is tested elsewhere. Here, it is only about what is said about them.
vi.mock('../../src/node/page.ts', () => ({ capturePage: vi.fn() }));

const folder = mkdtempSync(join(tmpdir(), 'dachshot-diff-'));
afterAll(() => rmSync(folder, { recursive: true }));
const at = (name: string): string => join(folder, name);

const PRICE = 3;
const blocks = [text(1), photo(2, 90), text(3, 3), box(40, [40, 110, 220], { width: 120 }), text(5, 4), text(6)];
const cheaper = blocks.with(PRICE, box(40, [220, 60, 40], { width: 120 }));
const NOTICE = row(box(37, [255, 240, 200]), text(99, 1, { x: 30, width: 200, color: [120, 80, 0] }));
const pages = {
  before: page(blocks),
  after: page([NOTICE, ...cheaper]),
  // Somebody would have to look very closely.
  paler: page(blocks.with(PRICE, box(40, [41, 111, 221], { width: 120 }))),
  wide: page(blocks, { width: 600 }),
};

const put = async (name: string, pixels: Pixels, note?: string): Promise<void> => writeFileSync(at(name), await pngOf(pixels, null, note));
beforeAll(async () => {
  for (const [name, pixels] of Object.entries(pages)) await put(`${name}.png`, pixels);
});

/** Runs it as the command does, and puts everything that comes out into this folder. */
async function run(...args: string[]): Promise<{ text: string; isSame: boolean }> {
  const { positionals, values } = read(['-o', at('changes.png'), ...args]);
  return diff(positionals, values);
}
const lines = async (...args: string[]): Promise<string[]> => (await run(...args)).text.split('\n');

/** What the site hands out the next time that somebody asks for one of these pages. */
const site = new Map<string, (Pixels & Partial<LongImage>)[]>();
const asked: { address: string; options: PageOptions }[] = [];
beforeEach(() => {
  asked.length = 0;
  site.clear();
  vi.mocked(capturePage).mockImplementation(async (address, { signal, onProgress, onScreenshot, ...options }: PageOptions = {}) => {
    asked.push({ address: String(address), options });
    const { width, height, data, ...more } = site.get(String(address))!.shift()!;
    signal?.throwIfAborted();
    onScreenshot?.(1);
    onProgress?.(1);
    const window: Look = { width: 400, height: 300, scale: 1, phone: false, dark: false };
    return Object.assign(await stitch([{ width, height, data }]), { window, status: 200 }, more);
  });
});
const [LIVE, LOCAL] = ['https://shop.example/', 'http://localhost:3000/'];

describe('two pictures', () => {
  test('what has changed is in a list, from top to bottom', async () => {
    const { text, isSame } = await run(at('before.png'), at('after.png'));
    const { width, height } = readPng(readFileSync(at('changes.png')));
    expect(text.split('\n')).toEqual([
      `${at('changes.png')}  ${width} x ${height}, 2 changes. Everything else is the same`,
      '  1  added    360 x 37 at 20, 16',
      `  2  changed  120 x 40 at 20, ${pages.after.tops[PRICE + 1]}, before 120 x 40 at 20, ${pages.before.tops[PRICE]}`,
    ]);
    expect([width, isSame]).toEqual([816, false]);
  });

  test('or there is nothing to save', async () => {
    rmSync(at('changes.png'), { force: true });
    expect(await run(at('before.png'), at('before.png'))).toEqual({ text: 'Nothing has changed', isSame: true });
    expect(readdirSync(folder)).not.toContain('changes.png');
  });

  test('programs get all of it', async () => {
    const { text } = await run(at('before.png'), at('after.png'), '--json', '--pieces', '2');
    const told = JSON.parse(text);
    expect(told).toMatchObject({ files: [at('changes-1.png'), at('changes-2.png')], width: 816, changed: true, certain: true });
    expect(told.changes).toMatchObject([{ kind: 'added', before: null, after: { x: 20, y: 16, width: 360, height: 37 } }, { kind: 'changed', before: { x: 20 }, after: { x: 20 } }]);
    expect(Object.keys(told)).toEqual(['files', 'width', 'height', 'changed', 'certain', 'changes']);
    expect(told.files.map((file: string) => readPng(readFileSync(file)).height).reduce((sum: number, one: number) => sum + one)).toBe(told.height);
    expect(JSON.parse((await run(at('before.png'), at('before.png'), '--json')).text)).toEqual({ files: [], changed: false, certain: true, changes: [] });
  });

  test('the picture can be a JPEG or a PDF as well', async () => {
    expect((await lines(at('before.png'), at('after.png'), '-o', at('changes.jpg')))[0]).toContain('changes.jpg  816 x ');
    expect(readJpeg(readFileSync(at('changes.jpg'))).width).toBe(816);
    await run(at('before.png'), at('after.png'), '-o', at('changes.pdf'));
    expect(readFileSync(at('changes.pdf')).subarray(0, 5).toString()).toBe('%PDF-');
  });

  test.each([
    [['before.png'], 'A diff needs two pages, or pictures of them: dachshot diff before.png http://localhost:3000'],
    [['before.png', 'after.png', 'paler.png'], 'A diff needs two pages'],
    [['before.png', 'nothing.png'], /There is no .*nothing\.png$/],
    [['before.png', 'wide.png'], 'The first picture is 400 pixels wide, and the second one 600'],
  ])('%j cannot be compared', async (names, message) => {
    await expect(run(...names.map(at))).rejects.toThrow(message);
  });

  test('a page without https is not a file', async () => {
    await expect(run(at('before.png'), 'shop.example/cart')).rejects.toThrow('There is no shop.example/cart. If that is a web page: https://shop.example/cart');
  });
});

describe('two pages', () => {
  test('are photographed at the same time, and the second one once more if they are different', async () => {
    site.set(LIVE, [pages.before]);
    site.set(LOCAL, [pages.after, pages.after]);
    const [first, ...changes] = await lines(LIVE, 'localhost:3000/', '--phone', '--hide', '.ad', '--cookie', 'a=b=c').catch((error: Error) => [error.message]);
    // It is not known whose cookie that is.
    expect([first, changes]).toEqual([expect.stringContaining('A cookie is for one site only'), []]);
    expect(await lines(LIVE, 'localhost:3000/', '--phone', '--hide', '.ad')).toHaveLength(3);
    expect(asked.map(({ address }) => address)).toEqual([LIVE, LOCAL, LOCAL]);
    for (const { options } of asked) expect(options).toMatchObject({ phone: true, hide: '.ad', cookies: {} });
  });

  test('are not looked at again if they are the same', async () => {
    site.set(LIVE, [pages.before]);
    site.set(LOCAL, [pages.before]);
    expect(await run(LIVE, LOCAL)).toEqual({ text: 'Nothing has changed', isSame: true });
    expect(asked).toHaveLength(2);
  });

  test('do not count what changes by itself', async () => {
    const clock = (time: number, more = blocks): Pixels => page([row(text(1), text(70 + time, 1, { x: 340, width: 40 })), ...more.slice(1)]);
    site.set(LIVE, [clock(0)]);
    site.set(LOCAL, [clock(1), clock(2)]);
    const { text: said, isSame } = await run(LIVE, LOCAL);
    expect(said).toMatch(/^Nothing has changed\nLeft out, because it changes by itself: \d+ x \d+ at 3\d\d, \d+$/);
    expect(isSame).toBe(true);
    // If only the first one is a page, that is the one that is looked at again.
    site.set(LIVE, [clock(0), clock(1)]);
    asked.length = 0;
    await put('clock.png', clock(3, cheaper));
    const told = JSON.parse((await run(LIVE, at('clock.png'), '--json')).text);
    expect(asked).toHaveLength(2);
    expect(told.changes).toMatchObject([{ kind: 'changed', before: { x: 20, width: 120 } }]);
    expect(told.unsteady).toEqual([{ x: 340, y: expect.any(Number), width: expect.any(Number), height: expect.any(Number) }]);
  });

  test('are said to be doubtful if one of them is', async () => {
    site.set(LIVE, [Object.assign({ ...pages.before }, { status: 403, message: 'Are you a robot?\n\x1b[31m' })]);
    site.set(LOCAL, [Object.assign({ ...pages.before }, { goesOn: true, frame: 'https://other.example/' })]);
    const { text: said, isSame } = await run(LIVE, LOCAL);
    expect(said.split('\n')).toEqual([
      'Nothing has changed',
      expect.stringContaining('The site answered with 403, so this may be something else than the page.'),
      'The page said: "Are you a robot? \\u001b[31m"',
      expect.stringContaining('This gets all of it: dachshot https://other.example/'),
      'A page may go on. With --most <n>, more screenshots are taken',
    ]);
    // Nobody can say that they are the same.
    expect(isSame).toBe(false);
    site.set(LIVE, [Object.assign({ ...pages.before }, { status: 500 })]);
    site.set(LOCAL, [Object.assign({ ...pages.before }, { goesOn: true, isCertain: false })]);
    expect(JSON.parse((await run(LIVE, LOCAL, '--json')).text)).toEqual({ files: [], changed: false, certain: false, status: 500, goesOn: true, changes: [] });
  });

  test('are both given up if one of them cannot be opened', async () => {
    site.set(LIVE, [pages.before]);
    vi.mocked(capturePage).mockImplementation(async (address, { signal } = {}) => {
      if (address === LOCAL) throw new Error('Nothing answers at localhost:3000');
      return new Promise((_, reject) => signal!.addEventListener('abort', () => reject(new Error('Stopped'))));
    });
    await expect(run(LIVE, LOCAL)).rejects.toThrow('Nothing answers at localhost:3000');
  });
});

describe('a page and a picture of it', () => {
  test.each<[string, string, string[], Partial<PageOptions>]>([
    ['is opened in the same window', JSON.stringify({ width: 390, height: 844, scale: 2, phone: true, dark: true }), [], { width: 390, height: 844, scale: 2, phone: true, dark: true }],
    ['is opened as somebody wants it', JSON.stringify({ width: 390, height: 844, scale: 2, phone: true, dark: true }), ['--width', '400', '--no-phone', '--scale', '1'], { width: 400, height: 844, scale: 1, phone: false, dark: true }],
    ['is opened as wide as that', '', [], { width: 400, height: undefined, scale: 1, phone: undefined, dark: undefined }],
    ['is opened as wide as that, on a better screen', '', ['--scale', '2'], { width: 200, scale: 2 }],
    ['is opened as wide as that, on a phone', '', ['--phone'], { width: 133, scale: 3, phone: true }],
  ])('%s', async (_, note, args, options) => {
    await put('noted.png', pages.before, note);
    site.set(LOCAL, [pages.before]);
    await run(at('noted.png'), LOCAL, ...args);
    expect(asked).toHaveLength(1);
    expect(asked[0].options).toMatchObject(options);
  });
});
