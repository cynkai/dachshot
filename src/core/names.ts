import type { Place, Rect } from './plan.ts';
import type { Pixels } from './types.ts';

/** How bright a part of a screenshot is. Every row is mixed with its neighbours: a picture that was scaled can put the same text between two rows. */
interface Area {
  image: number;
  rect: Rect;
  light: Uint8Array;
  /** The rows between the bars, and the row of the whole chat at which the screenshot begins, if that is known. */
  bars: [from: number, to: number];
  start: number | null;
}

/** Where something is written. A bar can cover its upper or its lower part. */
export interface Written {
  rect: Rect;
  missing: 'top' | 'bottom' | null;
}

/** A line of text that may be a name. */
export interface Line extends Written {
  area: Area;
  /** Brightness of what is behind the letters, and whether that is the page itself instead of a bubble. */
  ground: number;
  isOnPage: boolean;
  style: Style;
  tone: [number, number, number];
}

/** A profile picture, and what is written where the name that goes with it may be. */
export interface Speaker {
  image: number;
  rect: Rect;
  /** The same number for pictures that are one and the same, seen on screenshots that overlap. */
  spot: number;
  /** Lines next to its upper half, from top to bottom, and everything else that is there. */
  beside: Line[];
  /** What is written above the name, but begins somewhere else, such as who has passed the message on. */
  notes: Line[];
  area: Area | null;
  /**
   * The first lines since the picture before. Some apps show the picture of somebody beside the last
   * of several messages in a row, and the name above the first one.
   */
  above: Line[];
  /** Whether it is the first picture of its screenshot. Then `above` can begin in the middle of what somebody says. */
  isFirst: boolean;
  /** Whether a line of text begins below the picture, right where the picture begins. */
  isOver: boolean;
  /** Whether it is right below the bar. There it can stay while a long message scrolls by, so that any line of that message is beside it. */
  isTop: boolean;
  /** Whether several screenshots have one at that very place, and whether the line beside it is at the same place every time as well. */
  isStuck: boolean;
  isRow: boolean;
}

export interface Name extends Place {
  tone: [number, number, number];
  /** Whether another screenshot may show more of it: a bar covers a part of it, or it is not known whose it is. */
  isPoor: boolean;
  /** The row of the whole chat at which it begins. */
  at: number | null;
}

type Side = 'beside' | 'above';

/** How many of the lines have to go on in the same way for that to be a part of the name. Compression spoils a letter now and then. */
const AGREE = 0.4;
/** So many pictures of one person, or of all others, are compared. More would only take longer. */
const ENOUGH = 8;
/** Pixels that are kept above and below a line, in case something else begins a little earlier. */
const MARGIN = 8;

/** What can be read of a screenshot: rows between two bars, a little away from them, and `wide` columns at most. */
export interface Readable {
  wide: number;
  from: number;
  to: number;
  bars: [from: number, to: number];
  start: number | null;
  /** Columns in which nothing is written, so that they have the colour of the page: at the edge of the screen, or beside the pictures. */
  page: { x: number; w: number };
}

/** Keeps the lines at some places of a screenshot, but none of its colours. That takes a fifth of the memory. */
export function readLines(image: number, pixels: Pixels, places: Written[], { wide, from, to, bars, start, page }: Readable, more?: Rect): { lines: Line[]; area: Area | null } {
  const written = places.map(({ rect, missing }) => ({ missing, rect: { ...rect, w: Math.min(rect.w, wide, pixels.width - rect.x) } }));
  const all = [...written.map(({ rect }) => rect), ...(more ? [more] : [])];
  if (all.length === 0) return { lines: [], area: null };
  const x = Math.max(0, Math.min(...all.map((r) => r.x)) - MARGIN);
  const y = Math.max(from, Math.round(Math.min(...all.map((r) => r.y))) - MARGIN);
  const right = Math.min(pixels.width, Math.round(Math.max(...all.map((r) => r.x + r.w))) + MARGIN);
  const bottom = Math.max(y, Math.min(to, Math.round(Math.max(...all.map((r) => r.y + r.h))) + MARGIN));
  const area: Area = { image, rect: { x, y, w: right - x, h: bottom - y }, light: new Uint8Array((right - x) * (bottom - y)), bars, start };
  const { width, height, data } = pixels;
  const bright = (p: number): number => 77 * data[p] + 150 * data[p + 1] + 29 * data[p + 2];
  for (let row = y, i = 0; row < bottom; row++) {
    const [above, below] = [row > 0 ? -width * 4 : 0, row < height - 1 ? width * 4 : 0];
    for (let p = (row * width + x) * 4, end = p + area.rect.w * 4; p < end; p += 4, i++) area.light[i] = (bright(p + above) + 2 * bright(p) + bright(p + below) + 512) >> 10;
  }
  return { area, lines: written.map((place) => lineAt(area, place, pixels, page)) };
}

