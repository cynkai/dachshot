import { describe, expect, test } from 'vitest';
import { NO_BARS } from '../../src/core/align.ts';
import { betweenLines, cutCosts, pages, quietRow, split } from '../../src/core/cuts.ts';
import type { Join } from '../../src/core/layout.ts';
import { buildPlan, type Cut, endsOf, isShown, locate, patchAt, sameSpot, sliceAt, withCut } from '../../src/core/plan.ts';
import { NO_COLUMNS } from '../../src/core/sides.ts';
import { toStrip } from '../../src/core/strip.ts';
import { blank, fill } from '../pictures.ts';

const bars = [0, 1, 2, 3].map(() => ({ top: 60, bottom: 50, softTop: 60, softBottom: 50 }));
const join = (upper: number, offset: number, seam: number, confidence: Join['confidence'] = 'exact'): Join => ({
  upper,
  lower: upper + 1,
  offset,
  seam,
  confidence,
  alternatives: [],
  still: NO_COLUMNS,
});
const all = { topBar: true, bottomBar: true, marks: true, columns: true };

describe('planning the result', () => {
  const joins = [join(0, 300, 450), join(1, 200, 400)];

  test('shows every row of the page once', () => {
    const plan = buildPlan(320, [640, 640, 640], [0, 1, 2], joins, bars, all);
    expect(plan.slices).toEqual([
      { image: 0, from: 0, to: 450, y: 0 },
      { image: 1, from: 150, to: 400, y: 450 },
      { image: 2, from: 200, to: 640, y: 700 },
    ]);
    // Three screens, moved by 300 and 200 rows.
    expect(plan.height).toBe(640 + 300 + 200);
  });

  test('can leave out the bars at both ends', () => {
    const plan = buildPlan(320, [640, 640, 640], [0, 1, 2], joins, bars, { ...all, topBar: false, bottomBar: false });
    expect(plan.slices[0].from).toBe(60);
    expect(plan.slices[2].to).toBe(590);
    expect(plan.height).toBe(1140 - 110);
  });

  test('marks a gap unless told not to', () => {
    const gap = [join(0, 530, 590, 'none')];
    const marked = buildPlan(320, [640, 640], [0, 1], gap, bars, all);
    expect(marked.breaks).toEqual([{ y: 590, height: 16 }]);
    expect(marked.slices[1]).toEqual({ image: 1, from: 60, to: 640, y: 606 });
    expect(sliceAt(marked, 600)).toBeUndefined();
    expect(sliceAt(marked, 606)?.image).toBe(1);
    const plain = buildPlan(320, [640, 640], [0, 1], gap, bars, { ...all, marks: false });
    expect(plain.breaks).toEqual([]);
    expect(plain.height).toBe(marked.height - 16);
  });
});

describe('columns that do not scroll', () => {
  const menu = (aboveBar: boolean) => ({ left: { width: 50, empty: 600, aboveBar }, right: null });
  const joins = (aboveBar = false): Join[] => [{ ...join(0, 300, 450), still: menu(aboveBar) }, { ...join(1, 200, 400), still: menu(aboveBar) }];
  const plan = (list = joins(), options = all, left = 0) => buildPlan(320, [640, 640, 640], [0, 1, 2], list, bars, options, { cuts: [], left, right: 0 });

  test('are taken from the first screenshot, and end where that one does', () => {
    expect(plan().patches).toEqual([
      { x: 0, w: 50, y: 450, h: 190, image: 0, from: 450, empty: false },
      { x: 0, w: 50, y: 640, h: 60, image: 0, from: 600, empty: true },
      { x: 0, w: 50, y: 700, h: 440, image: 0, from: 600, empty: true },
    ]);
    expect(plan(joins(), { ...all, columns: false }).patches).toEqual([]);
  });

  test('leave a bar alone that is as wide as the screen', () => {
    expect(plan(joins(true)).patches.map((p) => [p.y, p.h, p.empty])).toEqual([[450, 140, false], [590, 110, true], [700, 390, true]]);
  });

  test('start again where they have scrolled away in between', () => {
    const [first, second] = joins();
    const { patches } = plan([{ ...first, still: NO_COLUMNS }, second]);
    // The second screenshot starts at row 300, and shows 640 rows of it.
    expect(patches).toEqual([
      { x: 0, w: 50, y: 700, h: 240, image: 1, from: 400, empty: false },
      { x: 0, w: 50, y: 940, h: 200, image: 1, from: 600, empty: true },
    ]);
  });

  test('are found at a spot of the result', () => {
    expect(patchAt(plan(), 20, 500)).toMatchObject({ image: 0, empty: false });
    expect(patchAt(plan(), 20, 800)).toMatchObject({ empty: true });
    expect(patchAt(plan(), 60, 500)).toBeUndefined();
    // With 40 columns cut off, the menu ends ten columns from the edge.
    expect(patchAt(plan(joins(), all, 40), 5, 500)).toMatchObject({ image: 0 });
    expect(patchAt(plan(joins(), all, 40), 12, 500)).toBeUndefined();
  });

  test('decide what can be seen', () => {
    const spot = (image: number, x: number, y: number) => ({ image, rect: { x, y, w: 20, h: 10 } });
    expect(isShown(spot(0, 10, 500), plan())).toBe(true);
    expect(isShown(spot(0, 100, 500), plan())).toBe(false);
    // The menu of the second screenshot is below that of the first.
    expect(isShown(spot(1, 10, 300), plan())).toBe(false);
    expect(isShown(spot(1, 100, 300), plan())).toBe(true);
    expect(isShown(spot(1, 10, 300), plan(joins(), { ...all, columns: false }))).toBe(true);
  });

  test('show the same thing in the same place on every screenshot', () => {
    const spots = (x: number, y: number) => sameSpot({ image: 1, rect: { x, y, w: 20, h: 10 } }, 320, { order: [0, 1, 2], joins: joins(), rows: [640, 640, 640], bars }).map((s) => [s.image, s.rect.y]);
    expect(spots(10, 300)).toEqual([[1, 300], [2, 300], [0, 300]]);
    // Anything beside it has moved, and the first screenshot has a bar in that place.
    expect(spots(100, 300)).toEqual([[1, 300], [2, 100]]);
  });
});

