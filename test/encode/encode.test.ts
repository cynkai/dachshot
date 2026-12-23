import { inflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { readPng } from '../../bench/png-read.ts';
import { concat, crc32, type RowWriter } from '../../src/encode/bytes.ts';
import { packCanvas } from '../../src/encode/canvas.ts';
import { JpegWriter } from '../../src/encode/jpeg.ts';
import { a4Pages, columnRows, longPage, PdfWriter } from '../../src/encode/pdf.ts';
import { PngWriter } from '../../src/encode/png.ts';
import { zip } from '../../src/encode/zip.ts';
import type { Pixels } from '../../src/core/types.ts';
import { fill, page, random } from '../pictures.ts';

/** Text above, noise like a photo in the middle, plain colour below. */
function mixed(width: number, height: number): Pixels {
  const image = page(3, width, height);
  const rand = random(8);
  for (let y = 40; y < 90; y++) for (let x = 0; x < width; x++) fill(image, x, y, 1, 1, [x * 2 + rand() * 20, y * 2, 128 + rand() * 40]);
  return image;
}

async function encode(writer: RowWriter, image: Pixels, band: number): Promise<Uint8Array> {
  const stride = image.width * 4;
  for (let y = 0; y < image.height; y += band) await writer.write((image.data as Uint8ClampedArray).slice(y * stride, Math.min(image.height, y + band) * stride));
  return new Uint8Array(await (await writer.finish()).arrayBuffer());
}

const text = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1');

test('crc32 matches the published check value', () => {
  expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  expect(crc32(new TextEncoder().encode('6789'), crc32(new TextEncoder().encode('12345')))).toBe(0xcbf43926);
});

describe('PNG', () => {
  test.each([1, 7, 64, 500])('keeps every pixel when written %i rows at a time', async (band) => {
    const image = mixed(101, 203);
    const back = readPng(await encode(new PngWriter(101, 203), image, band));
    expect([back.width, back.height]).toEqual([101, 203]);
    expect(Buffer.compare(Buffer.from(back.data), Buffer.from(image.data))).toBe(0);
  });

  test('has valid checksums', async () => {
    const file = await encode(new PngWriter(30, 40), mixed(30, 40), 40);
    const view = new DataView(file.buffer);
    let at = 8;
    const types: string[] = [];
    while (at < file.length) {
      const length = view.getUint32(at);
      types.push(text(file.subarray(at + 4, at + 8)));
      expect(view.getUint32(at + 8 + length)).toBe(crc32(file.subarray(at + 4, at + 8 + length)));
      at += length + 12;
    }
    expect(types[0]).toBe('IHDR');
    expect(types.at(-1)).toBe('IEND');
    expect(at).toBe(file.length);
  });
});

describe('a canvas', () => {
  const image = mixed(101, 603);
  /** Behaves like the canvas of a browser that hands out this. */
  const canvas = (file: () => Promise<Blob | null>): OffscreenCanvas => {
    const getImageData = (_: number, y: number, width: number, height: number): { data: Uint8ClampedArray } => ({ data: (image.data as Uint8ClampedArray).slice(y * width * 4, (y + height) * width * 4) });
    return { width: image.width, height: image.height, convertToBlob: file, getContext: () => ({ getImageData }) } as unknown as OffscreenCanvas;
  };

  test('is packed by the browser', async () => {
    const file = new Blob(['something']);
    expect(await packCanvas(canvas(() => Promise.resolve(file)))).toBe(file);
  });

  test.each([
    ['nothing', () => Promise.resolve(null)],
    ['an empty file', () => Promise.resolve(new Blob())],
    ['an error', () => Promise.reject(new Error('EncodingError'))],
  ])('is packed here when the browser hands out %s', async (_, file) => {
    const packed = await packCanvas(canvas(file));
    expect(packed.type).toBe('image/png');
    const back = readPng(new Uint8Array(await packed.arrayBuffer()));
    expect([back.width, back.height]).toEqual([image.width, image.height]);
    expect(Buffer.compare(Buffer.from(back.data), Buffer.from(image.data))).toBe(0);
  });
});

describe('JPEG', () => {
  test('writes the size and ends properly, for sizes that are no multiple of eight', async () => {
    const file = await encode(new JpegWriter(101, 203), mixed(101, 203), 30);
    expect([...file.subarray(0, 4)]).toEqual([0xff, 0xd8, 0xff, 0xe0]);
    const frame = file.findIndex((v, i) => v === 0xff && file[i + 1] === 0xc0);
    expect([(file[frame + 5] << 8) | file[frame + 6], (file[frame + 7] << 8) | file[frame + 8]]).toEqual([203, 101]);
    expect([...file.subarray(-2)]).toEqual([0xff, 0xd9]);
  });

  test('does not depend on how many rows arrive at once', async () => {
    const image = mixed(64, 100);
    expect(await encode(new JpegWriter(64, 100), image, 3)).toEqual(await encode(new JpegWriter(64, 100), image, 100));
  });

  test('refuses pictures the format cannot describe', () => {
    expect(() => new JpegWriter(1000, 70000)).toThrow(RangeError);
  });
});

describe('PDF', () => {
  test('stores the picture without loss, cut into pages', async () => {
    const image = mixed(80, 300);
    const pages = a4Pages(80, 300, [0, 120, 210], 2);
    expect(pages.map((p) => p.pieces.length)).toEqual([2, 1]);
    const file = await encode(new PdfWriter(80, pages), image, 50);
    const body = text(file);
    const streams = [...body.matchAll(/\/Width 80 \/Height (\d+) .*?\/Length (\d+) >>\nstream\n/g)];
    expect(streams.map((m) => Number(m[1]))).toEqual([120, 90, 90]);
    let row = 0;
    for (const m of streams) {
      const start = m.index + m[0].length;
      const raw = inflateSync(file.subarray(start, start + Number(m[2])));
      expect(raw.length).toBe(Number(m[1]) * (80 * 3 + 1));
      // A row stored as it is must equal the row of the picture.
      for (let y = 0; y < Number(m[1]); y++) {
        if (raw[y * 241] !== 0) continue;
        for (let x = 0; x < 80; x++) expect(raw[y * 241 + 1 + x * 3]).toBe(image.data[((row + y) * 80 + x) * 4]);
      }
      row += Number(m[1]);
    }
  });

  test('the cross-reference table points at the objects', async () => {
    const file = text(await encode(new PdfWriter(40, a4Pages(40, 100, [0, 60], 1)), mixed(40, 100), 100));
    const table = Number(/startxref\n(\d+)/.exec(file)![1]);
    expect(file.slice(table, table + 4)).toBe('xref');
    const entries = [...file.slice(table).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
    entries.forEach((at, i) => expect(file.slice(at).startsWith(`${i + 1} 0 obj`)).toBe(true));
    expect(file).toContain('(1 / 2)');
  });

  test('phone screenshots fit into two columns, and one long page stays within the limit', () => {
    expect(columnRows(1170, 2)).toBeGreaterThan(3000);
    const [page] = longPage(1000, 200000);
    expect(page.height).toBeLessThanOrEqual(14400);
    expect(page.width / page.height).toBeCloseTo(1000 / 200000, 5);
  });
});

test('ZIP lists every file with its name and content', async () => {
  const files = [
    { name: '긴 이미지-1.png', blob: new Blob(['one']) },
    { name: 'b.jpg', blob: new Blob(['two two']) },
  ];
  const bytes = new Uint8Array(await (await zip(files)).arrayBuffer());
  const view = new DataView(bytes.buffer);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  expect(view.getUint16(end + 10, true)).toBe(2);
  let at = view.getUint32(end + 16, true);
  for (const file of files) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const content = new Uint8Array(await file.blob.arrayBuffer());
    const length = view.getUint16(at + 28, true);
    expect(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + length))).toBe(file.name);
    expect(view.getUint32(at + 16, true)).toBe(crc32(content));
    const local = view.getUint32(at + 42, true);
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const start = local + 30 + view.getUint16(local + 26, true);
    expect(bytes.subarray(start, start + content.length)).toEqual(content);
    at += 46 + length;
  }
  expect(concat([new Uint8Array([1]), new Uint8Array([2, 3])])).toEqual(new Uint8Array([1, 2, 3]));
});