function lineAt(area: Area, { rect: place, missing }: Written, pixels: Pixels, page: Readable['page']): Line {
  const ground = groundOf(area, place);
  const rect = fitted(area, place, ground);
  const style = styleOf(area, rect, ground, pixels);
  if (missing) {
    // What goes on below a bar is hidden up to the bar, and no further.
    const [top, end] = [missing === 'top' ? area.bars[0] : rect.y, missing === 'bottom' ? area.bars[1] : rect.y + rect.h];
    // Letters can be wider where they cannot be seen.
    const pad = Math.round(place.h * 0.5);
    const x = Math.max(0, rect.x - pad);
    Object.assign(rect, { x, w: Math.min(pixels.width, rect.x + rect.w + pad) - x, y: top, h: Math.max(1, end - top) });
  }
  const [r, g, b] = toneOf(pixels, { ...page, y: rect.y, h: rect.h });
  const isOnPage = Math.abs((77 * r + 150 * g + 29 * b) / 256 - ground) < 8;
  return { rect, missing, area, ground, isOnPage, style, tone: toneOf(pixels, rect) };
}

/** Moves the upper and the lower edge of a line to where its letters begin and end. Of small letters, only a part may have been recognised. */
function fitted(area: Area, rect: Rect, ground: number): Rect {
  const most = strongest(area, rect, ground);
  const rows = Math.round(rect.h) + 2 * MARGIN;
  const ink = new Uint32Array(rows);
  const top = Math.round(rect.y) - MARGIN;
  each(area, { ...rect, y: top, h: rows }, (i) => {
    if (Math.abs(area.light[i] - ground) > most * 0.45) ink[area.rect.y + Math.floor(i / area.rect.w) - top]++;
  });
  // The next line can be close, and compression can blur the space between. So this begins in the middle of the line, and does not go far.
  const middle = MARGIN + Math.round(rect.h * 0.2);
  const inside = ink.subarray(middle, rows - middle);
  const start = middle + inside.indexOf(Math.max(...inside));
  const reach = Math.min(MARGIN, Math.round(rect.h * 0.5));
  const gap = Math.round(rect.h * 0.12);
  const edge = (step: 1 | -1): number => {
    let last = start;
    for (let row = start; row >= MARGIN - reach && row < rows - MARGIN + reach && Math.abs(row - last) <= gap + 1; row += step) if (ink[row] > 0) last = row;
    return last;
  };
  const [first, last] = [edge(-1), edge(1)];
  const pad = Math.max(1, Math.round((last - first) * 0.15));
  return { ...rect, y: top + first - pad, h: last - first + 1 + 2 * pad };
}

/** The strongest contrast to the background within a rectangle. */
function strongest(area: Area, rect: Rect, ground: number): number {
  let most = 0;
  each(area, rect, (i) => {
    most = Math.max(most, Math.abs(area.light[i] - ground));
  });
  return most;
}

/** The most common brightness in and around a rectangle. */
function groundOf(area: Area, { x, y, w, h }: Rect): number {
  const counts = new Uint32Array(256);
  const side = Math.round(h * 0.5);
  each(area, { x: x - side, y: y - 4, w: w + 2 * side, h: h + 8 }, (i) => counts[area.light[i]]++);
  return counts.indexOf(Math.max(...counts));
}

function each({ rect, light }: Area, { x, y, w, h }: Rect, visit: (i: number, column: number) => void): void {
  const [x0, x1] = [Math.max(0, Math.round(x - rect.x)), Math.min(rect.w, Math.round(x + w - rect.x))];
  const [y0, y1] = [Math.max(0, Math.round(y - rect.y)), Math.min(light.length / rect.w, Math.round(y + h - rect.y))];
  for (let row = y0; row < y1; row++) for (let col = x0; col < x1; col++) visit(row * rect.w + col, col - x0);
}

/** The average colour of a part of a screenshot. */
export function toneOf({ width, height, data }: Pixels, { x, y, w, h }: Rect): [number, number, number] {
  const sum = [0, 0, 0];
  const [x0, x1, y0, y1] = [Math.max(0, Math.round(x)), Math.min(width, Math.round(x + w)), Math.max(0, Math.round(y)), Math.min(height, Math.round(y + h))];
  for (let row = y0; row < y1; row++) for (let col = x0; col < x1; col++) for (let c = 0; c < 3; c++) sum[c] += data[(row * width + col) * 4 + c];
  return sum.map((v) => Math.round(v / Math.max(1, (x1 - x0) * (y1 - y0)))) as [number, number, number];
}

/** In what a line of text can differ from another one, each as a multiple of a difference that anybody would notice. */
interface Style {
  size: number;
  /** Brightness of the letters and of what is behind them, and how colourful the letters are. */
  ink: number;
  ground: number;
  colour: number;
}
const TRAITS = ['size', 'ink', 'ground', 'colour'] as const;

