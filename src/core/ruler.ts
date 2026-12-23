import type { Same } from './same.ts';
import type { Handles } from './scrollbar.ts';
import type { Range } from './signature.ts';

/** A distance between two screenshots that is known for certain. `offset` is positive if the second one is further down. */
export interface Known {
  a: number;
  b: number;
  offset: number;
}

/** Distances that go with each other. Not certain are those of which there could be others just as well. */
export interface Fit {
  known: Known[];
  isCertain: boolean;
}

/** Two neighbours, with every distance at which there is no difference between them. */
export interface Neighbours {
  a: number;
  b: number;
  same: Same[];
}

/** Rows of its own by which the difference between two thumbs can be off, at least. The more pixels a screen has, the more it is. */
const SLACK = 1.5;
const FINE = 700;
/** Rows of the page that are added to that, because nothing is exact to less. */
const LEAST = 3;
/** A thumb has to have moved so many rows between two screenshots before that says anything about the scale. */
const WAY = 4;
/** Part of the known distances that have to agree on one scale. Otherwise the page has changed in between, or this is no scroll bar. */
const AGREED = 0.6;
/**
 * The page moves at least so much further than the thumb, compared with what its height says. It would be
 * just as much if no thumb was drawn smaller than it is. And one that would be too small to be hit is made
 * larger, so there is no telling how much it can be at most.
 */
const LOWEST = 0.45;
/** Rows that two neighbours can have in common without anything on them. */
export const EMPTY = 40;
/** How much more has to be the same at one scale than at any other one, and than anywhere else on the page. */
const AHEAD = 1.5;
const BEYOND = 1.25;

const slackOf = (visible: number): number => Math.max(SLACK, visible / FINE);

/** Rows of the page between two screenshots, at least and at most, if the thumb is `way` rows further down on one of them. */
const reach = (way: number, [low, high]: Range, slack: number): Range => [way > slack ? (way - slack) * low - LEAST : -slack * high - LEAST, (way + slack) * high + LEAST];

/**
 * What the scroll bar says about the page: in which order the screenshots are, and how far apart. The
 * thumb goes down in a straight line with the page. How many rows of the page one of its rows stands for
 * shows as soon as two screenshots are known to belong together.
 */
export class Ruler {
  /** The screenshots from the top of the page to its bottom. */
  readonly order: number[];
  /** Whether it is certain how far the page moves with the thumb. If not, only the order is. */
  readonly isMeasured: boolean;
  private readonly at: number[];
  /** Rows of the page for one row of the thumb, at least and at most. */
  private readonly scale: Range;
  private readonly slack: number;

  private constructor(at: number[], scale: Range, slack: number, isMeasured: boolean) {
    this.at = at;
    this.scale = scale;
    this.slack = slack;
    this.isMeasured = isMeasured;
    this.order = at.map((_, i) => i).sort((a, b) => at[a] - at[b] || a - b);
  }

  /** `null` if the distances say something else than the thumb. `visible` is how many rows of the page can be seen at a time. */
  static from({ at, height, isAtEnd }: Handles, { known, isCertain }: Fit, visible: number): Ruler | null {
    // Without a proof, only what is at the end of the page can be a scroll bar.
    if (!isCertain && !isAtEnd) return null;
    const ways = known.map(({ a, b, offset }) => (at[b] < at[a] ? { way: at[a] - at[b], offset: -offset } : { way: at[b] - at[a], offset }));
    const [guess, slack] = [visible / height, slackOf(visible)];
    let fitting: typeof ways = [];
    for (const one of ways) {
      if (one.way < WAY || one.offset <= 0) continue;
      const scale = one.offset / one.way;
      const fits = ways.filter(({ way, offset }) => Math.abs(offset - way * scale) <= scale * slack + (Math.abs(offset) * slack) / one.way + LEAST);
      if (fits.length > fitting.length) fitting = fits;
    }
    const others = ways.length - fitting.length;
    // Two of the same place, or so long a page that the thumb hardly moves. That says something about the order only.
    if (fitting.length === 0) return isAtEnd && ways.every(({ way, offset }) => way < WAY || offset > 0) ? new Ruler(at, [guess * LOWEST, Infinity], slack, false) : null;
    const [way, offset] = fitting.reduce(([p, q], one) => [p + one.way, q + one.offset], [0, 0]);
    const [scale, doubt] = [offset / way, (slack * Math.sqrt(fitting.length)) / way];
    // One that hardly moved agrees with everything.
    const clear = fitting.filter(({ way }) => way >= WAY).length;
    // The mark in a table of contents goes down with the page as well, but not always by the same.
    const isMark = !isAtEnd && (clear < 2 || others > 0);
    return isMark || clear < (clear + others) * AGREED || scale < guess * LOWEST ? null : new Ruler(at, [scale * (1 - doubt), scale * (1 + doubt)], slack, isCertain);
  }

  /** Rows by which the second screenshot is further down than the first one, at least and at most. */
  between(a: number, b: number): Range {
    const way = this.at[b] - this.at[a];
    if (way >= 0) return reach(way, this.scale, this.slack);
    const [least, most] = reach(-way, this.scale, this.slack);
    return [-most, -least];
  }
}

/**
 * Where every line looks like the next one, neighbours fit at many distances, and none of them is certain.
 * But the page always moves by the same with the thumb, so all neighbours have to fit at one scale. Mostly
 * there is only one like that. `elsewhere` is the longest stretch that is on the page twice.
 */
export function fitTogether({ at, height }: Handles, neighbours: Neighbours[], visible: number, elsewhere: number): Fit {
  const pairs = neighbours.map((pair) => ({ ...pair, way: at[pair.b] - at[pair.a] })).filter(({ way }) => way >= WAY);
  const slack = slackOf(visible);
  const step = 1 + 0.5 / Math.max(...pairs.map(({ way }) => way), 1);
  const tries: { scale: number; long: number; known: Known[]; way: number }[] = [];
  for (let scale = (visible / height) * LOWEST; scale <= visible / WAY; scale *= step) {
    let [long, longest] = [0, 0];
    const known: Known[] = [];
    const isPossible = pairs.every(({ a, b, way, same }) => {
      const [least, most] = reach(way, [scale, scale], slack);
      const best = same.find(({ offset }) => offset >= least && offset <= most);
      if (!best) return most >= visible - EMPTY;
      known.push({ a, b, offset: best.offset });
      long += best.long;
      longest = Math.max(longest, way);
      return true;
    });
    if (isPossible && long > 0) tries.push({ scale, long, known, way: longest });
  }
  if (tries.length === 0) return { known: [], isCertain: false };
  // Every distance leaves some room, so there are always several in a row that are as good. The right one is in the middle.
  const most = Math.max(...tries.map(({ long }) => long));
  const equal = tries.filter(({ long }) => long === most);
  const best = equal[equal.length >> 1];
  const isOther = ({ scale }: (typeof tries)[number]): boolean => Math.abs(scale - best.scale) * best.way > 2 * slack * best.scale;
  return { known: best.known, isCertain: most >= elsewhere * BEYOND && tries.every((one) => !isOther(one) || one.long * AHEAD <= most) };
}
