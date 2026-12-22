import { describe, expect, it } from 'vitest';
import { coversFor, type Hidden, paintCovers, SOLID, withoutImage } from '../../src/core/cover.ts';
import type { Join } from '../../src/core/layout.ts';
import { paintMark } from '../../src/core/mark.ts';
import { type Arrangement, buildPlan } from '../../src/core/plan.ts';
import { NO_COLUMNS } from '../../src/core/sides.ts';

const join = (upper: number, lower: number, offset: number, confidence: Join['confidence'] = 'exact'): Join => ({ upper, lower, offset, seam: offset + 200, confidence, alternatives: [], still: NO_COLUMNS });

/** Three screens of 1000 rows with a bar of 100 rows above and 50 rows below; each starts 300 rows after the last. */
const bar = { top: 100, bottom: 50, softTop: 0, softBottom: 0 };
const arrangement: Arrangement = { order: [1, 2, 3], joins: [join(1, 2, 300), join(2, 3, 300)], rows: { 1: 1000, 2: 1000, 3: 1000 }, bars: { 1: bar, 2: bar, 3: bar } };
const hidden = (image: number, y: number, h = 40): Hidden => ({ group: 1, style: 'solid', tone: [9, 9, 9], places: [{ image, rect: { x: 20, y, w: 60, h } }] });
const spots = (list: { image: number; y: number }[]): [number, number][] => list.map(({ image, y }): [number, number] => [image, y]).sort((a, b) => a[0] - b[0]);

describe('coversFor', () => {
  it('covers the same spot on every screenshot that shows it', () => {
    expect(spots(coversFor([hidden(2, 500)], 100, arrangement))).toEqual([
      [1, 800],
      [2, 500],
      [3, 200],
    ]);
  });

  it('leaves out screenshots on which a bar is in the way', () => {
    expect(spots(coversFor([hidden(1, 300)], 100, arrangement))).toEqual([[1, 300]]);
  });

  it('does not reach across a gap', () => {
    const apart = { ...arrangement, joins: [join(1, 2, 300, 'none'), join(2, 3, 300)] };
    expect(spots(coversFor([hidden(2, 500)], 100, apart))).toEqual([
      [2, 500],
      [3, 200],
    ]);
  });

  it('does not cover one spot twice', () => {
    const twice: Hidden = { ...hidden(1, 800), places: [...hidden(1, 800).places, ...hidden(2, 500).places] };
    expect(coversFor([twice], 100, arrangement)).toHaveLength(3);
    // On the second screenshot, a little more of it was recognised.
    const more: Hidden = { ...hidden(1, 800), places: [...hidden(1, 800).places, { image: 2, rect: { x: 18, y: 497, w: 66, h: 46 } }] };
    const covers = coversFor([more], 100, arrangement);
    expect(spots(covers)).toEqual([[1, 797], [2, 497], [3, 197]]);
    expect(covers.every(({ x, w, h }) => x === 18 && w === 66 && h === 46)).toBe(true);
  });
});

describe('withoutImage', () => {
  it('keeps a spot hidden when the screenshot it was tapped on goes', () => {
    const rest = withoutImage([hidden(2, 500)], 2, 100, arrangement);
    const spotsLeft = rest[0].places.map((p) => ({ image: p.image, y: p.rect.y }));
    expect(spots(spotsLeft)).toEqual([
      [1, 800],
      [3, 200],
    ]);
  });
});

describe('paintCovers', () => {
  it('leaves nothing of what is hidden, however the picture is cut into bands', () => {
    const width = 100;
    const plan = buildPlan(width, arrangement.rows, arrangement.order, arrangement.joins, arrangement.bars, { topBar: true, bottomBar: true, marks: true, columns: true });
    const covers = coversFor([hidden(2, 500)], 100, arrangement);
    const whole = new Uint8ClampedArray(width * plan.height * 4).fill(200);
    paintCovers(whole, plan, covers, 0, plan.height);
    const banded = new Uint8ClampedArray(width * plan.height * 4).fill(200);
    for (let y = 0; y < plan.height; y += 37) {
      const rows = Math.min(37, plan.height - y);
      paintCovers(banded.subarray(y * width * 4, (y + rows) * width * 4), plan, covers, y, rows);
    }
    expect(banded).toEqual(whole);

    let painted = 0;
    for (let i = 0; i < whole.length; i += 4) if (whole[i] === SOLID[0] && whole[i + 1] === SOLID[1] && whole[i + 2] === SOLID[2]) painted++;
    expect(painted).toBe(60 * 40);
  });
});

describe('paintMark', () => {
  it('looks the same in one go and in bands', () => {
    const [width, height] = [120, 24];
    const whole = new Uint8ClampedArray(width * height * 4);
    paintMark(whole, width, height, 0, height);
    const banded = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 7) paintMark(banded.subarray(y * width * 4), width, height, y, Math.min(7, height - y));
    expect(banded).toEqual(whole);
    // Opaque everywhere, and not just one flat colour.
    expect(whole.filter((_, i) => i % 4 === 3).every((v) => v === 255)).toBe(true);
    expect(new Set(whole.filter((_, i) => i % 4 === 0)).size).toBeGreaterThan(1);
  });
});
