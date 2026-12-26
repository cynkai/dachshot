import { expect, test } from 'vitest';
import { Sheet, type Side } from '../../src/compare/sheet.ts';
import { Tiles } from '../../src/compare/tiles.ts';
import { blank } from '../pictures.ts';

const side = (width: number, height: number): Side => new Sheet(blank(width, height), blank(1, 1)).before;
/** Squares at these places, eight pixels each. */
function tilesAt(of: Side, ...places: [number, number][]): Tiles<{ name: string }> {
  const tiles = new Tiles<{ name: string }>(of);
  for (const [x, y] of places) tiles.at(y * 8 * of.width + x * 8, () => ({ name: `${x},${y}` }));
  return tiles;
}

test('what is known about a square is the same for all of its pixels', () => {
  const [of, first] = [side(40, 24), { name: 'first' }];
  const tiles = new Tiles<{ name: string }>(of);
  expect(tiles.at(0, () => first)).toBe(first);
  for (const i of [7, 7 * 40, 7 * 40 + 7]) expect(tiles.at(i, () => ({ name: 'another' }))).toBe(first);
  for (const i of [8, 8 * 40, 8 * 40 + 8]) expect(tiles.at(i, () => ({ name: `at ${i}` }))).not.toBe(first);
});

test('squares that touch each other, even at a corner, are one region', () => {
  const regions = tilesAt(side(80, 80), [1, 1], [2, 2], [2, 3], [6, 1]).regions(() => true);
  expect(regions.map(({ squares, box }) => [squares.length, box])).toEqual([[3, { x: 8, y: 8, w: 16, h: 24 }], [1, { x: 48, y: 8, w: 8, h: 8 }]]);
});

test('the last square of a row does not touch the first one of the next row', () => {
  expect(tilesAt(side(80, 80), [9, 1], [0, 2]).regions(() => true)).toHaveLength(2);
});

test('squares at the end of a picture are smaller', () => {
  expect(tilesAt(side(20, 12), [2, 1]).regions(() => true)[0].box).toEqual({ x: 16, y: 8, w: 4, h: 4 });
});

test('only those that fit are in it, and only as long as neighbours are alike', () => {
  const tiles = tilesAt(side(80, 80), [0, 0], [1, 0], [2, 0], [3, 0]);
  expect(tiles.regions(({ name }) => name !== '1,0').map(({ squares }) => squares.length)).toEqual([1, 2]);
  expect(tiles.regions((_, { x }) => x < 24).map(({ squares }) => squares.length)).toEqual([3]);
  expect(tiles.regions(() => true, (p, q) => (p.name < '2') === (q.name < '2')).map(({ squares }) => squares.length)).toEqual([2, 2]);
});

test('a region can be larger than a function takes arguments', () => {
  const of = side(1200, 9600);
  const tiles = new Tiles<{ n: number }>(of);
  for (let y = 0; y < 9600; y += 8) for (let x = 0; x < 1200; x += 8) tiles.at(y * 1200 + x, () => ({ n: 1 }));
  expect(tiles.regions(() => true).map(({ box }) => box)).toEqual([{ x: 0, y: 0, w: 1200, h: 9600 }]);
});
