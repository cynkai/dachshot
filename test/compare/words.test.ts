import { describe, expect, test } from 'vitest';
import { grow } from '../../src/compare/grow.ts';
import { findPaper } from '../../src/compare/paper.ts';
import { findParts } from '../../src/compare/parts.ts';
import { CHANGED, Sheet, type Side } from '../../src/compare/sheet.ts';
import { align, findWords, read, unlike, type Word } from '../../src/compare/words.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, type Rgb } from '../pictures.ts';
import { type Block, box, letters, page, text } from './page.ts';

const STEP = 7.25;
/** Words one behind the other. Their numbers say how long they are and how they look. */
const sentence = (words: number[], { x = 20, gap = 7, color }: { x?: number; gap?: number; color?: Rgb } = {}): Block => ({
  height: 14,
  draw: (image, y) => {
    let at = x;
    for (const word of words) {
      const count = 3 + (word % 4);
      letters(word, { x: at, count, color, step: STEP }).draw(image, y);
      at += count * STEP + gap;
    }
  },
});
/** All words on a picture, as if everything on it was new. */
function wordsOn(image: Pixels, isFine = false): Word[] {
  const sheet = new Sheet(image, blank(1, 1));
  sheet.before.state.fill(CHANGED);
  return read(sheet, true, { x: 0, y: 0, w: image.width, h: image.height }, isFine);
}
const wordAt = (seed: number, x: number, { color, count = 5, ground }: { color?: Rgb; count?: number; ground?: Rgb } = {}): Word => {
  const words = wordsOn(page([letters(seed, { x, count, color, step: STEP })], { width: 120, ground }));
  expect(words).toHaveLength(1);
  return words[0];
};

describe('reading', () => {
  test('finds words from left to right, and lines from top to bottom', () => {
    const image = page([sentence([1, 2, 3]), sentence([4, 5])]);
    const words = wordsOn(image);
    expect(words).toHaveLength(5);
    expect(words.map(({ y }) => y < 32)).toEqual([true, true, true, false, false]);
    expect([words[0].x < words[1].x, words[1].x < words[2].x, words[3].x < words[4].x]).toEqual([true, true, true]);
    expect(words[0].paper).toBe(0xffffffff);
  });

  test('finds single letters if that is wanted', () => {
    const image = page([sentence([2])]);
    expect(wordsOn(image)).toHaveLength(1);
    expect(wordsOn(image, true).length).toBeGreaterThan(1);
  });

  test('cuts off a line beside a text first', () => {
    const quote: Block = { height: 80, draw: (image, y) => { box(80, [120, 130, 150], { width: 4 }).draw(image, y); sentence([1, 2], { x: 40 }).draw(image, y + 14); sentence([3, 4], { x: 40 }).draw(image, y + 44); } };
    expect(wordsOn(page([quote])).map(({ x, h }) => [x > 30, h > 20])).toEqual([[false, true], [true, false], [true, false], [true, false], [true, false]]);
  });

  test('says where a word is already known to be', () => {
    const [before, after] = [page([sentence([1, 2, 3])]), page([sentence([1, 9, 3])])];
    const sheet = new Sheet(before, after);
    findParts(sheet);
    grow(sheet);
    findPaper(sheet);
    const words = read(sheet, true, { x: 0, y: 0, w: 400, h: before.height });
    expect(words[0].there).toEqual({ x: words[0].x, y: words[0].y });
    expect(words.some(({ there }) => there === null)).toBe(true);
  });
});

describe('two words', () => {
  test('are the same at any fraction of a pixel', () => {
    for (const seed of [3, 4, 5, 6, 7]) for (const more of [0.25, 0.5, 0.75]) expect(unlike(wordAt(seed, 20), wordAt(seed, 20 + more)), `${seed} at ${more}`).toBeLessThanOrEqual(0.75);
  });

  test('are not if one letter is another one', () => {
    for (const seed of [3, 4, 5, 6, 7]) expect(unlike(wordAt(seed, 20), wordAt(seed + 10, 20))).toBeGreaterThan(0.75);
  });

  test('are not if they have another colour, or stand on another one', () => {
    expect(unlike(wordAt(3, 20), wordAt(3, 20, { color: [200, 30, 34] }))).toBe(Infinity);
    expect(unlike(wordAt(3, 20), wordAt(3, 20, { ground: [230, 240, 255] }))).toBe(Infinity);
  });

  test('are not if one of them is much wider', () => {
    expect(unlike(wordAt(3, 20, { count: 4 }), wordAt(3, 20))).toBe(Infinity);
  });
});

