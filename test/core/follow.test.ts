import { describe, expect, it } from 'vitest';
import { type Followed, Follower, Scout } from '../../src/core/follow.ts';
import { Aligner } from '../../src/core/layout.ts';
import { toStrip } from '../../src/core/strip.ts';
import type { Pixels, Strip } from '../../src/core/types.ts';
import { blank, fill, line, numbered, page, random, screen, scrolled, sheet, swiped } from '../pictures.ts';

const [WIDTH, HEIGHT] = [360, 640];
const chrome = { top: 60, bottom: 50 };
const VISIBLE = HEIGHT - chrome.top - chrome.bottom;
const content = page(41, WIDTH, 8000);
const at = (y: number): Pixels => screen(content, Math.round(y), HEIGHT, chrome);
const strip = (image: Pixels): Strip => toStrip(image, 2);

/** Position over time, given as [second, row], with straight lines in between. */
type Way = [second: number, row: number][];
function rowAt(way: Way, time: number): number {
  const k = way.findIndex(([t]) => t > time);
  if (k < 0) return way[way.length - 1][1];
  if (k === 0) return way[0][1];
  const [[t0, y0], [t1, y1]] = [way[k - 1], way[k]];
  return Math.round(y0 + ((y1 - y0) * (time - t0)) / (t1 - t0));
}

interface Outcome extends Followed {
  /** Where the page was on every screen that was chosen. */
  rows: number[];
  /** The most screens that had to be kept at a time, without those that are needed for certain. */
  held: number;
}

/** Shows a page while it is scrolled, some twenty times a second. A browser only says something when the screen has changed. */
function watch(way: Way, show: (row: number, time: number) => Pixels = at, isAlone: (time: number) => boolean = () => false, isOwn: (time: number) => boolean = () => false): Outcome {
  const follower = new Follower();
  const seen: number[] = [];
  const kept = new Set<number>();
  let held = 0;
  let last = '';
  const end = way[way.length - 1][0];
  for (let time = 0; time <= end; time += 0.05) {
    const image = show(rowAt(way, time), time);
    const now = Buffer.from(image.data).toString('latin1');
    if (now === last) continue;
    last = now;
    const frame = follower.look(strip(image), time, { isAlone: isAlone(time), isOwn: isOwn(time) });
    seen[frame] = rowAt(way, time);
    kept.add(frame);
    const { wanted } = follower;
    for (const one of kept) if (!wanted.has(one)) kept.delete(one);
    held = Math.max(held, kept.size - follower.settled.length);
  }
  const found = follower.finish(end, isAlone(end));
  // Nothing may be asked for that has been thrown away.
  for (const { frame } of found.looks) expect(kept.has(frame)).toBe(true);
  return { ...found, rows: found.looks.map(({ frame }) => seen[frame]), held };
}

const holes = (rows: number[]): number => rows.slice(1).reduce((sum, y, k) => sum + Math.max(0, y - rows[k] - VISIBLE), 0);