describe('cutting something away', () => {
  // Three screens of 640 rows that start at 0, 300 and 500 of the page. Its content goes from 60 to 1090.
  const joins = [join(0, 300, 450), join(1, 200, 400)];
  const page = { order: [0, 1, 2], joins, rows: [640, 640, 640], bars };
  const [start, end] = endsOf(page);
  const plan = (cuts: Cut[], options = all, sides = { left: 0, right: 0 }) => buildPlan(320, page.rows, page.order, joins, bars, options, { cuts, ...sides });
  const noBars = { ...all, topBar: false, bottomBar: false };

  test('shortens the picture at both ends without a mark', () => {
    const result = plan([{ from: start, to: { image: 0, row: 200 } }, { from: { image: 2, row: 300 }, to: end }], noBars);
    expect(result.slices).toEqual([
      { image: 0, from: 200, to: 450, y: 0 },
      { image: 1, from: 150, to: 400, y: 250 },
      { image: 2, from: 200, to: 300, y: 500 },
    ]);
    expect(result.breaks).toEqual([]);
    expect(result.seams).toEqual([250, 500]);
    expect(result.height).toBe(600);
  });

  test('can keep the bars at the ends', () => {
    const result = plan([{ from: start, to: { image: 0, row: 200 } }]);
    expect(result.slices.slice(0, 2)).toEqual([
      { image: 0, from: 0, to: 60, y: 0 },
      { image: 0, from: 200, to: 450, y: 60 },
    ]);
    expect(result.breaks).toEqual([]);
  });

  test('marks what is missing in the middle, and forgets the joins in it', () => {
    // The same line can be given on either of two screenshots.
    const result = plan([{ from: { image: 0, row: 400 }, to: { image: 1, row: 300 } }]);
    expect(result.slices).toEqual([
      { image: 0, from: 0, to: 400, y: 0 },
      { image: 1, from: 300, to: 400, y: 416 },
      { image: 2, from: 200, to: 640, y: 516 },
    ]);
    expect(result.breaks).toEqual([{ y: 400, height: 16, cut: 0 }]);
    expect(result.seams).toEqual([null, 516]);
    expect(plan([{ from: { image: 0, row: 400 }, to: { image: 1, row: 300 } }], { ...all, marks: false }).height).toBe(result.height - 16);
  });

  test('cuts off the sides', () => {
    expect(plan([], all, { left: 40, right: 30 })).toMatchObject({ width: 250, left: 40, full: 320 });
  });

  test('leaves no crumbs when the bars turn out a little different', () => {
    const cut = { from: { image: 0, row: 66 }, to: { image: 0, row: 200 } };
    expect(plan([cut], noBars).slices[0]).toEqual({ image: 0, from: 200, to: 450, y: 0 });
  });

  test('joins cuts that touch each other', () => {
    const at = (row: number) => ({ image: 0, row });
    const cuts = withCut([{ from: at(100), to: at(150) }, { from: at(300), to: at(350) }], { from: at(140), to: at(200) }, page);
    expect(cuts).toEqual([{ from: at(300), to: at(350) }, { from: at(100), to: at(200) }]);
    // One that is empty changes nothing, and a large one swallows all others.
    expect(withCut(cuts, { from: at(250), to: at(250) }, page)).toBe(cuts);
    expect(withCut(cuts, { from: start, to: end }, page)).toEqual([{ from: start, to: end }]);
  });

  test('finds lines again, or what is left next to them', () => {
    const result = plan([{ from: { image: 0, row: 400 }, to: { image: 1, row: 300 } }]);
    expect(locate({ image: 0, row: 200 }, result, page)).toBe(200);
    expect(locate({ image: 1, row: 350 }, result, page)).toBe(466);
    expect(locate({ image: 2, row: 150 }, result, page)).toBe(466);
    expect(locate({ image: 0, row: 420 }, result, page)).toBe(400);
  });
});

