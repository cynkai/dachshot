import { affinity, breakEven, isConvincing, matchPair, measureRepetition, repeats, verify } from './align.ts';
import { columnsInPlace, hasRoomForColumns, NO_COLUMNS, type Still, stillSides } from './sides.ts';
import { type Bars, comparedColumns, fixedMasks, hasWallpaper, isSameScreen, measureBars, ownBars, type Prepared, prepare, type Range } from './signature.ts';
import { type Confidence, type Match, NO_MARGINS, type PairResult, type Strip } from './types.ts';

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
  /** What is beside the content and does not scroll, so that the lower image shows it once more. */
  still: Still;
}

export interface Layout {
  /** Images from top to bottom. */
  order: number[];
  /** One entry per neighbouring pair in `order`. */
  joins: Join[];
  /** One entry per image, because a keyboard or an address bar may be there on some of them only. */
  bars: Bars[];
  /** Images left out because everything on them is already on another one. */
  duplicates: number[];
}

/**
 * Where an image is on a page that was watched while somebody scrolled it. `y` is the row of the page at
 * its top. How far two images of the same stretch are apart is known without looking at them.
 */
export interface Landmark {
  stretch: string;
  y: number;
  /** Whether the page was scrolled to the side. Then `y` is a column. */
  turned?: boolean;
}

/** Distance between two neighbours. `null` keeps them apart, `'auto'` looks for the overlap. */
export type Offset = number | null | 'auto';

/** Pairs further apart than this in the given order are only compared when few images were added. */
const WINDOW = 6;
const COMPARE_ALL_UP_TO = 16;
/** Among more images than this, it is enough to try some of them to find out whether they belong together at all. */
const TRY_ALL_UP_TO = 8;
/** Of many images, those that look most like a loose end are compared with it. Its real neighbour is almost always among them. */
const LIKELY = 10;
/** How much better than any other a weak link has to be. */
const AHEAD = 1.5;
/** A message that just came in lies over this part of a phone's screen. */
const NEWS = 0.19;
/** What is lower than this part of the screen is only the space above the first line. */
const LOWEST_BAR = 0.025;
/** Rows by which a distance may be off that comes from watching a page. */
const ASTRAY = 6;
/** Another distance that fits so well, compared with the best one, is as likely as that. */
const RIVAL = 0.5;
/**
 * How much two screenshots that belong together can differ, compared with how much one of them differs from itself
 * further down. The shorter the stretch in which they agree, the more likely it is a coincidence, and the less that is.
 */
const CLEAR = { least: 0.1, most: 0.4 };

/**
 * Finds out how images belong together. If only a part of each is compared, everything in here is about
 * those parts. But whatever goes in or comes out counts the rows of the images themselves.
 */
export class Aligner {
  readonly images: Prepared[];
  /** The bars of every single image. */
  readonly bars: Bars[];
  /** The same for the parts that are compared. */
  private readonly within: Bars[];
  /** What all of them have in common. */
  private readonly shared: Bars;
  /** Whether anything stays where it is while the rest scrolls: a bar at one end, or a column beside the content. */
  readonly hasStill: boolean;
  /** Whether there can be columns beside the content that do not scroll. A wallpaper does not scroll either, but it is no column. */
  private readonly mayHaveColumns: boolean;
  private readonly turned: boolean;
  private readonly landmarks: (Landmark | null)[];
  private readonly cache = new Map<string, PairResult>();

  /**
   * With `turned`, the columns beside the content are the bars above and below it, which every screen can
   * have. `landmarks` is what is known about the images already.
   */
  constructor(strips: Strip[], progress: (share: number) => void = () => {}, turned = false, landmarks: (Landmark | null)[] = []) {
    const columns = strips.length > 1 && (turned || strips.every(hasRoomForColumns)) ? columnsInPlace(strips, (a, b) => isSameScreen(a, b, turned)) : [];
    const between = contentBetween(columns, strips[0]?.cols ?? 0);
    const masks = fixedMasks(strips, between, turned);
    this.turned = turned;
    this.landmarks = landmarks;
    this.mayHaveColumns = columns.length > 0 && !hasWallpaper(strips, [...strips.keys()], masks, between);
    const content = this.mayHaveColumns ? between : comparedColumns(strips[0]?.cols ?? 0);
    if (this.mayHaveColumns) markColumns(columns, strips, masks);
    this.shared = measureBars(strips, masks, content);
    const { own, odd } = ownBars(strips, masks, this.shared, content);
    this.within = own;
    this.hasStill = this.mayHaveColumns || Math.max(...own.flatMap(({ top, bottom }) => [top, bottom])) > (strips[0]?.rows ?? 0) * LOWEST_BAR;
    this.bars = own.map((bars, i) => around(bars, strips[i]));
    const maxRows = Math.max(...strips.map((s) => s.rows));
    this.images = strips.map((s, i) => {
      progress(i / strips.length);
      const image = prepare(s, masks[i], maxRows);
      image.odd = odd[i];
      image.repetition = measureRepetition(image, this.shared);
      return image;
    });
  }

