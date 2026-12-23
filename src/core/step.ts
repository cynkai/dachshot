import { bestMovement, markedRows } from './motion.ts';
import type { Strip } from './types.ts';

/** Taller copies than this are compared with every other row only, if nothing quicker works. */
const TALL = 1300;
/** Every row is cut into so many pieces. Those that are the same further up or down say how far the page has moved. */
const PIECES = 6;
/** Brightness steps in a piece without which it is too plain to be recognised. */
const EDGES = 2;
const EDGE = 12;
/** Brightness steps that make up the rough shape of a piece. */
const SHAPE = 16;
/** A piece that is there more often than this says nothing. */
const COMMON = 12;
/** So many pieces have to agree, as a number and as a share of all, and so many times more than for any other movement. */
const ENOUGH = 24;
const SHARE = 0.12;
const AHEAD = 2.5;
/** Rows by which a full comparison can be wrong, and how many pieces it takes to correct it. */
const CLOSE = 8;
const FEW = 5;
/** How much of what both screens show has to be explained by the movement, and with how much there is nothing left to improve. */
const EXPLAINED = 0.45;
const CLEAN = 0.9;

/** Movements that are looked at more closely, the most likely ones first. */
const LIKELY = 6;
/** Brightness steps that come from the way through the browser. */
const NOISE = 8;
/** Pixels that can be different on a row that still counts as the same. */
const SPECKS = 5;
/** Pixels of the small copy that have to have moved so that they prove anything, and rows. That is a line of text. */
const SEEN = 120;
const SEEN_ROWS = 10;
/** Pixels that make a row count, and the share of them that has to be in the wrong place so that the row is. */
const FEWEST = 3;
const MISPLACED = 0.25;
/** A movement that leaves no more pixels unexplained than this, as a number or as a share, and explains so much of what has changed, needs no comparison with any other. */
const NONE = 6;
const HARDLY_ANY = 0.001;
const NEARLY_ALL = 0.6;
/**
 * If one leaves more, there must be no other that leaves so little and explains at least so many pixels and rows. So many
 * of those that anything speaks for are tried. In a list, all lines can be alike but for a number in each of them.
 */
const FLAWLESS = 1;
const EVIDENT = 60;
const EVIDENT_ROWS = 8;
const TRIED = 16;
/** What a movement may leave unexplained otherwise, as a share of the pixels and of the rows. A photo has many pixels, but it can be there twice. */
const LEFT_OVER = 0.04;
/** Any other movement has to leave so many times more unexplained, and so many pixels on top of it. */
const WORSE = 3;
const PLAINLY = 12;
/** Or what it explains has to be so many times further apart in brightness, and one step on top of it. */
const DIMMER = 1.4;
/** And it must not explain so many times more rows, unless there are half as many again that it does not. */
const MORE = 3;
/** For every line of text that fits, there may be so many that do not, and so much of a line may be wrong. */
const WRONG_LINES = 0.5;
const WRONG_ROWS = 0.3;
/** So many lines that fit are a proof if there is none that does not, and if so much of everything else fits. */
const PROOF = 2;
const MOSTLY = 0.8;
/** Rows by which a movement can be wrong although it explains everything. To find out, it is enough to look at one of so many rows. */
const NEAR = 3;
/** Brightness steps for which a pixel in the wrong place counts. */
const MISSED = 64;
/** One of so many rows shows whether a movement is worth a closer look. */
const SPARSE = 7;
/** Part of the area that scrolls that can look the same afterwards. If it is more, then something else has moved. */
const STAYS = 0.15;
/** How slow a movement is that can look like that, as a part of the same area. */
const SLOWLY = 0.05;
/** Part of the screen by which that area can turn out to be larger at a time. */
const GROWTH = 0.015;
/** As long as nobody knows that area, it should take so much of the screen. Otherwise, both screens have to have that much of it in common. */
const MOST = 0.6;
/** After a jump by more than this part of that area, another picture that looks the same can be in its place. */
const JUMP = 0.5;
/** Parts of the screen: a gap between two lines of text, what goes on for longer without one and so is a picture, and what has to be there besides. */
const GAP = 0.004;
const PICTURE = 0.08;
const BESIDES = 0.015;

/** The first row, and the one after the last. */
export type Area = [top: number, bottom: number];

