import { describe, expect, it } from 'vitest';
import { linesOf, sameAt } from '../../src/core/same.ts';
import { comparedColumns } from '../../src/core/signature.ts';
import { toStrip } from '../../src/core/strip.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, checklist, fill, page, screen } from '../pictures.ts';

const [WIDTH, HEIGHT] = [360, 700];
const chrome = { top: 60, bottom: 50 };
const lines = (image: Pixels) => linesOf(toStrip(image), comparedColumns(WIDTH));
const compare = (a: Pixels, b: Pixels, range?: [number, number]) => sameAt(lines(a), lines(b), chrome.top, chrome.bottom, range);

describe('looking for what is the same to the last pixel', () => {
  const list = checklist(5, WIDTH, 120);
  const shot = (y: number): Pixels => screen(list, y, HEIGHT, chrome);

  it('finds the distance of two screenshots', () => {
    const text = page(3, WIDTH, 3000);
    const [best, ...others] = compare(screen(text, 400, HEIGHT, chrome), screen(text, 730, HEIGHT, chrome));
    expect(best).toMatchObject({ offset: 330, isWhole: true });
    expect(others.every(({ long }) => long * 4 < best.long)).toBe(true);
  });

  it('tells the right distance from all the others in a list that repeats itself', () => {
    const found = compare(shot(440), shot(440 + 5 * 44));
    // In many places, a few lines in a row are the same by chance. Everything is only there.
    expect(found.filter(({ isWhole, long }) => isWhole && long > 60).map(({ offset }) => offset)).toEqual([220]);
    expect(found.filter(({ isWhole }) => !isWhole).length).toBeGreaterThan(5);
  });

  it('looks only at the distances that are possible', () => {
    expect(compare(shot(440), shot(660), [230, 400]).every(({ offset }) => offset >= 230 && offset <= 400)).toBe(true);
    expect(compare(shot(440), shot(660), [200, 240])[0].offset).toBe(220);
  });

  it('does not count what stays where it is, and nothing where the page is empty', () => {
    // The bars at both ends are the same on both of them, and so is everything in between.
    expect(compare(shot(440), shot(440)).some(({ offset }) => Math.abs(offset) <= 2)).toBe(false);
    expect(compare(blank(WIDTH, HEIGHT), blank(WIDTH, HEIGHT))).toEqual([]);
  });

  it('forgives a line that is drawn a little differently, but no other tick', () => {
    const change = (h: number): Pixels => {
      const image = shot(660);
      fill(image, 200, 300, 2, h, [20, 20, 20]);
      return image;
    };
    const at = (image: Pixels) => compare(shot(440), image).find(({ offset }) => offset === 220);
    expect(at(change(2))?.isWhole).toBe(true);
    expect(at(change(12))?.isWhole).toBe(false);
  });
});
