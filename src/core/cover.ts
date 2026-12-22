import type { Join } from './layout.ts';
import { type ByImage, type Place, type Plan, type Rect, sameSpot } from './plan.ts';
import type { Bars } from './signature.ts';

export type CoverStyle = 'mosaic' | 'solid';

/** Something hidden on one screenshot. */
export interface Cover extends Rect {
  image: number;
  /** Covers that were made together, and that are removed together. */
  group: number;
  style: CoverStyle;
  /** Average colour of what is hidden. Nothing else about it is kept. */
  tone: [number, number, number];
}

/** One thing that was hidden, everywhere it was found. */
export interface Hidden {
  group: number;
  style: CoverStyle;
  tone: [number, number, number];
  places: Place[];
}

export interface Arrangement {
  order: number[];
  joins: Join[];
  rows: ByImage<number>;
  bars: ByImage<Bars>;
}

/**
 * Everything that has to be painted over. Neighbouring screenshots overlap, so a spot that is hidden
 * on one of them is hidden on the others too, whichever of them ends up being shown.
 */
export function coversFor(hidden: Hidden[], { order, joins, rows, bars }: Arrangement): Cover[] {
  const covers: Cover[] = [];
  for (const { group, style, tone, places } of hidden) {
    const own: Cover[] = [];
    for (const place of places) {
      for (const { image, rect } of sameSpot(place, order, joins, rows, bars)) {
        if (!own.some((c) => c.image === image && sameRect(c, rect))) own.push({ image, ...rect, group, style, tone });
      }
    }
    covers.push(...own);
  }
  return covers;
}

/** Takes a screenshot out without losing what was hidden by way of it. */
export function withoutImage(hidden: Hidden[], image: number, { order, joins, rows, bars }: Arrangement): Hidden[] {
  return hidden.map((h) => {
    const moved = h.places.filter((p) => p.image === image).flatMap((p) => sameSpot(p, order, joins, rows, bars));
    return { ...h, places: [...h.places, ...moved].filter((p) => p.image !== image) };
  });
}

function sameRect(a: Rect, b: Rect): boolean {
  return Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1 && Math.abs(a.w - b.w) <= 1 && Math.abs(a.h - b.h) <= 1;
}

/** Side of one mosaic tile. */
export function tileSize(cover: Rect): number {
  return Math.max(4, Math.round(Math.min(cover.w, cover.h) / 4));
}

/**
 * Colour of a mosaic tile.
 *
 * A real mosaic averages the pixels under each tile, and text can be recovered from that. These
 * tiles are random and only share one average colour with what they hide.
 */
export function tileColor(cover: Cover, column: number, row: number): [number, number, number] {
  const [r, g, b] = cover.tone;
  let hash = Math.imul(cover.group + 1, 0x9e3779b1) ^ Math.imul(column + 1, 0x85ebca6b) ^ Math.imul(row + 1, 0xc2b2ae35);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39);
  const shade = (((hash ^ (hash >>> 15)) >>> 0) / 4294967296 - 0.5) * 72;
  const mix = (v: number): number => Math.max(0, Math.min(255, Math.round(v + shade)));
  return [mix(r), mix(g), mix(b)];
}

export const SOLID: [number, number, number] = [28, 28, 30];

/** Paints covers over rows `y0..y0 + rows` of the finished picture. */
export function paintCovers(rgba: Uint8ClampedArray, plan: Plan, covers: Cover[], y0: number, rows: number): void {
  const { width } = plan;
  for (const slice of plan.slices) {
    if (slice.y >= y0 + rows || slice.y + slice.to - slice.from <= y0) continue;
    for (const cover of covers) {
      if (cover.image !== slice.image) continue;
      const shift = slice.y - slice.from - y0;
      const from = Math.max(cover.y, slice.from, -shift);
      const to = Math.min(cover.y + cover.h, slice.to, rows - shift);
      const x0 = Math.max(0, cover.x);
      const x1 = Math.min(width, cover.x + cover.w);
      const tile = tileSize(cover);
      for (let row = from; row < to; row++) {
        for (let x = x0; x < x1; ) {
          const column = Math.floor((x - cover.x) / tile);
          const color = cover.style === 'solid' ? SOLID : tileColor(cover, column, Math.floor((row - cover.y) / tile));
          const stop = Math.min(x1, cover.x + (column + 1) * tile);
          for (let p = ((row + shift) * width + x) * 4; x < stop; x++, p += 4) {
            rgba[p] = color[0];
            rgba[p + 1] = color[1];
            rgba[p + 2] = color[2];
            rgba[p + 3] = 255;
          }
        }
      }
    }
  }
}

/** Average colour of a rectangle. */
export function average(rgba: Uint8ClampedArray | Uint8Array): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  const n = rgba.length / 4 || 1;
  for (let i = 0; i < rgba.length; i += 4) {
    r += rgba[i];
    g += rgba[i + 1];
    b += rgba[i + 2];
  }
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}