export interface Step {
  /** Rows by which the page has moved. */
  by: number;
  isSure: boolean;
  /** Rows of the screen between which it scrolls, as far as these two screens tell. */
  area: Area | null;
}

/**
 * How far a page has moved from one screen to the next, or `null` when that cannot be told. `known` are the rows
 * between which it scrolls, if that has been seen before. If there were others in between, `isNext` is `false`.
 */
export function stepBetween(a: Strip, b: Strip, known: Area | null = null, isNext = true): Step | null {
  if (a.rows !== b.rows || a.cols !== b.cols) return null;
  const area = between(a, b, known);
  const height = area[1] - area[0];
  // From one screen to the next, there is hardly any time to come to something else that looks the same.
  const near = isNext ? height * JUMP : 0;
  /** Whether nothing but one picture speaks for a jump. Somebody can have posted it twice. */
  const isDoubtful = ({ by, content }: Found): boolean => Math.abs(by) > near && isOnePicture(content, a.rows);

  // Mostly, there are enough pieces that are the same to the last pixel. But a video has only one colour for every two
  // rows. After an odd number of rows, everything that is not grey looks a little different, and so does the smooth edge
  // of a letter. In a long list, the wrong place can be the one that looks the same then. So the rough shape has to agree.
  const common = new Common(a, b);
  const shapes = new Common(a, b, true);
  const exact = common.step();
  const quick = exact && shapes.isAlone(exact.by) ? exact : null;
  const fit = fitter(a, b, area, known);
  /** Whether a movement has flaws that another one does not have. */
  const isOutdone = (by: number): boolean => {
    const one = fit(by);
    if (!one || one.wrong <= Math.max(NONE, one.right * HARDLY_ANY)) return false;
    const others = [...new Set([...common.others(by), ...shapes.others(by)])];
    return others.some((other) => [other, other - 1, other + 1].some((near) => near !== 0 && isFlawless(fit, near)));
  };
  if (quick && quick.share > CLEAN && !isDoubtful(quick)) return { by: quick.by, isSure: !isOutdone(quick.by), area: quick.area };

  // If not, all pixels are compared, for the movements that most pieces speak for.
  const sure = (found: Found): Step => {
    const by = refined(found.by, fit);
    return { by, isSure: !isOutdone(by), area: found.area };
  };
  if (quick && Math.abs(quick.by) <= near) {
    const same = fit(quick.by);
    if (same && explainsAll(same)) return sure(same);
  }
  const likely = [...new Set([...common.likely, ...shapes.likely])];
  const fits = likely.map((by) => fit(by));
  const clear = settle(fits);
  if (clear && clear.wrong <= Math.max(NONE, clear.right * HARDLY_ANY) && clear.right > changedIn(a, b, area) * NEARLY_ALL && !isDoubtful(clear)) return sure(clear);

  // A full comparison finds others as well. It takes ten times as long.
  const isTall = a.rows > TALL;
  const best = isTall ? bestMovement(halved(a), halved(b)) : bestMovement(a, b);
  const moved = best?.isGuess ? null : best;
  // That is right to within a few rows. What is the same to the last pixel knows better.
  const [by = 0, ...others] = best ? [best.by, ...best.others].map((one) => common.closest(isTall ? one * 2 : one)) : [];
  if (moved?.isSure && by === 0 && others.length === 0) return { by, isSure: true, area: null };
  fits.push(...[by, by - 1, by + 1, ...others].filter((one) => one !== 0 && !likely.includes(one)).map((one) => fit(one)));
  const found = settle(fits);
  if (found) return isDoubtful(found) ? { by: found.by, isSure: false, area: null } : sure(found);

  // A bar of glass or a video can spoil a good part of the screen. Then it depends on the lines of text.
  const guess = quick ? quick.by : by;
  if (guess !== 0 && Math.abs(guess) <= near && (quick || moved?.isSure)) {
    const one = fit(guess);
    const lines = one && linesOf(one, a.rows);
    if (one && lines && lines.wrong <= lines.right * WRONG_LINES) return sure(one);
  }
  // Unless another movement leaves much less unexplained, however far it is.
  const isBeaten = (one: Fit): boolean => fits.some((other) => other !== null && Math.abs(other.by - one.by) > NEAR && other.right > one.right / 4 && other.wrong / other.right < one.wrong / one.right / 2);
  const proven = fits.filter((one) => one !== null && Math.abs(one.by) <= near && isProven(one, a.rows) && !isBeaten(one)) as Fit[];
  if (proven.length > 0 && proven.every((one) => Math.abs(one.by - proven[0].by) <= NEAR)) return sure(proven[0]);
  // What has changed only a little has not moved unless there is a sign of it.
  if (moved?.isSure && by === 0) return { by, isSure: true, area: null };
  return moved && { by, isSure: false, area: null };
}