test('words that are on both pictures are found in the order that both have', () => {
  const [p, q] = [wordsOn(page([sentence([1, 2, 3, 4, 5])], { width: 600 })), wordsOn(page([sentence([1, 9, 2, 4, 5])], { width: 600 }))];
  const pairs = align(p, q).flatMap(({ pairs }) => pairs);
  expect(pairs.map(([from, to]) => [p.findIndex(({ x }) => x === from.x), q.findIndex(({ x }) => x === to.x)])).toEqual([[0, 0], [1, 2], [3, 3], [4, 4]]);
});

/** In how many places the words have moved in different ways, and how many pixels of both pictures still are different. */
function found(before: Pixels, after: Pixels): { flows: number; left: { before: number; after: number } } {
  const sheet = new Sheet(before, after);
  findParts(sheet);
  grow(sheet);
  findPaper(sheet);
  const flows = findWords(sheet, 1).length;
  const count = ({ state }: Side): number => state.reduce((sum, state) => sum + Number(state === CHANGED), 0);
  return { flows, left: { before: count(sheet.before), after: count(sheet.after) } };
}

describe('a line in which one word is longer', () => {
  /** Words that begin at these places. */
  const line = (words: [seed: number, x: number, count: number][]): Block => ({ height: 14, draw: (image, y) => { for (const [seed, x, count] of words) letters(seed, { x, count, step: STEP }).draw(image, y); } });
  const shown = (words: Parameters<typeof line>[0]): Pixels => page([text(1, 2), line(words), text(2, 2)], { width: 460 });
  const before = shown([[1, 20, 4], [2, 60, 3], [3, 90, 4]]);

  test('has the other ones further to the right, and they are still the same', () => {
    const { flows, left } = found(before, shown([[1, 20, 4], [9, 60, 6], [3, 112, 4]]));
    expect(flows).toBe(1);
    // Three letters are gone, and six are new.
    expect(left.before).toBeLessThan(23 * 14);
    expect(left.after).toBeLessThan(45 * 14);
  });

  test('has them further to the left if it ends where it did', () => {
    const { flows, left } = found(shown([[1, 220, 4], [2, 260, 3], [3, 290, 4]]), shown([[1, 198, 4], [9, 238, 6], [3, 290, 4]]));
    expect(flows).toBe(1);
    expect(left.before).toBeLessThan(23 * 14);
    expect(left.after).toBeLessThan(45 * 14);
  });

  test('is not the reason if they have gone somewhere else', () => {
    // Nothing is where it was at either end of the line.
    const { flows, left } = found(before, shown([[1, 20, 4], [9, 60, 3], [3, 160, 4]]));
    expect(flows).toBe(0);
    expect(left.after).toBeGreaterThan(200);
  });
});

describe('a paragraph with a new word', () => {
  const lines = [[1, 2, 3, 4], [5, 6, 7, 8], [10, 11, 12]];
  const more = [[1, 9, 2, 3], [4, 5, 6, 7], [8, 10, 11, 12]];
  const shown = (words: number[][]): Pixels & { tops: number[] } => page([text(1, 2), ...words.map((line) => sentence(line)), text(2, 2)], { width: 460, room: 8 });

  test('has only that word more, wherever the other ones are', () => {
    const { flows, left } = found(shown(lines), shown(more));
    expect(flows).toBeGreaterThan(0);
    expect(left.before).toBe(0);
    // Only the word itself is new, and that has four letters.
    expect(left.after).toBeGreaterThan(80);
    expect(left.after).toBeLessThan(30 * 14);
  });

  test('has other words if they are other ones', () => {
    const { flows, left } = found(shown(lines), shown([[21, 22, 23, 24], [25, 26, 27, 28], [30, 31, 32]]));
    expect(flows).toBe(0);
    expect(left.before).toBeGreaterThan(500);
    expect(left.after).toBeGreaterThan(500);
  });

  test('has another colour if all words have it', () => {
    const [before, after] = [[30, 30, 34], [44, 44, 48]].map((color) => page([text(1, 2), ...lines.map((line) => sentence(line, { color: color as Rgb })), text(2, 2)], { width: 460, room: 8 }));
    const { left } = found(before, after);
    expect(left.after).toBeGreaterThan(1500);
  });
});
