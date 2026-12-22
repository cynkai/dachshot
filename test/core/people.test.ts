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

/**
 * The same for an app that shows the picture beside the last of several messages in a row, and the
 * name above the first one. Every entry is a person and how many messages they send.
 */
function runs(seed: number, list: [who: number, messages: number][], top = 20, height = 740): Pixels {
  const image = blank(400, height, [250, 250, 250]);
  const rand = random(seed);
  let y = top;
  for (const [who, messages] of list) {
    // Wide enough for more than one word.
    line(image, random(500 + who), 74, y, 84, 11, [130, 130, 136]);
    y += 16;
    for (let k = 0; k < messages; k++, y += 40) {
      const w = 120 + rand() * 120;
      fill(image, 60, y, w, 36, [226, 226, 230]);
      line(image, rand, 74, y + 10, w - 28, 16, [20, 20, 24]);
    }
    fill(image, 12, y - 40, 36, 36, COLORS[who]);
    line(image, random(900 + who), 23, y - 31, 22, 15, [255, 255, 255]);
    y += 14;
  }
  return image;
}

function find(shots: Pixels[], from?: number, to?: number, starts: number[] = []): Found[] {
  const people = new People(shots[0].width);
  for (const shot of shots) people.look(shot, from, to);
  shots.forEach((shot, k) => people.add(k, shot, from, to, starts[k]));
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

  test('finds names above the first of several messages', () => {
    const found = find([runs(1, [[0, 1], [1, 3], [2, 2], [0, 2], [1, 1]]), runs(2, [[2, 3], [0, 1], [1, 2], [2, 1]])]);
    expect(found.map((p) => [p.faces.length, p.names.length])).toEqual([[3, 3], [3, 3], [3, 3]]);
    for (const { rect } of found.flatMap((p) => p.names)) {
      // All words, and nothing of the message below them.
      expect(rect.x).toBeLessThanOrEqual(74);
      expect(rect.x + rect.w).toBeGreaterThanOrEqual(147);
      expect(rect.x + rect.w).toBeLessThan(170);
      expect(rect.h).toBeLessThan(19);
    }
  });

  test('knows names by the way they are written if nobody speaks twice', () => {
    const found = find([runs(3, [[0, 2], [1, 1], [2, 3]])]);
    expect(found.map((p) => p.names.length)).toEqual([1, 1, 1]);
    const alone = find([chat(3)].map((shot) => ({ ...shot, height: 250, data: shot.data.slice(0, 250 * 400 * 4) })));
    expect(alone.map((p) => p.names.length)).toEqual([1, 1]);
  });

  test('needs only one screenshot on which everybody speaks once', () => {
    // The rows from 120 to 480: person 1, person 0 and person 2.
    const part = (shot: Pixels): Pixels => ({ width: 400, height: 360, data: shot.data.slice(120 * 1600, 480 * 1600) });
    const names = find([part(chat(21))]).map((p) => p.names);
    expect(names.map((list) => list.length)).toEqual([1, 1, 1]);
    expect(rows(names.flat())).toEqual([expect.closeTo(10, -1), expect.closeTo(140, -1), expect.closeTo(250, -1)]);
    // Without names, the messages stand where the names would be.
    expect(find([part(chat(21, { names: false }))]).flatMap((p) => p.names)).toEqual([]);
  });

  test('does not take two messages for a name that begin with the same word', () => {
    const shot = runs(10, [[0, 1], [1, 2], [0, 1]]);
    // Both messages of person 0 begin alike, and in another size than the names above them.
    for (const y of [36, 216]) line(shot, random(3), 74, y + 10, 40, 16, [20, 20, 24]);
    const names = find([shot]).map((p) => p.names);
    expect(names.map((list) => list.length)).toEqual([2, 1]);
    expect(names.flat().every(({ rect }) => rect.h < 19)).toBe(true);
  });

  test('finds a name whose picture is below the bar', () => {
    const shots = [runs(4, [[0, 1], [1, 2], [0, 2], [1, 3]]), runs(5, [[1, 1], [0, 2]])];
    // The last picture of the first one starts at row 406.
    const second = find(shots, 0, 400)[1];
    expect(second.faces.filter(({ image }) => image === 0)).toHaveLength(1);
    expect(rows(second.names.filter(({ image }) => image === 0))).toEqual([expect.closeTo(90, -1), expect.closeTo(310, -1)]);
  });

  test('does not take a message for a name because it is on two screenshots', () => {
    // Everybody speaks once. The second screenshot begins 60 rows further down.
    const whole = runs(7, [[0, 2], [1, 1], [2, 2]], 90, 800);
    const shots = [0, 60].map((y) => ({ width: 400, height: 740, data: whole.data.slice(y * 1600, (y + 740) * 1600) }));
    const names = find(shots, 0, 740, [0, 60]).map((p) => p.names);
    expect(names.map((list) => list.length)).toEqual([2, 2, 2]);
    // Names are written smaller than messages.
    expect(names.flat().every(({ rect }) => rect.h < 19)).toBe(true);
  });

  test('finds pictures that all touch a drawing on the wallpaper', () => {
    const shots = [chat(15), chat(16)];
    for (const shot of shots) {
      // Thin lines from the edge of the screen across all of them.
      for (let y = 0; y < 740; y += 26) for (let x = 6; x < 60; x += 2) if (shot.data[(y * 400 + x) * 4 + 2] > 240) fill(shot, x, y, 2, 2, [205, 200, 190]);
      for (const x of [8, 30, 54]) for (let y = 0; y < 740; y += 2) if (shot.data[(y * 400 + x) * 4 + 2] > 240) fill(shot, x, y, 2, 2, [205, 200, 190]);
    }
    expect(find(shots).map((p) => p.faces.length).sort()).toEqual(find([chat(15), chat(16)]).map((p) => p.faces.length).sort());
  });

  describe('hides what a bar leaves', () => {
    /** Draws bars over both ends of a screen, each with a line along its edge. */
    const between = (shot: Pixels, from: number, to: number): Pixels => {
      fill(shot, 0, 0, 400, from, [250, 250, 250]);
      fill(shot, 0, from - 1, 400, 1, [200, 202, 206]);
      fill(shot, 0, to, 400, 740 - to, [250, 250, 250]);
      fill(shot, 0, to, 400, 1, [200, 202, 206]);
      return shot;
    };
    const covers = (places: Found['names'], image: number, x: number, right: number, y: number, bottom: number): boolean => places.some((p) => p.image === image && p.rect.x <= x && p.rect.x + p.rect.w >= right && p.rect.y <= y && p.rect.y + p.rect.h >= bottom);

    test('of a picture and of the name beside it, at both ends', () => {
      // The first one is at row 20 with the name on the rows from 21 to 33, the last one at row 610.
      const found = find([1, 2, 3].map((seed) => between(chat(seed), 26, 621)), 26, 621);
      const [names, faces] = [found.flatMap((p) => p.names), found.flatMap((p) => p.faces)];
      for (const image of [0, 1, 2]) {
        expect(covers(names, image, 62, 105, 26, 32), `name at the top of ${image}`).toBe(true);
        expect(covers(names, image, 62, 105, 612, 621), `name at the bottom of ${image}`).toBe(true);
        expect(covers(faces, image, 12, 52, 611, 621), `picture at the bottom of ${image}`).toBe(true);
      }
      // Nothing is painted over the bars because of that.
      expect([...names, ...faces].every(({ rect }) => rect.y >= 25 && rect.y + rect.h <= 622)).toBe(true);
      expect(found).toHaveLength(3);
    });

    test('of a name above messages that are below the bar', () => {
      // The name of the last one is on the rows from 360 to 371.
      const shots = [8, 9].map((seed) => between(runs(seed, [[0, 2], [1, 1], [2, 3], [1, 2]], 30), 20, 368));
      const names = find(shots, 20, 368).flatMap((p) => p.names);
      expect([0, 1].map((image) => covers(names, image, 74, 146, 361, 368))).toEqual([true, true]);
    });
  });

  test('knows whether a line belongs to a bar or stands between two people', () => {
    const people = new People(400);
    const shot = chat(22);
    people.look(shot, 0, 740);
    // The last picture is on the rows from 610 to 650.
    expect([595, 630, 660].map((row) => people.isAnybodyBelow(shot, row))).toEqual([true, true, false]);
  });

  test('is not misled by a picture in the title bar', () => {
    const shots = [chat(12), chat(13), chat(14)];
    for (const shot of shots) {
      fill(shot, 0, 0, 400, 100, [250, 250, 250]);
      fill(shot, 40, 50, 40, 40, [30, 140, 160]);
    }
    const found = find(shots, 100, 740);
    expect(found.flatMap((p) => p.faces).every(({ rect }) => rect.x < 20 && rect.y > 100)).toBe(true);
    expect(found.reduce((n, p) => n + p.names.length, 0)).toBe(15);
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
    expect(found.map((p) => rows(p.faces).map((y) => Math.round(y / 10) * 10))).toEqual([[260, 260, 610, 610], [370, 370], [150, 150, 480, 480]]);
    // Of the first picture and of the last one, only what the bars leave is hidden.
    for (const { rect } of found.flatMap((p) => p.faces)) {
      const [, at] = SPEAKERS.find(([, y]) => Math.abs(y + 40 - rect.y - rect.h) <= 3 || Math.abs(y - rect.y) <= 3)!;
      expect(Math.abs(rect.y - Math.max(at, 146))).toBeLessThanOrEqual(3);
      expect(Math.abs(rect.y + rect.h - Math.min(at + 40, 632))).toBeLessThanOrEqual(3);
    }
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

describe('finding people below an article', () => {
  interface Person {
    who: number;
    x: number;
    y: number;
    size: number;
  }
  const DARK: Rgb = [28, 30, 36];
  const GREY: Rgb = [150, 154, 160];

  interface Style {
    /** Which picture somebody has. Without one, it is as if it stood in front of the page. */
    isWhite?: boolean;
    /** Draws a line from one picture to the next. */
    linked?: boolean;
    ground?: Rgb;
    /** The colour of the second line beside a picture. */
    second?: Rgb;
  }

  /** Comments with a name, a date below or behind it, and a text that begins below the picture. */
  function comments(seed: number, width: number, height: number, list: Person[], { isWhite = false, linked = false, ground = [255, 255, 255], second = GREY }: Style = {}): Pixels {
    const image = blank(width, height, ground);
    const rand = random(seed);
    for (const { who, x, y, size } of list) {
      fill(image, x - 14, y - 12, 420, 128, [255, 255, 255]);
      if (linked) fill(image, x + size / 2 - 1, y - 30, 2, 30, [225, 228, 232]);
      // Everybody has another picture, and nobody writes twice.
      const color = [90 + ((who * 61) % 130), 80 + ((who * 97) % 120), 90 + ((who * 37) % 140)] as Rgb;
      if (isWhite) for (const [dx, dy, w, h] of [[8, 1, 20, 14], [4, 14, 28, 16], [10, 30, 16, 9]]) fill(image, x + (dx * size) / 40, y + (dy * size) / 40, (w * size) / 40, (h * size) / 40, color);
      else fill(image, x, y, size, size, color);
      if (!isWhite) line(image, random(900 + who), x + size / 2 - 7, y + size / 2 - 8, 24, 16, [255, 255, 255]);
      line(image, random(500 + who), x + size + 14, y + 2, 78 + ((who * 23) % 60), 14, DARK);
      line(image, rand, x + size + 14, y + 23, 90, 11, second);
      for (const k of [0, 1]) line(image, rand, x, y + size + 14 + k * 22, 200 + rand() * 180, 14, DARK);
    }
    return image;
  }

  const look = (image: Pixels, phone = 400): Found[] => {
    const people = new People(phone);
    people.look(image, 0, image.height, 0);
    people.add(0, image, 0, image.height, 0);
    return people.groups();
  };
  const isCovered = (places: Found['faces'], x: number, y: number, w: number, h: number): boolean => places.some(({ rect }) => rect.x <= x + 2 && rect.y <= y + 2 && rect.x + rect.w >= x + w - 2 && rect.y + rect.h >= y + h - 2);

  const expectAll = (found: Found[], list: Person[]): void => {
    const [faces, names] = [found.flatMap((p) => p.faces), found.flatMap((p) => p.names)];
    for (const { who, x, y, size } of list) {
      expect(isCovered(faces, x, y, size, size), `the picture of ${who}`).toBe(true);
      expect(isCovered(names, x + size + 14, y + 2, 56 + ((who * 23) % 60), 11), `the name of ${who}`).toBe(true);
    }
    expect(faces).toHaveLength(list.length);
    // Nothing of what they say is hidden.
    for (const { rect } of names) expect(list.some(({ y, size }) => rect.y >= y - 6 && rect.y + rect.h <= y + size + 12)).toBe(true);
  };

  test('finds them in the middle of a wide screen, and answers further to the right', () => {
    const list: Person[] = [[1, 330, 40], [2, 362, 190], [3, 362, 340], [4, 394, 490], [5, 330, 640]].map(([who, x, y]) => ({ who, x, y, size: 32 }));
    expectAll(look(comments(31, 1200, 790, list, { linked: true })), list);
  });

  test('knows those who have a larger picture than the others', () => {
    const list: Person[] = [[1, 330, 40, 44], [2, 380, 190, 30], [3, 380, 340, 30], [4, 380, 490, 30]].map(([who, x, y, size]) => ({ who, x, y, size }));
    expectAll(look(comments(32, 1200, 640, list)), list);
  });

  test('is not misled by a sign on a picture or a note above a name', () => {
    const list: Person[] = [[1, 330, 40], [2, 330, 190], [3, 330, 340]].map(([who, x, y]) => ({ who, x, y, size: 40 }));
    const image = comments(41, 1200, 480, list);
    fill(image, 330 + 33, 40 + 33, 10, 10, [240, 180, 40]);
    line(image, random(41), 330 + 72, 190 - 14, 120, 11, GREY);
    line(image, random(42), 330 + 80, 340 - 14, 150, 11, GREY);
    const found = look(image);
    const [faces, names] = [found.flatMap((p) => p.faces), found.flatMap((p) => p.names)];
    for (const { who, x, y } of list) {
      expect(isCovered(faces, x, y, 40, 40), `the picture of ${who}`).toBe(true);
      expect(isCovered(names, x + 54, y + 2, 56 + ((who * 23) % 60), 11), `the name of ${who}`).toBe(true);
    }
    // The note can say who has passed the message on.
    expect(isCovered(names, 330 + 72, 190 - 13, 110, 8)).toBe(true);
  });

  test('finds all of a name that is further up than the others, because there is a date below it', () => {
    const image = blank(480, 760);
    const rand = random(43);
    const list = [0, 1, 2, 3, 4].map((k) => ({ y: 40 + k * 140, name: k === 3 ? 2 : 13 }));
    for (const [k, { y, name }] of list.entries()) {
      fill(image, 40, y, 40, 40, [90 + ((k * 61) % 130), 80 + ((k * 97) % 120), 200]);
      line(image, random(900 + k), 53, y + 12, 24, 16, [255, 255, 255]);
      line(image, random(500 + k), 94, y + name, 100, 14, DARK);
      if (k === 3) line(image, rand, 94, y + 24, 80, 11, GREY);
      for (const n of [0, 1]) line(image, rand, 40, y + 58 + n * 22, 200 + rand() * 180, 14, DARK);
    }
    const names = look(image).flatMap((p) => p.names);
    for (const { y, name } of list) expect(isCovered(names, 94, y + name, 80, 12), `the name at ${y}`).toBe(true);
  });

  test('finds them on cards that have another colour than the page', () => {
    const list: Person[] = [[1, 40, 40], [2, 40, 190], [3, 40, 340], [4, 40, 490]].map(([who, x, y]) => ({ who, x, y, size: 36 }));
    expectAll(look(comments(33, 480, 640, list, { ground: [226, 232, 229] })), list);
  });

  test('finds them on a card if the page beside it has more than one colour', () => {
    const list: Person[] = [[1, 40, 40], [2, 40, 190], [3, 40, 340], [4, 40, 490]].map(([who, x, y]) => ({ who, x, y, size: 40 }));
    const image = comments(44, 480, 640, list);
    fill(image, 0, 0, 26, 300, [214, 208, 240]);
    expectAll(look(image), list);
  });

  test('covers all of a picture that has the colour of the page around it', () => {
    const list: Person[] = [[1, 40, 40], [2, 40, 190], [3, 40, 340], [4, 40, 490]].map(([who, x, y]) => ({ who, x, y, size: 40 }));
    const found = look(comments(34, 480, 640, list, { isWhite: true }));
    const [faces, names] = [found.flatMap((p) => p.faces), found.flatMap((p) => p.names)];
    for (const { who, x, y } of list) {
      expect(isCovered(faces, x + 4, y + 1, 28, 38), `the picture of ${who}`).toBe(true);
      expect(isCovered(names, x + 54, y + 2, 56 + ((who * 23) % 60), 11), `the name of ${who}`).toBe(true);
    }
  });

  test('hides a second name that is written like everything else', () => {
    const list: Person[] = [[1, 40, 40], [2, 40, 190], [3, 40, 340], [4, 40, 490]].map(([who, x, y]) => ({ who, x, y, size: 40 }));
    const names = look(comments(36, 480, 640, list, { second: DARK })).flatMap((p) => p.names);
    for (const { who, x, y } of list) expect(isCovered(names, x + 54, y + 23, 76, 8), `the second name of ${who}`).toBe(true);
    for (const { rect } of names) expect(list.some(({ y, size }) => rect.y >= y - 6 && rect.y + rect.h <= y + size)).toBe(true);
  });

  test('finds a small picture on a white square among others', () => {
    const list: Person[] = [[1, 40, 40], [2, 40, 190], [3, 40, 340], [4, 40, 490]].map(([who, x, y]) => ({ who, x, y, size: 40 }));
    const image = comments(37, 480, 640, list);
    // Something round with two wings. Below it, the square is empty.
    fill(image, 40, 190, 40, 40, [255, 255, 255]);
    for (const [x, y, w, h] of [[53, 197, 14, 18], [44, 194, 9, 5], [67, 194, 9, 5]]) fill(image, x, y, w, h, [130, 90, 220]);
    const found = look(image);
    expect(isCovered(found.flatMap((p) => p.faces), 44, 194, 32, 21)).toBe(true);
    expect(isCovered(found.flatMap((p) => p.names), 94, 192, 90, 11)).toBe(true);
  });

  test('finds those in front of a white page if only one other picture fills its square', () => {
    const list: Person[] = [[1, 40, 40], [2, 40, 190], [3, 40, 340]].map(([who, x, y]) => ({ who, x, y, size: 40 }));
    const image = comments(45, 480, 480, list, { isWhite: true });
    fill(image, 40, 190, 40, 40, [190, 80, 120]);
    line(image, random(902), 53, 202, 24, 16, [255, 255, 255]);
    // A quote with a smaller picture. There are more of them than of the others.
    for (const { y } of list) {
      fill(image, 26, y + 50, 420, 34, [246, 246, 246]);
      fill(image, 52, y + 56, 20, 20, [60, 130, 110]);
      line(image, random(y), 98, y + 60, 90, 12, DARK);
    }
    const faces = look(image).flatMap((p) => p.faces);
    for (const { who, x, y } of list) expect(isCovered(faces, x + 4, y + 1, 28, 38), `the picture of ${who}`).toBe(true);
  });

  test('finds two people if there is nobody else', () => {
    const list: Person[] = [[1, 20, 40], [2, 20, 240]].map(([who, x, y]) => ({ who, x, y, size: 40 }));
    const image = comments(46, 480, 400, list);
    // One of the two has something behind it. So nothing but the size and the place is the same.
    fill(image, 14, 234, 6, 52, [222, 226, 230]);
    expect(look(image).flatMap((p) => p.faces)).toHaveLength(2);
  });

  test('finds every picture once, whatever is below it', () => {
    const list: Person[] = [[1, 40, 40], [2, 40, 190], [3, 40, 340], [4, 40, 490]].map(([who, x, y]) => ({ who, x, y, size: 40 }));
    const image = comments(38, 480, 640, list);
    for (const { x, y } of list) {
      fill(image, x, y + 41, 420, 40, [255, 255, 255]);
      fill(image, x, y + 50, 120, 18, [222, 224, 228]);
      line(image, random(y), x + 6, y + 53, 104, 12, DARK);
    }
    const faces = look(image).flatMap((p) => p.faces);
    expect(rows(faces).map((y) => Math.round(y / 10))).toEqual([4, 19, 34, 49]);
  });

  describe('if the picture stays in view for as long as the message', () => {
    /** Long messages beside the pictures. Three screenshots show how the page moves below a bar. */
    const [SIZE, BAR, STUCK] = [40, 50, 62];
    const list = [40, 700, 1080].map((y, k) => ({ who: k + 1, y, lines: [26, 12, 20][k] }));
    const starts = [0, 330, 660];
    const shots = starts.map((start) => {
      const image = blank(480, 640);
      const rand = random(40);
      for (const { who, y, lines } of list) {
        const top = Math.min(Math.max(y - start, STUCK), y - start + 40 + lines * 24 - SIZE);
        fill(image, 40, top, SIZE, SIZE, [90 + ((who * 61) % 130), 80 + ((who * 97) % 120), 200]);
        line(image, random(900 + who), 53, top + 12, 24, 16, [255, 255, 255]);
        line(image, random(500 + who), 94, y - start + 3, 90, 14, [30, 110, 190]);
        for (let k = 0; k < lines; k++) line(image, rand, 94, y - start + 30 + k * 24, 220 + rand() * 120, 14, DARK);
      }
      fill(image, 0, 0, 480, BAR, [30, 110, 120]);
      return image;
    });

    test('hides the picture wherever it is, but no line of the message', () => {
      const people = new People(400);
      shots.forEach((shot, k) => people.look(shot, BAR, 640, starts[k]));
      shots.forEach((shot, k) => people.add(k, shot, BAR, 640, starts[k]));
      const found = people.groups();
      for (const k of [0, 1, 2]) expect(isCovered(found.flatMap((p) => p.faces).filter(({ image }) => image === k), 40, STUCK, SIZE, SIZE), `the picture at the top of ${k}`).toBe(true);
      const names = found.flatMap((p) => p.names).map(({ image, rect }) => rect.y + rect.h / 2 + starts[image]);
      for (const { y } of list.slice(1)) expect(names.some((at) => Math.abs(at - y - 10) < 6), `the name at ${y}`).toBe(true);
      for (const at of names) expect(list.some(({ y }) => Math.abs(at - y - 10) < 6), `something at ${at}`).toBe(true);
    });
  });

  test('takes neither an emoji nor a drawing for a person', () => {
    const image = blank(400, 700, [236, 240, 244]);
    const rand = random(35);
    for (let k = 0; k < 8; k++) {
      const y = 20 + k * 84;
      fill(image, 60, y, 300, 64, [255, 255, 255]);
      // As high as the line, and as close to it as the next word.
      fill(image, 74, y + 8, 20, 20, [250, 200, 60]);
      line(image, rand, 99, y + 10, 220, 16);
      line(image, rand, 74, y + 38, 260, 16);
      // A ring on the wallpaper, beside every other line.
      if (k % 2) for (const [dx, dy, w, h] of [[0, 0, 30, 2], [0, 28, 30, 2], [0, 0, 2, 30], [28, 0, 2, 30]]) fill(image, 14 + dx, y + 12 + dy, w, h, [200, 208, 216]);
    }
    expect(look(image)).toEqual([]);
  });
});
