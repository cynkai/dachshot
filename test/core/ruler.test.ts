import { describe, expect, it } from 'vitest';
import { type Fit, fitTogether, type Known, Ruler } from '../../src/core/ruler.ts';
import type { Same } from '../../src/core/same.ts';

/** 800 rows of the page can be seen at a time, so a row of this thumb stands for about 20 of the page. */
const VISIBLE = 800;
const handles = (...at: number[]) => ({ at, height: 40, from: 95, isAtEnd: true });
const known = (a: number, b: number, offset: number): Known => ({ a, b, offset });
const certain = (...known: Known[]): Fit => ({ known, isCertain: true });

describe('measuring with the scroll bar', () => {
  it('puts the screenshots in order', () => {
    expect(Ruler.from(handles(310, 100, 200), certain(), VISIBLE)?.order).toEqual([1, 2, 0]);
  });

  it('says how far apart they are as soon as one distance is known', () => {
    const ruler = Ruler.from(handles(310, 100, 130), certain(known(1, 2, 570)), VISIBLE)!;
    expect(ruler.isMeasured).toBe(true);
    const [least, most] = ruler.between(1, 0);
    expect(least).toBeLessThan(210 * 19);
    expect(most).toBeGreaterThan(210 * 19);
    expect(most - least).toBeLessThan(210 * 19 * 0.15);
    expect(ruler.between(0, 1)).toEqual([-most, -least]);
  });

  it('gets better with every distance that is known', () => {
    const wide = ([least, most]: [number, number]): number => most - least;
    const at = handles(100, 130, 160, 190, 220);
    const [one, all] = [Ruler.from(at, certain(known(0, 1, 570)), VISIBLE)!, Ruler.from(at, certain(...[0, 1, 2, 3].map((k) => known(k, k + 1, 570))), VISIBLE)!];
    expect(wide(all.between(0, 4))).toBeLessThan(wide(one.between(0, 4)) * 0.7);
  });

  it('has room for a thumb that is drawn at whole pixels only', () => {
    // The page moves by 33.3 rows for every one of the thumb.
    const rows = [0, 410, 790, 1240, 1610, 2020];
    const at = rows.map((row) => 100 + Math.round(row / 33.3));
    const ruler = Ruler.from({ ...handles(...at), height: 24 }, certain(known(0, 1, 410), known(3, 4, 370)), VISIBLE)!;
    for (const [a, from] of rows.entries()) {
      for (const [b, to] of rows.entries()) {
        const [least, most] = ruler.between(a, b);
        expect(to - from).toBeGreaterThanOrEqual(least);
        expect(to - from).toBeLessThanOrEqual(most);
      }
    }
  });

  it('is no use if the distances say something else', () => {
    expect(Ruler.from(handles(100, 130, 160), certain(known(0, 1, 570), known(1, 2, 380)), VISIBLE)).toBeNull();
    // It went down while the page went up.
    expect(Ruler.from(handles(100, 130), certain(known(0, 1, -570)), VISIBLE)).toBeNull();
    // So tall a thumb goes down by more than that.
    expect(Ruler.from(handles(100, 160), certain(known(0, 1, 120)), VISIBLE)).toBeNull();
  });

  it('wants more than one proof for what is not at the end of the page', () => {
    // It could be the mark in a table of contents.
    const mark = { ...handles(100, 130, 160), isAtEnd: false };
    expect(Ruler.from(mark, certain(known(0, 1, 570)), VISIBLE)).toBeNull();
    expect(Ruler.from(mark, certain(known(0, 1, 570), known(1, 2, 575)), VISIBLE)?.isMeasured).toBe(true);
    // Chapters are not all of the same length.
    const longer = { ...handles(100, 130, 160, 190), isAtEnd: false };
    expect(Ruler.from(longer, certain(known(0, 1, 570), known(1, 2, 575), known(2, 3, 390)), VISIBLE)).toBeNull();
  });

  it('gets over a single wrong distance', () => {
    const ruler = Ruler.from(handles(100, 130, 160, 200), certain(known(0, 1, 570), known(1, 2, 571), known(2, 3, 420)), VISIBLE)!;
    const [least, most] = ruler.between(2, 3);
    expect([least > 600, least < 760, most > 760, most < 900]).toEqual([true, true, true, true]);
  });

  it('is not measured where the thumb hardly moves', () => {
    // A row of it stands for two hundred of the page.
    const ruler = Ruler.from({ ...handles(100, 102, 104, 119), height: 17 }, certain(known(0, 1, 410), known(1, 2, 380)), VISIBLE)!;
    expect(ruler.isMeasured).toBe(false);
    expect(ruler.order).toEqual([0, 1, 2, 3]);
    const [least, most] = ruler.between(0, 1);
    expect([least < 410, most]).toEqual([true, Infinity]);
    expect(ruler.between(2, 3)[0]).toBeGreaterThan(200);
  });

  it('knows no more than the order if no distance is known', () => {
    const ruler = Ruler.from(handles(100, 160), certain(), VISIBLE)!;
    expect(ruler.isMeasured).toBe(false);
    const [least, most] = ruler.between(0, 1);
    expect(least).toBeGreaterThan(400);
    expect(most).toBe(Infinity);
    // Something else than a scroll bar could be there, too.
    expect(Ruler.from({ ...handles(100, 160), isAtEnd: false }, certain(), VISIBLE)).toBeNull();
  });
});

