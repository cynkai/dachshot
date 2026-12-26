import { readFile } from 'node:fs/promises';
import { type Doc, docOf, isApart, planOf } from '../app/model.ts';
import type { Landmark } from '../core/layout.ts';
import type { Pixels } from '../core/types.ts';
import { Engine, type Task } from '../worker/engine.ts';
import type { Arranged, SaveRequest } from '../worker/protocol.ts';
import type { Look } from './chrome.ts';
import { noteOf } from './look.ts';
import { Computer } from './platform.ts';
import type { Decoded } from './png.ts';

/** A screenshot: where the file is, what is in it, or pixels. */
export type Screenshot = string | URL | Uint8Array | ArrayBuffer | Pixels;

export interface Options {
  /** Where the page was scrolled to. Without it, that is found out. */
  direction?: 'down' | 'right';
  /** Whether a jagged line shows where something is missing. It does unless this is `false`. */
  marks?: boolean;
  /** Is told how much is done, from 0 to 1. */
  onProgress?: (share: number) => void;
  signal?: AbortSignal;
}

/** Where two neighbours meet. Screenshots are given by their place in the list that was handed over. */
export interface Join {
  upper: number;
  lower: number;
  /** Row of the long picture at which the one ends and the other one begins. If it goes to the right, a column. */
  at: number;
  /** `certain`, or somebody should `check` it. At a `gap`, the two do not overlap. */
  state: 'certain' | 'check' | 'gap';
  /** How many screens are missing at a gap, as far as a scroll bar shows it. */
  missing?: number;
}

/** A screenshot of which it may be known where on the page it is. */
export interface Shot {
  screenshot: Screenshot;
  landmark?: Landmark;
  /** How much of its lower end is not a part of the page. If that is known, there is nothing else on it that stays where it is. */
  below?: number;
}

/** Joins screenshots that overlap, in whatever order they are given. */
export async function stitch(screenshots: Iterable<Screenshot>, options: Options = {}): Promise<LongImage> {
  return stitchShots([...screenshots].map((screenshot) => ({ screenshot })), options);
}

export async function stitchShots(shots: Shot[], options: Options = {}): Promise<LongImage> {
  let long = await join(shots, options);
  const count = ({ joins }: LongImage, isGap: boolean): number => joins.filter(({ state }) => (state === 'gap') === isGap).length;
  // If the places are right, neighbours overlap. If they do not, it can be better to look for oneself.
  if (count(long, true) > 0 && shots.some(({ landmark }) => landmark)) {
    const other = await join(shots.map(({ screenshot }) => ({ screenshot })), { ...options, onProgress: undefined });
    if (count(other, true) < count(long, true) && count(other, false) >= count(long, false)) long = other;
  }
  options.onProgress?.(1);
  return long;
}

async function join(shots: Shot[], { direction, marks = true, onProgress = () => {}, signal = new AbortController().signal }: Options): Promise<LongImage> {
  if (shots.length === 0) throw new Error('There are no screenshots');
  const computer = new Computer();
  const engine = new Engine(computer);
  const profiles = new Set<string>();
  for (const [id, { screenshot, landmark }] of shots.entries()) {
    signal.throwIfAborted();
    try {
      const blob = await blobOf(screenshot, computer);
      await engine.add({ signal, progress: () => {} }, id, blob, landmark);
      const { profile } = await computer.decoded(blob);
      profiles.add(profile ? Buffer.from(profile).toString('base64') : '');
    } catch (error) {
      const name = typeof screenshot === 'string' || screenshot instanceof URL ? String(screenshot) : `Screenshot ${id + 1}`;
      throw new Error(`${name}: ${(error as Error).message}`, { cause: error });
    }
    onProgress(((id + 1) / shots.length) * 0.4);
  }
  const ids = [...shots.keys()];
  const task: Task = { signal, progress: (share) => onProgress(0.4 + share * 0.6) };
  const found = await engine.arrange(task, ids, direction ? direction === 'right' : null);
  // Where a page could not tell for certain how far it went, and nothing on the screenshots does, what it says is better than nothing.
  const offsets = found.joins.map((join) => (join.confidence === 'none' ? probable(join, shots, found.rows) : join.offset));
  if (found.joins.some(({ confidence }, k) => confidence === 'none' && offsets[k] !== null)) found.joins = engine.stitch(task, found.order, offsets);
  const doc = docOf({ ...found, joins: found.joins.map((join) => lowered(join, shots, found.rows)) }, ids);
  // On a web page, what stays beside it is taken away before the next screenshot. If something is still the same there, it is a wallpaper.
  const columns = shots.some(({ below }) => below === undefined);
  // Colours are only right with the profile that they were made for, so all of them have to have the same one.
  const [profile] = profiles;
  return new LongImage(engine, { ...doc, options: { ...doc.options, marks, columns } }, profiles.size === 1 && profile ? new Uint8Array(Buffer.from(profile, 'base64')) : null);
}

