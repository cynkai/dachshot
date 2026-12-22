import { describe, expect, test } from 'vitest';
import { type Found, People } from '../../src/core/people.ts';
import type { Pixels } from '../../src/core/types.ts';
import { blank, fill, line, type Rgb, random } from '../pictures.ts';

const COLORS: Rgb[] = [[200, 90, 70], [70, 130, 200], [150, 70, 190]];
/** Who speaks at which row. */
const SPEAKERS: [who: number, y: number][] = [[0, 20], [1, 130], [0, 260], [2, 370], [1, 480], [0, 610]];

interface Look {
  /** Draws the names above the messages. */
  names?: boolean;
  /** Puts something behind every name that is different every time. */
  time?: boolean;
  own?: boolean;
}

/** A chat 400 pixels wide, with pictures of 40 pixels at the left. */
function chat(seed: number, { names = true, time = false, own = false }: Look = {}): Pixels {
  const image = blank(400, 740, [232, 238, 242]);
  const rand = random(seed);
  for (const [who, y] of SPEAKERS) {
    fill(image, 12, y, 40, 40, COLORS[who]);
    line(image, random(900 + who), 25, y + 11, 24, 16, [255, 255, 255]);
    if (names) line(image, random(500 + who), 62, y + 1, 52, 12, [70, 84, 96]);
    if (time) line(image, rand, 122, y + 1, 50, 12, [120, 130, 140]);
    const top = names ? y + 18 : y;
    const w = 120 + rand() * 120;
    fill(image, 60, top, w, 34, [255, 255, 255]);
    line(image, rand, 72, top + 10, w - 26, 14);
    if (own) {
      fill(image, 348, y + 60, 40, 40, [90, 160, 90]);
      line(image, random(77), 361, y + 71, 24, 16, [255, 255, 255]);
    }
  }
  return image;
}

function find(shots: Pixels[], from?: number, to?: number): Found[] {
  const people = new People(shots[0].width);
  for (const shot of shots) people.look(shot);
  shots.forEach((shot, k) => people.add(k, shot, from, to));
  return people.groups();
}

const rows = (places: Found['faces']): number[] => places.map((p) => p.rect.y).sort((a, b) => a - b);

describe('finding the people in a chat', () => {
  test('groups pictures and names by person', () => {
    const found = find([chat(1), chat(2)]);
    expect(found).toHaveLength(3);
    expect(found.map((p) => [p.faces.length, p.names.length])).toEqual([[6, 6], [4, 4], [2, 2]]);
    for (const { x, y, w, h } of found[0].faces.map((p) => p.rect)) {
      expect(Math.abs(x - 12) + Math.abs(w - 40) + Math.abs(h - 40)).toBeLessThanOrEqual(6);
      expect(SPEAKERS.some(([, at]) => Math.abs(at - y) <= 2)).toBe(true);
    }
    // The name is covered as a whole, and the message below it is not touched.
    for (const { rect } of found[0].names) {
      expect(rect.x).toBeLessThanOrEqual(62);
      expect(rect.x + rect.w).toBeGreaterThanOrEqual(104);
      expect(SPEAKERS.some(([, at]) => rect.y >= at - 3 && rect.y + rect.h <= at + 18)).toBe(true);
    }
    expect(found.map((p) => p.tone.map((v) => Math.round(v / 40)))).not.toContainEqual([6, 6, 6]);
  });

  test('takes no message for a name', () => {
    const found = find([chat(3, { names: false }), chat(4, { names: false })]);
    expect(found.map((p) => p.faces.length)).toEqual([6, 4, 2]);
    expect(found.flatMap((p) => p.names)).toEqual([]);
  });

  test('knows where a name ends when a time follows', () => {
    const [first] = find([chat(5, { time: true }), chat(6, { time: true })]);
    expect(first.names).toHaveLength(6);
    for (const { rect } of first.names) {
      expect(rect.x + rect.w).toBeGreaterThanOrEqual(104);
      expect(rect.x + rect.w).toBeLessThan(126);
    }
  });

  test('finds the picture of the owner at the right edge', () => {
    const found = find([chat(7, { own: true })]);
    expect(found).toHaveLength(4);
    expect(found[3].faces.every((p) => p.rect.x > 340)).toBe(true);
    expect(found[3].faces).toHaveLength(6);
  });

  test('is not fooled by outlines or by an empty screen', () => {
    const wall = blank(400, 740, [239, 231, 221]);
    for (let y = 20; y < 700; y += 90) {
      fill(wall, 12, y, 40, 40, [205, 195, 180]);
      fill(wall, 15, y + 3, 34, 34, [239, 231, 221]);
    }
    expect(find([wall, wall])).toEqual([]);
    expect(find([blank(400, 740)])).toEqual([]);
  });

  test('recognises somebody whose picture is almost half below a bar', () => {
    const shots = [chat(8), chat(9)];
    // The upper bar ends within the picture at row 130, the lower one starts within the one at row 610.
    for (const shot of shots) {
      fill(shot, 0, 0, 400, 146, [250, 250, 250]);
      fill(shot, 0, 632, 400, 108, [250, 250, 250]);
    }
    const found = find(shots, 146, 632);
    expect(found.map((p) => rows(p.faces).map((y) => Math.round(y / 10) * 10))).toEqual([[260, 260, 610, 610], [370, 370], [130, 130, 480, 480]]);
    for (const y of rows(found.flatMap((p) => p.faces))) expect(SPEAKERS.some(([, at]) => Math.abs(at - y) <= 3)).toBe(true);
  });

  test('takes nothing wide for a picture, even if a bar covers its upper half', () => {
    const shot = chat(10);
    fill(shot, 12, 100, 180, 72, [180, 140, 90]);
    fill(shot, 0, 0, 400, 146, [250, 250, 250]);
    expect(rows(find([shot, chat(11)], 146, 700)[1].faces)).not.toContain(expect.closeTo(130, -1));
    expect(find([shot, chat(11)], 146, 700).flatMap((p) => p.faces).filter((f) => f.image === 0 && f.rect.y < 200)).toEqual([]);
  });

  test('only looks between the bars', () => {
    const found = find([chat(8), chat(9)], 100, 460);
    expect(rows(found.flatMap((p) => p.faces)).every((y) => y > 100 && y < 440)).toBe(true);
    expect(found.reduce((n, p) => n + p.faces.length, 0)).toBe(6);
  });
});
