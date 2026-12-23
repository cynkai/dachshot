import { deflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import type { Pixels } from '../../src/core/types.ts';
import { ascii, concat } from '../../src/encode/bytes.ts';
import { PngWriter } from '../../src/encode/png.ts';
import { readPng } from '../../src/node/png.ts';
import { fill, page, random } from '../pictures.ts';

const [WIDTH, HEIGHT] = [37, 29];
const PASSES = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];

function chunk(type: string, body: Uint8Array): Uint8Array {
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, body.length);
  // Nobody looks at the check sum.
  return concat([length, ascii(type), body, new Uint8Array(4)] as Uint8Array<ArrayBuffer>[]);
}

/** Writes any kind of PNG. `sample` says what is stored for a pixel, one number for each channel. All filters take turns. */
function write(depth: number, color: number, sample: (x: number, y: number) => number[], isInterlaced: boolean, more: Uint8Array[] = []): Uint8Array {
  const bits = sample(0, 0).length * depth;
  const back = Math.max(1, bits >> 3);
  const raw: number[] = [];
  for (const [x0, y0, dx, dy] of isInterlaced ? PASSES : [[0, 0, 1, 1]]) {
    if (x0 >= WIDTH || y0 >= HEIGHT) continue;
    let above: number[] = [];
    for (let y = y0, k = 0; y < HEIGHT; y += dy, k++) {
      const all: number[] = [];
      for (let x = x0; x < WIDTH; x += dx) for (const value of sample(x, y)) for (let b = depth - 1; b >= 0; b--) all.push((value >> b) & 1);
      while (all.length % 8) all.push(0);
      const line = Array.from({ length: all.length / 8 }, (_, i) => all.slice(i * 8, i * 8 + 8).reduce((byte, bit) => byte * 2 + bit, 0));
      const filter = k % 5;
      raw.push(filter, ...line.map((value, i) => {
        const [a, b, c] = [line[i - back] ?? 0, above[i] ?? 0, i >= back ? (above[i - back] ?? 0) : 0];
        const p = a + b - c;
        const [pa, pb, pc] = [a, b, c].map((v) => Math.abs(p - v));
        return (value - [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter]) & 255;
      }));
      above = line;
    }
  }
  const head = new Uint8Array(13);
  const view = new DataView(head.buffer);
  view.setUint32(0, WIDTH);
  view.setUint32(4, HEIGHT);
  head.set([depth, color, 0, 0, isInterlaced ? 1 : 0], 8);
  const packed = deflateSync(new Uint8Array(raw));
  // The picture can be in several parts.
  return concat([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', head), ...more, chunk('IDAT', packed.subarray(0, 40)), chunk('IDAT', packed.subarray(40)), chunk('IEND', new Uint8Array())] as Uint8Array<ArrayBuffer>[]);
}

const rand = random(12);
const noise = Array.from({ length: WIDTH * HEIGHT }, () => Array.from({ length: 4 }, () => Math.floor(rand() * 65536)));
const at = (x: number, y: number): number[] => noise[y * WIDTH + x];
const grey = (value: number, depth: number): number => (depth === 16 ? value >> 8 : Math.round((value * 255) / (2 ** depth - 1)));

describe.each([false, true])('interlaced: %s', (isInterlaced) => {
  const check = (file: Uint8Array, expected: (x: number, y: number) => number[]): void => {
    const { width, height, data } = readPng(file);
    expect([width, height]).toEqual([WIDTH, HEIGHT]);
    for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) expect([...data.slice((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 4)]).toEqual(expected(x, y));
  };

  test.each([1, 2, 4, 8, 16])('grey, %i bits', (depth) => {
    const value = (x: number, y: number): number => at(x, y)[0] >> (16 - depth);
    check(write(depth, 0, (x, y) => [value(x, y)], isInterlaced), (x, y) => [...Array(3).fill(grey(value(x, y), depth)), 255]);
  });

  test.each([1, 2, 4, 8])('a palette, %i bits, of which some colours are see-through', (depth) => {
    const size = 2 ** depth;
    const colors = Array.from({ length: size }, (_, k) => [(k * 67) & 255, (k * 31 + 9) & 255, (255 - k * 13) & 255]);
    const value = (x: number, y: number): number => at(x, y)[0] >> (16 - depth);
    const more = [chunk('PLTE', new Uint8Array(colors.flat())), chunk('tRNS', new Uint8Array([10]))];
    check(write(depth, 3, (x, y) => [value(x, y)], isInterlaced, more), (x, y) => [...colors[value(x, y)], value(x, y) === 0 ? 10 : 255]);
  });

  test.each([8, 16])('colours, %i bits', (depth) => {
    const value = (x: number, y: number): number[] => at(x, y).map((v) => v >> (16 - depth));
    check(write(depth, 2, (x, y) => value(x, y).slice(0, 3), isInterlaced), (x, y) => [...value(x, y).slice(0, 3).map((v) => grey(v, depth)), 255]);
    check(write(depth, 6, value, isInterlaced), (x, y) => value(x, y).map((v) => grey(v, depth)));
    check(write(depth, 4, (x, y) => value(x, y).slice(0, 2), isInterlaced), (x, y) => [0, 0, 0, 1].map((k) => grey(value(x, y)[k], depth)));
  });
});

test('one colour can stand for see-through', () => {
  const file = write(8, 2, (x) => (x === 3 ? [1, 2, 3] : [9, 9, 9]), false, [chunk('tRNS', new Uint8Array([0, 1, 0, 2, 0, 3]))]);
  const { data } = readPng(file);
  expect([...data.slice(8, 16)]).toEqual([9, 9, 9, 255, 1, 2, 3, 0]);
});

test('reads what is written here, with its colour profile', async () => {
  const image: Pixels = page(2, 90, 70);
  fill(image, 10, 10, 20, 20, [200, 30, 90]);
  const profile = new Uint8Array(3000).map((_, k) => k & 255);
  const writer = new PngWriter(90, 70, profile);
  await writer.write(new Uint8ClampedArray(image.data));
  const back = readPng(new Uint8Array(await (await writer.finish()).arrayBuffer()));
  expect(Buffer.compare(Buffer.from(back.data), Buffer.from(image.data))).toBe(0);
  expect(back.profile).toEqual(profile);
});

test('says so if a file is damaged', () => {
  const file = write(8, 2, () => [1, 2, 3], false);
  expect(() => readPng(file.subarray(0, 30))).toThrow('damaged');
  expect(() => readPng(file.subarray(0, 90))).toThrow();
});
