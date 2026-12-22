import { describe, expect, test } from 'vitest';
import { fixedMasks, measureBars } from '../../src/core/signature.ts';
import { toStrip } from '../../src/core/strip.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, page, screen } from '../pictures.ts';

const content = page(5, 320, 4000);

function bars(shots: Pixels[]) {
  const strips = shots.map((s) => toStrip(s));
  return measureBars(strips, fixedMasks(strips));
}

describe('bars', () => {
  test('finds the title bar and the tab bar', () => {
    const { top, bottom } = bars([0, 350, 700, 1000].map((y) => screen(content, y, 640, { top: 60, bottom: 50 })));
    // Blank rows next to a bar belong to nobody, so the measure may be a few rows generous.
    expect(top).toBeGreaterThanOrEqual(58);
    expect(top).toBeLessThanOrEqual(76);
    expect(bottom).toBeGreaterThanOrEqual(48);
    expect(bottom).toBeLessThanOrEqual(66);
  });

  test('is not fooled by a clock that ticks', () => {
    const shots = [0, 350, 700, 1000].map((y, clock) => screen(content, y, 640, { top: 60, bottom: 50, clock }));
    expect(bars(shots).top).toBeGreaterThanOrEqual(58);
  });

  test('reports none when everything scrolls', () => {
    const { top, bottom } = bars([0, 350, 700].map((y) => screen(content, y, 640)));
    expect(top).toBeLessThan(30);
    expect(bottom).toBeLessThan(30);
  });

  test('needs at least two screenshots', () => {
    expect(bars([screen(content, 0, 640, { top: 60 })])).toEqual({ top: 0, bottom: 0, softTop: 0, softBottom: 0 });
  });
});

describe('fixed pixels', () => {
  test('marks the bars and leaves the content alone', () => {
    const strips = [0, 350, 700, 1000].map((y) => toStrip(screen(content, y, 640, { top: 60, bottom: 50 })));
    const [mask] = fixedMasks(strips);
    const count = (from: number, to: number) => mask.subarray(from * 320, to * 320).reduce((s, v) => s + v, 0);
    expect(count(0, 60)).toBeGreaterThan(300);
    expect(count(590, 640)).toBeGreaterThan(300);
    expect(count(60, 590)).toBeLessThan(count(0, 60) * 0.5);
  });

  test('ignores screenshots of another size', () => {
    const [mask] = fixedMasks([toStrip(blank(320, 640)), toStrip(screen(content, 0, 500, { top: 60 }))]);
    expect(mask.every((v) => v === 0)).toBe(true);
  });
});
