import { describe, expect, test } from 'vitest';
import { NO_BARS } from '../../src/core/align.ts';
import { cutCosts, pages, quietRow, split } from '../../src/core/cuts.ts';
import type { Join } from '../../src/core/layout.ts';
import { buildPlan, sameSpot, sliceAt } from '../../src/core/plan.ts';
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
});
const all = { topBar: true, bottomBar: true, marks: true };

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

describe('finding a spot on neighbouring screenshots', () => {
  const joins = [join(0, 300, 450), join(1, 200, 400), join(2, 530, 590, 'none')];
  const rows = [640, 640, 640, 640];
  const spots = (image: number, y: number) => sameSpot({ image, rect: { x: 5, y, w: 20, h: 30 } }, [0, 1, 2, 3], joins, rows, bars).map((s) => [s.image, s.rect.y]);

  test('follows the overlap in both directions', () => {
    expect(spots(0, 500)).toEqual([[0, 500], [1, 200]]);
    expect(spots(1, 280)).toEqual([[1, 280], [2, 80], [0, 580]]);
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
