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
  /** The rows between the bars. On a single screenshot, only a line tells where the one at the top ends. */
  const rowsOf = ({ top, bottom }: View, own: Pixels): [number, number] => [top || endOfBar(own, phone), own.height - bottom];
  for (const view of some) {
    const own = await chatOf(view);
    people.look(own, ...rowsOf(view, own), view.start);
  }
  for (const [k, view] of views.entries()) {
    const own = await chatOf(view);
    let [top, end] = rowsOf(view, own);
    if (end === own.height) {
      const start = startOfBar(own, phone);
      if (!people.isAnybodyBelow(own, start)) end = start;
    }
    people.add(view.image, own, top, end, view.start);
    const rects = titleIn(own, top, phone);
    if (title.places.length === 0 && rects.length > 0) title.tone = toneOf(own, rects[0]);
    title.places.push(...rects.map((rect) => ({ image: view.image, rect })));
    await next(k + 1);
  }
  const placed = (places: Place[]): Place[] => places.map(({ image, rect }) => ({ image, rect: { ...rect, x: rect.x + left } }));
  return { people: people.groups().map((one) => ({ ...one, faces: placed(one.faces), names: placed(one.names) })), title: { ...title, places: placed(title.places) } };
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
