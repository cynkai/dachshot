import { describe, expect, test } from 'vitest';
import { type Change, findChanges } from '../../src/compare/changes.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill, random, type Rgb } from '../pictures.ts';
import { type Block, box, cover, gap, hills, isAbout, page, photo, row, text, wave } from './page.ts';

const say = ({ kind, before, after }: Change): string => {
  const place = (at: Change['before']): string => (at ? `${at.x},${at.y} ${at.w}x${at.h}` : '-');
  return `${kind} ${place(before)} > ${place(after)}`;
};
const found = (before: Pixels, after: Pixels, scale = 1): string[] => findChanges(before, after, scale).changes.map(say);

const NOTICE = box(37, [254, 243, 199]);
const CARD = box(60, [240, 246, 252], { border: [200, 208, 220] });
const PAGE: Block[] = [text(1, 1), text(2, 4), photo(3, 120), text(4, 3), CARD, text(5, 5), text(6, 2)];
/** The same page with something else instead of what was at one place. */
const instead = (at: number, ...blocks: Block[]): Block[] => [...PAGE.slice(0, at), ...blocks, ...PAGE.slice(at + 1)];
const before = page(PAGE);

describe('two pictures of the same page', () => {
  test('are the same', () => {
    expect(findChanges(before, page(PAGE))).toMatchObject({ changes: [], slight: 0 });
  });

  test('are not said to be the same if a single pixel is a little darker', () => {
    const after = page(PAGE);
    fill(after, 300, before.tops[1], 1, 1, [253, 253, 253]);
    expect(findChanges(before, after)).toMatchObject({ changes: [], slight: 1 });
  });
});

describe('only what has changed is a change', () => {
  test('if something is new at the top, everything below it is still the same', () => {
    expect(found(before, page([NOTICE, ...PAGE]))).toEqual(['added - > 20,16 360x37']);
  });

  test('if something is gone', () => {
    expect(found(page([NOTICE, ...PAGE]), before)).toEqual(['removed 20,16 360x37 > -']);
  });

  test('a paragraph that is another one, and longer', () => {
    const after = page(instead(3, text(40, 5)));
    const { changes } = findChanges(before, after);
    expect(changes.map(({ kind }) => kind)).toEqual(['changed']);
    expect(isAbout(changes[0].before, 20, before.tops[3] + 5, 290, 62, 10)).toBe(true);
    expect(isAbout(changes[0].after, 20, after.tops[3] + 5, 290, 110, 10)).toBe(true);
  });

  test('a word in the middle of a line', () => {
    const [here, there] = [text(7, 1, { width: 90 }), text(8, 1, { x: 170, width: 120 })];
    const words = (seed: number): Block => row(here, text(seed, 1, { x: 118, width: 44 }), there);
    const all = (seed: number): Pixels & { tops: number[] } => page([...PAGE.slice(0, 2), words(seed), ...PAGE.slice(2)]);
    const [p, q] = [all(9), all(10)];
    const { changes } = findChanges(p, q);
    expect(changes.map(({ kind }) => kind)).toEqual(['changed']);
    // Single strokes of it can be the same, but nothing beside it is different.
    const { x, y, w, h } = changes[0].after!;
    expect({ isIn: x >= 116 && x + w <= 164 && y >= q.tops[2] + 3 && y + h <= q.tops[2] + 21, isWide: w > 12 }).toEqual({ isIn: true, isWide: true });
  });

  test('more room between two things', () => {
    const after = page([...PAGE.slice(0, 4), gap(30), ...PAGE.slice(4)]);
    const { changes } = findChanges(before, after);
    expect(changes.map(({ kind }) => kind)).toEqual(['space']);
    expect(changes[0].after!.h - changes[0].before!.h).toBe(46);
    // It ends where the next thing begins.
    expect(Math.abs(changes[0].after!.y + changes[0].after!.h - after.tops[5])).toBeLessThanOrEqual(1);
  });

  test('something that stands elsewhere in its line', () => {
    const at = (x: number): Pixels & { tops: number[] } => page(instead(4, row(text(30, 1, { width: 120 }), box(24, [220, 60, 60], { x, width: 40 }))));
    expect(found(at(220), at(290))).toEqual([`moved 220,${before.tops[4]} 40x24 > 290,${before.tops[4]} 40x24`]);
  });

  test('two things that have changed places', () => {
    const { changes } = findChanges(before, page([PAGE[0], PAGE[3], PAGE[2], PAGE[1], ...PAGE.slice(4)]));
    expect(changes.length).toBeGreaterThan(0);
    // The picture between them, and everything around them, is where it was in relation to one of them.
    for (const { before: from, after: to } of changes) for (const at of [from, to]) if (at) expect(at.y + at.h).toBeLessThan(before.tops[4]);
  });

  test('several things at once, from top to bottom', () => {
    const after = page([NOTICE, PAGE[0], text(20, 4), PAGE[2], PAGE[3], box(60, [255, 235, 235], { border: [200, 208, 220] }), PAGE[5]]);
    expect(findChanges(before, after).changes.map(({ kind }) => kind)).toEqual(['added', 'changed', 'changed', 'removed']);
  });
});

