import { describe, expect, test } from 'vitest';
import { findEverybody } from '../../src/core/everybody.ts';
import type { Rect } from '../../src/core/plan.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill, line, random, screen } from '../pictures.ts';

describe('finding everybody beside a list of other chats', () => {
  const ROWS = [40, 160, 280, 400, 520];

  /** A window 900 pixels wide. Pictures of 40 pixels stand right beside the list. */
  function shot(x: number, border: number | null): Pixels {
    const image = blank(900, 640);
    for (let k = 0; k < 15; k++) line(image, random(700 + k), 20, 14 + k * 42, 150, 14, [90, 94, 100]);
    if (border !== null) fill(image, border, 0, 1, 640, [214, 217, 222]);
    for (const [k, y] of ROWS.entries()) {
      fill(image, x, y, 40, 40, [90 + ((k * 61) % 130), 80 + ((k * 97) % 120), 200]);
      line(image, random(900 + k), x + 13, y + 12, 24, 16, [255, 255, 255]);
      line(image, random(500 + k), x + 52, y + 1, 90, 14, [30, 110, 190]);
      line(image, random(600 + k), x + 52, y + 24, 260, 14);
    }
    return image;
  }

  const facesIn = async (image: Pixels, left: number): Promise<Rect[]> => {
    const { people } = await findEverybody([{ image: 0, top: 0, bottom: 0, start: 0, pixels: () => image }], 400, { left, right: 0 });
    return people.flatMap(({ faces }) => faces.map(({ rect }) => rect)).sort((a, b) => a.y - b.y);
  };

  test.each([
    ['ends before the pictures', 256, 250],
    ['is said to be a little wider than it is', 262, 265],
  ])('hides all of every picture if the list %s', async (_, x, left) => {
    const faces = await facesIn(shot(x, null), left);
    expect(faces).toHaveLength(ROWS.length);
    for (const [k, { x: from, y, w, h }] of faces.entries()) {
      expect([from <= x, y <= ROWS[k], from + w >= x + 40, y + h >= ROWS[k] + 40]).toEqual([true, true, true, true]);
      expect(w).toBeLessThan(50);
    }
  });

  test('does not look beyond the line at which the list ends', async () => {
    const faces = await facesIn(shot(262, 249), 250);
    expect(faces).toHaveLength(ROWS.length);
    for (const { x } of faces) expect(Math.abs(x - 261)).toBeLessThanOrEqual(3);
  });
});

describe('finding everybody in screenshots that were cut out by hand', () => {
  const COUNT = 14;
  const at = (k: number): number => 16 + k * 130;

  /** Comments with a line between them. */
  function comments(): Pixels {
    const image = blank(520, at(COUNT));
    for (let k = 0; k < COUNT; k++) {
      const [who, y] = [(k * 5) % 7, at(k)];
      fill(image, 20, y, 40, 40, [90 + ((who * 61) % 130), 80 + ((who * 97) % 120), 200]);
      line(image, random(900 + who), 33, y + 12, 24, 16, [255, 255, 255]);
      line(image, random(500 + who), 72, y + 1, 90, 14, [30, 110, 190]);
      line(image, random(600 + k), 72, y + 28, 260, 14);
      line(image, random(700 + k), 72, y + 56, 120, 11, [150, 154, 160]);
      fill(image, 0, y + 98, 520, 1, [214, 217, 222]);
    }
    return image;
  }

  test.each([
    ['most', 40, 18],
    ['little', 26, 31],
  ])('has no doubt about the title or about pictures of which %s is cut off', async (_, begin, seen) => {
    const page = comments();
    // The first one begins in the middle of a picture, and the last one ends in one.
    const [height, starts] = [640, [begin, 470, at(12) + seen - 640]];
    const views = starts.map((start, image) => ({ image, top: 0, bottom: 0, start, pixels: () => screen(page, start, height) }));
    const { people, title } = await findEverybody(views, 400, { left: 0, right: 0 });
    expect(title.places).toEqual([]);
    const [faces, names] = [people.flatMap((one) => one.faces), people.flatMap((one) => one.names)];
    // What is hidden on one screenshot is hidden on all that show the same rows.
    const [pictures, texts] = [faces, names].map((places) => places.map(({ image, rect: { y, h } }) => [starts[image] + y, starts[image] + y + h]));
    const [first, last] = [starts[0], starts[2] + height];
    for (let k = 0; k < COUNT - 1; k++) {
      const y = at(k);
      const [from, to] = [Math.max(first, y), Math.min(last, y + 40)];
      expect(pictures.some(([top, end]) => top <= from + 2 && end >= to - 2), `picture ${k}`).toBe(true);
      if (y >= first && y + 18 < last) expect(texts.some(([top, end]) => top <= y + 2 && end >= y + 12), `name ${k}`).toBe(true);
      expect(texts.filter(([top, end]) => end > y + 32 && top < y + 98), `what ${k} says`).toEqual([]);
    }
    for (const { rect } of [...faces, ...names]) expect(rect.y >= 0 && rect.y + rect.h <= height).toBe(true);
  });

  test('knows a bar by its lower edge, even if it shows something else every time', async () => {
    const page = comments();
    const starts = [0, 390, 800];
    const shots = starts.map((start, k) => {
      const image = screen(page, start - 56, 640);
      fill(image, 0, 0, 520, 56, [40, 120, 200]);
      line(image, random(800 + k), 60, 20, 120 + k * 60, 16, [255, 255, 255]);
      return image;
    });
    const { people, title } = await findEverybody(shots.map((shot, image) => ({ image, top: 0, bottom: 0, start: starts[image], pixels: () => shot })), 400, { left: 0, right: 0 });
    expect(title.places.map(({ image }) => image)).toEqual([0, 1, 2]);
    for (const { rect } of title.places) expect(rect.y + rect.h).toBeLessThanOrEqual(56);
    const faces = people.flatMap((one) => one.faces);
    for (const [image, start] of starts.entries()) {
      for (let k = 0; k < COUNT; k++) {
        const y = at(k) - start + 56;
        if (y >= 56 && y + 40 <= 640) expect(faces.some(({ image: own, rect }) => own === image && rect.y <= y + 2 && rect.y + rect.h >= y + 38), `picture ${k} in ${image}`).toBe(true);
      }
    }
    for (const { rect } of faces) expect(rect.y + rect.h / 2).toBeGreaterThan(56);
  });
});