  match(a: number, b: number): PairResult {
    if (a > b) return flip(this.match(b, a));
    const key = keyOf(a, b);
    let result = this.cache.get(key) ?? this.confirm(a, b);
    if (!result) {
      const [p, q] = [this.images[a], this.images[b]];
      result = matchPair(p, q, this.shared);
      if (grade(result, p, q, true) === 'none' && [p, q].some(({ odd }) => odd.top || odd.bottom)) {
        const second = matchPair(p, q, this.shared, true);
        if (grade(second, p, q, true) !== 'none') result = second;
      }
      // Of a row of cards, there is often nothing but one picture on two screenshots.
      if (this.turned) result = { ...result, isPicture: false };
    }
    this.cache.set(key, result);
    return result;
  }

  /** What two images have in common if their distance is known. Only the last few rows are still open. */
  private confirm(a: number, b: number): PairResult | null {
    const [from, to] = [this.landmarks[a], this.landmarks[b]];
    if (!from || from.stretch !== to?.stretch) return null;
    const [p, q] = [this.images[a], this.images[b]];
    const known = Math.round(to.y - from.y) - this.shift(a, b);
    const { top, bottom } = this.shared;
    if (Math.abs(known) >= Math.min(p.strip.rows, q.strip.rows) - top - bottom) return { best: null, others: [] };
    let best = verify(p, q, known, this.shared);
    for (let by = 1; by <= ASTRAY; by++) {
      for (const offset of [known - by, known + by]) {
        const other = verify(p, q, offset, this.shared);
        if (other.score > best.score) best = other;
      }
    }
    return { best, others: [], isKnown: true };
  }

  /** Whether any image certainly continues one that is near it in the given order. Of many images that belong together some do, whatever their order is. */
  isRelated(): boolean {
    const n = this.images.length;
    const reach = n <= TRY_ALL_UP_TO ? n - 1 : 2;
    for (let apart = 1; apart <= reach; apart++) {
      for (let i = 0; i + apart < n; i++) if (grade(this.match(i, i + apart), this.images[i], this.images[i + apart], apart === 1) === 'exact') return true;
    }
    return false;
  }