describe('something that is on the page twice now', () => {
  test.each([[1, 'text'], [2, 'a picture'], [4, 'a card'], [6, 'the last words']])('is new, even if it looks the same as what is above it: %i, %s', (at) => {
    const twice = page([...PAGE.slice(0, at + 1), ...PAGE.slice(at)]);
    const { changes, slight } = findChanges(before, twice);
    expect([changes.map(({ kind }) => kind), slight]).toEqual([['added'], 0]);
    expect(changes[0].after!.h).toBeGreaterThan(PAGE[at].height * 0.7);
  });

  test.each([[1, 'text'], [4, 'a card'], [6, 'the last words']])('is gone if there is only one of it again: %i, %s', (at) => {
    const { changes, slight } = findChanges(page([...PAGE.slice(0, at + 1), ...PAGE.slice(at)]), before);
    expect([changes.map(({ kind }) => kind), slight]).toEqual([['removed'], 0]);
    expect(changes[0].before!.h).toBeGreaterThan(PAGE[at].height * 0.7);
  });

  test('is a line as well that stands below every row', () => {
    const rows = (...seeds: number[]): Pixels => page(seeds.flatMap((seed) => [text(seed, 1), box(1, [221, 221, 221])]));
    for (const seeds of [[1, 2, 5, 3], [1, 2, 3, 5]]) {
      const { changes, slight } = findChanges(rows(1, 2, 3), rows(...seeds));
      expect([changes.map(({ kind }) => kind), slight], `rows ${seeds}`).toEqual([['added'], 0]);
      // The row and its line.
      expect(changes[0].after!.w).toBe(360);
    }
  });

  test('is a change of its own, even if something close to it is only drawn a little further', () => {
    const line = box(1, [229, 231, 235]);
    const dots = (more: number): Block => ({ height: 40, draw: (image, y) => { for (let x = 50; x < 350; x += 40) cover(image, { x: x - 20, y, w: 40, h: 40 }, (u, v) => Math.hypot(u - x, v - y - 19 - more) < 17); } });
    const pages = [page([text(1, 2), line, dots(0), line, text(3, 1), line, text(4, 2)], { room: 4 }), page([text(1, 2), line, dots(0.4), line, text(3, 1), line, text(3, 1), line, text(4, 2)], { room: 4 })];
    // Nothing above the dots has changed, so there is no reason for them to be lower.
    expect(findChanges(pages[0], pages[1]).changes.map(({ kind }) => kind)).toEqual(['changed', 'added']);
  });
});

