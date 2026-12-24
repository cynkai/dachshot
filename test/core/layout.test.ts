import { describe, expect, test, vi } from 'vitest';
import { Aligner, grade, type Join } from '../../src/core/layout.ts';
import type { Prepared } from '../../src/core/signature.ts';
import { toStrip } from '../../src/core/strip.ts';
import type { Match, Pixels } from '../../src/core/types.ts';
import { blank, checklist, fill, glass, line, numbered, page, random, screen, withNoise } from '../pictures.ts';

const content = page(31, 320, 6000);
const chrome = { top: 60, bottom: 50 };
const shot = (y: number, clock = 0): Pixels => screen(content, y, 640, { ...chrome, clock });
const align = (shots: Pixels[]) => new Aligner(shots.map((s) => toStrip(s)));

describe('arranging screenshots', () => {
  test('joins a sequence at the right rows', () => {
    const scrolls = [0, 380, 700, 1130, 1500];
    const layout = align(scrolls.map(shot)).arrange();
    expect(layout.order).toEqual([0, 1, 2, 3, 4]);
    expect(layout.joins.map((j) => j.offset)).toEqual([380, 320, 430, 370]);
    expect(layout.joins.every((j) => j.confidence === 'exact')).toBe(true);
  });

  test('does not call a join certain where a page only seems to go on', () => {
    // Ten questions with the same answers. All that tells one from another is its number.
    const questions = blank(360, 10 * 420);
    for (let k = 0; k < 10; k++) {
      line(questions, random(60 + k), 20, k * 420 + 30, 60);
      for (let n = 1; n < 9; n++) line(questions, random(n), 20, k * 420 + 30 + n * 26, 140 + n * 12);
    }
    const joined = (from: number, by: number): Join => align([from, from + by].map((y) => screen(questions, y, 640, chrome))).arrange().joins[0];
    // Two questions further down, or three of them.
    for (const by of [860, 890, 1280, 1310]) expect(joined(0, by).confidence).not.toBe('exact');
    for (const by of [80, 140, 230]) expect(joined(200, by)).toMatchObject({ offset: by, confidence: 'exact' });
  });

  test('asks the scroll bars of two screenshots if they look the same all over', () => {
    // The same long passage is there a second time. On a Mac, the scroll bar is gone soon after somebody has scrolled.
    const text = page(61, 320, 9000);
    text.data.set(text.data.slice(2000 * text.width * 4, 2700 * text.width * 4), 4600 * text.width * 4);
    const shown = (y: number, hasBar: boolean): Pixels => {
      const image = screen(text, y, 640, chrome);
      if (hasBar) fill(image, 311, 62 + Math.round((y / 9000) * 526), 6, 34, [140, 142, 146]);
      return image;
    };
    const joined = (scrolls: number[], bars: boolean[]): Join[] => align(scrolls.map((y, k) => shown(y, bars[k]))).arrange().joins;
    expect(joined([1800, 4600, 7000], [false, true, true])[0]).toMatchObject({ offset: 200, confidence: 'exact' });
    expect(joined([1800, 4600, 7000], [true, true, false])[0]).toMatchObject({ offset: 200, confidence: 'check' });
    expect(joined([4400, 4600, 7000], [true, true, false])[0]).toMatchObject({ offset: 200, confidence: 'exact' });
  });

  test('puts shuffled screenshots back in order', () => {
    const scrolls = [1130, 0, 1500, 700, 380];
    const layout = align(scrolls.map(shot)).arrange();
    expect(layout.order.map((i) => scrolls[i])).toEqual([0, 380, 700, 1130, 1500]);
  });

  test('does so with more screenshots than it compares at first', () => {
    const scrolls = Array.from({ length: 24 }, (_, k) => k * 215 + (k % 3) * 20);
    const shuffled = scrolls.map((_, k) => scrolls[(k * 7) % 24]);
    const layout = align(shuffled.map(shot)).arrange();
    expect(layout.order.map((i) => shuffled[i])).toEqual(scrolls);
    expect(layout.joins.every((j) => j.confidence === 'exact')).toBe(true);
  });

  test('finds out whether any of them belong together without comparing them all', () => {
    // Only the two in the middle are near each other in both ways.
    const shuffled = [3, 8, 0, 11, 5, 9, 10, 6, 1, 2, 7, 4].map((k) => k * 380);
    expect(align(shuffled.map(shot)).isRelated()).toBe(true);
    const others = shuffled.map((_, k) => screen(page(200 + k, 320, 640), 0, 640, { top: 60, bottom: 50, clock: k }));
    expect(align(others).isRelated()).toBe(false);
    // Of a few, all are compared: 0 and 380 are at both ends here.
    expect(align([0, 1140, 2280, 380].map(shot)).isRelated()).toBe(true);
  });

  test('gives unrelated screenshots up soon, and keeps all of them in the given order', () => {
    const others = Array.from({ length: 20 }, (_, k) => screen(page(300 + k, 320, 640), 0, 640, { top: 60, bottom: 50, clock: k }));
    const aligner = align(others);
    const match = vi.spyOn(aligner, 'match');
    const layout = aligner.arrange();
    expect(layout.order).toEqual(others.map((_, k) => k));
    expect(layout.joins.every((j) => j.confidence === 'none')).toBe(true);
    const compared = new Set(match.mock.calls.map(([a, b]) => `${Math.min(a, b)} ${Math.max(a, b)}`));
    expect(compared.size).toBeLessThan((20 * 19) / 2 - 50);
  });

  test('finds overlaps that are too small to be certain, in any order, and asks for a look', () => {
    // 530 rows of 640 are content, so that 30 of them are shared.
    const scrolls = [1500, 0, 2500, 500, 2000, 1000];
    const layout = align(scrolls.map(shot)).arrange();
    expect(layout.order.map((i) => scrolls[i])).toEqual([0, 500, 1000, 1500, 2000, 2500]);
    expect(layout.joins.map((j) => j.offset)).toEqual([500, 500, 500, 500, 500]);
    expect(layout.joins.every((j) => j.confidence === 'check')).toBe(true);
  });

  test('says so when a part of the page is missing', () => {
    const layout = align([0, 380, 2000, 2350].map(shot)).arrange();
    expect(layout.order).toEqual([0, 1, 2, 3]);
    expect(layout.joins.map((j) => j.confidence)).toEqual(['exact', 'none', 'exact']);
  });

  test('leaves out a screenshot that was taken twice', () => {
    const layout = align([0, 380, 380, 760].map(shot)).arrange();
    expect(layout.duplicates).toHaveLength(1);
    expect(layout.joins.map((j) => j.offset)).toEqual([380, 380]);
  });

  test('leaves it out as well when there is nothing else to compare it with', () => {
    // The clock went on in the meantime.
    for (const shots of [
      [shot(500), shot(500)],
      [shot(500, 1), shot(500, 2), shot(500, 3)],
    ]) {
      const layout = align(shots).arrange();
      expect(layout.order).toEqual([0]);
      expect(layout.duplicates).toHaveLength(shots.length - 1);
    }
  });

  test('keeps screens apart that look the same but for a small number', () => {
    // Scrolled by whole entries, so that everything else on them is in the same place.
    const list = numbered(390, 25);
    for (const scrolls of [
      [0, 360],
      [0, 240, 600],
      [0, 360, 720, 960, 1320],
    ]) {
      const layout = align(scrolls.map((y, k) => screen(list, y, 844, { top: 80, bottom: 60, clock: k }))).arrange();
      expect(layout.duplicates).toEqual([]);
      expect(layout.order).toEqual(scrolls.map((_, k) => k));
      expect(layout.joins.map((j) => j.offset)).toEqual(scrolls.slice(1).map((y, k) => y - scrolls[k]));
      expect(layout.joins.every((j) => j.confidence !== 'none')).toBe(true);
    }
  });

  test('does not take short lines on a wide screen for a clock in a bar', () => {
    // Comments in the middle of the screen: a name, a date, and hardly more than a word.
    const comments = blank(1200, 3000);
    for (let k = 0; k * 150 < 2900; k++) {
      fill(comments, 420, 20 + k * 150, 48, 48, [80 + ((k * 53) % 120), 90, 160]);
      line(comments, random(k), 480, 24 + k * 150, 60 + ((k * 37) % 50));
      line(comments, random(100 + k), 480, 46 + k * 150, 80, 12, [130, 130, 130]);
      // One comment on every screenshot is a long one.
      line(comments, random(200 + k), 420, 90 + k * 150, [2, 5, 8].includes(k) ? 700 : 50 + ((k * 71) % 160));
    }
    const aligner = align([0, 440, 880].map((y) => screen(comments, y, 720)));
    for (const { top, bottom } of aligner.bars) expect(Math.max(top, bottom)).toBeLessThan(40);
    const { joins } = aligner.arrange();
    expect(joins.map((j) => [j.offset, j.confidence])).toEqual([[440, 'exact'], [440, 'exact']]);
  });

  test('goes on from a picture that is long already', () => {
    const typing = { top: 60, bottom: 280, keyboard: true };
    const next = screen(content, 1240, 640, typing);
    const long = screen(content, 0, 1800, { ...typing, clock: 1 });
    long.data.set(next.data.subarray(360 * 320 * 4), 1520 * 320 * 4);
    const aligner = align([long, next]);
    // Both have the same bars at their ends, however far apart those are.
    for (const { top, bottom } of aligner.bars) expect([Math.round(top / 10), Math.round(bottom / 10)]).toEqual([6, 28]);
    const { order, joins } = aligner.arrange();
    expect(order).toEqual([0, 1]);
    expect(joins).toMatchObject([{ offset: 1240, confidence: 'exact' }]);
    expect(joins[0].seam).toBeLessThanOrEqual(1520);
  });

  test('knows a keyboard that is open on some of them only', () => {
    const typing = (y: number, open: boolean): Pixels => screen(content, y, 640, { ...chrome, bottom: open ? 280 : 50, keyboard: open });
    const scrolls = [0, 250, 390, 640, 780];
    const aligner = align(scrolls.map((y, k) => typing(y, k === 1 || k === 3)));
    expect(aligner.bars.map((b) => Math.round(b.bottom / 10) * 10)).toEqual([50, 280, 50, 280, 50]);
    const layout = aligner.arrange();
    expect(layout.order).toEqual([0, 1, 2, 3, 4]);
    expect(layout.joins.map((j) => j.offset)).toEqual([250, 140, 250, 140]);
    expect(layout.joins.every((j) => j.confidence === 'exact')).toBe(true);
    // Nothing of the keyboard may be left between two screenshots.
    for (const { upper, seam } of layout.joins) expect(seam).toBeLessThanOrEqual(640 - aligner.bars[upper].bottom);
  });

  test('takes nothing for a bar that only happens to be in the same place', () => {
    // Both screens end with the same line of text above the bar, as chats with the same name do.
    const shot = (y: number, clock: number): Pixels => {
      const image = screen(content, y, 640, { ...chrome, clock });
      fill(image, 0, 556, 320, 34, [255, 255, 255]);
      line(image, random(41), 16, 568, 120);
      return image;
    };
    const [a, b, c] = [shot(0, 1), screen(content, 380, 640, chrome), shot(700, 2)];
    // The bar itself has 50 rows, and a few empty ones above it do no harm. The text starts at 72.
    for (const { bottom } of align([a, b, c]).bars) expect(bottom).toBeLessThanOrEqual(60);
  });

  test('asks for a look when only a single one shows a keyboard', () => {
    const scrolls = [0, 380, 520, 900];
    const layout = align(scrolls.map((y, k) => screen(content, y, 640, { ...chrome, bottom: k === 1 ? 280 : 50, keyboard: k === 1 }))).arrange();
    expect(layout.order).toEqual([0, 1, 2, 3]);
    expect(layout.joins.map((j) => j.offset)).toEqual([380, 140, 380]);
    expect(layout.joins.map((j) => j.confidence)).toEqual(['exact', 'check', 'exact']);
    expect(layout.joins[1].seam).toBeLessThanOrEqual(640 - 280);
  });

  test('is not confused by content that shows through a bar', () => {
    // Every other one shares nothing but what lies below the bars, and that looks different every time.
    const scrolls = [0, 260, 520, 780, 1040];
    const layout = align(scrolls.map((y, k) => glass(screen(content, y, 640, { clock: k }), 90, 80))).arrange();
    expect(layout.order).toEqual([0, 1, 2, 3, 4]);
    expect(layout.joins.map((j) => j.offset)).toEqual([260, 260, 260, 260]);
    for (const { offset, seam } of layout.joins) {
      expect(seam).toBeGreaterThanOrEqual(offset + 90);
      expect(seam).toBeLessThanOrEqual(640 - 80);
    }
  });

  test('is not put off by a message that comes in from another app', () => {
    const tall = (y: number): Pixels => screen(content, y, 1200, chrome);
    const notified = tall(900);
    fill(notified, 8, 62, 304, 150, [250, 250, 252]);
    for (const n of [0, 1, 2, 3, 4, 5]) line(notified, random(60 + n), 20, 70 + n * 23, 280);
    // The first and the third one share just the rows over which the message lies.
    const { order, joins } = align([tall(0), tall(500), notified, tall(1360)]).arrange();
    expect(order).toEqual([0, 1, 2, 3]);
    expect(joins.map((j) => j.offset)).toEqual([500, 400, 460]);
    expect(joins.map((j) => j.confidence)).toEqual(['exact', 'exact', 'exact']);
    // The third one comes into view below it.
    expect(joins[1].seam - joins[1].offset).toBeGreaterThanOrEqual(212);
  });

  test('is never certain because of a message that is there twice', () => {
    // The first screenshot ends with the message with which the second one begins, and nothing else is the same.
    const shot = (own: number, repeated: number[]): Pixels => {
      const image = blank(320, 640, [232, 236, 240]);
      const message = (seed: number, y: number): void => {
        fill(image, 20, y, 280, 104, [255, 255, 255]);
        for (const k of [0, 1, 2, 3]) line(image, random(seed + k), 32, y + 10 + k * 22, 256);
      };
      for (let k = 0; k < 5; k++) message(repeated.includes(k) ? 900 : own + k * 10, 66 + k * 114);
      fill(image, 0, 0, 320, 60, [250, 250, 250]);
      line(image, random(77), 110, 30, 100);
      return image;
    };
    const joins = align([shot(1000, [1, 4]), shot(2000, [0])]).arrange().joins;
    expect(joins.map((j) => j.confidence)).not.toContain('exact');
    // Said only once, the same overlap would be believed.
    expect(align([shot(1000, [4]), shot(2000, [0])]).arrange().joins.map((j) => j.confidence)).toEqual(['exact']);
  });

  test('is never certain because of two short answers that are given more than once', () => {
    const chat = blank(320, 6000, [186, 206, 222]);
    const say = (y: number, x: number, wide: number, seed: number): void => {
      fill(chat, x, y, wide, 36, [255, 255, 255]);
      line(chat, random(seed), x + 12, y + 11, wide - 24);
    };
    // Every time, one of them says "lol" and the other one "ok". But then, somebody else goes on.
    const [first, second] = [20, 91];
    for (let k = 0; k < 130; k++) {
      const answer = [first, second].includes(k) ? 0 : [first + 1, second + 1].includes(k) ? 1 : -1;
      if (answer >= 0) say(k * 46, [20, 170][answer], [110, 130][answer], 900 + answer);
      else say(k * 46, k % 3 ? 20 : 110, 190, k);
    }
    // They are at the end of one screenshot, and at the start of the other one. Of what comes next, `more` rows can be seen.
    const visible = 640 - chrome.top - chrome.bottom;
    const joinsWith = (more: number): Join[] => align([(first + 2) * 46 + more - visible, second * 46 - 4, 3321].map((y) => screen(chat, y, 640, chrome))).arrange().joins;
    expect(joinsWith(0).map((j) => j.confidence)).toContain('exact');
    for (const more of [12, 24, 30]) expect(joinsWith(more).map((j) => j.confidence)).not.toContain('exact');
  });

  test('is never certain because two messages begin with the same picture and name', () => {
    // At the end of the first screenshot and at the start of the second one, Mina begins to write something. She does so once more further down.
    const chat = (own: number, starts: number[], said = 0): Pixels => {
      const image = blank(320, 640);
      for (let y = 8, n = 0; y < 640; y += 22, n++) if (!starts.some((s) => y > s - 24 && y < s + 94 + said * 30)) line(image, random(own + n), 14, y, 290);
      for (const y of starts) {
        fill(image, 12, y, 84, 84, [90, 60, 160]);
        for (const n of [0, 1, 2, 3, 4]) line(image, random(500 + n), 14, y + 3 + n * 15, 80, 12, [250, 240, 200]);
        for (const n of [0, 1]) line(image, random(510 + n), 108, y + n * 22, 200);
        fill(image, 108, y + 44, 200, 50, [215, 220, 230]);
        for (let n = 0; n < said; n++) line(image, random(520 + n), 14, y + 100 + n * 26, 260);
      }
      return withNoise(image, own, 6);
    };
    const { joins } = align([chat(1000, [546]), chat(2000, [0, 455])]).arrange();
    expect(joins.map((j) => j.confidence)).toEqual(['check']);
    // If what she writes can be seen as well, there is no reason to doubt it.
    expect(align([chat(1000, [470], 3), chat(2000, [0], 3)]).arrange().joins.map((j) => j.confidence)).toEqual(['exact']);
  });

  describe('if somebody has posted the same photo twice', () => {
    /** The photo begins at a row, and is 170 rows high. Everything else is text. */
    const feed = (own: number, at: number, below = own + 500): Pixels => {
      const image = blank(320, 640);
      for (let y = at - 30, n = 0; y > 0; y -= 26, n++) line(image, random(own + n), 14, y, 180 + ((n * 37) % 100));
      const rand = random(900);
      for (let k = 0; k < 260; k++) fill(image, 14 + rand() * 260, at + rand() * 140, 10 + rand() * 32, 6 + rand() * 24, [rand() * 255, rand() * 255, rand() * 255]);
      for (let y = at + 190, n = 0; y < 640; y += 26, n++) line(image, random(below + n), 14, y, 180 + ((n * 53) % 100));
      return image;
    };
    const joins = (shots: Pixels[]): string[] => align(shots).arrange().joins.map((j) => j.confidence);

    test('is not certain if there is nothing else to see', () => {
      expect(joins([feed(1000, 450), feed(2000, 4)])).toEqual(['check']);
    });

    test('is not certain if something else is written below it', () => {
      expect(joins([feed(1000, 340), feed(2000, 4)])).not.toContain('exact');
    });

    test('is certain if the text around it is the same', () => {
      expect(joins([feed(1000, 340, 3000), feed(2000, 4, 3000)])).toEqual(['exact']);
    });
  });

  test('wants a clearer fit where every line looks like the next one, and where there is little to see', () => {
    const image = (repetition: number): Prepared => ({ repetition, strip: { rows: 640 } }) as Prepared;
    const sure = (runPurity: number, repetition: number, rows = 320): boolean => {
      const best: Match = { offset: 200, from: 260, to: 260 + rows, evidence: 3000, purity: runPurity, identical: 0.2, score: 3000, runPurity, runScore: 3000, stray: 0 };
      return grade({ best, others: [] }, image(repetition), image(0.3), false) === 'exact';
    };
    expect(sure(0.95, 0.5)).toBe(true);
    // A screenshot that fits itself nearly as well a few lines further down proves nothing.
    expect(sure(0.97, 0.95)).toBe(false);
    expect(sure(0.99, 0.95)).toBe(true);
    // Two lines of a table can be nearly the same by chance.
    expect(sure(0.9, 0.6, 56)).toBe(false);
    expect(sure(0.99, 0.6, 56)).toBe(true);
  });

  describe('with a scroll bar', () => {
    const [WIDTH, HEIGHT] = [480, 700];
    const VISIBLE = HEIGHT - 110;
    /** What a computer shows of a page. The thumb is as tall as it would be for a page of `length` rows. */
    const scrolled = (show: Pixels, y: number, length = show.height): Pixels => {
      const image = blank(WIDTH, HEIGHT);
      const inside = screen(show, y, HEIGHT, chrome);
      for (let row = 0; row < HEIGHT; row++) image.data.set(inside.data.subarray(row * show.width * 4, (row + 1) * show.width * 4), row * WIDTH * 4);
      fill(image, WIDTH - 16, chrome.top, 16, VISIBLE, [241, 241, 241]);
      const tall = Math.max(30, Math.round((VISIBLE * VISIBLE) / length));
      fill(image, WIDTH - 13, chrome.top + Math.round((y / (length - VISIBLE)) * (VISIBLE - tall)), 10, tall, [170, 172, 176]);
      return image;
    };
    const offsetsOf = ({ joins }: { joins: { confidence: string; offset: number }[] }) => joins.map(({ confidence, offset }) => (confidence === 'none' ? 'gap' : offset));

    test('puts a list in which every line says the same in order, with a gap where something is missing', () => {
      const list = checklist(3, WIDTH - 16, 260);
      const scrolls = [6100, 900, 1290, 6480, 520];
      const layout = align(scrolls.map((y) => scrolled(list, y))).arrange();
      expect(layout.order.map((i) => scrolls[i])).toEqual([520, 900, 1290, 6100, 6480]);
      expect(offsetsOf(layout)).toEqual([380, 390, 'gap', 380]);
      const lost = 6100 - 1290 - VISIBLE;
      expect(Math.abs(layout.joins[2].missing! - lost)).toBeLessThan(lost * 0.05);
      expect(layout.joins[1].missing).toBeUndefined();
      // Without the scroll bar, nobody could tell.
      const plain = align(scrolls.map((y) => screen(list, y, HEIGHT, chrome))).arrange();
      expect(offsetsOf(plain)).not.toEqual([380, 390, 'gap', 380]);
    });

    test('knows the order of screenshots that have nothing in common', () => {
      const text = page(44, WIDTH - 16, 9000);
      const scrolls = [5200, 300, 7900, 2500];
      const layout = align(scrolls.map((y) => scrolled(text, y))).arrange();
      expect(layout.order.map((i) => scrolls[i])).toEqual([300, 2500, 5200, 7900]);
      expect(layout.joins.map((j) => [j.confidence, j.missing])).toEqual([['none', undefined], ['none', undefined], ['none', undefined]]);
    });

    test('makes a good guess if nothing is certain, and asks for a look', () => {
      const list = checklist(3, WIDTH - 16, 260);
      // Only two lines are on both of the last two.
      const scrolls = [2000, 1600, 2000 + VISIBLE - 88];
      const layout = align(scrolls.map((y) => scrolled(list, y))).arrange();
      expect(layout.order).toEqual([1, 0, 2]);
      expect(offsetsOf(layout)).toEqual([400, VISIBLE - 88]);
      expect(layout.joins.map((j) => j.confidence)).toEqual(['check', 'check']);
    });

    test('is as certain as ever on a very long page, where the thumb hardly moves', () => {
      const text = page(44, WIDTH - 16, 6000);
      const scrolls = [1900, 0, 1140, 380, 1520, 760, 4200, 3820];
      const layout = align(scrolls.map((y) => scrolled(text, y, 150_000))).arrange();
      expect(layout.order.map((i) => scrolls[i])).toEqual([0, 380, 760, 1140, 1520, 1900, 3820, 4200]);
      expect(layout.joins.map((j) => j.confidence)).toEqual(['exact', 'exact', 'exact', 'exact', 'exact', 'none', 'exact']);
    });

    test('leaves nothing out between two that seem to continue each other', () => {
      const text = page(71, WIDTH - 16, 6000);
      // The first one ends with the same two lines with which the last one begins.
      text.data.set(text.data.slice((600 + VISIBLE - 44) * text.width * 4, (600 + VISIBLE) * text.width * 4), 5000 * text.width * 4);
      const scrolls = [600, 5000, 2500];
      const layout = align(scrolls.map((y) => scrolled(text, y, 150_000))).arrange();
      expect(layout.order.map((i) => scrolls[i])).toEqual([600, 2500, 5000]);
      expect(layout.joins.map((j) => j.confidence)).toEqual(['none', 'none']);
      // Without the scroll bar, they do belong together.
      expect(align(scrolls.map((y) => screen(text, y, HEIGHT, chrome))).arrange().joins.map((j) => j.confidence)).toContain('check');
    });

    test('does not mind several screenshots of the same place', () => {
      const text = page(44, WIDTH - 16, 5000);
      const scrolls = [4410, 1000, 4410, 2600, 600, 4410];
      const layout = align(scrolls.map((y) => scrolled(text, y))).arrange();
      expect(layout.order.map((i) => scrolls[i])).toEqual([600, 1000, 2600, 4410]);
      expect(offsetsOf(layout)).toEqual([400, 'gap', 'gap']);
      expect(layout.duplicates).toHaveLength(2);
    });

    test('is not certain of anything that it cannot measure', () => {
      const list = checklist(3, WIDTH - 16, 260);
      const layout = align([4000, 1000].map((y) => scrolled(list, y))).arrange();
      expect(layout.order).toEqual([1, 0]);
      expect(layout.joins.map((j) => j.confidence)).not.toContain('exact');
    });

    test('does not mix two pages that are just as long', () => {
      const [one, two] = [page(51, WIDTH - 16, 7000), page(52, WIDTH - 16, 7000)];
      const shots = [[two, 1500], [two, 1100], [one, 1700], [one, 1300], [one, 900]] as [Pixels, number][];
      const layout = align(shots.map(([show, y]) => scrolled(show, y))).arrange();
      expect(layout.order).toEqual([1, 0, 4, 3, 2]);
      expect(offsetsOf(layout)).toEqual([400, 'gap', 400, 400]);
    });

    test('asks for a look where the scroll bar says something else than the page', () => {
      // The same long passage is there a second time, much further down. On its own, it would be a proof.
      const text = page(61, WIDTH - 16, 9000);
      text.data.set(text.data.slice(2000 * text.width * 4, 2700 * text.width * 4), 4600 * text.width * 4);
      const scrolls = [4600, 1040, 1800, 1420];
      const layout = align(scrolls.map((y) => scrolled(text, y))).arrange();
      expect(layout.order.map((i) => scrolls[i])).toEqual([1040, 1420, 1800, 4600]);
      expect(layout.joins.map((j) => j.confidence)).toEqual(['exact', 'exact', 'check']);
      expect(align([1800, 4600].map((y) => screen(text, y, HEIGHT, chrome))).arrange().joins.map((j) => j.confidence)).toEqual(['exact']);
    });

    test('asks for a look if it goes the other way on the only two screenshots', () => {
      // The second one ends with what the first one begins with. So it seems to belong above it, but the scroll bar has gone down.
      const text = page(61, WIDTH - 16, 9000);
      text.data.set(text.data.slice(2000 * text.width * 4, 2300 * text.width * 4), 4600 * text.width * 4);
      const end = 4900 - VISIBLE;
      expect(align([2000, end].map((y) => screen(text, y, HEIGHT, chrome))).arrange().joins.map((j) => j.confidence)).toEqual(['exact']);
      for (const scrolls of [[2000, end], [end, 2000]]) expect(align(scrolls.map((y) => scrolled(text, y))).arrange().joins.map((j) => j.confidence)).not.toContain('exact');
    });

    test('asks for a look where it says something else than somebody who has watched the page', () => {
      const text = page(61, WIDTH - 16, 9000);
      text.data.set(text.data.slice(2000 * text.width * 4, 2700 * text.width * 4), 4600 * text.width * 4);
      const strips = [1040, 1420, 1800, 4600].map((y) => toStrip(scrolled(text, y)));
      const watched = (rows: number): Join[] => new Aligner(strips, undefined, false, [null, null, { stretch: 'a', y: 0 }, { stretch: 'a', y: rows }]).arrange().joins;
      expect(watched(200).map((j) => [j.offset, j.confidence])).toEqual([[380, 'exact'], [380, 'exact'], [200, 'check']]);
      // The two alone do not tell how far the page goes with it, but this would be too far.
      expect(new Aligner(strips.slice(2), undefined, false, [{ stretch: 'a', y: 0 }, { stretch: 'a', y: 200 }]).arrange().joins.map((j) => [j.offset, j.confidence])).toEqual([[200, 'check']]);
    });

    test('asks for a look where only all of them together tell that somebody is a little off', () => {
      // The same few lines are there again and again, and whoever has watched the page has missed some of them.
      const text = page(62, WIDTH - 16, 9000);
      const lines = text.data.slice(2000 * text.width * 4, 2200 * text.width * 4);
      for (const y of [2200, 2400, 2600, 2800]) text.data.set(lines, y * text.width * 4);
      const strips = [1040, 1420, 1800, 2300].map((y) => toStrip(scrolled(text, y)));
      const joins = (from: number, rows: number): Join[] => new Aligner(strips.slice(from), undefined, false, [null, null, { stretch: 'a', y: 0 }, { stretch: 'a', y: rows }].slice(from)).arrange().joins;
      expect(joins(0, 300).map((j) => [j.offset, j.confidence])).toEqual([[380, 'exact'], [380, 'exact'], [300, 'check']]);
      expect(joins(0, 500).map((j) => [j.offset, j.confidence])).toEqual([[380, 'exact'], [380, 'exact'], [500, 'exact']]);
      // The two alone do not.
      expect(joins(2, 300).map((j) => [j.offset, j.confidence])).toEqual([[300, 'exact']]);
    });

    test('does not take the mark in a table of contents for one', () => {
      // Beside the page, there is a line that goes from one heading to the next one.
      const contents = (y: number, at: number): Pixels => {
        const image = blank(WIDTH, HEIGHT);
        const inside = screen(page(63, 330, 4000), y, HEIGHT, chrome);
        for (let row = 0; row < HEIGHT; row++) image.data.set(inside.data.subarray(row * 330 * 4, (row + 1) * 330 * 4), row * WIDTH * 4);
        for (let k = 0; k < 9; k++) line(image, random(400 + k), 362, 90 + k * 30, 90);
        fill(image, 350, 82 + at * 30, 3, 28, [30, 110, 220]);
        return image;
      };
      for (const [at, by] of [[1, 160], [2, 220], [4, 300]]) expect(align([contents(500, 1), contents(500 + by, 1 + at)]).arrange().joins.map((j) => [j.offset, j.confidence])).toEqual([[by, 'exact']]);
    });

    test('does not believe a scroll bar that says something else than the page', () => {
      // Something goes down while the page is scrolled up.
      const scrolls = [900, 520, 140];
      const shots = scrolls.map((y, k) => {
        const image = screen(content, y, 640, chrome);
        fill(image, 314, 100 + k * 90, 6, 60, [120, 120, 122]);
        return image;
      });
      const layout = align(shots).arrange();
      expect(layout.order).toEqual([2, 1, 0]);
      expect(layout.joins.map((j) => j.confidence)).toEqual(['exact', 'exact']);
    });
  });

  test('handles nothing at all and a single screenshot', () => {
    expect(align([]).arrange()).toMatchObject({ order: [], joins: [], duplicates: [] });
    expect(align([shot(0)]).arrange()).toMatchObject({ order: [0], joins: [], duplicates: [] });
  });

  test('keeps a floating button out of the seams', () => {
    const button = (image: Pixels): Pixels => {
      fill(image, 250, 500, 50, 50, [20, 90, 220]);
      return image;
    };
    const layout = align([0, 300, 620, 930].map((y) => button(shot(y)))).arrange();
    expect(layout.joins.map((j) => j.offset)).toEqual([300, 320, 310]);
    // The button sits at rows 500-550 of every screenshot. Above the seam the upper image is shown, below it the lower one.
    for (const j of layout.joins) {
      expect(j.seam).toBeLessThanOrEqual(500);
      expect(j.seam - j.offset).toBeLessThanOrEqual(500);
    }
  });
});

