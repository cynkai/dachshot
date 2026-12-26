import { describe, expect, test } from 'vitest';
import { findChanges } from '../../src/compare/changes.ts';
import { grow } from '../../src/compare/grow.ts';
import { findPaper } from '../../src/compare/paper.ts';
import { findParts } from '../../src/compare/parts.ts';
import { Sheet } from '../../src/compare/sheet.ts';
import { findSizes } from '../../src/compare/sizes.ts';
import { fill, type Rgb } from '../pictures.ts';
import { type Block, box, gap, letters, page, row, text } from './page.ts';

const NOTICE = box(37, [254, 243, 199]);
const BLUE: Rgb = [37, 99, 235];
/** Something that is as high as the row it stands in, or lower. */
const at = (block: Block, down: number, height = 100): Block => ({ height, draw: (image, y) => block.draw(image, y + down) });
const bar = (height: number, { x = 60, width = 10, color = BLUE, down = 20 }: { x?: number; width?: number; color?: Rgb; down?: number } = {}): Block => at(box(height, color, { x, width }), down);
/** Below a notice, as nearly everything can be a pixel further there. */
const pages = (before: Block, after: Block, room = 0): [ReturnType<typeof page>, ReturnType<typeof page>] => [page([text(1, 2), before, text(2, 3)]), page([NOTICE, text(1, 2), after, gap(room), text(2, 3)])];

function sizes(before: Block, after: Block, scale = 1): ReturnType<typeof findSizes> {
  const sheet = new Sheet(...pages(before, after));
  findParts(sheet, scale);
  grow(sheet);
  findPaper(sheet);
  return findSizes(sheet, scale);
}

describe('a small thing of one colour', () => {
  test('has changed if it is more than one pixel higher or lower', () => {
    const found = sizes(bar(20), bar(22), 2);
    expect(found).toHaveLength(1);
    const [top, below] = pages(bar(20), bar(22)).map(({ tops }, k) => tops[k + 1] + 20);
    expect(found[0]).toEqual({ before: { x: 60, y: top, w: 10, h: 20 }, after: { x: 60, y: below, w: 10, h: 22 } });
  });

  test('can be one pixel higher if there are other fractions of a pixel above it', () => {
    expect(sizes(bar(20), bar(21))).toEqual([]);
    expect(sizes(bar(20), bar(20))).toEqual([]);
  });

  test('can also be round', () => {
    const pill = (height: number): Block => at({ height, draw: (image, y) => { for (let r = 0; r < height; r++) { const cut = Math.max(0, 4 - r, r - height + 5); fill(image, 60 + cut, y + r, 30 - 2 * cut, 1, BLUE); } } }, 20);
    expect(sizes(pill(16), pill(18), 2)).toHaveLength(1);
    expect(sizes(pill(16), pill(17), 2)).toEqual([]);
  });

  test('is not a gradient, and not the room around letters', () => {
    const gradient = (height: number): Block => at({ height, draw: (image, y) => { for (let r = 0; r < height; r++) fill(image, 60, y + r, 80, 1, [40 + r * 4, 99, 235 - r * 3]); } }, 20);
    expect(sizes(gradient(40), gradient(43), 2)).toEqual([]);
    const lines = (room: number): Block => at({ height: 80, draw: (image, y) => { letters(4, { count: 20 }).draw(image, y); letters(5, { count: 20 }).draw(image, y + 14 + room); } }, 0);
    expect(sizes(lines(10), lines(12), 2)).toEqual([]);
  });
});

describe('a line', () => {
  test('never gets thicker by itself', () => {
    const line = (height: number): Block => bar(height, { width: 200 });
    expect(sizes(line(1), line(2))).toHaveLength(1);
    // Unless there is no whole number of pixels for one of the page.
    expect(sizes(line(1), line(2), 1.5)).toEqual([]);
  });

  test('can look thicker if it is drawn between two pixels', () => {
    /** Two pixels thick, with a part of a third one on both sides. */
    const soft = (height: number): Block => row(bar(height, { width: 200 }), bar(1, { width: 200, down: 19, color: [180, 200, 248] }), bar(1, { width: 200, down: 20 + height, color: [180, 200, 248] }));
    expect(sizes(soft(2), soft(3))).toEqual([]);
  });
});

describe('together with everything else', () => {
  const changes = (before: Block, after: Block, scale = 2): string[] => {
    const [from, to] = pages(before, after);
    return findChanges(from, to, scale).changes.map(({ kind }) => kind);
  };

  test('it is one more change', () => {
    expect(changes(bar(20), bar(22))).toEqual(['added', 'changed']);
    expect(changes(bar(22), bar(20))).toEqual(['added', 'changed']);
    expect(changes(bar(20), bar(21))).toEqual(['added']);
    const inside = (height: number): Block => row(bar(60, { width: 200, down: 0 }), bar(height, { x: 100, color: [255, 255, 255] }));
    expect(changes(inside(16), inside(18))).toEqual(['added', 'changed']);
    // Parts of a line that is thinner have been found before.
    const line = (height: number): Block => bar(height, { width: 200 });
    for (const [from, to] of [[1, 2], [2, 1], [3, 1], [1, 4]]) expect(changes(line(from), line(to), 1), `${from} to ${to}`).toEqual(['added', 'changed']);
  });

  test('it is not a change of its own if something beside it explains it', () => {
    // A field with a larger text in it, and a line beside it that is as high as the field.
    const field = (height: number, seed: number): Block => row(at(box(height, [255, 255, 255], { x: 60, width: 120, border: [120, 120, 124] }), 10), at(letters(seed, { x: 80, count: 8 }), 20), bar(height, { x: 200, width: 4, down: 10 }));
    expect(changes(field(36, 4), field(38, 9))).toEqual(['added', 'changed']);
  });
});
