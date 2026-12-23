import { describe, expect, it } from 'vitest';
import { Doubt } from '../../src/core/doubt.ts';
import type { Area, Step } from '../../src/core/step.ts';
import { toStrip } from '../../src/core/strip.ts';
import type { Pixels, Strip } from '../../src/core/types.ts';
import { numbered, page, scrolled } from '../pictures.ts';

const [WIDTH, HEIGHT] = [360, 640];
const chrome = { top: 60, bottom: 50 };
const area: Area = [chrome.top, HEIGHT - chrome.bottom];
const strip = (image: Pixels): Strip => toStrip(image, 2);
const moved = (by: number): Step => ({ by, isSure: true, area });

describe('doubt about a step', () => {
  // Fifty entries that differ only by a number.
  const list = numbered(WIDTH, 50);
  const at = (y: number, long?: number): Strip => strip(scrolled(list, y, HEIGHT, chrome, { of: list.height, long }));

  it('comes up if the scroll bar has moved much further', () => {
    const doubt = new Doubt();
    expect(doubt.about(at(0), at(120), moved(120), area)).toBe(false);
    // Eleven entries further down, everything looks as if it was a single one.
    expect(doubt.about(at(120), at(1440), moved(120), area)).toBe(true);
    expect(doubt.about(at(1440), at(1560), moved(120), area)).toBe(false);
  });

  it('comes up if the scroll bar went the other way', () => {
    expect(new Doubt().about(at(1440), at(120), moved(120), area)).toBe(true);
    expect(new Doubt().about(at(1440), at(1320), moved(-120), area)).toBe(false);
  });

  it('comes up if a page is said to have stayed', () => {
    expect(new Doubt().about(at(0), at(1200), moved(0), area)).toBe(true);
    // It can also have become longer.
    const short = strip(scrolled(list, 1200, HEIGHT, chrome, { of: 3000 }));
    const long = strip(scrolled(list, 1200, HEIGHT, chrome, { of: 6000 }));
    expect(new Doubt().about(short, long, moved(0), area)).toBe(false);
  });

  it('goes away if the scroll bar always moves like that', () => {
    // It is no longer than that, whatever the page is like. So it has a longer way to go.
    const content = page(41, WIDTH, 1400);
    const seen = (y: number): Strip => strip(scrolled(content, y, HEIGHT, chrome, { of: content.height, long: 0.05 }));
    const doubt = new Doubt();
    const doubts = [0, 40, 130, 330, 400, 560, 800].map((y, k, rows) => k > 0 && doubt.about(seen(rows[k - 1]), seen(y), moved(y - rows[k - 1]), area));
    expect(doubts.slice(-2)).toEqual([false, false]);
  });
});
