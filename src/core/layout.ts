import { breakEven, matchPair, measureRepetition, verify } from './align.ts';
import { type Bars, comparedColumns, fixedMasks, measureBars, type Prepared, prepare } from './signature.ts';
import type { Confidence, Match, PairResult, Strip } from './types.ts';

export interface Join {
  upper: number;
  lower: number;
  /** Row of the upper image at which the lower image starts. */
  offset: number;
  /** Row of the upper image at which the picture switches to the lower image. */
  seam: number;
  /** `exact`: certain. `check`: a person should look. `none`: the images do not overlap. */
  confidence: Confidence;
  /** Other offsets that fit nearly as well, best first. */
  alternatives: number[];
}

export interface Layout {
  /** Images from top to bottom. */
  order: number[];
  /** One entry per neighbouring pair in `order`. */
  joins: Join[];
  bars: Bars;
  /** Images left out because everything on them is already on another one. */
  duplicates: number[];
}

/** Distance between two neighbours. `null` keeps them apart, `'auto'` looks for the overlap. */
export type Offset = number | null | 'auto';

/** Pairs further apart than this in the given order are only compared when few images were added. */
const WINDOW = 6;
const COMPARE_ALL_UP_TO = 16;

export class Aligner {
  readonly images: Prepared[];
  readonly bars: Bars;
  private readonly cache = new Map<string, PairResult>();

  constructor(strips: Strip[], progress: (share: number) => void = () => {}) {
    const masks = fixedMasks(strips);
    this.bars = measureBars(strips, masks);
    const maxRows = Math.max(...strips.map((s) => s.rows));
    this.images = strips.map((s, i) => {
      progress(i / strips.length);
      const image = prepare(s, masks[i], maxRows);
      image.repetition = measureRepetition(image, this.bars);
      return image;
    });
  }

  match(a: number, b: number): PairResult {
    if (a > b) return flip(this.match(b, a));
    const key = `${a}:${b}`;
    let result = this.cache.get(key);
    if (!result) {
      result = matchPair(this.images[a], this.images[b], this.bars);
      this.cache.set(key, result);
    }
    return result;
  }

  /** Works out order, positions and seams without any help from the user. */
  arrange(progress: (share: number) => void = () => {}): Layout {
    const n = this.images.length;
    if (n === 0) return { order: [], joins: [], bars: this.bars, duplicates: [] };
    const links: Link[] = [];
    const add = (a: number, b: number): void => {
      const result = this.match(a, b);
      const confidence = grade(result, this.images[a], this.images[b], b - a === 1);
      if (result.best && confidence !== 'none') links.push({ a, b, match: result.best, confidence });
    };
    for (let i = 0; i + 1 < n; i++) {
      add(i, i + 1);
      progress((i + 1) / n / 2);
    }
    if (links.length < n - 1 || links.some((l) => l.confidence !== 'exact')) {
      for (let i = 0; i < n; i++) {
        for (let j = i + 2; j < n; j++) if (n <= COMPARE_ALL_UP_TO || j - i <= WINDOW) add(i, j);
        progress(0.5 + (i + 1) / n / 2);
      }
    }
    const sections = connect(n, links, (a, b, offset) => this.contradicts(a, b, offset));
    const duplicates: number[] = [];
    const order: number[] = [];
    const offsets: (number | null)[] = [];
    for (const section of sections) {
      const kept = this.withoutDuplicates(section, duplicates);
      kept.forEach((place, k) => {
        if (order.length > 0) offsets.push(k === 0 ? null : this.settled(kept[k - 1].image, place.image, place.y - kept[k - 1].y));
        order.push(place.image);
      });
    }
    return { order, joins: this.stitch(order, offsets), bars: this.bars, duplicates };
  }

  /** Neighbours may owe their places to other images in between. What the two say themselves is a pixel more exact. */
  private settled(upper: number, lower: number, offset: number): number {
    const best = this.match(upper, lower).best;
    return best && Math.abs(best.offset - offset) <= 1 ? best.offset : offset;
  }