describe('a color that is almost the same', () => {
  const withBox = (color: Rgb): Pixels => page(instead(4, box(60, color)));

  test('is another one, even if nobody can see that', () => {
    expect(found(withBox([240, 246, 252]), withBox([240, 246, 251]))).toEqual([expect.stringMatching(/^changed 24,\d+ \d+x5\d > 24,\d+ \d+x5\d$/)]);
  });

  test('is still found if the box is somewhere else now', () => {
    const after = page([NOTICE, ...instead(4, box(60, [241, 246, 252]))]);
    expect(findChanges(withBox([240, 246, 252]), after).changes.map(({ kind }) => kind)).toEqual(['added', 'changed']);
  });

  test('is found on the whole page', () => {
    expect(found(page(PAGE), page(PAGE, { ground: [254, 254, 254] }))).toHaveLength(1);
  });

  test('is found in seconds, not in minutes, if the page is large and everything on it is somewhere else', () => {
    const tall = (ground: Rgb, ...top: Block[]): Pixels => page([...top, ...Array.from({ length: 24 }, (_, k) => text(k + 1, 2, { width: 700 }))], { width: 1200, ground });
    expect(found(tall([247, 248, 250]), tall([247, 248, 251], box(43, [254, 243, 199])), 2)).toHaveLength(1);
  }, 15_000);

  test('is found if it is the one of a thin line', () => {
    const line = (color: Rgb): Block => box(1, color);
    expect(found(page(instead(4, line([221, 221, 221]))), page(instead(4, line([212, 212, 212]))))).toEqual([`changed 20,${before.tops[4]} 360x1 > 20,${before.tops[4]} 360x1`]);
    expect(findChanges(page(instead(4, line([221, 221, 221]))), page([NOTICE, ...instead(4, line([212, 212, 212]))])).changes.map(({ kind }) => kind)).toEqual(['added', 'changed']);
  });

  test('is the same if it goes over into others so slowly that there is no edge', () => {
    /** From one colour to another one, over the whole page. */
    const shade = (blocks: Block[], from: number, to: number): Pixels => {
      const image = page(blocks);
      const { width, height, data } = image;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4;
        if (data[p] === 255 && data[p + 1] === 255 && data[p + 2] === 255) data[p] = Math.round(from + ((to - from) * y) / height);
      }
      return image;
    };
    // A longer page has a longer gradient.
    expect(found(shade(PAGE, 250, 225), shade([NOTICE, ...PAGE], 250, 225))).toEqual(['added - > 20,16 360x37']);
    expect(found(shade(PAGE, 250, 225), shade(PAGE, 250, 205)).length).toBeGreaterThan(0);
  });
});

describe('what comes from fractions of a pixel', () => {
  /** A box whose lower end is a pixel further down than it should be. */
  const high = (more: number): Block => ({ height: 60, draw: (image, y) => box(60 + more, [240, 246, 252], { border: [200, 208, 220] }).draw(image, y) });

  test('is nothing if something above has changed', () => {
    expect(findChanges(before, page([NOTICE, ...instead(4, high(1))])).changes.map(({ kind }) => kind)).toEqual(['added']);
  });

  test('has a reason of its own if nothing above has changed', () => {
    const after = page([...instead(4, high(1)), NOTICE]);
    const { changes } = findChanges(before, after);
    expect(changes.map(({ kind }) => kind)).toEqual([expect.stringMatching(/changed|moved|space/), 'added']);
    expect(isAbout(changes[0].after, 20, after.tops[4] + 60, 360, 1, 8)).toBe(true);
  });

  test('is not more than a pixel', () => {
    expect(findChanges(before, page([NOTICE, ...instead(4, high(5))])).changes).toHaveLength(2);
  });
});

