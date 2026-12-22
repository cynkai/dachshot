import { toneOf } from './names.ts';
import { type Found, People } from './people.ts';
import type { Place } from './plan.ts';
import { endOfBar, startOfBar, titleIn } from './title.ts';
import type { Pixels } from './types.ts';

/** A screenshot of a chat, with everything beside it. */
export interface View {
  image: number;
  /** Heights of the bars at both ends, or 0 where nobody knows of one. */
  top: number;
  bottom: number;
  /** The row of the whole chat at which it begins, if that is known. */
  start?: number;
  pixels(): Pixels | Promise<Pixels>;
}

/** Everybody in a chat, and what the bar above it says about the chat. */
export interface Everybody {
  people: Found[];
  title: { places: Place[]; tone: [number, number, number] };
}

/** So many screenshots are enough to learn where the pictures stand. */
const ENOUGH = 8;

/** Finds everybody without anybody pointing at them. `beside` says how wide the columns on both sides of the chat are. `next` is called after every screenshot. */
export async function findEverybody(views: View[], phone: number, beside: { left: number; right: number }, next: (done: number) => Promise<void> | void = () => {}): Promise<Everybody> {
  const people = new People(phone);
  const title: Everybody['title'] = { places: [], tone: [0, 0, 0] };
  const some = views.filter((_, k) => k % Math.ceil(views.length / ENOUGH) === 0);
  let { left, right } = beside;
  for (const view of left + right > 0 ? some : []) {
    const own = await view.pixels();
    const edge = (at: number, step: 1 | -1): number => uncut(own, at, step, phone, view.top, own.height - view.bottom);
    if (beside.left > 0) left = Math.min(left, edge(beside.left, -1));
    if (beside.right > 0) right = Math.min(right, own.width - edge(own.width - beside.right, 1));
  }
  const chatOf = async (view: View): Promise<Pixels> => between(await view.pixels(), left, right);
  // Where a line runs from one side to the other, a bar can end. Between two comments, there is one as well, but never at the same height again.
  const isSingle = views.length === 1;
  const lines = { top: [] as number[], bottom: [] as number[] };
  for (const view of isSingle ? [] : some.filter(({ top, bottom }) => top === 0 || bottom < 3)) {
    const own = await chatOf(view);
    if (view.top === 0) lines.top.push(endOfBar(own, phone));
    if (view.bottom < 3) lines.bottom.push(own.height - startOfBar(own, phone));
  }
  const isBar = (list: number[], at: number): boolean => at > 0 && (isSingle || list.filter((other) => Math.abs(other - at) <= 2).length > 1);
  const rowsOf = (view: View, own: Pixels): Rows => {
    const line = view.top === 0 ? endOfBar(own, phone) : 0;
    return [isBar(lines.top, line) ? line : view.top, own.height - view.bottom];
  };
  const room = Math.round(phone * ROOM);
  for (const view of some) {
    const own = await chatOf(view);
    const { pixels, rows, above } = withRoom(own, rowsOf(view, own), room);
    people.look(pixels, ...rows, view.start === undefined ? null : view.start - above);
  }
  const moved = new Map<number, { above: number; height: number }>();
  for (const [k, view] of views.entries()) {
    const own = await chatOf(view);
    let [top, end] = rowsOf(view, own);
    if (view.bottom < 3) {
      const start = startOfBar(own, phone);
      if (isBar(lines.bottom, own.height - start) && !people.isAnybodyBelow(own, start)) end = start;
    }
    const { pixels, rows, above } = withRoom(own, [top, end], room);
    moved.set(view.image, { above, height: own.height });
    people.add(view.image, pixels, ...rows, view.start === undefined ? null : view.start - above);
    const rects = titleIn(own, top, phone);
    if (title.places.length === 0 && rects.length > 0) title.tone = toneOf(own, rects[0]);
    title.places.push(...rects.map((rect) => ({ image: view.image, rect: { ...rect, x: rect.x + left } })));
    await next(k + 1);
  }
  const placed = (places: Place[]): Place[] =>
    places.flatMap(({ image, rect }) => {
      const { above, height } = moved.get(image)!;
      const [y, end] = [Math.max(0, rect.y - above), Math.min(height, rect.y - above + rect.h)];
      return end > y ? [{ image, rect: { ...rect, x: rect.x + left, y, h: end - y } }] : [];
    });
  return { people: people.groups().map((one) => ({ ...one, faces: placed(one.faces), names: placed(one.names) })), title };
}

type Rows = [from: number, to: number];

/** A picture and a name fit into this part of the width of a phone. */
const ROOM = 0.25;

/**
 * Whoever cuts out a screenshot by hand often cuts through a picture. With empty rows above and below,
 * the edge is like a bar that covers the rest of it.
 */
function withRoom(own: Pixels, [from, to]: Rows, room: number): { pixels: Pixels; rows: Rows; above: number } {
  const { width, height, data } = own;
  const [above, below] = [from === 0 ? room : 0, to === height ? room : 0];
  if (above + below === 0) return { pixels: own, rows: [from, to], above };
  const out = new Uint8ClampedArray(width * (above + height + below) * 4).fill(255);
  out.set(data, above * width * 4);
  return { pixels: { width, height: above + height + below, data: out }, rows: [from + above, to + above], above };
}

/** What is left of a screenshot without the columns on both sides. */
function between({ width: full, height, data }: Pixels, left: number, right: number): Pixels {
  const width = full - left - right;
  if (width === full) return { width, height, data };
  const out = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) out.set(data.subarray((row * full + left) * 4, (row * full + left + width) * 4), row * width * 4);
  return { width, height, data: out };
}

/** Brightness by which two pixels have to differ, for one of them to be something else than background. */
const OTHER = 12;

/**
 * Where a column ends is only known to a few pixels, and pictures can stand right beside it. If one of
 * them is cut there, this is the nearest place at which nothing is, with a little space. A line from top
 * to bottom is the end of the column. `step` says on which side of the chat it is.
 */
function uncut({ width, data }: Pixels, edge: number, step: 1 | -1, phone: number, from: number, to: number): number {
  const at = (x: number, y: number): number => (77 * data[(y * width + x) * 4] + 150 * data[(y * width + x) * 4 + 1] + 29 * data[(y * width + x) * 4 + 2]) >> 8;
  const rows = Math.max(1, to - from);
  /** Whether the column at the edge of the chat has one colour from top to bottom, and whether the next one begins with another. */
  const stateOf = (place: number): { isFree: boolean; isEnd: boolean } => {
    const x = step < 0 ? place : place - 1;
    const [counts, own] = [new Uint32Array(256), new Uint8Array(rows)];
    let changes = 0;
    for (let y = 0; y < rows; y++) {
      own[y] = at(x, from + y);
      counts[own[y]]++;
      if (x + step < 0 || x + step >= width || Math.abs(at(x + step, from + y) - own[y]) > 4) changes++;
    }
    const usual = counts.indexOf(Math.max(...counts));
    return { isFree: own.every((v) => Math.abs(v - usual) <= OTHER), isEnd: changes > rows * 0.6 };
  };
  let place = edge;
  for (let { isFree, isEnd } = stateOf(place); !isFree; { isFree, isEnd } = stateOf(place)) {
    place += step;
    if (isEnd || Math.abs(place - edge) > phone * 0.03) return edge;
  }
  for (let space = phone * 0.012; space >= 1 && !stateOf(place).isEnd && stateOf(place + step).isFree; space--) place += step;
  return place;
}
