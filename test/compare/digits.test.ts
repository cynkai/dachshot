import { expect, test } from 'vitest';
import { inkOf, NUMBER_HEIGHT, numberWidth } from '../../src/compare/digits.ts';

/** A number as rows of dots. */
const drawn = (value: number, size = 1): string[] => Array.from({ length: NUMBER_HEIGHT / size }, (_, y) => Array.from({ length: Math.ceil(numberWidth(value) / size) }, (_, x) => (inkOf(value, (x + 0.5) * size, (y + 0.5) * size, size) > 0.5 ? '#' : '.')).join(''));
const DIGITS = Array.from({ length: 10 }, (_, k) => k);

test('a number is as wide as its digits and the gaps between them', () => {
  expect([1, 10, 100].map(numberWidth)).toEqual([10, 23, 36]);
});

test('no digit looks like another one', () => {
  const all = DIGITS.map((digit) => drawn(digit).join('\n'));
  for (const [k, p] of all.entries()) for (const q of all.slice(k + 1)) expect([...p].filter((dot, i) => dot !== q[i]).length).toBeGreaterThan(6);
});

test('every digit is as high as the others and stays in its box', () => {
  for (const digit of DIGITS) {
    const rows = drawn(digit);
    expect(rows.slice(0, 2).join('')).toContain('#');
    expect(rows.slice(-2).join('')).toContain('#');
    for (const [x, y] of [[-3, 7], [12, 7], [5, -3], [5, 17]]) expect(inkOf(digit, x, y, 1)).toBe(0);
  }
});

test('digits of a longer number are drawn one after another', () => {
  const [one, two, both] = [drawn(1), drawn(2), drawn(12)];
  expect(both.map((row) => row.slice(0, 10))).toEqual(one);
  expect(both.map((row) => row.slice(13))).toEqual(two);
  expect(both.every((row) => row.slice(10, 13) === '...')).toBe(true);
});

test('with more pixels, there is more to see, not more ink', () => {
  const share = (rows: string[]): number => rows.join('').split('#').length / rows.join('').length;
  for (const digit of DIGITS) expect(Math.abs(share(drawn(digit, 0.5)) - share(drawn(digit)))).toBeLessThan(0.08);
});