/** What speaks for a movement. */
interface Found {
  by: number;
  area: Area;
  /** Rows of the later screen that have been somewhere else before. */
  content: number[];
}

/** What a movement explains, and what it does not. What stays in its place does not count, and neither does a plain colour. */
interface Fit extends Found {
  /** Pixels that are where it takes them, and those that are not. */
  right: number;
  wrong: number;
  /** Rows on which something is in the wrong place. */
  misfits: number[];
  /** How far the right pixels are apart in brightness, all in all. */
  apart: number;
}

/** Finds out how much a movement explains, or `null` if it cannot be the right one. It can look at `every` few rows only. */
type Fitter = (by: number, every?: number) => Fit | null;

function fitter(a: Strip, b: Strip, area: Area, known: Area | null): Fitter {
  const height = area[1] - area[0];
  let most = known || height > a.rows * MOST ? height : height * (1 - MOST);
  // A keyboard takes the field above it along when it goes away. But most of the page stays where it is then. If it only
  // moves on by a pixel or two, it looks nearly the same as well.
  if (known && marksOutside(b, known, area) > (known[1] - known[0]) * STAYS) most = height * SLOWLY;
  return (by, every = 1) => {
    if (Math.abs(by) > most) return null;
    const rough = fitOf(a, b, by, area, Math.max(every, SPARSE));
    // Hardly any movement explains anything. That shows soon.
    return every >= SPARSE || rough.wrong > rough.right ? rough : fitOf(a, b, by, area, every);
  };
}

/** The rows between the bars at both ends of the screen. A bar is whatever looks the same on both screens, and what is well outside of the area that is known. */
function between(a: Strip, b: Strip, known: Area | null): Area {
  const { cols, rows } = a;
  const more = Math.round(rows * GROWTH);
  const isStill = (y: number, specks: number): boolean => {
    let other = 0;
    for (let i = y * cols + 1, stop = (y + 1) * cols - 5; i < stop; i++) {
      const d = a.data[i] - b.data[i];
      if (d > NOISE || d < -NOISE) other++;
    }
    return other <= specks;
  };
  const look = (specks: number): Area => {
    let [top, bottom] = known ? [Math.max(1, known[0] - more), Math.min(rows - 1, known[1] + more)] : [1, rows - 1];
    while (top < bottom && isStill(top, specks)) top++;
    while (bottom > top && isStill(bottom - 1, specks)) bottom--;
    return [top, bottom];
  };
  // In a list, all lines can be the same but for a number in each of them.
  const area = look(SPECKS);
  return area[1] - area[0] > SEEN_ROWS ? area : look(0);
}

/**
 * Compares two screens pixel by pixel. A video has an even number of rows, so a browser may have made a window a single
 * row lower on its way. Then no row is exactly what it was before. But each pixel lies between those above and below it.
 */
function fitOf(a: Strip, b: Strip, by: number, [top, bottom]: Area, every: number): Fit {
  const { cols, rows } = a;
  const [before, after] = [a.data, b.data];
  const [content, misfits]: number[][] = [[], []];
  let [right, wrong, apart] = [0, 0, 0];
  for (let y = Math.max(top, top - by), end = Math.min(bottom, bottom - by); y < end; y += every) {
    let fits = 0;
    let fails = 0;
    // This runs a million times for every screen, so there is nothing in it that a browser could trip over.
    for (let i = y * cols + 1, j = i + by * cols, stop = (y + 1) * cols - 5; i < stop; i++, j++) {
      const now = after[i];
      const still = now - before[i];
      if (still <= NOISE && still >= -NOISE) continue;
      if (isPlain(after, i) && isPlain(before, j)) continue;
      const there = before[j];
      const d = now > there ? now - there : there - now;
      if (d <= NOISE || isBetween(now, there, before[j - cols], before[j + cols]) || isBetween(there, now, after[i - cols], after[i + cols])) {
        fits++;
        apart += d;
      } else fails++;
    }
    right += fits;
    wrong += fails;
    if (fits + fails >= FEWEST) (fails > (fits + fails) * MISPLACED ? misfits : content).push(y);
  }
  const [first, last] = [content[2] ?? 0, content[content.length - 3] ?? rows];
  return { by, right, wrong, apart, content, misfits, area: [Math.min(first, first + by), Math.max(last, last + by) + 1] };
}

