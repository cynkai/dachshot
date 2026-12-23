import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pixels } from '../src/core/types.ts';
import { readPng } from '../src/node/png.ts';
import type { Truth } from './render.ts';

export function sequences(split: string, filter = ''): string[] {
  const root = join(import.meta.dirname, '.data', split);
  return readdirSync(root)
    .filter((d) => d.includes(filter))
    .sort()
    .map((d) => join(root, d));
}

export function loadSequence(dir: string): { truth: Truth; images: Pixels[] } {
  const truth = JSON.parse(readFileSync(join(dir, 'truth.json'), 'utf8')) as Truth;
  return { truth, images: truth.positions.map((_, i) => readPng(readFileSync(join(dir, `${i}.png`)))) };
}

/** The same picture with right and down swapped, as if one looked at it along its diagonal. */
export function turned({ width, height, data }: Pixels): Pixels {
  const from = new Uint32Array(data.slice().buffer);
  const to = new Uint32Array(from.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) to[x * height + y] = from[y * width + x];
  return { width: height, height: width, data: new Uint8ClampedArray(to.buffer) };
}