  /** Works out order, positions and seams without any help from the user. */
  arrange(progress: (share: number) => void = () => {}): Layout {
    const n = this.images.length;
    if (n === 0) return { order: [], joins: [], bars: this.bars, duplicates: [] };
    const links: Link[] = [];
    const followed = this.followed();
    for (const [a, b] of followed) this.link(links, a, b);
    for (let i = 0; i + 1 < n; i++) {
      if (!followed.some(([a, b]) => a === i && b === i + 1)) this.link(links, i, i + 1);
      progress(((i + 1) / n) * 0.4);
    }
    const all = n <= COMPARE_ALL_UP_TO;
    if (links.length < n - 1 || links.some((l) => l.confidence !== 'exact')) {
      for (let i = 0; i < n; i++) {
        for (let j = i + 2; j < n && (all || j - i <= WINDOW); j++) this.link(links, i, j);
        progress(0.4 + ((i + 1) / n) * 0.3);
      }
    }
    let sections = this.connect(links);
    if (sections.length > 1 && !all) {
      this.linkLooseEnds(links, sections, (share) => progress(0.7 + share * 0.3));
      sections = this.connect(links);
    }
    if (sections.length > 1) {
      links.push(...this.weakLinks(sections));
      sections = this.connect(links);
    }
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

  /** Images that follow each other on a page that was watched. */
  private followed(): [number, number][] {
    const stretches = new Map<string, number[]>();
    this.landmarks.forEach((mark, i) => mark && stretches.set(mark.stretch, [...(stretches.get(mark.stretch) ?? []), i]));
    return [...stretches.values()].flatMap((images) => {
      images.sort((a, b) => this.landmarks[a]!.y - this.landmarks[b]!.y || a - b);
      return images.slice(1).map((lower, k): [number, number] => [Math.min(images[k], lower), Math.max(images[k], lower)]);
    });
  }

  /** Compares two images, and notes it if they belong together. */
  private link(links: Link[], a: number, b: number): boolean {
    const result = this.match(a, b);
    const confidence = grade(result, this.images[a], this.images[b], b - a === 1);
    if (!result.best || confidence === 'none') return false;
    links.push({ a, b, match: result.best, confidence, isKnown: result.isKnown });
    return true;
  }

  private connect(links: Link[]): Place[][] {
    return connect(this.images.length, links, (a, b, offset, isCertain) => this.contradicts(a, b, offset, isCertain));
  }

  /** What the rows of an image are counted from when a part of it is compared. */
  private top(image: number): number {
    return (this.images[image].strip.margins ?? NO_MARGINS).top;
  }

  /** The number of rows of an image, with those that are not compared. */
  private rows(image: number): number {
    const { rows, margins = NO_MARGINS } = this.images[image].strip;
    return margins.top + rows + margins.bottom;
  }

  /** What has to be added to the distance of two parts to get the distance of the images. */
  private shift(upper: number, lower: number): number {
    return this.top(upper) - this.top(lower);
  }

  /**
   * For many images in an order that is no help. Of two sections that belong together, one always
   * ends somewhere on the other. So every end is compared with the images that look most like it.
   */
  private linkLooseEnds(links: Link[], sections: Place[][], progress: (share: number) => void): void {
    const home = new Map(sections.flatMap((section, k) => section.map((place) => [place.image, k])));
    const ends = sections.flatMap((section) => [...new Set([section[0].image, section[section.length - 1].image])]);
    const guesses = new Map<string, Guess>();
    const likely = new Set<Guess>();
    for (const [k, end] of ends.entries()) {
      const partners: Guess[] = [];
      for (const other of home.keys()) {
        const [a, b] = other < end ? [other, end] : [end, other];
        const key = keyOf(a, b);
        if (home.get(other) === home.get(end) || this.cache.has(key)) continue;
        const guess = guesses.get(key) ?? { a, b, affinity: affinity(this.images[a], this.images[b]) };
        guesses.set(key, guess);
        partners.push(guess);
      }
      for (const guess of partners.sort((p, q) => q.affinity - p.affinity).slice(0, LIKELY)) likely.add(guess);
      progress(((k + 1) / ends.length) * 0.3);
    }
    let done = 0;
    let left = sections.length;
    for (const { a, b } of [...likely].sort((p, q) => q.affinity - p.affinity)) {
      const [from, to] = [home.get(a)!, home.get(b)!];
      if (this.link(links, a, b) && from !== to) {
        for (const [image, section] of home) if (section === from) home.set(image, to);
        // Everything hangs together now. More comparisons would not change the order.
        if (--left === 1) return;
      }
      progress(0.3 + (++done / likely.size) * 0.7);
      // If any of them belonged together, one of those that look most alike would have fitted.
      if (links.length === 0 && done >= this.images.length) return;
    }
  }

  /**
   * Sections that probably continue each other, although the overlap is too small to be certain. Only
   * taken when no other section fits either end nearly as well. A person is asked to look at them.
   */
  private weakLinks(sections: Place[][]): Link[] {
    const found: Link[] = [];
    for (const above of sections) {
      for (const below of sections) {
        if (above === below) continue;
        const [a, b] = [above[above.length - 1].image, below[0].image];
        if (!this.cache.has(a < b ? keyOf(a, b) : keyOf(b, a))) continue;
        const result = this.match(a, b);
        if (!result.best || result.best.offset <= 0 || grade(result, this.images[a], this.images[b], true) === 'none') continue;
        found.push({ a, b, match: result.best, confidence: 'check' });
      }
    }
    return found.filter((l) => found.every((other) => other === l || (other.a !== l.a && other.b !== l.b) || l.match.score > other.match.score * AHEAD));
  }

  /** Neighbours may owe their places to other images in between. What the two say themselves is a pixel more exact. */
  private settled(upper: number, lower: number, offset: number): number {
    const best = this.match(upper, lower).best;
    const own = best && best.offset + this.shift(upper, lower);
    return own !== null && Math.abs(own - offset) <= 1 ? own : offset;
  }

  /** Works out the joins for a given order. */
  stitch(order: number[], offsets: Offset[]): Join[] {
    const joins: Join[] = [];
    const known = order.slice(1).map((lower, k) => (offsets[k] === 'auto' ? this.guess(order[k], lower) : (offsets[k] as number | null)));
    const still = this.columns(order, known);
    let entered = 0;
    for (const [k, offset] of known.entries()) {
      const join = offset === null ? this.apart(order[k], order[k + 1], still[k]) : this.join(order[k], order[k + 1], offset, entered, still[k]);
      joins.push(join);
      entered = join.seam - join.offset;
    }
    return joins;
  }

  /** What stays where it is beside the content, for every two neighbours. */
  private columns(order: number[], offsets: (number | null)[]): Still[] {
    if (!this.mayHaveColumns || order.length < 2) return offsets.map(() => NO_COLUMNS);
    const top = Math.max(...order.map((i) => this.within[i].top));
    const end = Math.min(...order.map((i) => this.images[i].strip.rows - this.within[i].bottom));
    const neighbours = offsets.map((offset, k) => ({ upper: this.images[order[k]].strip, lower: this.images[order[k + 1]].strip, offset: offset && offset - this.shift(order[k], order[k + 1]) }));
    return stillSides(neighbours, top, end, this.turned).map((still, k) => below(still, this.top(order[k])));
  }

  /** The offset at which two images seem to belong together, or `null`. */
  private guess(upper: number, lower: number): number | null {
    const result = this.match(upper, lower);
    const known = result.best && result.best.offset > 0 && grade(result, this.images[upper], this.images[lower], true) !== 'none';
    return known ? result.best!.offset + this.shift(upper, lower) : null;
  }

  /**
   * Joins two images at a known offset, for example one the user dragged into place.
   * `entered` is the row at which the upper image itself comes into view; the seam stays below it.
   */
  join(upper: number, lower: number, offset: number, entered = 0, still = NO_COLUMNS): Join {
    const result = this.match(upper, lower);
    const best = result.best;
    const [top, shift] = [this.top(upper), this.shift(upper, lower)];
    const same = best !== null && best.offset + shift === offset;
    const others = (best && !same ? [best, ...result.others] : result.others).map((m) => m.offset + shift);
    return {
      upper,
      lower,
      offset,
      seam: this.seam(upper, lower, offset - shift, entered - top, still) + top,
      confidence: same ? grade(result, this.images[upper], this.images[lower], true) : 'check',
      alternatives: others.filter((o) => o > 0 && o !== offset).slice(0, 4),
      still,
    };
  }

  /** Puts two images below each other without claiming that they belong together. */
  apart(upper: number, lower: number, still = NO_COLUMNS): Join {
    const result = this.match(upper, lower);
    const rows = this.rows(upper);
    const all = (result.best ? [result.best, ...result.others] : []).map((m) => m.offset + this.shift(upper, lower));
    return {
      upper,
      lower,
      offset: rows - this.bars[upper].bottom - this.bars[lower].top,
      seam: rows - this.bars[upper].bottom,
      confidence: 'none',
      alternatives: all.filter((o) => o > 0).slice(0, 4),
      still,
    };
  }

  /**
   * Chooses the row where the picture changes from one image to the next: away from floating buttons,
   * away from anything that moved, and through empty space rather than through text.
   */
  private seam(upper: number, lower: number, offset: number, entered: number, still: Still): number {
    const a = this.images[upper];
    const b = this.images[lower];
    const { cols } = a.strip;
    const [first, last] = comparedColumns(cols);
    const [x0, x1] = [Math.max(first, still.left?.width ?? 0), Math.min(last, cols - (still.right?.width ?? 0))];
    const [above, below] = [this.within[upper], this.within[lower]];
    let from = Math.max(offset + below.top, above.top, entered + 1);
    let to = Math.min(a.strip.rows - above.bottom, b.strip.rows + offset - below.bottom);
    const narrow = (lo: number, hi: number): void => {
      if (Math.min(to, hi) - Math.max(from, lo) >= 4) [from, to] = [Math.max(from, lo), Math.min(to, hi)];
    };
    // Where the two agree, neither of them is covered by anything. See-through bars can still be in the way there.
    const run = verify(a, b, offset, this.shared);
    narrow(run.from, run.to);
    narrow(offset + below.softTop, a.strip.rows - above.softBottom);
    if (to - from < 4) return clamp(Math.round((from + to) / 2), Math.max(1, offset, entered), a.strip.rows);

    const rows = to - from;
    const floatingA = new Float64Array(rows + 1);
    const floatingB = new Float64Array(rows + 1);
    /** Differences that would show up with a seam at each row. */
    const apart = new Float64Array(rows + 1);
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
      // Closer to the end of the upper image, a bar of that one is the likely reason, and otherwise a bar of the lower one.
      if (y >= (offset + a.strip.rows) / 2) apart[k + 1] = mismatch;
      else {
        apart[0] += mismatch;
        apart[k + 1] = -mismatch;
      }
      local[k] = mismatch * 4 + busy;
    }
    for (let k = 1; k <= rows; k++) apart[k] += apart[k - 1];
    let best = Math.floor(rows / 2);
    let bestCost = Infinity;
    for (let k = 1; k < rows; k++) {
      let near = 0;
      for (let q = Math.max(0, k - 4); q < Math.min(rows, k + 4); q++) near += local[q];
      const floating = floatingA[k] + (floatingB[rows] - floatingB[k]);
      const cost = near + floating * 0.5 + apart[k] + (Math.abs(k - rows / 2) / rows) * 6;
      if (cost < bestCost) {
        bestCost = cost;
        best = k;
      }
    }
    return from + best;
  }