/** Pixels between two rows that are not what they were before. */
function changedIn({ cols, data: before }: Strip, { data: after }: Strip, [top, bottom]: Area): number {
  let count = 0;
  for (let y = top; y < bottom; y++) {
    for (let i = y * cols + 1, stop = (y + 1) * cols - 5; i < stop; i++) {
      const d = after[i] - before[i];
      if ((d > NOISE || d < -NOISE) && !isPlain(after, i)) count++;
    }
  }
  return count;
}

/** Whether there is no edge at a pixel. A plain colour is the same everywhere, and a gradient looks alike in many places. */
function isPlain(data: Uint8Array, i: number): boolean {
  const step = data[i + 1] - data[i - 1];
  return step <= EDGE && step >= -EDGE;
}

/** Rows of the first area, but not of the second one, on which there is anything. */
function marksOutside(strip: Strip, [top, bottom]: Area, [from, to]: Area): number {
  const marked = markedRows(strip);
  let count = 0;
  for (let y = top; y < bottom; y++) if ((y < from || y >= to) && marked[y]) count++;
  return count;
}

function isBetween(value: number, a: number, b: number, c: number): boolean {
  const low = value + NOISE;
  const high = value - NOISE;
  return (a <= low || b <= low || c <= low) && (a >= high || b >= high || c >= high);
}

/** Something that goes on for a while without a gap: a line of text or a picture. Counts the rows of it that fit, and those that do not. */
interface Block {
  right: number;
  wrong: number;
}

function blocksOf(content: number[], misfits: number[], rows: number): Block[] {
  const blocks: Block[] = [];
  let last = -Infinity;
  for (let i = 0, k = 0; i < content.length || k < misfits.length; ) {
    const isRight = (content[i] ?? Infinity) < (misfits[k] ?? Infinity);
    const y = isRight ? content[i++] : misfits[k++];
    if (y - last > Math.max(2, rows * GAP)) blocks.push({ right: 0, wrong: 0 });
    blocks[blocks.length - 1][isRight ? 'right' : 'wrong']++;
    last = y;
  }
  return blocks;
}

/** Whether these rows are nearly all from one picture. */
function isOnePicture(content: number[], rows: number): boolean {
  const largest = Math.max(0, ...blocksOf(content, [], rows).map(({ right }) => right));
  return content.length === 0 || (largest > rows * PICTURE && content.length - largest < rows * BESIDES);
}

/** How many lines of text are where a movement takes them, and how many are not. At both ends of the screen, there can be bars. */
function linesOf({ content, misfits }: Fit, rows: number): Block {
  const lines = blocksOf(content, misfits, rows)
    .slice(1, -1)
    .filter(({ right, wrong }) => right + wrong <= rows * PICTURE);
  const wrong = lines.filter((line) => line.wrong > (line.right + line.wrong) * WRONG_ROWS).length;
  return { right: lines.length - wrong, wrong };
}

function isProven(fit: Fit, rows: number): boolean {
  const { right, wrong } = linesOf(fit, rows);
  return right >= PROOF && wrong === 0 && fit.content.length > (fit.content.length + fit.misfits.length) * MOSTLY;
}

/** Whether everything is where a movement takes it. One of a few rows shows if it is not. */
function isFlawless(fit: Fitter, by: number): boolean {
  if ((fit(by, SPARSE)?.wrong ?? Infinity) > FLAWLESS) return false;
  const { wrong, right, content } = fit(by)!;
  return wrong <= Math.max(FLAWLESS, right * HARDLY_ANY) && right >= EVIDENT && content.length >= EVIDENT_ROWS;
}

const isSeen = ({ right, content }: Fit): boolean => right >= SEEN && content.length >= SEEN_ROWS;
const explainsAll = (fit: Fit): boolean => isSeen(fit) && fit.wrong <= fit.right * LEFT_OVER && fit.misfits.length <= fit.content.length * LEFT_OVER;

