import { isNear, SAME, type Sheet, type Side, UNKNOWN } from './sheet.ts';

/** How far things have to be the same to both sides, and up and down. Letters that are different have single strokes in common. */
const ALIKE = 5;
/** How long a border has to be to be one, and how many pixels it can be away from where it would be. */
const BORDER = { long: 12, off: 3 };

/** What is known to be the same grows pixel by pixel, as long as what is beside it is the same as well. */
export function grow(sheet: Sheet): void {
  const { before, after, shifts } = sheet;
  const [wide, high] = [after.width, after.height];
  const isSame = (x: number, y: number, dx: number, dy: number): boolean => {
    const [u, v] = [x - dx, y - dy];
    if (x < 0 || y < 0 || x >= wide || y >= high || u < 0 || v < 0 || u >= before.width || v >= before.height) return false;
    return isNear(before.px[v * before.width + u], after.px[y * wide + x]);
  };
  /** Whether at least `most` pixels in a line are the same, with this one among them. */
  const reaches = (x: number, y: number, dx: number, dy: number, right: number, down: number, most: number): boolean => {
    let n = 1;
    for (let k = 1; n < most && isSame(x - k * right, y - k * down, dx, dy); k++) n++;
    for (let k = 1; n < most && isSame(x + k * right, y + k * down, dx, dy); k++) n++;
    return n >= most;
  };
  const take = (x: number, y: number, by: number): boolean => {
    const { dx, dy } = shifts[by];
    const there = (y - dy) * before.width + x - dx;
    if (by === 0 || before.state[there] !== UNKNOWN) return false;
    const here = y * wide + x;
    before.state[there] = after.state[here] = SAME;
    before.by[there] = after.by[here] = by;
    return true;
  };
  const extend = (x: number, y: number, by: number): boolean => {
    const { dx, dy, base } = shifts[by];
    if (isSame(x, y, dx, dy) && reaches(x, y, dx, dy, 1, 0, ALIKE) && reaches(x, y, dx, dy, 0, 1, ALIKE) && take(x, y, by)) return true;
    // Borders are drawn at whole pixels of the page, whatever is beside them. So they can be a little off.
    const from = shifts[base];
    for (let far = 1; far <= BORDER.off; far++) for (const off of [-far, far]) {
      if (Math.abs(dy + off - from.dy) <= BORDER.off && dx === from.dx && isSame(x, y, dx, dy + off) && reaches(x, y, dx, dy + off, 1, 0, BORDER.long) && reaches(x, y, dx, dy + off, 0, 1, far + 2) && take(x, y, sheet.shift(dx, dy + off, base))) return true;
      if (Math.abs(dx + off - from.dx) <= BORDER.off && dy === from.dy && isSame(x, y, dx + off, dy) && reaches(x, y, dx + off, dy, 0, 1, BORDER.long) && reaches(x, y, dx + off, dy, 1, 0, far + 2) && take(x, y, sheet.shift(dx + off, dy, base))) return true;
    }
    return false;
  };
  for (let edge = edges(after, SAME); edge.length > 0; ) {
    const next: number[] = [];
    for (const i of edge) {
      const x = i % wide;
      const y = (i - x) / wide;
      const by = after.by[i];
      if (x > 0 && after.state[i - 1] === UNKNOWN && extend(x - 1, y, by)) next.push(i - 1);
      if (x + 1 < wide && after.state[i + 1] === UNKNOWN && extend(x + 1, y, by)) next.push(i + 1);
      if (y > 0 && after.state[i - wide] === UNKNOWN && extend(x, y - 1, by)) next.push(i - wide);
      if (y + 1 < high && after.state[i + wide] === UNKNOWN && extend(x, y + 1, by)) next.push(i + wide);
    }
    edge = next;
  }
}

/** Pixels with a certain state that have something unknown beside them. */
export function edges({ state, width }: Side, wanted: number): number[] {
  const found: number[] = [];
  for (let i = 0, x = 0; i < state.length; i++, x = x + 1 === width ? 0 : x + 1) {
    if (state[i] !== wanted) continue;
    if ((x > 0 && state[i - 1] === UNKNOWN) || (x + 1 < width && state[i + 1] === UNKNOWN) || (i >= width && state[i - width] === UNKNOWN) || (i + width < state.length && state[i + width] === UNKNOWN)) found.push(i);
  }
  return found;
}