describe('a drawing below something new', () => {
  const below = (first: Block, second: Block): string[] => found(page([text(1, 2), first, text(2, 4)]), page([box(43, [254, 243, 199]), text(1, 2), second, text(2, 4)]));

  test('has not changed if it is a fraction of a pixel further down, however flat a wave in it is', () => {
    for (const [high, long] of [[11, 110], [14, 140], [3, 40]]) {
      expect(below(wave(high, long), wave(high, long, 0.2)), `a wave that is ${high} pixels high and ${long} pixels long`).toEqual(['added - > 20,16 360x43']);
    }
    expect(below(wave(11, 110), wave(8, 110)).length).toBeGreaterThan(1);
  });

  test('has not changed if it has another number of rows, however flat the hills in it are', () => {
    for (const [high, long, rows] of [[12, 110, 179], [30, 75, 179], [40, 75, 181], [20, 45, 179]]) {
      expect(below(hills(180, high, long), hills(rows, high, long)), `hills that are ${high} pixels high and ${long} pixels long`).toEqual(['added - > 20,16 360x43']);
    }
  });

  test('has not changed if its last row is only a part of one, but a line below it is new', () => {
    const [GREEN, PALE, GRAY]: Rgb[] = [[201, 220, 180], [219, 232, 214], [150, 160, 140]];
    const drawing = (rows: number, last?: Rgb): Block => ({ height: 160, draw: (image, y) => {
      fill(image, 20, y, 360, rows, GREEN);
      if (last) fill(image, 20, y + rows, 360, 1, last);
    } });
    const after = (last: Rgb): Pixels => page([box(43, [254, 243, 199]), text(1, 2), drawing(121, last), text(2, 4)]);
    const before = page([text(1, 2), drawing(120), text(2, 4)]);
    expect(found(before, after(PALE), 3)).toEqual(['added - > 20,16 360x43']);
    expect(found(before, after(GRAY), 3)).toHaveLength(2);
    // With one pixel for one of the page, it is a border.
    expect(found(before, after(PALE))).toHaveLength(2);
  });

  test('has changed if there is something else in it', () => {
    const withBird: Block = { height: 200, draw: (image, y) => { hills(181, 20, 45).draw(image, y); fill(image, 200, y + 20, 9, 2, [40, 40, 48]); } };
    expect(below(hills(180, 20, 45), withBird)).toHaveLength(2);
    expect(below(hills(180, 20, 45), hills(181, 23, 45)).length).toBeGreaterThan(1);
  });
});

test('whatever is different on a page, it is never said to be the same', () => {
  const rand = random(11);
  const some = (n: number): number => Math.floor(rand() * n);
  const colour = (): Rgb => [some(256), some(256), some(256)];
  for (let k = 0; k < 40; k++) {
    const after = page(PAGE);
    const [x, y, w, h] = [some(380), some(after.height - 20), 1 + some(20), 1 + some(20)];
    const way = some(3);
    if (way === 0) fill(after, x, y, w, h, colour());
    // A part of it is drawn a little further.
    else if (way === 1) {
      const copy = after.data.slice();
      for (let r = y; r < y + h; r++) for (let c = x; c < x + w && c + 1 < after.width; c++) after.data.set(copy.subarray((r * after.width + c) * 4, (r * after.width + c) * 4 + 4), (r * after.width + c + 1) * 4);
    } else for (let r = y; r < y + h; r++) for (let i = (r * after.width + x) * 4; i < (r * after.width + Math.min(after.width, x + w)) * 4; i++) after.data[i] = Math.max(0, after.data[i] - (i % 4 === 3 ? 0 : 1 + some(3)));
    const isSame = after.data.every((value, i) => value === before.data[i]);
    const { changes, slight } = findChanges(before, after);
    expect({ k, x, y, w, h, way, isFound: changes.length + slight > 0 }).toEqual({ k, x, y, w, h, way, isFound: !isSame });
  }
}, 60_000);

test('two pictures that have nothing in common', () => {
  const [p, q] = [page(PAGE), blank(400, 300, [20, 24, 30])];
  text(77, 6, { color: [220, 220, 220] }).draw(q, 40);
  const { changes } = findChanges(p, q);
  expect(changes.length).toBeGreaterThan(0);
});