describe('following a page', () => {
  it('chooses screens that show all of it, and keeps only a few until then', () => {
    const { rows, breaks, held } = watch([[0.5, 100], [2, 1300], [2.6, 1300], [4, 2500], [5, 2500]]);
    expect(rows[0]).toBe(100);
    expect(rows.at(-1)).toBe(2500);
    expect(holes(rows)).toBe(0);
    expect(rows.length).toBeLessThanOrEqual(8);
    expect(breaks).toBe(0);
    expect(held).toBeLessThanOrEqual(5);
  });

  it('takes them where the page was at rest', () => {
    const { rows } = watch([[0.4, 0], [0.6, 330], [1.2, 330], [1.4, 690], [2, 690], [2.2, 1040], [2.8, 1040]]);
    expect(rows).toEqual([0, 330, 690, 1040]);
  });

  it('knows how far it has moved, also when it was scrolled up', () => {
    const { looks, rows } = watch([[0.5, 2400], [2, 1100], [2.5, 1100], [3.5, 200], [4, 200]]);
    expect(rows[0]).toBe(200);
    expect(rows.at(-1)).toBe(2400);
    expect(new Set(looks.map(({ stretch }) => stretch)).size).toBe(1);
    for (const [k, look] of looks.entries()) expect(look.y - looks[0].y).toBe(rows[k] - rows[0]);
  });

  it('takes nothing twice when somebody goes back', () => {
    const there: Way = [[0.5, 0], [2, 1200], [3, 1200]];
    const back: Way = [...there, [4, 100], [5, 100], [6, 1500], [7, 1500]];
    expect(watch(back).rows.length).toBeLessThanOrEqual(watch(there).rows.length + 1);
    expect(holes(watch(back).rows)).toBe(0);
  });

  it('does not take the empty area that shows for a moment behind the end of the page', () => {
    const show = (row: number): Pixels => {
      const image = at(Math.min(row, 1200));
      const beyond = Math.max(0, row - 1200);
      if (beyond === 0) return image;
      const pulled = blank(WIDTH, HEIGHT);
      const stride = WIDTH * 4;
      pulled.data.set(image.data);
      pulled.data.set(image.data.subarray((chrome.top + beyond) * stride, (HEIGHT - chrome.bottom) * stride), chrome.top * stride);
      fill(pulled, 0, HEIGHT - chrome.bottom - beyond, WIDTH, beyond, [255, 255, 255]);
      return pulled;
    };
    expect(watch([[0.5, 300], [1.5, 1200], [1.8, 1290], [2.1, 1200], [3, 1200]], show).rows.at(-1)).toBe(1200);
    // The same without a chance to come to rest again.
    expect(watch([[0.5, 300], [1.5, 1200], [1.8, 1290]], show).rows.at(-1)).toBeGreaterThanOrEqual(1200);
  });

  it('takes the newest screen of a place, because something may still have been loading', () => {
    const show = (row: number, time: number): Pixels => {
      const image = at(row);
      // A small picture is only there after a while.
      if (row === 0 && time < 0.8) fill(image, 40, 300, 60, 40, [230, 230, 230]);
      return image;
    };
    const follower = new Follower();
    const early = follower.look(strip(show(0, 0)), 0);
    const late = follower.look(strip(show(0, 1)), 1);
    for (let k = 1; k <= 6; k++) follower.look(strip(at(k * 60)), 1 + k * 0.05);
    const frames = follower.finish(2).looks.map(({ frame }) => frame);
    expect(frames).toContain(late);
    expect(frames).not.toContain(early);
  });

  it('says so when it has lost its way, and goes on', () => {
    // Two and a half screens in no time.
    const { looks, breaks, rows } = watch([[0.5, 0], [1, 400], [1.5, 400], [1.5001, 1800], [2, 1800], [2.6, 2300], [3, 2300]]);
    expect(breaks).toBe(1);
    expect(rows).toContain(400);
    expect(rows).toContain(1800);
    expect(rows.at(-1)).toBe(2300);
    expect(new Set(looks.map(({ stretch }) => stretch)).size).toBe(2);
  });

  it('does not take a jump for a small step if the scroll bar says otherwise', () => {
    // Nearly nine entries further down, the list looks as if it had gone up by one and a bit.
    const list = numbered(WIDTH, 50);
    const show = (row: number): Pixels => scrolled(list, row, HEIGHT, chrome, { of: list.height });
    const { looks, rows, breaks } = watch([[0.5, 0], [1, 300], [1.5, 300], [1.5001, 1360], [2, 1360], [2.6, 1660], [3, 1660]], show);
    expect(breaks).toBe(1);
    expect(rows).toEqual([0, 300, 1360, 1660]);
    expect(looks.map(({ y, stretch }) => [stretch, y])).toEqual([[1, 0], [1, 300], [2, 0], [2, 300]]);
  });

  it('remembers where the scroll bar was when it has gone away', () => {
    const list = numbered(WIDTH, 50);
    const way: Way = [[0.5, 0], [1, 300], [2.5, 300], [2.5001, 1360], [4, 1360], [4.6, 1660], [6, 1660]];
    // As on a Mac: it is there while the page moves, and a little longer.
    const show = (row: number, time: number): Pixels => {
      const isShown = rowAt(way, time - 0.5) !== row;
      return isShown ? scrolled(list, row, HEIGHT, chrome, { of: list.height, track: [255, 255, 255] }) : screen(list, row, HEIGHT, chrome);
    };
    const { rows, breaks } = watch(way, show);
    expect(breaks).toBe(1);
    expect(rows).toEqual([0, 300, 1360, 1660]);
  });

  it('puts what it finds again further up when somebody was scrolling up', () => {
    const { rows, breaks } = watch([[0.5, 3000], [1, 2600], [1.5, 2600], [1.5001, 1100], [2, 1100], [2.6, 700], [3, 700]]);
    expect(breaks).toBe(1);
    expect([...rows].sort((a, b) => a - b)).toEqual(rows);
  });

  it('leaves out what only flashes by at the beginning', () => {
    const other = page(99, WIDTH, HEIGHT);
    const { rows, breaks } = watch([[0.6, 0], [1.5, 900], [2, 900]], (row, time) => (time < 0.2 ? other : at(row)));
    expect(rows[0]).toBe(0);
    expect(breaks).toBe(0);
  });

  it.each([
    ['at once', 1.1],
    ['later, because the other page takes its time', 2.4],
  ])('leaves out the page that watches when both are in the same window, and it is gone %s', (_, gone) => {
    const own = page(99, WIDTH, HEIGHT * 2);
    const way: Way = [[3, 0], [4, 900], [5, 900], [7, 900]];
    // The first screens that nobody can see come from before, because a browser takes a moment to send them.
    // In the end, something grows on the page that watches, and pushes the rest of it down.
    const isOwn = (time: number): boolean => time < gone || time > 5.1;
    const show = (row: number, time: number): Pixels => (isOwn(time) ? screen(own, Math.round(Math.max(0, 6 - Math.max(5, time)) * 150), HEIGHT) : at(row));
    const isAlone = (time: number): boolean => time > 1 && time < 5;
    // It wears its stripes as soon as it has been drawn once.
    const { rows, breaks } = watch(way, show, isAlone, (time) => time > 0.1 && isOwn(time));
    expect([rows[0], rows.at(-1)]).toEqual([0, 900]);
    expect(rows.length).toBeLessThanOrEqual(4);
    expect(breaks).toBe(0);
    // Without them, it is something in another window, and may be needed.
    expect(watch(way, show, isAlone).breaks).toBe(2);
  });

  it('leaves out an empty window, because a page can take a while until it is drawn', () => {
    const empty = screen(blank(WIDTH, 2000), 0, HEIGHT, chrome);
    const { rows, breaks } = watch([[2, 0], [3, 900], [4, 900]], (row, time) => (time < 1.5 ? empty : at(row)));
    expect([rows[0], rows.at(-1)]).toEqual([0, 900]);
    expect(breaks).toBe(0);
    // If there is nothing else, that is what somebody wants.
    expect(watch([[0, 0], [2, 0]], () => empty).rows).toEqual([0]);
  });

  it('keeps the top of a page that somebody leaves quickly', () => {
    // Nobody could see this page any more when somebody jumped to the end of the other one, half a second later.
    const { rows, breaks } = watch([[1.4, 0], [1.41, 4000], [3, 4400], [4, 4400]], at, (time) => time > 1);
    expect(rows[0]).toBe(0);
    expect(breaks).toBe(1);
  });

  it('has something to show if nobody has left the page that watches', () => {
    expect(watch([[0, 500], [2, 500]], at, () => false, () => true).rows).toEqual([500]);
  });

  it('has one screen to show if nothing was scrolled', () => {
    expect(watch([[0, 500], [2, 500]]).rows).toEqual([500]);
    expect(new Follower().finish(1).looks).toEqual([]);
  });

  it('is not put off by colours that change a little on the way', () => {
    // As a video has them: every two rows share a colour, so nothing is the same after an odd number of rows.
    const washed = (row: number): Pixels => {
      const image = at(row);
      for (let i = 0; i < image.data.length; i++) image.data[i] += (Math.floor(i / 4 / WIDTH) + row) % 2;
      return image;
    };
    const { looks, rows } = watch([[0.5, 100], [2, 1101], [3, 1101]], washed);
    expect(looks.at(-1)!.y - looks[0].y).toBe(rows.at(-1)! - rows[0]);
    expect(holes(rows)).toBe(0);
  });
});