  /** Works out the joins for a given order. */
  stitch(order: number[], offsets: Offset[]): Join[] {
    const joins: Join[] = [];
    let entered = 0;
    for (let k = 0; k + 1 < order.length; k++) {
      const wanted = offsets[k];
      const offset = wanted === 'auto' ? this.guess(order[k], order[k + 1]) : wanted;
      const join = offset === null ? this.apart(order[k], order[k + 1]) : this.join(order[k], order[k + 1], offset, entered);
      joins.push(join);
      entered = join.seam - join.offset;
    }
    return joins;
  }

  /** The offset at which two images seem to belong together, or `null`. */
  private guess(upper: number, lower: number): number | null {
    const result = this.match(upper, lower);
    const known = result.best && result.best.offset > 0 && grade(result, this.images[upper], this.images[lower], true) !== 'none';
    return known ? result.best!.offset : null;
  }

  /**
   * Joins two images at a known offset, for example one the user dragged into place.
   * `entered` is the row at which the upper image itself comes into view; the seam stays below it.
   */
  join(upper: number, lower: number, offset: number, entered = 0): Join {
    const result = this.match(upper, lower);
    const best = result.best;
    const same = best !== null && best.offset === offset;
    const others = (best && !same ? [best, ...result.others] : result.others).filter((m) => m.offset > 0 && m.offset !== offset);
    return {
      upper,
      lower,
      offset,
      seam: this.seam(upper, lower, offset, entered),
      confidence: same ? grade(result, this.images[upper], this.images[lower], true) : 'check',
      alternatives: others.slice(0, 4).map((m) => m.offset),
    };
  }

  /** Puts two images below each other without claiming that they belong together. */
  apart(upper: number, lower: number): Join {
    const result = this.match(upper, lower);
    const rows = this.images[upper].strip.rows;
    const all = result.best ? [result.best, ...result.others] : [];
    return {
      upper,
      lower,
      offset: rows - this.bars.bottom - this.bars.top,
      seam: rows - this.bars.bottom,
      confidence: 'none',
      alternatives: all.filter((m) => m.offset > 0).slice(0, 4).map((m) => m.offset),
    };
  }

  /**
   * Chooses the row where the picture changes from one image to the next: away from floating buttons,
   * away from anything that moved, and through empty space rather than through text.
   */
  private seam(upper: number, lower: number, offset: number, entered: number): number {
    const a = this.images[upper];
    const b = this.images[lower];
    const { cols } = a.strip;
    const [x0, x1] = comparedColumns(cols);
    const from = Math.max(offset + this.bars.top, entered + 1);
    const to = Math.min(a.strip.rows, b.strip.rows + offset) - this.bars.bottom;
    if (to - from < 4) return clamp(Math.round((from + to) / 2), Math.max(1, offset, entered), a.strip.rows);

    const rows = to - from;
    const floatingA = new Float64Array(rows + 1);
    const floatingB = new Float64Array(rows + 1);
    const local = new Float64Array(rows);
    for (let k = 0; k < rows; k++) {
      const y = from + k;
      const i = y * cols;
      const j = (y - offset) * cols;
      let fa = 0;
      let fb = 0;
      let mismatch = 0;
      let busy = 0;
      for (let x = x0; x < x1; x++) {
        if (a.fixed[i + x]) fa++;
        if (b.fixed[j + x]) fb++;
        const d = a.strip.data[i + x] - b.strip.data[j + x];
        if (d > 24 || d < -24) mismatch++;
        const g = a.strip.data[i + x + 1] - a.strip.data[i + x];
        if (g > 24 || g < -24) busy++;
      }
      floatingA[k + 1] = floatingA[k] + fa;
      floatingB[k + 1] = floatingB[k] + fb;
      local[k] = mismatch * 4 + busy;
    }
    let best = Math.floor(rows / 2);
    let bestCost = Infinity;
    for (let k = 1; k < rows; k++) {
      let near = 0;
      for (let q = Math.max(0, k - 4); q < Math.min(rows, k + 4); q++) near += local[q];
      const floating = floatingA[k] + (floatingB[rows] - floatingB[k]);
      const cost = near + floating * 0.5 + (Math.abs(k - rows / 2) / rows) * 6;
      if (cost < bestCost) {
        bestCost = cost;
        best = k;
      }
    }
    return from + best;
  }