function styleOf(area: Area, rect: Rect, ground: number, { width, data }: Pixels): Style {
  const most = strongest(area, rect, ground);
  const sum = [0, 0, 0];
  let count = 0;
  each(area, rect, (i) => {
    if (Math.abs(area.light[i] - ground) < most * 0.7) return;
    count++;
    const p = ((area.rect.y + Math.floor(i / area.rect.w)) * width + area.rect.x + (i % area.rect.w)) * 4;
    for (let c = 0; c < 3; c++) sum[c] += data[p + c];
  });
  const [r, g, b] = sum.map((v) => v / Math.max(1, count));
  return { size: Math.log(rect.h) / Math.log(1.2), ink: (r + 2 * g + b) / 4 / 60, ground: ground / 10, colour: (Math.max(r, g, b) - Math.min(r, g, b)) / 40 };
}

/**
 * Finds the names of every person in a chat. A name is the same every time, while messages are not,
 * and it is in the same place for everybody. Where nobody speaks twice, it can still be told by the
 * way it is written. `tails` are the lines below the last picture of every screenshot. The picture
 * that goes with them may be below the bar. `strangers` are pictures of which so little can be seen
 * that nobody knows whose they are. What is found for them comes with the names of the first person.
 */
export function findNames(everybody: Speaker[][], tails: Line[][], strangers: Speaker[]): Name[][] {
  // A name moves with everything else, and a picture that stays loses it.
  const people = everybody.map((all) => all.filter(({ isStuck }) => !isStuck));
  const hasStuck = everybody.flat().some(({ isStuck }) => isStuck);
  const others = (k: number): Speaker[][] => people.filter((_, n) => n !== k);
  const [beside, above] = (['beside', 'above'] as const).map((side) => people.map((all, k) => sameNames(all, others(k), side)));
  const count = (list: (Known | null)[]): number => list.reduce((n, one) => n + (one ? bySpot([...one.names.keys()]).length : 0), 0);
  // The name above a single message is beside the picture as well. So where it is beside, both ways find the same ones.
  let side: Side = count(above) > count(beside) ? 'above' : 'beside';
  let found = side === 'above' ? above : beside;
  const speakers = people.flat();
  let usual = Usual.from(everybody.flat(), found.flatMap((one) => (one ? [...one.names] : [])), side);
  if (usual) {
    // Whoever says the same twice has something else in common. It is not written like the names of the others.
    const isRight = (one: Known): boolean => [...one.names].filter(([speaker, name]) => usual!.fits(speaker, name)).length >= one.names.size / 2;
    found = found.map((one, k) => (one && !isRight(one) ? sameNames(people[k], others(k), side, usual!) : one));
  } else {
    for (side of ['beside', 'above'] as const) {
      usual = Usual.guess(everybody, side);
      if (usual || hasStuck) break;
    }
  }
  // Many people can share one picture that is there by default. Then they have nothing in common but a date.
  const heading = Usual.heading(everybody, hasStuck ? 1 : 2);
  if (heading && !(usual && side === 'beside' && usual.isFirst(speakers))) {
    [usual, side] = [heading, 'beside'];
    found = beside.map((one) => (one && [...one.names].every(([speaker, name]) => name.rect.y === speaker.beside[0].rect.y) ? one : null));
  }
  if (!usual) return people.map(() => []);
  const bylines = side === 'beside' ? bylinesOf(speakers) : new Map<Speaker, Line[]>();
  const names = everybody.map((all, k) =>
    all.flatMap((speaker): Name[] => {
      const one = found[k];
      const sure = one?.names.get(speaker);
      const own = sure ? [nameIn(sure)] : usual!.nameOf(speaker, one?.width ?? null);
      return own.length > 0 ? [...own, ...[...speaker.notes, ...(bylines.get(speaker) ?? [])].map(nameIn)] : own;
    }),
  );
  const widest = Math.max(0, ...found.map((one) => one?.width ?? 0));
  for (const lines of tails) {
    for (const line of lines) {
      const k = found.findIndex((one) => one && commonStart(one.name, line).length >= one.core * 0.9);
      // Names above the messages are written in their own way, and only the first line can be one. Whose it is does not matter then.
      if (k < 0 && (side !== 'above' || line !== lines[0] || !usual.isWritten(line))) continue;
      names[Math.max(0, k)].push(k < 0 ? { ...nameIn(widened(line, widest)), isPoor: true } : nameIn(shortened(line, found[k]!.width)));
      break;
    }
  }
  names[0].push(...strangers.flatMap((speaker) => usual.nameOf(speaker, null, widest).map((name) => ({ ...name, isPoor: true }))));
  // What is hidden on one screenshot is hidden on all that show the same spot. So the best view of a name is enough.
  const good = names.flat().filter((name) => !name.isPoor);
  const isKnown = ({ isPoor, at, rect }: Name): boolean => isPoor && at !== null && good.some((one) => one.at !== null && at < one.at + one.rect.h && at + rect.h > one.at && Math.abs(one.rect.x - rect.x) < one.rect.h * 2);
  return names.map((list) => list.filter((name) => !isKnown(name)));
}

/**
 * What is written below a name in a paler colour is no message, but a second name such as the one with
 * an @ in front of it, or a date. Names can be bold, so that messages look a little paler as well. If
 * there are other lines to compare with, it has to be paler than those. Otherwise it takes more.
 */
