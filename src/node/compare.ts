import { type Change as Found, findChanges } from '../compare/changes.ts';
import { draw } from '../compare/draw.ts';
import { leaveOut } from '../compare/steady.ts';
import type { Rect } from '../core/plan.ts';
import type { Pixels } from '../core/types.ts';
import { lookOf } from './look.ts';
import { LongImage, pixelsOf, type Screenshot, stitch } from './stitch.ts';

/** What a page looks like: a screenshot, or what `capturePage` gives back. */
export type Picture = Screenshot | Pick<LongImage, 'pixels'>;

export interface CompareOptions {
  /** How many pixels of the pictures there are for one of the page. Without it, that is what the pictures say about themselves, or 1. */
  scale?: number;
  /** The second page once more, a moment later. What is different there changes by itself, and is left out. */
  again?: Picture;
}

/** A place on a picture, in pixels of it. */
export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One thing that is different. */
export interface Change {
  /**
   * What is `added` is only on the second picture, and what is `removed` only on the first one. What has `moved` looks the same as
   * before, but is somewhere else than the things around it. At a `space`, there is only more or less room between two things.
   */
  kind: 'added' | 'removed' | 'changed' | 'moved' | 'space';
  /** Where it is on the first picture, and on the second one. */
  before: Place | null;
  after: Place | null;
}

/** Pages with other widths are laid out in other ways, so there is nothing to compare. */
const ALIKE = 1.25;

/**
 * Finds what is different between two pictures of a page. If something was added at the top, everything below is somewhere else,
 * but it is still the same, so it is not a change.
 */
export async function compare(before: Picture, after: Picture, options: CompareOptions = {}): Promise<Comparison> {
  return compareTwo(before, after, options.scale, options.again ? { picture: options.again, isBefore: false } : undefined);
}

/** `again` can also be the first page once more. */
export async function compareTwo(before: Picture, after: Picture, scale?: number, again?: { picture: Picture; isBefore: boolean }): Promise<Comparison> {
  const [p, q] = await Promise.all([pixelsOf(before, 'The first picture'), pixelsOf(after, 'The second picture')]);
  if (Math.max(p.width, q.width) > ALIKE * Math.min(p.width, q.width)) {
    throw new Error(`The first picture is ${count(p.width)} pixels wide, and the second one ${count(q.width)}. To compare them, both have to be taken in a window of the same size`);
  }
  const by = scale ?? lookOf(q.note)?.scale ?? lookOf(p.note)?.scale ?? 1;
  const found = findChanges(p, q, by);
  let [{ changes }, unsteady]: [{ changes: Found[] }, Rect[]] = [found, []];
  if (again && changes.length > 0) {
    const other = await pixelsOf(again.picture, 'The last picture');
    const { isBefore } = again;
    ({ changes, unsteady } = leaveOut(found, findChanges(isBefore ? p : q, other, by), isBefore, by, () => (isBefore ? findChanges(other, q, by) : findChanges(p, other, by))));
  }
  // Colours are only right with the profile that they were made for.
  const profile = p.profile && q.profile && Buffer.from(p.profile).equals(q.profile) ? p.profile : null;
  return new Comparison(changes, found.slight, unsteady, () => ({ ...draw({ changes, sheet: found.sheet }, by), profile }));
}

/** What is different between two pictures, and a picture that shows it. */
export class Comparison {
  /** From top to bottom. If there are none, nothing has changed. */
  readonly changes: Change[];
  /** How many places only look as if they were drawn a part of a pixel further. Nobody can see that, but it is not nothing. */
  readonly slight: number;
  /** Where the second page changes by itself. What is different there is left out. That is only known with `again`. */
  readonly unsteady: Place[];
  private readonly drawn: () => Pixels & { profile: Uint8Array | null };
  private made: LongImage | null = null;

  constructor(changes: Found[], slight: number, unsteady: Rect[], drawn: () => Pixels & { profile: Uint8Array | null }) {
    this.changes = changes.map(({ kind, before, after }) => ({ kind, before: before && placeOf(before), after: after && placeOf(after) }));
    this.slight = slight;
    this.unsteady = unsteady.map(placeOf);
    this.drawn = drawn;
  }

  /**
   * Both pictures beside each other, with the same things at the same height. What has changed has a frame and the number of its
   * place in `changes`, and where nothing has, there is a jagged line instead. It is only drawn when you ask for it.
   */
  async picture(): Promise<LongImage> {
    this.made ??= await stitch([this.drawn()]);
    return this.made;
  }
}

const placeOf = ({ x, y, w, h }: Rect): Place => ({ x, y, width: w, height: h });
const count = (n: number): string => n.toLocaleString('en');