  /** True when two images would share a good part of the screen at this offset but show different things. */
  private contradicts(a: number, b: number, offset: number): boolean {
    const shared = this.images[a].strip.rows - this.bars.top - this.bars.bottom - Math.abs(offset);
    if (shared < 60) return false;
    const m = verify(this.images[a], this.images[b], offset, this.bars, 4);
    return m.score < -300 && m.purity < 0.3;
  }

  /** Drops images that end no lower than the one above them: they have nothing new to show. */
  private withoutDuplicates(section: Place[], duplicates: number[]): Place[] {
    const kept: Place[] = [];
    let end = -Infinity;
    for (const place of section) {
      const bottom = place.y + this.images[place.image].strip.rows;
      if (bottom - end < 4) duplicates.push(place.image);
      else {
        kept.push(place);
        end = bottom;
      }
    }
    return kept;
  }

  /** Agreement at one offset, for showing how well a manual position fits. */
  check(upper: number, lower: number, offset: number): Match {
    return verify(this.images[upper], this.images[lower], offset, this.bars);
  }
}

interface Link {
  a: number;
  b: number;
  match: Match;
  confidence: Confidence;
}

interface Place {
  image: number;
  y: number;
}

/**
 * Turns match statistics into a promise. Neighbours in the given order probably overlap, so a weak
 * match between them is worth showing. Between any two other images only certainty counts.
 */
export function grade(result: PairResult, a: Prepared, b: Prepared, neighbours: boolean): Confidence {
  const m = result.best;
  if (!m || m.score <= 0) return 'none';
  const even = breakEven(a, b);
  const convincing = even + (1 - even) * 0.6;
  const rival = result.others.find((o) => o.purity >= even)?.runScore ?? 0;
  // One repeated message can match perfectly by accident, so certainty also needs some height.
  const tall = m.to - m.from >= a.strip.rows * 0.06;
  const certain = m.runPurity > convincing && m.runScore > 1200 && m.stray < m.runScore * 0.1;
  if (certain && tall && rival < m.runScore * 0.5) return 'exact';
  if (!neighbours) return 'none';
  if (m.purity > even) return m.score > 60 ? 'check' : 'none';
  // A playing GIF can spoil most of the shared area. What is left still has to beat pure repetition.
  const repetition = Math.max(a.repetition, b.repetition);
  return m.evidence > 300 && m.purity > Math.max(0.35, repetition + 0.15) ? 'check' : 'none';
}

/** Joins images along the most reliable links and sorts each connected group from top to bottom. */
function connect(n: number, links: Link[], contradicts: (a: number, b: number, offset: number) => boolean): Place[][] {
  const parent = Array.from({ length: n }, (_, i) => i);
  const shift = new Array<number>(n).fill(0);
  const find = (i: number): number => {
    if (parent[i] === i) return i;
    const root = find(parent[i]);
    shift[i] += shift[parent[i]];
    parent[i] = root;
    return root;
  };
  const rank = (l: Link): number => (l.confidence === 'exact' ? 1e9 : 0) + (l.b - l.a === 1 ? 1e6 : 0) + l.match.score;
  for (const { a, b, match } of [...links].sort((p, q) => rank(q) - rank(p))) {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) continue;
    // position(b) - position(a) must equal the offset.
    const move = shift[a] + match.offset - shift[b];
    const upper = Array.from({ length: n }, (_, i) => i).filter((i) => find(i) === ra);
    const lower = Array.from({ length: n }, (_, i) => i).filter((i) => find(i) === rb);
    if (upper.some((i) => lower.some((j) => (i !== a || j !== b) && contradicts(i, j, shift[j] + move - shift[i])))) continue;
    parent[rb] = ra;
    shift[rb] = move;
  }
  const groups = new Map<number, Place[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const group = groups.get(root) ?? [];
    group.push({ image: i, y: shift[i] });
    groups.set(root, group);
  }
  return [...groups.values()]
    .map((group) => group.sort((p, q) => p.y - q.y || p.image - q.image))
    .sort((p, q) => mean(p) - mean(q));
}

function mean(group: Place[]): number {
  return group.reduce((s, p) => s + p.image, 0) / group.length;
}

function flip(result: PairResult): PairResult {
  const turn = (m: Match): Match => ({ ...m, offset: -m.offset, from: m.from - m.offset, to: m.to - m.offset });
  return { best: result.best && turn(result.best), others: result.others.map(turn) };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