describe('joining by hand', () => {
  const aligner = align([0, 380, 700].map(shot));

  test('a seam always lies inside the shared part', () => {
    for (const offset of [100, 380, 500, 638]) {
      const { seam } = aligner.join(0, 1, offset);
      expect(seam).toBeGreaterThanOrEqual(offset);
      expect(seam).toBeLessThanOrEqual(640);
    }
  });

  test('only the detected offset is called exact', () => {
    expect(aligner.join(0, 1, 380).confidence).toBe('exact');
    expect(aligner.join(0, 1, 381).confidence).toBe('check');
    expect(aligner.join(0, 1, 300).confidence).toBe('check');
    expect(aligner.join(0, 1, 300).alternatives[0]).toBe(380);
  });

  test('looks up the offset of new neighbours', () => {
    expect(aligner.stitch([0, 1], ['auto'])).toMatchObject([{ upper: 0, lower: 1, offset: 380, confidence: 'exact' }]);
    // The first and the third screenshot do not overlap, and the second is not above the first.
    expect(aligner.stitch([0, 2], ['auto'])[0].confidence).toBe('none');
    expect(aligner.stitch([1, 0], ['auto'])[0].confidence).toBe('none');
    expect(aligner.stitch([0, 1, 2], [380, null]).map((j) => j.confidence)).toEqual(['exact', 'none']);
  });

  test('keeping two images apart shows both of them completely', () => {
    const { bars } = aligner;
    const join = aligner.apart(0, 2);
    expect(join).toMatchObject({ confidence: 'none', seam: 640 - bars[0].bottom, offset: 640 - bars[0].bottom - bars[2].top });
  });
});