const PALER = { name: 0.8, message: 0.85, alone: 0.65 };

/** Second names, dates and whatever else is said about somebody below their name. Where messages begin below the pictures, that is everything beside them. */
function bylinesOf(speakers: Speaker[]): Map<Speaker, Line[]> {
  const contrast = ({ style, ground }: Line): number => Math.abs(style.ink * 60 - ground);
  const below = speakers.flatMap((speaker): [Speaker, Line, Line[]][] => {
    const [name, ...lines] = speaker.beside.filter((line) => line.isOnPage && !line.missing);
    const near = lines.filter(({ rect }) => rect.y + rect.h / 2 < speaker.rect.y + speaker.rect.h);
    return name && near.length > 0 ? [[speaker, name, near]] : [];
  });
  const isUsual = (some: Speaker[], all: Speaker[], share: number): boolean => bySpot(some).length > 1 && some.length >= all.length * share;
  const said = speakers.flatMap(({ above }) => above.filter((line) => line.isOnPage && !line.missing).map(contrast));
  const isPale = (line: Line, name: Line): boolean => contrast(line) < contrast(name) * (said.length > 1 ? PALER.name : PALER.alone) && (said.length < 2 || contrast(line) < middle(said) * PALER.message);
  const pale = below.filter(([, name, lines]) => lines.every((line) => isPale(line, name)));
  const [all, paler] = [below, pale].map((list) => list.map(([speaker]) => speaker));
  const found = isUsual(speakers.filter(({ isOver }) => isOver), speakers, 0.5) ? below : isUsual(paler, all, 0.7) ? pale : [];
  return new Map(found.map(([speaker, , lines]) => [speaker, lines]));
}

const named = ({ image, start }: Area, rect: Rect, tone: Name['tone'], isPoor: boolean): Name => ({ image, rect, tone, isPoor, at: start === null ? null : start + rect.y });
const nameIn = ({ area, rect, tone, missing }: Line): Name => named(area, rect, tone, missing !== null);

/** The name of a person, and where it was found, always looking the same. */
interface Known {
  name: Line;
  /** How wide the whole name is, and the part of it that nearly all lines have in common. After it, there may be a time that some of them share. */
  width: number;
  core: number;
  names: Map<Speaker, Line>;
}

/**
 * What the lines that go with one person's pictures have in common at their start. That is the name,
 * perhaps followed by a time that is different every time. Lines that share nothing are messages.
 */
function sameNames(all: Speaker[], others: Speaker[][], side: Side, usual: Usual | null = null): Known | null {
  const linesOf = (speaker: Speaker): Line[] => speaker[side].filter((line) => !line.missing && (!usual || usual.fits(speaker, line)));
  const speaking = all.filter((s) => linesOf(s).length > 0);
  // Where screenshots overlap, everything is there twice, and not only the name.
  const some = sample(bySpot(speaking), ENOUGH);
  const candidates: { line: Line; order: number; width: number; core: number; votes: number }[] = [];
  // The first one may be the odd one, for example because something covers half of it.
  for (const spot of some.slice(0, 4)) {
    for (const { line, order } of spot.flatMap((speaker) => linesOf(speaker).map((one) => ({ line: one, order: speaker[side].indexOf(one) })))) {
      const lengths = some.filter((s) => s !== spot).map((other) => Math.max(...other.flatMap(linesOf).map((one) => commonStart(line, one).length))).sort((a, b) => b - a);
      const width = lengths.find((l) => lengths.filter((other) => other >= l * 0.95).length >= Math.max(1, lengths.length * AGREE)) ?? 0;
      const voters = lengths.filter((other) => other >= width * 0.5);
      const votes = 1 + voters.length;
      if (width > 0 && votes >= some.length * 0.5) candidates.push({ line, order, width, core: voters[Math.ceil((voters.length - 1) * 0.85)], votes });
    }
  }
  // What is written beside everybody is no name, but for example a row of buttons. One other person
  // is not everybody: if something touches a picture, somebody can look like two.
  const strangers = sample(others.map((list) => sample(list.filter((s) => s[side].length > 0), 3)).filter((list) => list.length > 0), ENOUGH);
  const isCommon = ({ line, width }: (typeof candidates)[number]): boolean => {
    const alike = strangers.filter((list) => list.filter((other) => other[side].some((one) => commonStart(line, one).length >= width * 0.95)).length > list.length / 2);
    return alike.length >= Math.max(2, strangers.length / 2) || (strangers.length === 1 && alike.length === 1 && alike[0].length > 2);
  };
  // Two messages can begin with the same word. The name comes first.
  const best = candidates.sort((a, b) => b.votes - a.votes || a.order - b.order || b.width - a.width).find((one) => !isCommon(one));
  if (!best) return null;
  const { line: name, width, core } = best;
  const names = new Map<Speaker, Line>();
  let share = 0;
  for (const speaker of speaking) {
    for (const line of linesOf(speaker)) {
      const { length, dx } = line === name ? { length: width, dx: 0 } : commonStart(name, line);
      if (length < core * 0.9) continue;
      // The first letters are not always a part of the line, and a speck in front of them can be one.
      // Whatever follows the part that is the same may still be a part of the name.
      share += Math.min(1, width / line.rect.w);
      const [from, start] = [line.rect.x, line.rect.x + dx];
      const x = Math.min(from, start);
      names.set(speaker, { ...line, rect: { ...line.rect, x, w: Math.max(start + length, Math.min(start + width, from + line.rect.w)) - x } });
      break;
    }
  }
  share /= Math.max(1, names.size);
  // Two messages can begin with the same word, and then they go on.
  if (share < 0.3 && bySpot([...names.keys()]).length < 3) return null;
  return { name, width, core, names };
}

