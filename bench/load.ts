import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pixels } from '../src/core/types.ts';
import { readPng } from './png-read.ts';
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