describe('a browser that squeezes a window', () => {
  /** A video has an even number of rows. So one with an odd number loses one, and all others end up between two of them. */
  const squeezed = ({ width, height, data }: Pixels): Pixels => {
    const out = blank(width, height - 1);
    for (let y = 0; y < height - 1; y++) {
      const at = Math.max(0, ((y + 0.5) * height) / (height - 1) - 0.5);
      const [row, part] = [Math.floor(at), at % 1];
      const next = Math.min(height - 1, row + 1);
      for (let i = 0; i < width * 4; i++) out.data[y * width * 4 + i] = data[row * width * 4 + i] * (1 - part) + data[next * width * 4 + i] * part;
    }
    return out;
  };

  it.each([
    ['a page', content],
    ['a list whose entries differ only by a number', numbered(WIDTH, 60)],
  ])('is followed all the same through %s', (_, long) => {
    const show = (row: number): Pixels => squeezed(screen(long, row, HEIGHT + 1, chrome));
    const { looks, rows, breaks } = watch([[0.5, 100], [2, 1301], [2.6, 1301], [3.2, 1900], [4, 1900]], show);
    // Where hardly anything tells one entry from another, it may ask for a look, but not be wrong.
    expect(breaks).toBeLessThanOrEqual(long === content ? 0 : 2);
    expect(holes(rows)).toBe(0);
    for (const [k, look] of looks.entries()) {
      const before = looks[k - 1];
      if (before?.stretch === look.stretch) expect(Math.abs(look.y - before.y - ((rows[k] - rows[k - 1]) * HEIGHT) / (HEIGHT + 1))).toBeLessThanOrEqual(1.5);
    }
  });
});

