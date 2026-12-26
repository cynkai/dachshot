type Point = [number, number];

/** Points on an ellipse, from one angle to another one. 0 is on the right, and 90 at the bottom. */
function arc(x: number, y: number, across: number, down: number, from: number, to: number): Point[] {
  const steps = Math.ceil(Math.abs(to - from) / 20);
  return Array.from({ length: steps + 1 }, (_, k) => {
    const angle = ((from + ((to - from) * k) / steps) * Math.PI) / 180;
    return [x + across * Math.cos(angle), y + down * Math.sin(angle)];
  });
}

/** Lines that a pen would draw, 10 wide and 14 high. There is no font here, and all that is needed is ten digits. */
const DIGITS: Point[][][] = [
  [arc(5, 7, 3.8, 6, 0, 360)],
  [[[2.4, 3.2], [5.6, 1], [5.6, 13]]],
  [[...arc(5, 4.7, 3.7, 3.7, -170, 30), [1.2, 13], [9, 13]]],
  [arc(4.7, 4, 3.5, 3, -155, 90), arc(4.7, 9.9, 4, 3.1, -90, 155)],
  [[[7, 13], [7, 1], [1, 9.6], [9.4, 9.6]]],
  [[[8.4, 1], [2.5, 1], [2, 6.4], ...arc(4.9, 9, 3.9, 4, -130, 150)]],
  [arc(5, 9, 3.8, 4, 0, 360), [[7.6, 1.1], [4, 4], [1.5, 7.6]]],
  [[[1.2, 1], [8.9, 1], [4, 13]]],
  [arc(5, 4, 3.2, 3, 0, 360), arc(5, 10, 3.9, 3, 0, 360)],
  [arc(5, 5, 3.8, 4, 0, 360), [[8.5, 6.4], [6, 10], [2.4, 12.9]]],
];
const [WIDE, HIGH, GAP, PEN] = [10, 14, 3, 1.9];

/** How wide a number is. All of them have the same height. */
export const numberWidth = (value: number): number => String(value).length * (WIDE + GAP) - GAP;
export const NUMBER_HEIGHT = HIGH;

/** How much ink there is at a point of a number, from 0 to 1. Pixels are `size` wide. */
export function inkOf(value: number, x: number, y: number, size: number): number {
  const at = Math.floor(x / (WIDE + GAP));
  const digit = DIGITS[Number(String(value)[at])];
  if (!digit) return 0;
  let near = Infinity;
  for (const line of digit) for (let k = 1; k < line.length; k++) near = Math.min(near, distance([x - at * (WIDE + GAP), y], line[k - 1], line[k]));
  return Math.max(0, Math.min(1, (PEN / 2 - near) / size + 0.5));
}

function distance([x, y]: Point, [a, b]: Point, [c, d]: Point): number {
  const [right, down] = [c - a, d - b];
  const share = Math.max(0, Math.min(1, ((x - a) * right + (y - b) * down) / (right ** 2 + down ** 2 || 1)));
  return Math.hypot(x - a - share * right, y - b - share * down);
}
