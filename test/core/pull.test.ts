import { describe, expect, it } from 'vitest';
import { pullBetween, speaksAgainst } from '../../src/core/pull.ts';
import type { Area } from '../../src/core/step.ts';
import { toStrip } from '../../src/core/strip.ts';
import type { Pixels, Strip } from '../../src/core/types.ts';
import { blank, fill, line, page, random, screen, scrolled } from '../pictures.ts';

const [WIDTH, HEIGHT] = [360, 640];
const chrome = { top: 60, bottom: 50 };
const VISIBLE = HEIGHT - chrome.top - chrome.bottom;
const LONG = 5300;
const area: Area = [chrome.top, HEIGHT - chrome.bottom];
const content = page(41, WIDTH, LONG);
const strip = (image: Pixels): Strip => toStrip(image, 2);
const at = (y: number, thumb?: [number, number, number]): Strip => strip(scrolled(content, y, HEIGHT, chrome, { of: LONG, thumb }));

/** The way of the thumb for every row of the page. */
const PACE = (VISIBLE - 53) / (LONG - VISIBLE);

describe('how far a scroll bar has moved', () => {
  it('is found for small steps and for large ones, up and down', () => {
    for (const [from, to] of [[0, 300], [300, 2000], [2000, 800], [4000, 0]]) {
      const pull = pullBetween(at(from), at(to), to - from, area)!;
      expect(Math.abs(pull.by - (to - from) * PACE)).toBeLessThanOrEqual(1);
      expect(pull.long).toBe(53);
    }
  });

  it('is found for a dark one as well', () => {
    expect(pullBetween(at(0, [40, 42, 45]), at(1000, [40, 42, 45]), 1000, area)?.by).toBeCloseTo(1000 * PACE, 0);
  });

  it('is unknown if there is none', () => {
    const plain = (y: number): Strip => strip(screen(content, y, HEIGHT, chrome));
    expect(pullBetween(plain(0), plain(300), 300, area)).toBeNull();
    // One that has not moved says nothing.
    expect(pullBetween(at(300), at(300), 0, area)).toBeNull();
  });

  it('is not taken from something that goes along with the page', () => {
    const marked = page(41, WIDTH, LONG);
    fill(marked, WIDTH - 10, 500, 8, 60, [150, 152, 155]);
    const plain = (y: number): Strip => strip(screen(marked, y, HEIGHT, chrome));
    expect(pullBetween(plain(200), plain(300), 100, area)).toBeNull();
    // For any other step, it could be a scroll bar.
    expect(pullBetween(plain(200), plain(300), 20, area)?.by).toBe(-100);
  });

  it('does not say how far the page goes if there is something written beside it', () => {
    // The mark in a table of contents goes from one heading to the next one.
    const marked = (y: number, now: number, entries: number): Strip => {
      const image = blank(480, HEIGHT);
      const inside = screen(content, y, HEIGHT, chrome);
      for (let row = 0; row < HEIGHT; row++) image.data.set(inside.data.subarray(row * WIDTH * 4, (row + 1) * WIDTH * 4), row * 480 * 4);
      fill(image, 380, 100 + now * 30, 3, 26, [30, 110, 220]);
      for (let k = 0; k < entries; k++) line(image, random(k), 392, 106 + k * 30, 70);
      return strip(image);
    };
    expect(pullBetween(marked(0, 0, 6), marked(200, 1, 6), 200, area)).toEqual({ by: 30, long: null });
    expect(pullBetween(marked(0, 0, 0), marked(200, 1, 0), 200, area)).toEqual({ by: 30, long: 26 });
    expect(speaksAgainst({ by: 30, long: null }, 200, area)).toBe(false);
    expect(speaksAgainst({ by: 30, long: 26 }, 200, area)).toBe(true);
    expect(speaksAgainst({ by: 30, long: null }, -200, area)).toBe(true);
  });

  it('is not taken from the end of a label', () => {
    // The column at the right has only gone up a little, and then stays where it is.
    const labelled = (y: number, top: number): Strip => {
      const image = screen(content, y, HEIGHT, chrome);
      fill(image, WIDTH - 90, chrome.top, 90, VISIBLE, [250, 250, 250]);
      fill(image, WIDTH - 60, top, 42, 22, [220, 38, 38]);
      for (let k = 0; k < 4; k++) fill(image, WIDTH - 54 + k * 8, top + 5, 6, 12, [255, 255, 255]);
      return strip(image);
    };
    expect(pullBetween(labelled(0, 480), labelled(200, 330), 200, area)).toBeNull();
    // The line at the edge of a track says nothing.
    const tracked = (y: number): Strip => {
      const image = scrolled(content, y, HEIGHT, chrome, { of: LONG });
      fill(image, WIDTH - 14, chrome.top, 1, VISIBLE, [170, 172, 176]);
      return strip(image);
    };
    expect(pullBetween(tracked(0), tracked(2000), 2000, area)?.by).toBeCloseTo(2000 * PACE, 0);
  });

  it('is not taken from a wide box', () => {
    const boxed = (y: number): Strip => {
      const image = screen(content, y, HEIGHT, chrome);
      fill(image, WIDTH - 60, 100 + y / 10, 60, 80, [150, 152, 155]);
      return strip(image);
    };
    expect(pullBetween(boxed(0), boxed(500), 500, area)).toBeNull();
  });
});
