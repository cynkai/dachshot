import type { Cover } from '../core/cover.ts';
import type { Join, Offset } from '../core/layout.ts';
import type { Found as Person } from '../core/people.ts';
import type { Place, Plan, Rect, Span } from '../core/plan.ts';
import type { Bars } from '../core/signature.ts';

/** Images are referred to by the number they got when they were added. */
export interface Arranged {
  /** Whether the screenshots continue to the side. Then everything here is turned, see `Plan`. */
  turned: boolean;
  width: number;
  /** Height of every image once it is scaled to the common width. */
  rows: Record<number, number>;
  order: number[];
  joins: Join[];
  duplicates: number[];
  bars: Record<number, Bars>;
  /** Where each of them is, if they were cut out by hand and begin and end at different places. */
  spans?: Record<number, Span>;
  /** Columns at both sides on which only some of them show something. */
  uneven?: { left: number; right: number };
}

export interface SaveRequest {
  plan: Plan;
  covers: Cover[];
  format: 'png' | 'jpeg' | 'pdf';
  /** Number of files for PNG and JPEG. */
  parts: number;
  /** Page layout for PDF: one or two columns on A4, or a single page as long as the picture. */
  paper: 'a4-1' | 'a4-2' | 'long';
  name: string;
}

export interface SavedFile {
  name: string;
  blob: Blob;
  height: number;
}

export interface Saved {
  files: SavedFile[];
  /** All files in one archive, when there are several. */
  archive: Blob | null;
  pages: number;
}

export interface Found {
  places: Place[];
  /** Average colour of the spot. */
  tone: [number, number, number];
}

/** Everybody in a chat, and what the bar above it says about the chat. */
export interface Everybody {
  people: Person[];
  title: Found;
}

/** Everything the worker can be asked to do. */
export interface Api {
  ready(): Promise<{ pixels: boolean }>;
  add(id: number, blob: Blob): Promise<{ width: number; height: number }>;
  remove(ids: number[]): Promise<void>;
  /** Without a direction, screenshots are put beside each other only if nothing fits below each other. */
  arrange(ids: number[], turned: boolean | null): Promise<Arranged>;
  /** Uses the given order and offsets instead of finding them. */
  stitch(order: number[], offsets: Offset[]): Promise<Join[]>;
  /** How well two images agree at an offset, 0..1. */
  agreement(upper: number, lower: number, offset: number): Promise<number>;
  /** Moves an offset to the best match close by, if there is a clear one. */
  snap(upper: number, lower: number, offset: number): Promise<number>;
  pick(id: number, x: number, y: number): Promise<Rect | null>;
  /** The row between two lines of text that is closest to a row of the result. */
  between(plan: Plan, y: number): Promise<number>;
  /**
   * Finds everybody's profile picture and name in a chat, and its title, without anybody pointing at
   * them. Columns beside the chat are left out. `starts` are the rows of the whole chat at which the
   * screenshots begin.
   */
  people(ids: number[], beside: { left: number; right: number }, starts: Record<number, number>): Promise<Everybody>;
  /** Finds everything on the given images that looks like one spot, including the spot itself. */
  search(place: Place, images: number[]): Promise<Found>;
  save(request: SaveRequest): Promise<Saved>;
}

export type Method = keyof Api;

export interface Request {
  id: number;
  method: Method;
  args: unknown[];
}

export type Response =
  | { id: number; type: 'progress'; value: number }
  | { id: number; type: 'done'; value: unknown }
  | { id: number; type: 'failed'; message: string; aborted: boolean };

export interface Cancel {
  cancel: number;
}