/** How far apart two screenshots are if a web page is where it says, or `null` if they have nothing in common then. */
function probable({ upper, lower }: Arranged['joins'][number], shots: Shot[], rows: Arranged['rows']): number | null {
  const [from, to] = [shots[upper].landmark, shots[lower].landmark];
  if (!from?.isSure || !to?.isSure) return null;
  const offset = Math.round(to.y - from.y);
  return offset > 0 && offset < rows[upper] ? offset : null;
}

/** Where everything is where it belongs, every screenshot is used down to its end. What is beside the page on the first one is not cut off then. */
function lowered(join: Arranged['joins'][number], shots: Shot[], rows: Arranged['rows']): Arranged['joins'][number] {
  const [upper, lower] = [shots[join.upper], shots[join.lower]];
  if (upper.below === undefined || lower.below === undefined || upper.landmark?.stretch !== lower.landmark?.stretch) return join;
  const seam = Math.floor(Math.min(rows[join.upper] - upper.below, join.offset + rows[join.lower] - lower.below));
  return seam > join.offset ? { ...join, seam } : join;
}

async function blobOf(screenshot: Screenshot, computer: Computer): Promise<Blob> {
  if (typeof screenshot === 'string' || screenshot instanceof URL) return new Blob([await readFile(screenshot)]);
  if (screenshot instanceof ArrayBuffer) return new Blob([screenshot]);
  if (ArrayBuffer.isView(screenshot)) return new Blob([new Uint8Array(screenshot)]);
  return computer.hold(screenshot);
}

/** What a screenshot or a long picture shows. `name` is what to call it if it cannot be read. */
export async function pixelsOf(picture: Screenshot | Pick<LongImage, 'pixels'>, name: string): Promise<Decoded> {
  if (picture instanceof LongImage) return LongImage.decoded(picture);
  if (typeof picture === 'object' && 'pixels' in picture) return { ...(await picture.pixels()), profile: null };
  const computer = new Computer();
  try {
    return await computer.decoded(await blobOf(picture, computer));
  } catch (error) {
    throw new Error(`${typeof picture === 'string' || picture instanceof URL ? picture : name}: ${(error as Error).message}`, { cause: error });
  }
}

/**
 * What Claude sees of a picture: at most this many pixels along the longer side, and this many tiles of 28 x 28 pixels.
 * Larger ones are made smaller. https://platform.claude.com/docs/en/build-with-claude/vision
 */
const SIGHT = { side: 2576, tiles: 4784, tile: 28 };

/** How long a piece can be so that every pixel of it is seen. If it is too wide for that, how long it can be without making it worse. */
export function readable(across: number): number {
  const { side, tiles, tile } = SIGHT;
  const seen = Math.min(across, side);
  return Math.floor((Math.min(side, Math.floor(tiles / Math.ceil(seen / tile)) * tile) * across) / seen);
}

/** Nobody wants to know how far it is, and nobody stops it. */
const NOTHING: Task = { signal: new AbortController().signal, progress: () => {} };