/** The only one of these movements that explains everything, if there is one. */
function settle(all: (Fit | null)[]): Fit | null {
  const fits = all.filter((fit) => fit !== null && isSeen(fit)) as Fit[];
  const share = ({ wrong, right }: Fit): number => wrong / right;
  const distance = ({ apart, right }: Fit): number => apart / right;
  const good = fits.filter(explainsAll);
  if (good.length === 0) return null;
  const proof = Math.max(...good.map(({ right }) => right));
  const [best] = good.filter(({ right }) => right > proof / 2).sort((p, q) => share(p) - share(q));
  const isAsGood = (other: Fit): boolean => other.right > best.right / 4 && share(other) < share(best) * WORSE + PLAINLY / best.right && distance(other) < distance(best) * DIMMER + 1;
  // A few lines that fit to the last pixel say less than a whole page that fits but for its bars.
  const saysMore = ({ content, misfits }: Fit): boolean => content.length > best.content.length * MORE && misfits.length < content.length / 2;
  return fits.some((other) => Math.abs(other.by - best.by) > NEAR && (isAsGood(other) || saysMore(other))) ? null : best;
}

/** A few rows more or less can explain just as much. What is closest in brightness is right. */
function refined(by: number, fit: Fitter): number {
  let best = by;
  let least = Infinity;
  for (let near = by - NEAR; near <= by + NEAR; near++) {
    const one = fit(near, NEAR);
    if (!one || one.right < SEEN / NEAR) continue;
    const distance = (one.apart + one.wrong * MISSED) / (one.right + one.wrong);
    if (distance < least) [best, least] = [near, distance];
  }
  return best;
}

/** Joins every two rows into one. */
function halved({ cols, rows, group, data }: Strip): Strip {
  const half = new Uint8Array(cols * (rows >> 1));
  for (let y = 0, i = 0; y + 1 < rows; y += 2) for (let k = y * cols; k < (y + 1) * cols; k++, i++) half[i] = (data[k] + data[k + cols]) >> 1;
  return { cols, rows: rows >> 1, group: group / 2, data: half };
}

/**
 * Counts for every possible movement how many pieces of rows it explains. That takes a tenth of the
 * time of a full comparison, but only works while the same thing looks the same to the last pixel.
 */
class Common {
  private readonly rows: number;
  private readonly before: Uint32Array;
  private readonly after: Uint32Array;
  /** What stays where it is does not count, and neither does anything that looks like it. A wallpaper is made of many equal tiles. */
  private readonly still = new Set<number>([0]);
  private readonly votes: Float32Array;
  /** The same for pieces that are there only once. In a table, everything else fits in more than one place. */
  private readonly single: Float32Array;
  private all = 0;

  /** With `isRough`, two pieces are the same if they have the same shape. */
  constructor(a: Strip, b: Strip, isRough = false) {
    const { rows } = a;
    this.rows = rows;
    const [before, after] = [piecesOf(a, isRough), piecesOf(b, isRough)];
    [this.before, this.after] = [before, after];
    for (let i = 0; i < before.length; i++) if (before[i] === after[i]) this.still.add(before[i]);
    this.votes = new Float32Array(rows * 2);
    this.single = new Float32Array(rows * 2);
    const places = placesOf(before, this.still);
    for (const [piece, list] of placesOf(after, this.still)) {
      this.all += list.length;
      const known = places.get(piece);
      if (!known || known.length > COMMON) continue;
      for (const to of list) {
        for (const from of known) {
          if ((from - to) % PIECES !== 0) continue;
          const step = (from - to) / PIECES + rows;
          this.votes[step] += 1 / known.length;
          if (known.length === 1 && list.length === 1) this.single[step]++;
        }
      }
    }
  }