describe('fitting all neighbours at one scale', () => {
  const same = (...list: [offset: number, long: number][]): Same[] => list.map(([offset, long]) => ({ offset, long, isWhole: true })).sort((p, q) => q.long - p.long);
  /** Lines are 43 rows apart, and the page moves by 21.5 rows for every one of the thumb. */
  const at = handles(100, 120, 146, 206);
  const first = { a: 0, b: 1, same: same([344, 55], [430, 40]) };
  const second = { a: 1, b: 2, same: same([559, 30], [645, 20]) };
  const apart = { a: 2, b: 3, same: [] };

  it('finds the distances that go with each other', () => {
    expect(fitTogether(at, [first, second], VISIBLE, 0)).toEqual(certain(known(0, 1, 430), known(1, 2, 559)));
  });

  it('does not mind neighbours that do not overlap', () => {
    expect(fitTogether(at, [first, second, apart], VISIBLE, 0)).toEqual(certain(known(0, 1, 430), known(1, 2, 559)));
    // But these two do at that scale, and have nothing in common.
    expect(fitTogether(handles(100, 120, 146, 176), [first, second, apart], VISIBLE, 0).known).not.toContainEqual(known(0, 1, 430));
  });

  it('is not certain if there is another scale', () => {
    expect(fitTogether(at, [first, { ...second, same: same([559, 30], [473, 10]) }], VISIBLE, 0)).toEqual({ known: [known(0, 1, 430), known(1, 2, 559)], isCertain: false });
  });

  it('is not certain if as much is the same where nothing belongs together', () => {
    expect(fitTogether(at, [first, second], VISIBLE, 50).isCertain).toBe(true);
    expect(fitTogether(at, [first, second], VISIBLE, 65).isCertain).toBe(false);
  });

  it('has nothing to say about nothing', () => {
    for (const pairs of [[], [{ ...first, same: [] }]]) expect(fitTogether(at, pairs, VISIBLE, 0)).toEqual({ known: [], isCertain: false });
  });

  it('makes a ruler that is good for a guess', () => {
    const fit = { known: [known(0, 1, 430), known(1, 2, 559)], isCertain: false };
    const ruler = Ruler.from(at, fit, VISIBLE)!;
    expect(ruler.isMeasured).toBe(false);
    expect(ruler.between(0, 1)[1]).toBeLessThan(600);
    expect(Ruler.from({ ...at, isAtEnd: false }, fit, VISIBLE)).toBeNull();
  });
});