/** Puts pictures together that are the same one on different screenshots. */
function bySpot(speakers: Speaker[]): Speaker[][] {
  const spots = new Map<number, Speaker[]>();
  for (const speaker of speakers) spots.set(speaker.spot, [...(spots.get(speaker.spot) ?? []), speaker]);
  return [...spots.values()];
}

/** Some of a list, spread evenly over all of it. */
function sample<T>(list: T[], most: number): T[] {
  return list.length <= most ? list : Array.from({ length: most }, (_, k) => list[Math.floor((k * list.length) / most)]);
}

/** A line, but only as much of it as a name takes that begins in the same place. */
function shortened(line: Line, width: number): Line {
  return { ...line, rect: { ...line.rect, w: Math.min(line.rect.w, width + MARGIN) } };
}

/** A line of which a bar covers a part, as wide as a name can be. Of some letters, nothing may be left. */
function widened(line: Line, width: number): Line {
  return line.missing ? { ...line, rect: { ...line.rect, w: Math.max(line.rect.w, width + MARGIN) } } : line;
}

const middle = (list: number[]): number => [...list].sort((a, b) => a - b)[list.length >> 1];
const right = ({ rect }: Speaker): number => rect.x + rect.w;

/** Where names stand in a chat, and how they are written. */
class Usual {
  readonly tone: [number, number, number];
  private readonly side: Side;
  /** Where a name begins, measured from the right side of the picture, and how far down its middle is, as a part of the height of the picture. */
  private readonly x: number;
  private readonly y: number;
  /** Whether names can be further up or down, because all that is written beside a picture has the same middle as the picture, however many lines it has. */
  private readonly isFree: boolean;
  private readonly h: number;
  private readonly contrast: number;
  /** Traits by which names and messages can be told apart, with what is usual for each of them. */
  private readonly traits: { trait: keyof Style; name: number; message: number }[];
  /** Whether what should be names is in bubbles, while everything else is not. */
  private readonly isInside: boolean;

  private constructor(side: Side, names: [Speaker, Line][], speakers: Speaker[], isFree = false) {
    this.side = side;
    this.isFree = isFree;
    this.tone = names[0][1].tone;
    this.x = middle(names.map(([speaker, { rect }]) => rect.x - right(speaker)));
    this.h = middle(names.map(([, { rect }]) => rect.h));
    this.y = middle(names.map(([speaker, name]) => this.down(speaker, name)));
    this.contrast = middle(names.map(([, { style, ground }]) => Math.abs(style.ink * 60 - ground)));
    // Whatever is where a name could be may be one that nobody knows yet.
    const messages = speakers
      .flatMap((s) => {
        if (s.isStuck) return [];
        if (side === 'above') return [...s.above.slice(1), ...s.beside.filter((line) => line.rect.y !== s.above[0]?.rect.y)];
        // Between two pictures, there is what the first of the two has said.
        return [...s.beside.filter((line) => this.down(s, line) > this.y + 0.2), ...s.above.filter((line) => this.down(s, line) < this.y - 0.5)];
      })
      // A single sign is no message, but for example a button below one.
      .filter((line) => !line.missing && line.rect.w > line.rect.h);
    // Messages can be in bubbles while names are not, but never the other way round.
    const onPage = (lines: Line[]): number => lines.filter((line) => line.isOnPage).length / Math.max(1, lines.length);
    this.isInside = onPage(names.map(([, line]) => line)) < 0.3 && onPage(messages) > 0.3;
    const traitsIn = (said: Line[]): typeof this.traits =>
      said.length < 2
        ? []
        : TRAITS.map((trait) => ({ trait, name: middle(names.map(([, { style }]) => style[trait])), message: middle(said.map(({ style }) => style[trait])) })).filter(({ trait, name, message }) => {
            const isName = ({ style }: Line): boolean => Math.abs(style[trait] - name) < Math.abs(style[trait] - message);
            return Math.abs(name - message) >= (trait === 'ink' ? 0.7 : 1) && names.filter(([, line]) => isName(line)).length >= names.length * 0.85 && said.filter(isName).length <= said.length * 0.25;
          });
    // Beside pictures that stay, there is hardly anything but messages.
    const passing = speakers.flatMap((s) => (s.isStuck ? s.beside.filter(({ missing }) => !missing).slice(0, 1) : []));
    this.traits = traitsIn(passing);
    if (this.traits.length === 0) this.traits = traitsIn(messages);
  }