it('does not follow a field that goes up and down with a keyboard', () => {
  const keys = blank(WIDTH, 260, [210, 213, 220]);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 9; x++) fill(keys, 8 + x * 39, 14 + y * 60, 32, 46, [250, 250, 252]);
  const field = blank(WIDTH, chrome.bottom, [245, 245, 247]);
  line(field, random(5), 20, 18, 240);
  line(field, random(6), 280, 18, 60);
  const show = (row: number, time: number): Pixels => {
    const image = at(row);
    const up = time > 1.2 && time < 2.2 ? keys.height : 0;
    const stride = WIDTH * 4;
    image.data.set(field.data, (HEIGHT - chrome.bottom - up) * stride);
    if (up) image.data.set(keys.data, (HEIGHT - up) * stride);
    return image;
  };
  const { looks, rows } = watch([[0.5, 0], [1, 300], [2.8, 300], [3.4, 700], [4, 700]], show);
  for (const stretch of new Set(looks.map((look) => look.stretch))) {
    const [first, ...others] = looks.map((look, k) => ({ ...look, row: rows[k] })).filter((look) => look.stretch === stretch);
    for (const look of others) expect(look.y - first.y).toBe(look.row - first.row);
  }
  expect(rows.at(-1)).toBe(700);
});

describe('finding out in which direction a page is scrolled', () => {
  const turn = ({ width, height, data }: Pixels): Pixels => {
    const out = new Uint8ClampedArray(data.length);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out.set(data.subarray((y * width + x) * 4, (y * width + x + 1) * 4), (x * height + y) * 4);
    return { width: height, height: width, data: out };
  };
  const look = (scout: Scout, image: Pixels, time: number): number => scout.look(strip(image), () => strip(turn(image)), time);

  it('goes on to the side', () => {
    const table = sheet(3, 24, 16);
    const scout = new Scout();
    const xs = [0, 0, 60, 140, 240, 340, 420, 420];
    xs.forEach((x, k) => expect(look(scout, swiped(table, x, 600), k * 0.2)).toBe(k));
    expect(scout.turned).toBe(true);
    const { looks } = scout.finish(2);
    expect(looks[0].y).toBe(0);
    expect(looks.at(-1)!.y).toBe(420);
  });

  it('keeps what was there before it could tell that a page goes on to the side', () => {
    const table = sheet(3, 24, 16);
    const scout = new Scout();
    // So far at a time that it cannot be followed at first.
    const xs = [0, 0, 1200, 1200, 1320, 1500];
    const frames = xs.map((x, k) => look(scout, swiped(table, x, 600), k * 0.4));
    expect(frames).toEqual([0, 1, 2, 3, 4, 5]);
    expect(scout.turned).toBe(true);
    // Nothing is thrown away that is needed later.
    expect([...scout.wanted].some((frame) => frame <= 1)).toBe(true);
    const { looks, breaks } = scout.finish(3);
    expect(breaks).toBe(1);
    expect(looks.map(({ frame }) => xs[frame])).toEqual([0, 1200, 1500]);
  });

  it('goes down like any other page', () => {
    const scout = new Scout();
    [0, 80, 200, 350, 520].forEach((y, k) => look(scout, at(y), k * 0.2));
    expect(scout.turned).toBe(false);
    expect(scout.finish(2).looks.at(-1)!.y).toBe(520);
  });
});