describe('painting over the scroll bar', () => {
  const joins = [join(0, 300, 450), join(1, 200, 400)];
  const thumb = (y: number, empty: number | null = 90) => ({ x: 300, w: 12, y, h: 100, empty });
  const plan = (list: Join[], thumbs: Record<number, ReturnType<typeof thumb>>) => buildPlan(320, [640, 640, 640], [0, 1, 2], list, [NO_BARS, NO_BARS, NO_BARS], all, undefined, false, thumbs);

  test('covers every thumb where its screenshot is shown', () => {
    const { wipes, slices } = plan(joins, { 0: thumb(200), 1: thumb(240), 2: thumb(560, null) });
    expect(slices.map((s) => [s.image, s.from, s.to, s.y])).toEqual([[0, 0, 450, 0], [1, 150, 400, 450], [2, 200, 640, 700]]);
    expect(wipes).toEqual([
      { x: 300, w: 12, y: 200, h: 100, image: 0, from: 200, empty: 90 },
      { x: 300, w: 12, y: 540, h: 100, image: 1, from: 240, empty: 90 },
      { x: 300, w: 12, y: 1060, h: 80, image: 2, from: 560, empty: null },
    ]);
  });

  test('covers only what is left of it, and nothing that is cut away', () => {
    const { wipes } = plan(joins, { 0: thumb(400), 1: thumb(100), 2: thumb(20) });
    expect(wipes.map((w) => [w.image, w.y, w.h])).toEqual([[0, 400, 50], [1, 450, 50]]);
  });

  test('knows that a column beside the page is taken from one screenshot', () => {
    const still = { left: null, right: { width: 40, empty: 230, aboveBar: false } };
    const list = joins.map((one) => ({ ...one, still }));
    const { wipes, patches } = plan(list, { 0: thumb(200), 1: thumb(240), 2: thumb(260) });
    expect(patches.every((p) => p.image === 0)).toBe(true);
    // The thumbs of the others are below that column. And the empty row of it was one with the thumb.
    expect(wipes.every((w) => w.image === 0)).toBe(true);
    expect(wipes.map((w) => [w.y, w.h])).toEqual([[200, 100], [640, 60], [700, 440]]);
  });
});

describe('finding a spot on neighbouring screenshots', () => {
  const joins = [join(0, 300, 450), join(1, 200, 400), join(2, 530, 590, 'none')];
  const rows = [640, 640, 640, 640];
  const spots = (image: number, y: number) => sameSpot({ image, rect: { x: 5, y, w: 20, h: 30 } }, 320, { order: [0, 1, 2, 3], joins, rows, bars }).map((s) => [s.image, s.rect.y]);

  test('follows the overlap in both directions', () => {
    expect(spots(0, 500)).toEqual([[0, 500], [1, 200]]);
    expect(spots(1, 280)).toEqual([[1, 280], [2, 80], [0, 580]]);
  });

  test('knows that a bar is not part of the page', () => {
    // The title and the input box of the first screenshot, and something half below the bar of the second.
    expect(spots(0, 20)).toEqual([[0, 20]]);
    expect(spots(0, 600)).toEqual([[0, 600]]);
    expect(spots(1, 20)).toEqual([[1, 20]]);
    expect(spots(1, 50)).toEqual([[1, 50], [0, 350]]);
  });

  test('stops at gaps', () => {
    expect(spots(3, 100)).toEqual([[3, 100]]);
    expect(spots(2, 580)).toEqual([[2, 580]]);
  });
});

describe('cutting the result', () => {
  const image = blank(300, 1000);
  for (let y = 20; y < 980; y += 40) for (let x = 10; x < 290; x += 8) fill(image, x, y, 3, 24, [0, 0, 0]);
  const plan = buildPlan(300, [1000], [0], [], [NO_BARS], all);
  const costs = cutCosts(plan, [toStrip(image)]);
  const empty = (y: number): boolean => (y - 20 + 40) % 40 >= 24 || y < 20;

  test('never cuts through a line of text', () => {
    for (const ideal of [130, 333, 500, 747]) expect(empty(quietRow(costs, ideal, ideal - 40, ideal + 40))).toBe(true);
  });

  test('a cut leaves the same space on both sides', () => {
    // Lines of text are 24 rows high and 16 rows apart.
    for (const y of [130, 333, 500, 747]) {
      const row = betweenLines(costs, y, 36);
      expect(empty(row)).toBe(true);
      expect(Math.abs(((row - 20) % 40) - 32)).toBeLessThanOrEqual(1);
    }
  });

  test('pages are no taller than asked and end between lines', () => {
    const starts = pages(costs, 300);
    expect(starts[0]).toBe(0);
    starts.slice(1).forEach((y, k) => {
      expect(y - starts[k]).toBeLessThanOrEqual(300);
      expect(empty(y)).toBe(true);
    });
    expect(1000 - starts[starts.length - 1]).toBeLessThanOrEqual(300);
  });

  test('splits into the wanted number of parts', () => {
    expect(split(costs, 1)).toEqual([0]);
    const starts = split(costs, 4);
    expect(starts).toHaveLength(4);
    expect(starts.slice(1).every(empty)).toBe(true);
  });
});
