import { isNear, type Sheet, type Side } from './sheet.ts';

/** Rows of both pictures that stand side by side. There can be nothing on one of the sides. */
export interface Strip {
  before: number | null;
  after: number | null;
  rows: number;
}

/** So many different ways that things have moved are looked at. */
const WAYS = 64;
/** Edges of letters and lines tell where something is, and empty paper hardly does. */
const THING = 16;
/** Letters are at least this different from the paper. */
const STRONG = 24;
/** Going another way has to be worth it. */
const TURN = 3000;

/** So far away, a better place is looked for where only a few rows are missing. */
const SEARCH = 100;

/**
 * Says which rows of two pictures belong side by side so that as much as possible of what is on both stands at the same height.
 * Both only go down. If there is a column that has stayed and one that has not, the one with more in it counts.
 * Where one of them is only up to `thin` rows longer, that is where it has nothing in all of its columns, if possible.
 */
export function alignRows(sheet: Sheet, thin = 0): Strip[] {
  const { height } = sheet.after;
  const from = sheet.before.height;
  const { ways, votes } = votesOf(sheet);
  const count = ways.length;
  const [inkBefore, inkAfter] = [inkOf(sheet.before), inkOf(sheet.after)];
  /** How much there is that would be cut in two above a row. */
  const cut = (ink: Int32Array, row: number): number => (row > 0 ? Math.min(ink[row - 1], ink[row]) * THING : 0);
  // The most that can stand side by side down to a row, if everything has moved this way there, and which way it was in the row above.
  const best = new Float64Array(height * count).fill(-Infinity);
  const last = new Int16Array(height * count).fill(-1);
  const at = (row: number, way: number): number => (row < 0 || row - ways[way] < 0 || row - ways[way] >= from ? -Infinity : best[row * count + way]);
  for (let row = 0; row < height; row++) for (let way = 0; way < count; way++) {
    const other = row - ways[way];
    if (other < 0 || other >= from) continue;
    let [most, own] = [0, -1];
    if (at(row - 1, way) >= most) [most, own] = [at(row - 1, way), way];
    // If something is new, some rows of the second picture are left out, and if something is gone, some of the first one.
    for (let k = 0; k < count; k++) {
      if (k === way) continue;
      const value = at(k > way ? row - 1 : other - 1 + ways[k], k) - TURN - (k > way ? cut(inkAfter, row) : cut(inkBefore, other));
      // What is different begins at the same height, so the rest of it is at the end.
      if (value > 0 && value >= most) [most, own] = [value, k];
    }
    best[row * count + way] = most + votes[row * count + way];
    last[row * count + way] = own;
  }
  let [row, way, most] = [-1, -1, -Infinity];
  for (let r = 0; r < height; r++) for (let k = 0; k < count; k++) if ((r === height - 1 || r - ways[k] === from - 1) && at(r, k) > most) [row, way, most] = [r, k, at(r, k)];
  const strips: Strip[] = [];
  const add = (before: number | null, after: number | null, rows: number): void => {
    if (rows > 0) strips.unshift({ before, after, rows });
  };
  // From the end to the beginning.
  let [a, b] = [from, height];
  while (way >= 0) {
    const end = row;
    const own = ways[way];
    while (last[row * count + way] === way) row--;
    const next = last[row * count + way];
    add(end + 1 - own, null, a - end - 1 + own);
    add(null, end + 1, b - end - 1);
    add(row - own, row, end + 1 - row);
    [a, b] = [row - own, row];
    if (next >= 0) row = next > way ? row - 1 : a - 1 + ways[next];
    way = next;
  }
  add(0, null, a);
  add(null, 0, b);
  for (let k = 1; k + 1 < strips.length; k++) if (strips[k].rows <= thin) nudge(strips[k - 1], strips[k], strips[k + 1], strips[k].before === null ? inkBefore : inkAfter);
  return strips;
}

/** Moves a strip that is on one side only up or down, to where the other side has the least. A few rows more or less do not matter there. */
function nudge(above: Strip, own: Strip, below: Strip, ink: Int32Array): void {
  if (above.before === null || above.after === null || below.before === null || below.after === null) return;
  const at = own.before === null ? below.before : below.after;
  let best = 0;
  for (let by = 1; by <= SEARCH; by++) for (const way of [-by, by]) {
    if (way > -above.rows && way < below.rows && ink[at + way - 1] < ink[at + best - 1]) best = way;
  }
  above.rows += best;
  if (own.before !== null) own.before += best;
  if (own.after !== null) own.after += best;
  below.before += best;
  below.after += best;
  below.rows -= best;
}

/** How many edges of letters and other things there are in every row. */
function inkOf({ px, width, height }: Side): Int32Array {
  const ink = new Int32Array(height);
  for (let row = 0; row < height; row++) for (let i = row * width + 1; i < (row + 1) * width; i++) if (!isNear(px[i], px[i - 1], STRONG)) ink[row]++;
  return ink;
}

/** How much says for every row of the second picture that it has moved in each of the most common ways. */
function votesOf(sheet: Sheet): { ways: number[]; votes: Int32Array } {
  const { after, shifts } = sheet;
  const { by, width, height } = after;
  const all = new Map<number, number>();
  const each = (tell: (row: number, dy: number, count: number) => void): void => {
    // Most of a row says the same as the pixel before.
    for (let row = 0; row < height; row++) {
      let [own, count] = [0, 0];
      for (let i = row * width, stop = i + width; i < stop; i++) {
        if (by[i] === 0) continue;
        const { dy } = shifts[shifts[by[i]].base];
        if (dy !== own && count > 0) {
          tell(row, own, count);
          count = 0;
        }
        own = dy;
        count += sheet.isThing(after, i) ? THING : 1;
      }
      if (count > 0) tell(row, own, count);
    }
  };
  each((_, dy, count) => all.set(dy, (all.get(dy) ?? 0) + count));
  const ways = [...all].sort((p, q) => q[1] - p[1]).slice(0, WAYS).map(([dy]) => dy).sort((p, q) => p - q);
  if (ways.length === 0) ways.push(0);
  const place = new Map(ways.map((dy, k) => [dy, k]));
  const votes = new Int32Array(height * ways.length);
  each((row, dy, count) => {
    const k = place.get(dy);
    if (k !== undefined) votes[row * ways.length + k] += count;
  });
  return { ways, votes };
}