describe('joining what was watched', () => {
  const marks = (rows: number[], stretch = 'a') => rows.map((y) => ({ stretch, y: y - rows[0] }));

  it('needs nothing else to see where a screen belongs', () => {
    // Blank rows say nothing about where they belong.
    const empty = blank(WIDTH, 3000);
    fill(empty, 20, 200, 200, 14, [30, 30, 30]);
    fill(empty, 20, 1900, 260, 14, [30, 30, 30]);
    const rows = [0, 380, 760, 1140, 1520];
    const strips = rows.map((y) => toStrip(screen(empty, y, HEIGHT, chrome)));
    const blind = new Aligner(strips).arrange();
    expect(blind.joins.every(({ confidence }) => confidence === 'exact')).toBe(false);
    const { order, joins } = new Aligner(strips, undefined, false, marks(rows)).arrange();
    expect(order).toEqual([0, 1, 2, 3, 4]);
    expect(joins.map(({ offset, confidence }) => [offset, confidence])).toEqual(rows.slice(1).map(() => [380, 'exact']));
  });

  it('finds the last few rows by itself', () => {
    const rows = [0, 400, 800];
    const strips = rows.map((y) => toStrip(at(y)));
    const { joins } = new Aligner(strips, undefined, false, [{ stretch: 'a', y: 0 }, { stretch: 'a', y: 402 }, { stretch: 'a', y: 798 }]).arrange();
    expect(joins.map(({ offset }) => offset)).toEqual([400, 400]);
  });

  it('leaves them where they were if hardly anything can be compared', () => {
    // Three rows further up, a few columns fit by chance.
    const [a, b] = [0, 1].map(() => blank(WIDTH, HEIGHT));
    for (let k = 0; k < 40; k++) {
      fill(a, 20 + k * 8, 300, 4, 2, [40, 40, 40]);
      fill(b, 20 + k * 8 + (k < 12 ? 0 : 3), 203, 4, 2, [40, 40, 40]);
    }
    const [join] = new Aligner([a, b].map((image) => toStrip(image)), undefined, false, marks([0, 100])).arrange().joins;
    expect(join.offset).toBe(100);
  });

  it('asks for a look if the two do not agree there', () => {
    // Something else is there now, but still in the same place.
    for (const seed of [77, 78, 83, 90]) {
      const strips = [at(0), screen(page(seed, WIDTH, 2000), 0, HEIGHT, chrome)].map((image) => toStrip(image));
      const [join] = new Aligner(strips, undefined, false, marks([0, 300])).arrange().joins;
      expect(join.confidence).toBe('check');
    }
  });

  it('does not believe that it knows a place if something else is written there', () => {
    const list = numbered(WIDTH, 40);
    const strips = [0, 290, 2330, 2600].map((y) => toStrip(screen(list, y, HEIGHT, chrome)));
    // Whoever watched the page has missed that it jumped by seventeen entries.
    const { joins } = new Aligner(strips, undefined, false, marks([0, 290, 290, 560])).arrange();
    const certain = joins.filter(({ confidence }) => confidence === 'exact').map(({ upper, lower, offset }) => [upper, lower, offset]);
    expect(certain.sort((a, b) => a[0] - b[0])).toEqual([
      [0, 1, 290],
      [2, 3, 270],
    ]);
  });

  it('connects one watch with another, and with screenshots', () => {
    const first = [200, 500];
    const second = [1500, 1900];
    const rows = [...first, ...second, 900, 1200];
    const landmarks = [...marks(first, 'a'), ...marks(second, 'b'), null, null];
    const { order, joins } = new Aligner(rows.map((y) => toStrip(at(y))), undefined, false, landmarks).arrange();
    expect(order.map((i) => rows[i])).toEqual([200, 500, 900, 1200, 1500, 1900]);
    expect(joins.every(({ confidence }) => confidence === 'exact')).toBe(true);
  });

  it('leaves the first part on top while a gap is open, however much is captured later', () => {
    // The third watch goes on where the first one ended, but does not get as far as the second one.
    const watches = [[200, 500], [4000, 4400], [450, 890, 1300, 1700]];
    const landmarks = watches.flatMap((watch, k) => marks(watch, 'abc'[k]));
    const rows = watches.flat();
    const { order, joins } = new Aligner(rows.map((y) => toStrip(at(y))), undefined, false, landmarks).arrange();
    expect(order.map((i) => rows[i])).toEqual([200, 450, 500, 890, 1300, 1700, 4000, 4400]);
    expect(joins.map(({ confidence }) => confidence)).toEqual(['exact', 'exact', 'exact', 'exact', 'exact', 'none', 'exact']);
  });

  it('closes a gap with what is captured later, also if one screen is there twice', () => {
    // Three screens of the first watch are linked with each other in a ring. That is one link more than it takes, but
    // it says nothing about the second watch. The app puts screens that it does not need behind all others.
    const watches = [[200, 202, 500], [1500, 1900], [450, 890, 1330, 1550]];
    const rows = [200, 500, 1500, 1900, 202, ...watches[2]];
    const landmarks = rows.map((y) => {
      const k = watches.findIndex((watch) => watch.includes(y));
      return { stretch: 'abc'[k], y: y - watches[k][0] };
    });
    const { order, joins, duplicates } = new Aligner(rows.map((y) => toStrip(at(y))), undefined, false, landmarks).arrange();
    expect(order.map((i) => rows[i])).toEqual([200, 450, 500, 890, 1330, 1500, 1550, 1900]);
    expect(duplicates.map((i) => rows[i])).toEqual([202]);
    expect(joins.every(({ confidence }) => confidence === 'exact')).toBe(true);
  });
});