  /** The movement that most pieces agree on, and how much of what has changed it explains. */
  step(): (Found & { share: number }) | null {
    const { rows, before, after, still } = this;
    const best = clearWinner(this.votes, Math.max(ENOUGH, this.all * SHARE)) ?? clearWinner(this.single, ENOUGH);
    if (best === null) return null;
    const by = best - rows;
    // Everything that both screens show has to have moved like this. A face or a word can be there twice.
    const content: number[] = [];
    let [explained, changed] = [0, 0];
    for (let y = Math.max(0, -by); y < Math.min(rows, rows - by); y++) {
      let fits = 0;
      for (let k = y * PIECES; k < (y + 1) * PIECES; k++) {
        const [now, there] = [after[k], before[k + by * PIECES]];
        if (still.has(now) && still.has(there)) continue;
        changed++;
        if (now === there) fits++;
      }
      explained += fits;
      if (fits > 0) content.push(y);
    }
    if (explained < changed * EXPLAINED) return null;
    // A single row can look alike by accident.
    const [first, last] = [content[2] ?? 0, content[content.length - 3] ?? rows];
    return { by, area: [Math.min(first, first + by), Math.max(last, last + by) + 1], content, share: explained / changed };
  }

  /** Whether no other movement comes close to a given one. */
  isAlone(by: number): boolean {
    const { votes, rows } = this;
    let others = 0;
    for (let k = 0; k < votes.length; k++) if (Math.abs(k - rows - by) > 2) others = Math.max(others, votes[k]);
    return votes[by + rows] >= others * AHEAD;
  }

  /** Movements with the most votes, although none of them has enough. */
  get likely(): number[] {
    return this.first(this.votes, LIKELY);
  }

  /** Movements that more than a single piece speaks for, but for a given one. */
  others(by: number): number[] {
    return [this.votes, this.single].flatMap((votes) => this.first(votes, TRIED, (one) => votes[one + this.rows] > 1 && Math.abs(one - by) > NEAR));
  }

  private first(votes: Float32Array, count: number, isAsked: (by: number) => boolean = () => true): number[] {
    const { rows } = this;
    const best: number[] = [];
    for (let k = 0; k < votes.length; k++) {
      if (votes[k] === 0 || k === rows || !isAsked(k - rows)) continue;
      const at = best.findIndex((other) => votes[k] > votes[other]);
      if (at >= 0) best.splice(at, 0, k);
      else if (best.length < count) best.push(k);
      if (best.length > count) best.pop();
    }
    return best.map((k) => k - rows);
  }

  /** The movement close to a given one that explains most, if any of them explains something. */
  closest(by: number): number {
    let best = by;
    for (let other = by - CLOSE; other <= by + CLOSE; other++) if ((this.votes[other + this.rows] ?? 0) > Math.max(FEW, this.votes[best + this.rows] ?? 0)) best = other;
    return best;
  }
}

/** Where every piece is, but for some of them. */
function placesOf(pieces: Uint32Array, without: Set<number>): Map<number, number[]> {
  const places = new Map<number, number[]>();
  for (let i = 0; i < pieces.length; i++) {
    if (without.has(pieces[i])) continue;
    const list = places.get(pieces[i]);
    if (list) list.push(i);
    else places.set(pieces[i], [i]);
  }
  return places;
}

/** The place with the most votes, if it has enough of them and no other one comes close. */
function clearWinner(votes: Float32Array, enough: number): number | null {
  let best = 0;
  for (let k = 1; k < votes.length; k++) if (votes[k] > votes[best]) best = k;
  let second = 0;
  for (let k = 0; k < votes.length; k++) if (Math.abs(k - best) > 2) second = Math.max(second, votes[k]);
  return votes[best] >= enough && votes[best] >= second * AHEAD ? best : null;
}

/** One number for every piece of every row, or 0 where there is next to nothing on it. With `isRough`, it only tells where it gets much darker or brighter. */
function piecesOf({ cols, rows, data }: Strip, isRough: boolean): Uint32Array {
  const edge = isRough ? SHAPE : EDGE;
  const pieces = new Uint32Array(rows * PIECES);
  const bounds = Array.from({ length: PIECES + 1 }, (_, k) => 1 + Math.floor((k * (cols - 6)) / PIECES));
  for (let y = 0; y < rows; y++) {
    for (let k = 0; k < PIECES; k++) {
      let hash = 2166136261 ^ k;
      let edges = 0;
      for (let i = y * cols + bounds[k], stop = y * cols + bounds[k + 1]; i < stop; i++) {
        const step = data[i + 1] - data[i];
        if (step > edge || step < -edge) edges++;
        hash = Math.imul(hash ^ (isRough ? (step > edge ? 1 : step < -edge ? 2 : 0) : data[i]), 16777619);
      }
      if (edges >= EDGES) pieces[y * PIECES + k] = hash >>> 0 || 1;
    }
  }
  return pieces;
}