  /** Learns from names that are known. */
  static from(speakers: Speaker[], names: [Speaker, Line][], side: Side): Usual | null {
    return names.length > 0 ? new Usual(side, names, speakers) : null;
  }

  /**
   * The first lines may all be names, even if none of them was seen twice. That shows if they are
   * written in another way than everything else. Otherwise it is enough that several people have one
   * in the same place beside their picture, and not in a bubble: messages without one are in bubbles.
   */
  static guess(people: Speaker[][], side: Side): Usual | null {
    const speakers = people.flat();
    const all = speakers.flatMap((s): [Speaker, Line][] => (!s.isStuck && s[side].length > 0 && !s[side][0].missing ? [[s, s[side][0]]] : []));
    const later = all.filter(([speaker]) => side === 'beside' || !speaker.isFirst);
    const first = later.length > 1 ? later : all;
    if (first.length === 0) return null;
    const placed = Usual.placed(side, first, speakers);
    if (!placed) return null;
    const { usual, names } = placed;
    const isEnough = side === 'beside' && names.every(([, line]) => line.isOnPage) && people.filter((own) => names.some(([speaker]) => own.includes(speaker))).length > 1;
    return !usual.isInside && (usual.traits.length > 0 || isEnough) ? usual : null;
  }

  /** Learns from lines most of which are in the same place, and leaves out the others. */
  private static placed(side: Side, first: [Speaker, Line][], speakers: Speaker[]): { usual: Usual; names: [Speaker, Line][] } | null {
    // Something behind the chat can look like a line. It is hardly ever in the place of the others.
    const rough = new Usual(side, first, speakers);
    let names = first.filter(([speaker, line]) => rough.isInPlace(speaker, line));
    // With a date below it, a name is further up than without one. But it begins at the same place, to the pixel.
    const isFree = names.length < first.length * 0.6 && side === 'beside' && first.every(([speaker, line]) => line.isOnPage && Math.abs(line.rect.x - right(speaker) - rough.x) <= rough.h * 0.15);
    if (isFree) names = first;
    return names.length < first.length * 0.6 ? null : { names, usual: new Usual(side, names, speakers, isFree) };
  }

  /**
   * Where the first line beside most pictures is on the page itself, that is the name, whatever it looks
   * like. Messages without a name are in bubbles. It takes at least so many.
   */
  static heading(people: Speaker[][], least: number): Usual | null {
    const speakers = people.flat();
    const first = speakers.flatMap((s): [Speaker, Line][] => (!s.isStuck && s.beside.length > 0 && !s.beside[0].missing ? [[s, s.beside[0]]] : []));
    const names = first.filter(([, line]) => line.isOnPage);
    if (people.length < 2 || names.length < least || names.length < first.length * 0.5) return null;
    // A button is the same beside everybody.
    const [[, one]] = names;
    const isButton = names.length > 1 && names.every(([, line]) => commonStart(one, line).length >= one.rect.w * 0.9);
    return isButton ? null : (Usual.placed('beside', names, speakers)?.usual ?? null);
  }

  /** Whether names are what comes first beside the pictures, as far as that is on the page. */
  isFirst(speakers: Speaker[]): boolean {
    const first = speakers.filter(({ beside }) => beside[0]?.isOnPage && !beside[0].missing);
    return first.filter((speaker) => this.fits(speaker, speaker.beside[0])).length >= first.length * 0.7;
  }

  /** Whether a line is written like a name. */
  isWritten(line: Line): boolean {
    return this.isAsTall(line) && this.isAlike(line);
  }

  /** Whether a line is about as tall as a name. Letters of some languages are half as tall again as those of others. */
  private isAsTall({ rect: { h }, missing }: Line): boolean {
    return missing !== null || Math.max(h, this.h) <= Math.min(h, this.h) * 1.5;
  }

  /** Whether a line is closer to the names than to the messages in all that makes them different. How tall it is counts only if all of it can be seen. */
  private isAlike({ style, missing }: Line): boolean {
    const traits = missing ? this.traits.filter(({ trait }) => trait !== 'size') : this.traits;
    const away = (from: 'name' | 'message'): number => traits.reduce((sum, one) => sum + Math.abs(style[one.trait] - one[from]), 0);
    return traits.length === 0 || away('name') < away('message');
  }

  /** Whether a line is written like the messages, without any doubt. */
  private isMessage({ style }: Line): boolean {
    const away = (from: 'name' | 'message'): number => this.traits.reduce((sum, one) => sum + Math.abs(style[one.trait] - one[from]), 0);
    return this.traits.length > 0 && away('message') < away('name') * 0.4;
  }