  /**
   * True when two images would share a good part of the screen at this offset but show different things.
   * What lies below a see-through bar looks different on every image, so that does not count. And if the
   * offset follows from a certain join, neither does the place where phones show messages that just came in.
   */
  private contradicts(a: number, b: number, offset: number, isCertain: boolean): boolean {
    const { softTop, softBottom: bottom } = this.shared;
    const top = isCertain ? Math.max(softTop, Math.round(this.images[a].strip.rows * NEWS)) : softTop;
    const shared = this.images[a].strip.rows - top - bottom - Math.abs(offset);
    if (shared < 60) return false;
    const m = verify(this.images[a], this.images[b], offset, { ...this.shared, top, bottom }, 4, true);
    return m.score < -300 && m.purity < 0.3;
  }

  /** Drops images that end no lower than the one above them: they have nothing new to show. From here on, all rows are those of the images. */
  private withoutDuplicates(section: Place[], duplicates: number[]): Place[] {
    const kept: Place[] = [];
    let end = -Infinity;
    for (const place of section.map(({ image, y }) => ({ image, y: y - this.top(image) })).sort((p, q) => p.y - q.y || p.image - q.image)) {
      const bottom = place.y + this.rows(place.image);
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
    return verify(this.images[upper], this.images[lower], offset - this.shift(upper, lower), this.shared);
  }
}

/** The bars of an image, when they were measured in a part of it. A bar goes on to the edge. */
function around({ top, bottom, softTop, softBottom }: Bars, { margins = NO_MARGINS }: Strip): Bars {
  const reach = (rows: number, margin: number): number => (rows > 0 ? rows + margin : 0);
  return { top: reach(top, margins.top), bottom: reach(bottom, margins.bottom), softTop: reach(softTop, margins.top), softBottom: reach(softBottom, margins.bottom) };
}

/** Counts the rows of a column from further up. */
function below({ left, right }: Still, rows: number): Still {
  return { left: left && { ...left, empty: left.empty + rows }, right: right && { ...right, empty: right.empty + rows } };
}

/** Where the content is on all screenshots, beside the columns that do not scroll. */
function contentBetween(columns: { left: number; right: number }[], cols: number): Range {
  const [first, last] = comparedColumns(cols);
  const [left, right] = [Math.max(0, ...columns.map((c) => c.left)), Math.max(0, ...columns.map((c) => c.right))];
  // The content has the larger part of the screen, or something else is going on.
  return left + right > cols * 0.7 ? [first, last] : [Math.max(first, left), Math.min(last, cols - right)];
}

/** Marks everything in columns that do not scroll as fixed. */
function markColumns(columns: { left: number; right: number }[], strips: Strip[], masks: Uint8Array[]): void {
  columns.forEach((own, i) => {
    if (own.left + own.right === 0) return;
    // Copies of a screenshot share their mask. That is how they are recognised later on.
    const mask = masks[i];
    for (let start = 0; start < mask.length; start += strips[i].cols) mask.fill(1, start, start + own.left).fill(1, start + strips[i].cols - own.right, start + strips[i].cols);
  });
}

/** Two images that might belong together. */
interface Guess {
  a: number;
  b: number;
  affinity: number;
}

interface Link {
  a: number;
  b: number;
  match: Match;
  confidence: Confidence;
  /** Whether somebody has watched the page between them. */
  isKnown?: boolean;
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
  // Where the page is empty, nothing speaks for a distance that is known, but nothing speaks against it.
  if (m && result.isKnown) return m.score >= 0 ? 'exact' : 'check';
  if (!m || m.score <= 0) return 'none';
  const even = breakEven(a, b);
  const convincing = even + (1 - even) * 0.6;
  // The same message can be on the screen twice. Wherever that alone fits nearly as well, it proves nothing.
  const rival = Math.max(0, ...result.others.filter((o) => o.purity >= even || o.runPurity > convincing).map((o) => o.runScore));
  const certain = isConvincing(m, even, a.strip.rows) && m.stray < (result.worth ?? Infinity) * 0.15;
  const tall = m.to - m.from >= a.strip.rows * 0.06;
  // Below a keyboard that only one of them shows, anything could be. So this is never called certain.
  if (result.loose) return neighbours && certain && rival < m.runScore * RIVAL ? 'check' : 'none';
  const isClear = 1 - m.runPurity <= (1 - Math.max(a.repetition, b.repetition)) * Math.min(CLEAR.most, CLEAR.least + (m.to - m.from) / a.strip.rows);
  if (certain && isClear && tall && rival < m.runScore * RIVAL && !result.repeated && !result.isPicture) return 'exact';
  if (!neighbours) return 'none';
  if (m.purity > even) return m.score > 60 ? 'check' : 'none';
  // A playing GIF can spoil most of the shared area. What is left still has to beat pure repetition.
  return m.evidence > 300 && m.purity > Math.max(0.35, repeats(a, b) + 0.15) ? 'check' : 'none';
}

/** Joins images along the most reliable links and sorts each connected group from top to bottom. */
function connect(n: number, links: Link[], contradicts: (a: number, b: number, offset: number, isCertain: boolean) => boolean): Place[][] {
  const parent = Array.from({ length: n }, (_, i) => i);
  const shift = new Array<number>(n).fill(0);
  const find = (i: number): number => {
    if (parent[i] === i) return i;
    const root = find(parent[i]);
    shift[i] += shift[parent[i]];
    parent[i] = root;
    return root;
  };
  const rank = (l: Link): number => (l.isKnown ? 2e9 : l.confidence === 'exact' ? 1e9 : 0) + l.match.score;
  for (const { a, b, match, confidence, isKnown } of [...links].sort((p, q) => rank(q) - rank(p))) {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) continue;
    // position(b) - position(a) must equal the offset.
    const move = shift[a] + match.offset - shift[b];
    const upper = Array.from({ length: n }, (_, i) => i).filter((i) => find(i) === ra);
    const lower = Array.from({ length: n }, (_, i) => i).filter((i) => find(i) === rb);
    if (!isKnown && upper.some((i) => lower.some((j) => (i !== a || j !== b) && contradicts(i, j, shift[j] + move - shift[i], confidence === 'exact')))) continue;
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

/** Name of a pair in the cache. The smaller index comes first. */
function keyOf(a: number, b: number): string {
  return `${a}:${b}`;
}

function flip(result: PairResult): PairResult {
  const turn = (m: Match): Match => ({ ...m, offset: -m.offset, from: m.from - m.offset, to: m.to - m.offset });
  return { ...result, best: result.best && turn(result.best), others: result.others.map(turn) };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
