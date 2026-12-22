import { describe, expect, it } from 'vitest';
import { chooseMoments, type Frame, type Moments } from '../../src/core/moments.ts';
import { toStrip } from '../../src/core/strip.ts';
import type { Pixels, Strip } from '../../src/core/types.ts';
import { blank, fill, page, screen } from '../pictures.ts';

const [WIDTH, HEIGHT] = [360, 780];
const chrome = { top: 70, bottom: 60 };
const VISIBLE = HEIGHT - chrome.top - chrome.bottom;
const content = page(12, WIDTH, 9000);
const at = (y: number): Pixels => screen(content, Math.round(y), HEIGHT, chrome);

/** Position over time, given as [second, row] with straight lines in between. */
function path(...points: [number, number][]): (time: number) => number {
  return (time) => {
    const k = points.findIndex(([t]) => t > time);
    if (k < 0) return points[points.length - 1][1];
    if (k === 0) return points[0][1];
    const [[t0, y0], [t1, y1]] = [points[k - 1], points[k]];
    return y0 + ((y1 - y0) * (time - t0)) / (t1 - t0);
  };
}

/** `late` is how much newer the pictures of the first run are than the browser says, or older if it is negative. */
async function run(duration: number, show: (time: number) => Pixels, step = 0.2, late = 0): Promise<Moments & { extra: number }> {
  let extra = 0;
  // Sixty frames per second, like a real recording.
  const strip = (time: number): Strip => toStrip(show(Math.floor(time * 60 + 0.01) / 60), 1);
  async function* frames(): AsyncGenerator<Frame> {
    for (let time = 0; time < duration; time += step) yield { time, strip: strip(Math.max(0, Math.min(duration, time + late))) };
    yield { time: duration, strip: strip(duration) };
  }
  const look = async (time: number): Promise<Strip> => {
    extra++;
    return strip(time);
  };
  const found = await chooseMoments(frames(), look, async (time) => strip(time));
  return { ...found, extra };
}

/** Rows of the page that no picture shows between the first and the last one. */
function holes(ys: number[]): number {
  return ys.slice(1).reduce((n, y, k) => n + Math.max(0, y - ys[k] - VISIBLE), 0);
}