  /** How far down beside a picture the middle of a line is. If a part of the line is missing, the edge that can be seen tells it. */
  private down({ rect: picture }: Speaker, { rect, missing }: Line): number {
    const center = missing === 'top' ? rect.y + rect.h - this.h / 2 : missing === 'bottom' ? rect.y + this.h / 2 : rect.y + rect.h / 2;
    return (center - picture.y) / picture.h;
  }

  /** Whether a line is also where the name of somebody should be. */
  fits(speaker: Speaker, line: Line): boolean {
    return this.isInPlace(speaker, line) && this.isAlike(line);
  }

  /** Whether a line begins as far away from the picture as names do, and is as tall. */
  private isBeside(speaker: Speaker, line: Line): boolean {
    return this.isAsTall(line) && Math.abs(line.rect.x - right(speaker) - this.x) <= this.h * 0.5;
  }

  private isInPlace(speaker: Speaker, line: Line): boolean {
    if (!this.isBeside(speaker, line)) return false;
    // Above the messages, a drawing on the wallpaper can come first. That only matters if names have nothing of their own.
    if (this.side === 'above') return this.traits.length > 0 || (line === speaker.above[0] && !line.missing);
    if (this.isFree && line === speaker.beside[0] && line.isOnPage) return true;
    return Math.abs(this.down(speaker, line) - this.y) < (line.missing ? 0.25 : 0.14);
  }

  /** The name that goes with a picture, if there is one. It can be known how wide it is, or how wide it should be at least if a bar covers most of it. */
  nameOf(speaker: Speaker, width: number | null, least = width ?? 0): Name[] {
    // Beside a picture, the place tells more than what a bar leaves of a line.
    const line = speaker[this.side].find((l) => this.fits(speaker, l) && (this.side === 'above' || !l.missing));
    if (speaker.isStuck) {
      // The name goes up and away, but for a while it can still be read. It is not written like what is said.
      const own = speaker.beside.find((l) => this.isBeside(speaker, l) && this.down(speaker, l) < this.y + 0.14 && this.isAlike(l));
      if (own && (this.traits.length > 0 || own === line)) return [nameIn(own)];
      if (!speaker.isRow) return [];
    }
    if (line) return [nameIn(width === null || line.missing ? widened(line, least) : shortened(line, width))];
    // With a date below it, a name can be further up than the others. It still begins at the same place, to the pixel.
    const [first] = speaker.beside;
    if (this.side === 'beside' && first && !first.missing && first.isOnPage && this.isBeside(speaker, first) && Math.abs(first.rect.x - right(speaker) - this.x) <= this.h * 0.15 && this.down(speaker, first) < this.y && !this.isMessage(first)) return [nameIn(first)];
    // Instead of the name, there can be a line of what somebody says.
    if (speaker.isTop && speaker.beside.some((l) => !l.missing && this.isBeside(speaker, l) && Math.abs(this.down(speaker, l) - this.y) * speaker.rect.h < this.h && this.isMessage(l))) return [];
    const rect = this.placeOf(speaker, width, least);
    const area = speaker.area ?? speaker.above[0]?.area;
    if (!rect || !area) return [];
    return [named(area, rect, this.tone, rect.y <= area.bars[0] || rect.y + rect.h >= area.bars[1])];
  }

  /**
   * Where the name must be, although no line was recognised there. Above the messages, a drawing on
   * the wallpaper can be a part of the first line. Beside a picture, the name goes on for as long as
   * something is written, unless it is known how wide it is.
   */
  private placeOf({ rect: picture, area, above }: Speaker, width: number | null, least: number): Rect | null {
    if (this.side === 'above') return above.find((line) => this.traits.length > 0 && line.rect.h < this.h * 2.2 && this.isAlike(line))?.rect ?? null;
    if (!area) return null;
    const x = picture.x + picture.w + this.x;
    const place = { x, y: Math.round(picture.y + this.y * picture.h - this.h / 2), w: area.rect.x + area.rect.w - x, h: this.h };
    const start = { ...place, w: Math.min(place.w, this.h * 4) };
    const ground = groundOf(area, start);
    const [top, bottom] = area.bars;
    const isCut = place.y < top || place.y + place.h > bottom;
    const { y, h } = isCut ? { y: Math.max(top, place.y), h: Math.min(bottom, place.y + place.h) - Math.max(top, place.y) } : fitted(area, start, ground);
    if (isCut && h < this.h * 0.2) return null;
    const rect = { ...place, y, h };
    const written = new Uint8Array(Math.max(0, rect.w));
    each(area, rect, (i, column) => {
      if (Math.abs(area.light[i] - ground) > this.contrast * 0.4) written[column] = 1;
    });
    let end = 0;
    for (let x = 0; x < written.length && x - end <= this.h * (isCut ? 1.5 : 1); x++) if (written[x]) end = x + 1;
    if (isCut) return end === 0 ? null : { ...rect, x: Math.max(0, rect.x - MARGIN), w: Math.min(rect.w, Math.max(end, least) + Math.round(this.h * 0.5)) + MARGIN };
    return end < this.h * 0.5 || h < this.h * 0.5 ? null : { ...rect, w: Math.min(rect.w, (width ?? end) + 2) };
  }
}

