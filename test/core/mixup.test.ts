import { describe, expect, it } from 'vitest';
import { verify } from '../../src/core/align.ts';
import { Aligner } from '../../src/core/layout.ts';
import { isMixedUp } from '../../src/core/mixup.ts';
import { toStrip } from '../../src/core/strip.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill, line, numbered, page, random, screen, withNoise } from '../pictures.ts';

const [WIDTH, HEIGHT] = [360, 640];
const chrome = { top: 60, bottom: 50 };
const bars = { top: 60, bottom: 50, softTop: 60, softBottom: 50 };

/** Whether the first two screenshots are mixed up at a distance. All of them tell what stays in its place. */
function judge(shots: Pixels[], offset: number): boolean {
  const { images } = new Aligner(shots.map((shot) => toStrip(shot)));
  return isMixedUp(images[0], images[1], verify(images[0], images[1], offset, bars), { bars, all: images });
}

describe('two places that look alike', () => {
  const list = numbered(WIDTH, 40);
  const at = (y: number): Pixels => screen(list, y, HEIGHT, chrome);

  it('are told apart by a number', () => {
    // All entries are 120 rows apart, so 2330 rows further down looks like 50 or 170.
    expect(judge([at(0), at(2330)], 50)).toBe(true);
    expect(judge([at(0), at(2330)], 170)).toBe(true);
    expect(judge([at(2330), at(240)], -50)).toBe(true);
  });

  it('are told apart if some screenshots were taken after scrolling by whole lines', () => {
    const others = [600, 1010, 1200, 1475, 1700, 1930, 3090, 3650].map(at);
    expect(judge([at(0), at(2330), ...others], 50)).toBe(true);
    expect(judge([at(120), at(170), ...others], 50)).toBe(false);
  });

  it('are told apart if what seems to stay in its place only does so because of whole lines', () => {
    const high = 40;
    // A number that begins alike for many lines, one of three names, and an amount that hardly changes.
    const table = blank(WIDTH, 200 * high);
    for (let k = 0, y = 12; k < 200; k++, y += high) {
      const name = [0, 1, 1, 2, 0, 0, 0, 1, 2, 2, 0][k % 11];
      line(table, random(31 + Math.floor(k / 40)), 10, y, 80);
      line(table, random(100 + (k % 10)), 94, y, 12);
      line(table, random(300 + name), 130, y, 60 + name * 20);
      line(table, random(900 + Math.floor(k / 40)), 260, y, 60);
      fill(table, 0, y + high - 13, WIDTH, 1, [225, 225, 230]);
    }
    const shown = (y: number): Pixels => screen(table, y, HEIGHT, chrome);
    const far = 11 * high * 5 + 90;
    const others = [far + 2 * high, 5010, 3333].map(shown);
    expect(judge([shown(0), shown(far), ...others], 90)).toBe(true);
    expect(judge([shown(0), shown(90), ...others], 90)).toBe(false);
  });

  it('are told apart by the first line on which they do not agree', () => {
    // The answers are always the same. Only what is above and below them says which question it is. Of a line that is
    // only just near enough, all of it counts.
    for (const above of [26, 38]) {
      const questions = blank(WIDTH, 8 * 500);
      for (let k = 0; k < 8; k++) {
        line(questions, random(60 + k), 20, k * 500 + 200 - above, 200);
        for (let n = 0; n < 8; n++) line(questions, random(n), 20, k * 500 + 200 + n * 26, 140 + n * 12);
      }
      const shown = (y: number): Pixels => screen(questions, y, HEIGHT, chrome);
      const { images } = new Aligner([shown(0), shown(1540)].map((shot) => toStrip(shot)));
      const match = verify(images[0], images[1], 40, bars);
      // The question is not among the lines that agree.
      expect(match.from).toBeGreaterThan(chrome.top + 200 - above + 14);
      expect(isMixedUp(images[0], images[1], match, { bars, all: images })).toBe(true);
      expect(judge([shown(0), shown(40)], 40)).toBe(false);
    }
  });

  it('are told apart by what is written in only one of them', () => {
    // A calendar: every day has the same hours, but not the same meetings.
    const [hour, day] = [54, 24 * 54];
    for (const wide of [60, 230]) {
      const calendar = blank(WIDTH, 5 * day);
      for (let k = 0; k < 5 * 24; k++) {
        line(calendar, random(200 + (k % 24)), 12, k * hour + 8, 34);
        fill(calendar, 0, (k + 1) * hour - 1, WIDTH, 1, [225, 225, 230]);
      }
      for (const [n, at] of [[1, 10], [2, 12], [4, 11]]) line(calendar, random(n), 60, (n * 24 + at) * hour + 8, wide);
      const shown = (y: number): Pixels => screen(calendar, y, HEIGHT, chrome);
      // Two or three days later, at the same time.
      expect(judge([shown(6 * hour), shown(2 * day + 7 * hour + 10)], hour + 10)).toBe(true);
      expect(judge([shown(day + 6 * hour), shown(3 * day + 6 * hour + 30)], 30)).toBe(true);
      expect(judge([shown(day + 6 * hour), shown(day + 7 * hour)], hour)).toBe(false);
    }
  });

  it('are nothing to worry about where the page really goes on', () => {
    for (const by of [40, 130, 250, 300]) expect(judge([at(120), at(120 + by)], by)).toBe(false);
  });

  it('are told apart in a lossy copy as well', () => {
    const noisy = [at(0), at(2330), at(170)].map((shot, k) => withNoise(shot, k, 9));
    expect(judge([noisy[0], noisy[1]], 170)).toBe(true);
    expect(judge([noisy[0], noisy[2]], 170)).toBe(false);
  });

  it('are not mistaken for pale letters in a lossy copy', () => {
    const content = page(23, WIDTH, 3000);
    for (let k = 0; k < 40; k++) line(content, random(700 + k), 20, k * 75 + 40, 300, 14, [228, 228, 232]);
    for (const [k, by] of [90, 130, 170, 210].entries()) {
      const noisy = [0, by].map((y, n) => withNoise(screen(content, y, HEIGHT, chrome), 10 * k + n, 12));
      expect(judge(noisy, by)).toBe(false);
    }
  });

  it('are not mistaken for something that floats above the page', () => {
    const content = page(23, WIDTH, 3000);
    const floating = (y: number): Pixels => {
      const shot = screen(content, y, HEIGHT, chrome);
      fill(shot, WIDTH - 76, 440, 56, 56, [30, 110, 220]);
      line(shot, random(3), WIDTH - 66, 460, 40, 14, [255, 255, 255]);
      return shot;
    };
    // Of only two screenshots, nobody can tell that the button is one.
    for (const by of [90, 200, 300]) expect(judge([floating(0), floating(by), floating(700), floating(1100)], by)).toBe(false);
  });

  it('are not mistaken for a keyboard or a bar that only some of them show', () => {
    const content = page(23, WIDTH, 3000);
    const typing = (y: number, isOpen: boolean): Pixels => {
      const shot = screen(content, y, HEIGHT, isOpen ? { ...chrome, bottom: 280, keyboard: true } : chrome);
      // Above the keys, there is room for words that could be meant.
      if (isOpen) fill(shot, 0, 360, WIDTH, 48, [226, 228, 232]);
      return shot;
    };
    for (const by of [90, 140, 200]) expect(judge([typing(0, true), typing(by, false), typing(700, true), typing(1100, false), typing(1500, false)], by)).toBe(false);
    const browsing = (y: number, hasBar: boolean): Pixels => {
      const shot = screen(content, y, HEIGHT, chrome);
      if (hasBar) fill(shot, 0, 538, WIDTH, 52, [246, 246, 248]);
      return shot;
    };
    for (const y of [0, 20, 40]) expect(judge([browsing(y, true), browsing(y + 90, false)], 90)).toBe(false);
    // Above a colored page, most of the picture can be as white as the bar above the keys.
    const colored = blank(WIDTH, 3000, [185, 205, 221]);
    for (let k = 0; k < 110; k++) line(colored, random(800 + k), 20, k * 27, 200 + (k % 5) * 20);
    const writing = (y: number, isOpen: boolean): Pixels => {
      const shot = screen(colored, y, HEIGHT, isOpen ? { ...chrome, bottom: 340 } : chrome);
      if (isOpen) fill(shot, 0, 252, WIDTH, 48, [250, 250, 250]);
      return shot;
    };
    for (const y of [0, 6, 12, 18, 24]) expect(judge([writing(y, true), writing(y + 90, false), writing(700, true), writing(1100, false)], 90)).toBe(false);
  });

  it('are only looked for where the page scrolls', () => {
    // There is a menu beside it, and no other screenshot that would tell that it stays where it is.
    const content = page(23, WIDTH, 3000);
    const [first, second] = [0, 90].map((y) => {
      const shot = screen(content, y, HEIGHT, chrome);
      fill(shot, 0, chrome.top, 90, HEIGHT - chrome.top - chrome.bottom, [244, 245, 247]);
      for (let k = 0; k < 9; k++) line(shot, random(500 + k), 12, 90 + k * 54, 60);
      return toStrip(shot);
    });
    const { images } = new Aligner([first, second]);
    const match = verify(images[0], images[1], 90, bars);
    expect(isMixedUp(images[0], images[1], match, { bars, content: [90, 348], all: [] })).toBe(false);
    expect(isMixedUp(images[0], images[1], match, { bars, all: [] })).toBe(true);
  });

  it('are not mistaken for a chat with a wallpaper', () => {
    // Bubbles above something that stays where it is.
    const chat = blank(WIDTH, 3000, [0, 0, 0]);
    const rand = random(12);
    for (let y = 10, k = 0; y < 2950; k++) {
      const [high, wide] = [40 + Math.floor(rand() * 3) * 22, 140 + rand() * 120];
      const x = k % 2 ? WIDTH - wide - 12 : 12;
      fill(chat, x, y, wide, high, k % 2 ? [217, 253, 211] : [255, 255, 255]);
      for (let n = 14; n < high - 14; n += 22) line(chat, rand, x + 10, y + n, wide - 20);
      y += high + 14;
    }
    const shown = (y: number): Pixels => {
      const shot = screen(chat, y, HEIGHT, chrome);
      const paper = blank(WIDTH, HEIGHT, [229, 220, 203]);
      const spots = random(5);
      for (let k = 0; k < 90; k++) line(paper, spots, spots() * (WIDTH - 40), spots() * HEIGHT, 34, 18, [198, 180, 148]);
      for (let i = chrome.top * WIDTH * 4; i < (HEIGHT - chrome.bottom) * WIDTH * 4; i += 4) if (shot.data[i] + shot.data[i + 1] + shot.data[i + 2] === 0) shot.data.set(paper.data.subarray(i, i + 4), i);
      return shot;
    };
    const shots = [0, 250, 510, 790, 1100].map(shown);
    expect(judge(shots, 250)).toBe(false);
    expect(judge(shots.slice(1), 260)).toBe(false);
    // Of only two, one can hide with a bubble what the other one shows.
    for (const [y, by] of [[0, 250], [250, 260], [510, 280], [790, 310], [40, 200], [900, 170], [1300, 230], [1700, 290]]) expect(judge([shown(y), shown(y + by)], by)).toBe(false);
  });
});
