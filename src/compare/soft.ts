import { isNear, NEXT, type Side, TOLERANCE } from './sheet.ts';

/** Pictures are not only moved but made larger, so everything in them is a little different. That goes for this share of the contrast. */
const HALF = 0.65;
/** Contrasts up to this are hardly there. */
const FAINT = 12;
/** Colours that are further apart than this are not the same place of a picture. */
const SOFT = 24;

/** Whether two pixels can be the same place of a picture that was drawn again in another size. */
export function isRedrawn(p: Side, q: Side, x: number, y: number, u: number, v: number): boolean {
  if (isSoftAlong(p, q, x, y, u, v, 1, 0) || isSoftAlong(p, q, x, y, u, v, 0, 1)) return true;
  if (!isNear(p.px[y * p.width + x], q.px[v * q.width + u], SOFT)) return false;
  return NEXT.some(([c, r]) => isSoftAlong(p, q, x, y, u + c, v + r, 1, 0) || isSoftAlong(p, q, x, y, u + c, v + r, 0, 1));
}

/** The same, but only in one direction. */
function isSoftAlong(p: Side, q: Side, x: number, y: number, u: number, v: number, right: number, down: number): boolean {
  for (let k = 0; k < 24; k += 8) {
    let [low, high, sum, most] = [255, 0, 0, 0];
    for (let n = -3; n <= 3; n++) {
      const [px, py, qx, qy] = [x + n * right, y + n * down, u + n * right, v + n * down];
      if (px < 0 || py < 0 || px >= p.width || py >= p.height || qx < 0 || qy < 0 || qx >= q.width || qy >= q.height) continue;
      const [a, b] = [(p.px[py * p.width + px] >> k) & 255, (q.px[qy * q.width + qx] >> k) & 255];
      low = Math.min(low, a, b);
      high = Math.max(high, a, b);
      if (Math.abs(n) > 2) continue;
      sum += a - b;
      most = Math.max(most, Math.abs(a - b));
    }
    const range = high - low;
    if (most > TOLERANCE && Math.abs(sum) > Math.min(range * HALF + 5 * TOLERANCE, Math.max(range * 0.95, FAINT))) return false;
  }
  return true;
}

/** How far two colours are apart. */
export function apart(p: number, q: number): number {
  return Math.max(...[0, 8, 16].map((k) => Math.abs(((p >> k) & 255) - ((q >> k) & 255))));
}

/** How long a straight line has to be, on the page, not to be a part of a letter. */
export const LINE = 20;

/** Whether a pixel is one of so many in a row that are exactly the same. */
export function isLong({ px, width, height }: Side, x: number, y: number, right: number, down: number, length: number): boolean {
  const own = px[y * width + x];
  let n = 1;
  for (let sign = -1; sign <= 1; sign += 2) for (let k = sign; n < length; k += sign, n++) {
    const [c, r] = [x + k * right, y + k * down];
    if (c < 0 || r < 0 || c >= width || r >= height || px[r * width + c] !== own) break;
  }
  return n >= length;
}

/** How many rows above and below a pixel the areas are that it lies between, and how different they are. */
const BEYOND = 5;
const DISTINCT = 24;

/** Whether two pixels lie between the same two areas with different colours, but not on a straight line. Where two hills of a picture meet, what is between them ends in a thin point. */
export function isPoint(side: Side, i: number, other: Side, j: number, scale: number): boolean {
  const beyond = ({ px, width }: Side, at: number): number[] => [px[at - BEYOND * width] ?? px[at], px[at + BEYOND * width] ?? px[at]];
  const [[up, down], there] = [beyond(side, i), beyond(other, j)];
  return !isNear(up, down, DISTINCT) && isNear(up, there[0], DISTINCT) && isNear(down, there[1], DISTINCT) && !isLong(side, i % side.width, Math.floor(i / side.width), 1, 0, LINE * scale);
}

/**
 * Whether two pixels are at the straight upper or lower end of the same thing, and it only covers a part of one of them. With two or
 * more pixels for one of the page, drawings often end like that, and hardly any border is as thin as a single one.
 */
export function isPartRow(side: Side, i: number, other: Side, j: number, scale: number): boolean {
  const colorAt = ({ px, width }: Side, at: number, rows: number): number => px[at + rows * width] ?? px[at];
  const [up, down] = [colorAt(side, i, -BEYOND), colorAt(side, i, BEYOND)];
  if (scale < 2 || isNear(up, down, DISTINCT)) return false;
  const columnOf = (of: Side, at: number): number[] => [-BEYOND, -1, 0, 1, BEYOND].map((rows) => colorAt(of, at, rows));
  const [here, there] = [columnOf(side, i), columnOf(other, j)];
  if (!isNear(up, here[1]) || !isNear(down, here[3]) || !isNear(up, there[0]) || !isNear(down, there[4])) return false;
  return [here, there].every((colors) => colors.every((color) => isBetween(color, up, down)));
}

/** Whether a colour lies between two others. */
function isBetween(color: number, p: number, q: number): boolean {
  return [0, 8, 16].every((k) => {
    const [own, a, b] = [color, p, q].map((one) => (one >> k) & 255);
    return own >= Math.min(a, b) - TOLERANCE && own <= Math.max(a, b) + TOLERANCE;
  });
}

/** Of what is between two colours, this share can come or go if an edge is drawn at another fraction of a pixel. */
const PART = 0.65;

/**
 * Whether two pixels can be the same place at the edge of something round, only that a little more or less of them is covered.
 * Then the colour is between those above and below. That is not so for a line, so a new colour of one is found.
 */
export function isCovered(side: Side, i: number, other: Side, j: number, scale: number): boolean {
  const isEnd = isPoint(side, i, other, j, scale);
  const columnOf = ({ px, width }: Side, at: number): number[] => [-width, 0, width].map((by) => px[at + by] ?? px[at]);
  const [p, q] = [columnOf(side, i), columnOf(other, j)];
  return [0, 8, 16].every((k) => {
    const [a, b] = [p, q].map((colors) => colors.map((color) => (color >> k) & 255));
    const isBetween = ([up, own, down]: number[]): boolean => own >= Math.min(up, down) - TOLERANCE && own <= Math.max(up, down) + TOLERANCE;
    return Math.abs(a[1] - b[1]) <= TOLERANCE || ((isEnd || (isBetween(a) && isBetween(b))) && Math.abs(a[1] - b[1]) <= PART * (Math.max(...a, ...b) - Math.min(...a, ...b)));
  });
}