/** Width of the words with which two lines begin alike, or 0, and by how much the second one begins later than its box. */
function commonStart(a: Line, b: Line): { length: number; dx: number } {
  const [p, q] = [a.area.rect, b.area.rect];
  const h = Math.round(Math.min(a.rect.h, b.rect.h));
  if (Math.abs(a.rect.h - b.rect.h) > h * 0.35) return { length: 0, dx: 0 };
  const most = Math.round(Math.min(a.rect.w, b.rect.w) + h * 0.4);
  const [ax, ay, bx, by] = [a.rect.x - p.x, a.rect.y - p.y, b.rect.x - q.x, b.rect.y - q.y].map(Math.round);
  const [rowsA, rowsB] = [a.area.light.length / p.w, b.area.light.length / q.w];
  const [light, other] = [a.area.light, b.area.light];
  /** The rows and columns that both have if the second one is moved: from the first up to the last, both counted from the corner of the line. */
  const shared = (dx: number, dy: number, count: number): [x0: number, x1: number, y0: number, y1: number] => [
    Math.max(0, -(bx + dx)),
    Math.min(count, p.w - ax, q.w - bx - dx),
    Math.max(0, -(by + dy)),
    Math.min(h, rowsA - ay, rowsB - by - dy),
  ];
  /** How much the two differ at their start. Stops as soon as that is more than `limit`. */
  const difference = (dx: number, dy: number, count: number, step: number, limit: number): number => {
    const [x0, x1, y0, y1] = shared(dx, dy, count);
    let sum = 0;
    for (let y = Math.ceil(y0 / step) * step; y < y1 && sum < limit; y += step) {
      const [i, j] = [(ay + y) * p.w + ax, (by + y + dy) * q.w + bx + dx];
      for (let x = Math.ceil(x0 / step) * step; x < x1; x += step) sum += (light[i + x] - a.ground - other[j + x] + b.ground) ** 2;
    }
    return sum;
  };
  // Specks beside the first letter make a line start earlier than another one. The first letters are
  // enough to find out how far apart the two are: roughly at first, and then to the pixel.
  let [sx, sy] = [0, 0];
  const first = Math.min(most, Math.round(h * 1.5));
  const align = (reach: number, by: number, step: number): void => {
    const [x, y] = [sx, sy];
    let least = difference(x, y, first, step, Infinity);
    for (let dy = y - reach; dy <= y + reach; dy += by) {
      for (let dx = x - reach; dx <= x + reach; dx += by) {
        const now = difference(dx, dy, first, step, least);
        if (now < least) [least, sx, sy] = [now, dx, dy];
      }
    }
  };
  const coarse = Math.max(1, Math.round(h / 16));
  align(coarse * 3, coarse, coarse);
  if (coarse > 1) align(coarse - 1, 1, Math.ceil(coarse / 2));
  /** For every column: how much the two differ, and how much is written there. */
  const [apart, ink] = [new Float64Array(most), new Float64Array(most)];
  const read = (from: number, to: number): void => {
    const [x0, x1, y0, y1] = shared(sx, sy, to);
    for (let y = y0; y < y1; y++) {
      const [i, j] = [(ay + y) * p.w + ax, (by + y + sy) * q.w + bx + sx];
      for (let x = Math.max(from, x0); x < x1; x++) {
        const [u, v] = [light[i + x] - a.ground, other[j + x] - b.ground];
        apart[x] += (u - v) ** 2;
        ink[x] += Math.max(u * u, v * v);
      }
    }
  };
  read(0, first);
  // Most lines have nothing in common, which shows at once.
  const sum = (list: Float64Array): number => list.reduce((all, v) => all + v, 0);
  if (sum(apart) > sum(ink) * 0.85) return { length: 0, dx: 0 };
  read(first, most);
  return { length: alikeUntil(apart, ink, h), dx: sx };
}

/** Goes through the columns of two lines and returns where the last word ends that is the same in both. */
function alikeUntil(apart: Float64Array, ink: Float64Array, h: number): number {
  const letter = Math.max(4, Math.round(h * 0.8));
  const faint = h * 12 * 12;
  let end = 0;
  let written = 0;
  let empty = 0;
  let difference = 0;
  let amount = 0;
  for (let x = 0; x < apart.length; x++) {
    // Only looks back, for about one letter. What follows a name is something else every time.
    difference += apart[x] - (x >= letter ? apart[x - letter] : 0);
    amount += ink[x] - (x >= letter ? ink[x - letter] : 0);
    if (amount > faint * letter * 0.15 && difference > amount * 0.4) break;
    if (ink[x] > faint) {
      written = x + 1;
      empty = 0;
    } else if (++empty >= h * 0.2 && written > 0) end = written;
  }
  // A single letter or two could be chance. The last stroke of a letter may be too faint to be seen here, and there is room for it.
  return end >= h * 0.9 ? end + Math.max(1, Math.round(h * 0.1)) : 0;
}
