import { toneOf } from './names.ts';
import { type Found, People } from './people.ts';
import type { Place } from './plan.ts';
import { endOfBar, startOfBar, titleIn } from './title.ts';
import type { Pixels } from './types.ts';

/** A screenshot of a chat, without the columns beside it. */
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

/** Finds everybody without anybody pointing at them. `next` is called after every screenshot. */
export async function findEverybody(views: View[], phone: number, next: (done: number) => Promise<void> | void = () => {}): Promise<Everybody> {
  const people = new People(phone);
  const title: Everybody['title'] = { places: [], tone: [0, 0, 0] };
  /** The rows between the bars. On a single screenshot, only a line tells where the one at the top ends. */
  const between = ({ top, bottom }: View, own: Pixels): [number, number] => [top || endOfBar(own, phone), own.height - bottom];
  for (const view of views.filter((_, k) => k % Math.ceil(views.length / ENOUGH) === 0)) {
    const own = await view.pixels();
    people.look(own, ...between(view, own), view.start);
  }
  for (const [k, view] of views.entries()) {
    const own = await view.pixels();
    let [top, end] = between(view, own);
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
  return { people: people.groups(), title };
}
