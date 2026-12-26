import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { Pixels } from '../../src/core/types.ts';
import { compare, stitch } from '../../src/node/index.ts';
import { readPng } from '../../src/node/png.ts';
import { box, gap, page, photo, row, text } from '../compare/page.ts';
import { blank } from '../pictures.ts';
import { pngOf } from '../png.ts';

const folder = mkdtempSync(join(tmpdir(), 'dachshot-compare-'));
afterAll(() => rmSync(folder, { recursive: true }));

/** A notice at the top of a page, and another button further down. */
const PRICE = 3;
const blocks = [text(1), photo(2, 90), text(3, 3), box(40, [40, 110, 220], { width: 120 }), text(5, 4), text(6)];
const NOTICE = row(box(37, [255, 240, 200]), text(99, 1, { x: 30, width: 200, color: [120, 80, 0] }));
const before = page(blocks);
const after = page([NOTICE, ...blocks.with(PRICE, box(40, [220, 60, 40], { width: 120 }))]);
const same = [
  { kind: 'added', before: null, after: { x: 20, y: 16, width: 360, height: 37 } },
  { kind: 'changed', before: { x: 20, y: before.tops[PRICE], width: 120, height: 40 }, after: { x: 20, y: after.tops[PRICE + 1], width: 120, height: 40 } },
];

const files = { before: join(folder, 'before.png'), after: join(folder, 'after.png') };
beforeAll(async () => {
  writeFileSync(files.before, await pngOf(before));
  writeFileSync(files.after, await pngOf(after));
});

describe('compare', () => {
  test('takes names, addresses of files, bytes, pixels and long pictures', async () => {
    const long = await stitch([before]);
    for (const [p, q] of [[files.before, pathToFileURL(files.after)], [await pngOf(before), (await pngOf(after)).buffer], [before, after], [long, await stitch([after])]] as const) {
      const { changes, slight, unsteady } = await compare(p as Pixels, q as Pixels);
      expect(changes).toEqual(same);
      expect([slight, unsteady]).toEqual([0, []]);
    }
  });

  test('finds nothing between two pictures that are the same', async () => {
    const { changes, slight, unsteady } = await compare(before, files.before);
    expect([changes, slight, unsteady]).toEqual([[], 0, []]);
  });

  test('draws both beside each other, and only once', async () => {
    const found = await compare(files.before, files.after);
    const picture = await found.picture();
    expect(await found.picture()).toBe(picture);
    expect([picture.width, picture.isCertain]).toEqual([before.width + 16 + after.width, true]);
    // The file has the same pixels, and there is nothing about a window in it.
    const file = readPng(await picture.png());
    expect(Buffer.compare(Buffer.from(file.data), Buffer.from((await picture.pixels()).data))).toBe(0);
    expect(file.note).toBeUndefined();
  });

  test('goes by what the pictures say about the screen, unless somebody knows better', async () => {
    const note = JSON.stringify({ width: 200, height: 300, scale: 2, phone: false, dark: false });
    const width = async (options?: { scale?: number }, first = '', second = note): Promise<number> => (await (await compare(await pngOf(before, null, first), await pngOf(after, null, second), options)).picture()).width;
    // Only the room between them depends on it.
    expect(await width()).toBe(2 * 400 + 32);
    expect(await width({}, note, '')).toBe(2 * 400 + 32);
    expect(await width({}, '', '')).toBe(2 * 400 + 16);
    expect(await width({ scale: 1 })).toBe(2 * 400 + 16);
  });

  test('keeps the colours of a better screen, if both have them', async () => {
    const [profile, other] = [new Uint8Array(200).fill(7), new Uint8Array(200).fill(8)];
    const profileOf = async (p: Uint8Array | null, q: Uint8Array | null): Promise<Uint8Array | null> => readPng(await (await (await compare(await pngOf(before, p), await pngOf(after, q))).picture()).png()).profile;
    expect(await profileOf(profile, profile)).toEqual(profile);
    expect(await profileOf(profile, other)).toBeNull();
    expect(await profileOf(profile, null)).toBeNull();
  });

  test('says that windows of other sizes are not the same page', async () => {
    await expect(compare(before, blank(520, 600))).rejects.toThrow('The first picture is 400 pixels wide, and the second one 520. To compare them, both have to be taken in a window of the same size');
    // Without a scroll bar, there is only more room.
    expect((await compare(before, page(blocks, { width: 415 }))).changes).toMatchObject([{ kind: 'space' }]);
  });

  test('says which one it cannot read', async () => {
    const readme = new URL('../../README.md', import.meta.url);
    await expect(compare(before, readme)).rejects.toThrow(`${readme}: This is neither a PNG nor a JPEG`);
    await expect(compare(new Uint8Array(20), before)).rejects.toThrow('The first picture: ');
    await expect(compare(before, new Uint8Array(20))).rejects.toThrow('The second picture: ');
    await expect(compare(before, after, { again: new Uint8Array(20) })).rejects.toThrow('The last picture: ');
  });
});

describe('what changes by itself', () => {
  /** A clock beside the first text. */
  const at = (time: number, more = blocks): Pixels & { tops: number[] } => page([row(text(1), text(70 + time, 1, { x: 340, width: 40 })), ...more.slice(1)]);

  test('is left out if it is there once more', async () => {
    const [first, second, third] = [at(0), at(1, blocks.with(PRICE, box(40, [220, 60, 40], { width: 120 }))), at(2, blocks.with(PRICE, box(40, [220, 60, 40], { width: 120 })))];
    expect((await compare(first, second)).changes).toHaveLength(2);
    const { changes, unsteady } = await compare(first, second, { again: third });
    expect(changes).toMatchObject([{ kind: 'changed', after: { y: second.tops[PRICE], height: 40 } }]);
    expect(unsteady).toHaveLength(1);
    expect(unsteady[0].x).toBeGreaterThan(330);
  });

  test('is not mentioned if it has nothing to do with what is different', async () => {
    const later = page([...blocks.slice(0, -1), gap(48)]);
    const { changes, unsteady } = await compare(before, after, { again: page([NOTICE, ...blocks.slice(0, -1).with(PRICE, box(40, [220, 60, 40], { width: 120 })), gap(48)]) });
    expect([changes, unsteady]).toEqual([same, []]);
    // Without a difference, nobody has to look again.
    expect((await compare(before, before, { again: later })).unsteady).toEqual([]);
  });
});