/** What became of the screenshots. It is only drawn when somebody asks for a file. */
export class LongImage {
  readonly width: number;
  readonly height: number;
  readonly direction: 'down' | 'right';
  /** The screenshots in the order in which they follow each other. */
  readonly order: number[];
  /** Those that show nothing new. */
  readonly leftOut: number[];
  readonly joins: Join[];
  /** Whether nothing is missing, and nothing needs a look. */
  readonly isCertain: boolean;
  /** For an address, what the site has answered. From 400 on, the picture shows something else than the page. */
  status?: number;
  /** For an address, what the page has said in a box that somebody would have had to close. */
  message?: string;
  /** For a web page, the address of another one that takes up most of it, and that could not be scrolled. */
  frame?: string;
  /** For something that was scrolled, whether there may be more of it than the screenshots show. */
  goesOn?: boolean;
  /** For an address, the window in which the page was open. A PNG says so, too, and then another page can be opened in the same one. */
  window?: Look;
  private readonly engine: Engine;
  private readonly doc: Doc;
  private readonly profile: Uint8Array | null;

  constructor(engine: Engine, doc: Doc, profile: Uint8Array | null) {
    this.engine = engine;
    this.doc = doc;
    this.profile = profile;
    const { width, height, seams } = planOf(doc);
    [this.width, this.height] = doc.turned ? [height, width] : [width, height];
    this.direction = doc.turned ? 'right' : 'down';
    this.order = doc.order;
    this.leftOut = doc.duplicates;
    this.joins = doc.joins.map(({ upper, lower, confidence, missing }, k): Join => {
      const screen = doc.rows[upper] - doc.bars[upper].top - doc.bars[upper].bottom;
      const state = confidence === 'exact' ? 'certain' : confidence === 'none' ? 'gap' : 'check';
      return { upper, lower, at: Math.round(seams[k] ?? 0), state, ...(missing !== undefined && { missing: Math.round((missing / screen) * 10) / 10 }) };
    });
    this.isCertain = this.joins.every(({ state }) => state === 'certain');
  }

  /** Whether no screenshot continues another one. */
  get isApart(): boolean {
    return isApart(this.doc);
  }

  /** Everything that a file of it would hold. */
  static async decoded(long: LongImage): Promise<Decoded> {
    return { ...(await long.pixels()), profile: long.profile, ...(long.window && { note: noteOf(long.window) }) };
  }

  pixels(): Promise<Pixels & { data: Uint8ClampedArray }> {
    return this.engine.draw(NOTHING, planOf(this.doc));
  }

  async png(): Promise<Uint8Array> {
    return (await this.files('png'))[0];
  }

  /** Smaller than a PNG if there are photos in it. The format ends at 65,535 rows. */
  async jpeg(): Promise<Uint8Array> {
    const files = await this.files('jpeg');
    if (files.length > 1) throw new RangeError('This is too long for a JPEG. Save it as a PNG, or in pieces');
    return files[0];
  }

  /** One page as long as the picture, or as many sheets of paper as it takes. */
  async pdf(paper: 'long' | 'a4' = 'long'): Promise<Uint8Array> {
    return (await this.files('pdf', {}, paper === 'long' ? 'long' : 'a4-1'))[0];
  }

  /**
   * Cuts it into pieces, always between two lines of text. Without a number, there are as many as it takes
   * for Claude to see every pixel: it makes longer pictures smaller, until nobody can read them.
   */
  pieces(count?: number, format: 'png' | 'jpeg' = 'png'): Promise<Uint8Array[]> {
    return this.files(format, count ? { parts: count } : { most: readable(this.direction === 'down' ? this.width : this.height) });
  }

  private async files(format: SaveRequest['format'], into: { parts?: number; most?: number } = {}, paper: SaveRequest['paper'] = 'long'): Promise<Uint8Array[]> {
    const { files } = await this.engine.save(NOTHING, { plan: planOf(this.doc), covers: [], format, parts: 1, ...into, paper, name: 'dachshot', profile: this.profile, ...(this.window && { note: noteOf(this.window) }) });
    return Promise.all(files.map(async ({ blob }) => new Uint8Array(await blob.arrayBuffer())));
  }
}