describe('chooseMoments', () => {
  it('covers a page that is read in several swipes', async () => {
    const y = path([1, 0], [1.6, 500], [3, 500], [3.7, 1150], [5, 1150], [5.5, 1700], [7, 1700]);
    const { times, still } = await run(7, (t) => at(y(t)));
    const ys = times.map(y);
    expect(ys[0]).toBe(0);
    expect(ys.at(-1)).toBe(1700);
    expect(holes(ys)).toBe(0);
    expect(times.length).toBeLessThanOrEqual(6);
    expect(still).toBe(0);
  });

  it('keeps up with a fast flick', async () => {
    // Four screens in half a second.
    const y = path([1, 0], [1.5, 2600], [3, 2600]);
    const { times } = await run(3, (t) => at(y(t)));
    const ys = times.map(y);
    expect(ys[0]).toBe(0);
    expect(ys.at(-1)).toBe(2600);
    expect(holes(ys)).toBe(0);
  });

  it('follows a page that never stops', async () => {
    const y = path([0, 0], [10, 2500]);
    const { times } = await run(10, (t) => at(y(t)));
    const ys = times.map(y);
    expect(ys[0]).toBeLessThan(40);
    expect(ys.at(-1)).toBeGreaterThan(2440);
    expect(holes(ys)).toBe(0);
    expect(times.length).toBeLessThanOrEqual(9);
  });

  it('sorts a recording that was scrolled up', async () => {
    const y = path([1, 1800], [2, 1100], [3, 1100], [4, 300], [5, 300]);
    const ys = (await run(5, (t) => at(y(t)))).times.map(y);
    expect(ys[0]).toBe(300);
    expect(ys.at(-1)).toBe(1800);
    expect(holes(ys)).toBe(0);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
  });

  it('does not take pictures twice when the page goes back up', async () => {
    const there = (await run(4, (t) => at(path([0.5, 0], [2, 1200], [4, 1200])(t)))).times;
    const back = (await run(7, (t) => at(path([0.5, 0], [2, 1200], [4, 1200], [5.5, 0], [7, 0])(t)))).times;
    expect(back.length).toBeLessThanOrEqual(there.length + 1);
  });

  it('ignores the empty area behind the end of the page', async () => {
    // The page is pulled 120 rows beyond its top and jumps back.
    const y = path([0.5, 900], [1.5, 0], [1.8, -120], [2.2, 0], [4, 0]);
    const show = (t: number): Pixels => {
      const now = Math.round(y(t));
      if (now >= 0) return at(now);
      const image = at(0);
      const lower = at(0);
      fill(image, 0, chrome.top, WIDTH, -now, [255, 255, 255]);
      const row = WIDTH * 4;
      image.data.set(lower.data.subarray(chrome.top * row, (HEIGHT - chrome.bottom + now) * row), (chrome.top - now) * row);
      return image;
    };
    const { times } = await run(4, show);
    expect(y(times[0])).toBe(0);
    // The same, but held there for a moment.
    const held = path([0.5, 900], [1.5, 0], [1.8, -120], [2.2, -120], [2.6, 0], [4, 0]);
    const pulled = await run(4, (t) => show(held(t) < 0 ? 1.5 - (0.3 * held(t)) / 120 : 0.5 + (900 - held(t)) / 900));
    expect(held(pulled.times[0])).toBe(0);
  });

  it('leaves out other apps at the start and at the end', async () => {
    const y = path([3, 0], [4, 900], [6, 900]);
    const other = page(99, WIDTH, HEIGHT);
    const { times, still } = await run(8, (t) => (t < 2 || t > 6 ? other : at(y(t))));
    expect(times.every((t) => t >= 2 && t < 6.02)).toBe(true);
    expect(times.map(y).at(-1)).toBe(900);
    expect(still).toBe(2);
    // The usual half second of a closing menu is not worth mentioning.
    expect((await run(6, (t) => (t < 0.5 ? other : at(y(t))))).still).toBe(0);
  });

  it('finds nothing in a recording without scrolling', async () => {
    expect((await run(3, () => at(100))).times).toEqual([]);
    expect((await run(3, () => blank(WIDTH, HEIGHT))).times).toEqual([]);
    expect((await run(0, () => at(0))).times).toEqual([]);
  });

  it('goes on after a jump and keeps both parts', async () => {
    const y = (t: number): number => (t < 3 ? path([1, 0], [2, 600])(t) : path([4, 5000], [5, 5500])(t));
    const { times } = await run(6, (t) => at(y(t)));
    const ys = times.map(y);
    expect(ys[0]).toBe(0);
    expect(ys).toContain(600);
    expect(ys).toContain(5000);
    expect(ys.at(-1)).toBe(5500);
  });

  it('keeps the place to which the page jumped, even if nothing is scrolled there', async () => {
    const y = (t: number): number => (t < 2.5 ? path([1, 0], [2, 600])(t) : 5000);
    // Half a second is enough. If it is where the recording ends, so is a single picture.
    for (const end of [3, 2.52]) {
      const { times, still } = await run(end, (t) => at(y(t)));
      const ys = times.map(y);
      expect([ys[0], ...ys.slice(-2), still]).toEqual([0, 600, 5000, 0]);
    }
    // The same is not true for another app, although the clock is the same everywhere.
    const other = page(99, WIDTH, HEIGHT);
    const row = WIDTH * 4;
    other.data.set(at(0).data.subarray(0, 40 * row));
    const { times, still } = await run(4, (t) => (t < 2.5 ? at(y(t)) : other));
    expect([Math.max(...times) < 2.52, still]).toEqual([true, 1]);
  });

  // By how many seconds the browser is wrong about the times of the pictures that it shows while playing.
  it.each([-0.4, -0.2, -0.13, -0.05, 0, 0.05, 0.13, 0.2, 0.4])('takes the right pictures when their times are off by %s', async (late) => {
    const y = path([1, 0], [1.6, 700], [2.4, 700], [3, 1500], [3.8, 1500], [4.3, 2100], [4.5, 2100]);
    const ys = (await run(4.5, (t) => at(y(t)), 0.2, late)).times.map(y);
    expect([ys[0], ys.at(-1)]).toEqual([0, 2100]);
    expect(holes(ys)).toBe(0);
  });

  it.each([-0.2, -0.1, 0.1, 0.2])('lets pictures share as much as planned when their times are off by %s', async (late) => {
    const y = path([1, 0], [1.5, 500], [2.5, 500], [3, 1000], [4, 1000], [4.5, 1500], [5.5, 1500]);
    const ys = (await run(5.5, (t) => at(y(t)), 0.2, late)).times.map(y);
    const steps = ys.slice(1).map((row, k) => Math.round(row - ys[k]));
    expect(Math.max(...steps)).toBeLessThanOrEqual(510);
  });

  it('needs only a few looks when the times are off by a frame or two', async () => {
    const y = path([1, 0], [1.6, 700], [2.4, 700], [3, 1500], [3.8, 1500], [4.3, 2100], [4.5, 2100]);
    for (const [frames, most] of [[-1, 3], [1, 3], [-3, 7], [3, 7]]) {
      const { times, extra } = await run(4.5, (t) => at(y(t)), 0.2, frames / 60);
      expect(extra).toBeLessThanOrEqual(times.length * most);
      expect([y(times[0]), y(times.at(-1)!)]).toEqual([0, 2100]);
    }
  });

  it('ends where the page came to rest, even if nothing but an empty margin follows', async () => {
    const end = 1500;
    const whole = page(12, WIDTH, end + VISIBLE);
    fill(whole, 0, whole.height - 40, WIDTH, 40, [255, 255, 255]);
    const y = path([1, 0], [1.2, 500], [1.5, 1000], [2, end - 7], [2.2, end], [3.5, end]);
    // A busy computer shows only a few frames of a recording that plays fast.
    async function* frames(): AsyncGenerator<Frame> {
      for (const time of [0, 0.5, 1.2, 1.5, 2, 3.5]) yield { time, strip: toStrip(screen(whole, Math.round(y(time)), HEIGHT, chrome), 1) };
    }
    const { times } = await chooseMoments(frames(), async (time) => toStrip(screen(whole, Math.round(y(time)), HEIGHT, chrome), 1));
    expect(y(times.at(-1)!)).toBe(end);
  });

  it('gives up when a picture cannot be found again', async () => {
    const y = path([1, 0], [2, 900], [3, 900]);
    async function* frames(): AsyncGenerator<Frame> {
      for (let time = 0; time < 3; time += 0.2) yield { time, strip: toStrip(at(y(time)), 1) };
    }
    const elsewhere = toStrip(at(5000), 1);
    await expect(chooseMoments(frames(), async (time) => toStrip(at(y(time)), 1), async () => elsewhere)).rejects.toThrow('same picture');
  });

  it('does not settle for less where the page came to rest', async () => {
    // It creeps along for a long time before it stops. All times are wrong by far more than usual.
    const y = path([1, 0], [2, 900], [2.4, 900], [6, 926], [7.5, 926]);
    async function* frames(): AsyncGenerator<Frame> {
      for (let time = 0; time <= 4.5; time += 0.2) yield { time, strip: toStrip(at(y(time < 2.2 ? time : time + 3)), 1) };
    }
    const look = async (time: number): Promise<Strip> => toStrip(at(y(time)), 1);
    await expect(chooseMoments(frames(), look, look, true)).rejects.toThrow('same picture');
    // The second time, something is better than nothing.
    expect(y((await chooseMoments(frames(), look, look)).times.at(-1)!)).toBeGreaterThan(900);
  });

  it('looks more closely only where the page moves fast', async () => {
    const slow = await run(5, (t) => at(path([1, 0], [2, 500], [3, 500], [4, 1000])(t)));
    // Once for every picture, to be sure that it is the right one.
    expect(slow.extra).toBe(slow.times.length);
    const fast = await run(3, (t) => at(path([1, 0], [1.5, 2600], [3, 2600])(t)));
    expect(fast.extra).toBeGreaterThan(fast.times.length);
    expect(fast.extra).toBeLessThan(fast.times.length + 20);
  });

  it('copes with frames that come irregularly', async () => {
    const y = path([1, 0], [1.6, 500], [3, 500], [3.7, 1150], [5, 1150]);
    for (const step of [0.07, 0.31, 0.5]) {
      const ys = (await run(5, (t) => at(y(t)), step)).times.map(y);
      expect(ys[0]).toBe(0);
      expect(ys.at(-1)).toBe(1150);
      expect(holes(ys)).toBe(0);
    }
  });
});
