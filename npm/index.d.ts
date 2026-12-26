/** A screenshot: where the file is, what is in it as PNG or JPEG, or its pixels with four numbers for each. */
export type Screenshot = string | URL | Uint8Array | ArrayBuffer | { width: number; height: number; data: Uint8Array | Uint8ClampedArray };

export interface Options {
  /** Where the page was scrolled to. Without it, that is found out. */
  direction?: 'down' | 'right';
  /** Whether a jagged line shows where something is missing. It does unless this is `false`. */
  marks?: boolean;
  /** Is told how much is done, from 0 to 1. */
  onProgress?: (share: number) => void;
  signal?: AbortSignal;
}

/**
 * Joins screenshots that overlap, in whatever order they are given. Nothing leaves this computer.
 *
 * ```ts
 * const long = await stitch(['1.png', '2.png', '3.png']);
 * await writeFile('long.png', await long.png());
 * ```
 */
export function stitch(screenshots: Iterable<Screenshot>, options?: Options): Promise<LongImage>;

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

/** What became of the screenshots. It is only drawn when you ask for a file. */
export interface LongImage {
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
  /** Whether no screenshot continues another one. */
  readonly isApart: boolean;
  /**
   * What the site has answered, if an address was given: 200, or 404 if there is no such page. With 403, it often
   * shows a check for robots instead. Some sites do that to every browser without a window.
   */
  readonly status?: number;
  /** What the page has said in a box that somebody would have had to close, if an address was given: that there is no such post, or that it is for members only. */
  readonly message?: string;
  /** For a web page: the address of one from another site that takes up most of it. That could not be scrolled. Capture it by itself to get all of it. */
  readonly frame?: string;
  /** For something that was scrolled: whether there may be more of it. A larger `most` gets more. */
  readonly goesOn?: boolean;
  /** For an address: the window in which the page was open. A PNG says so, too, and nothing else. With that, `dachshot diff` can open another page in the same one. */
  readonly window?: { width: number; height: number; scale: number; phone: boolean; dark: boolean };
  /** Four numbers for each pixel. */
  pixels(): Promise<{ width: number; height: number; data: Uint8ClampedArray }>;
  png(): Promise<Uint8Array>;
  /** Smaller than a PNG if there are photos in it. The format ends at 65,535 rows. */
  jpeg(): Promise<Uint8Array>;
  /** One page as long as the picture, or as many sheets of paper as it takes. */
  pdf(paper?: 'long' | 'a4'): Promise<Uint8Array>;
  /**
   * Cuts it into pieces, always between two lines of text. Without a number, there are as many as it takes
   * for Claude to see every pixel: it makes longer pictures smaller, until nobody can read them.
   */
  pieces(count?: number, format?: 'png' | 'jpeg'): Promise<Uint8Array[]>;
}

/** Anything that can take a screenshot and scroll: a page in a test, a phone, a window. */
export interface Screen {
  /** Takes a screenshot, as a PNG or a JPEG. */
  look(): Promise<Uint8Array> | Uint8Array;
  /** Goes on by a part of the screen. Half of it is a good choice: neighbours have to overlap. */
  scroll(): Promise<unknown> | unknown;
  /** Goes back by about a screen. Only `fromTop` needs it. */
  back?(): Promise<unknown> | unknown;
  /** How far the page is scrolled, in pixels of the screenshots. Without it, that is found out from what can be seen. */
  position?(): Promise<number> | number;
}

export interface CaptureOptions extends Options {
  /** The most screenshots that are taken. A page can go on forever. 50 unless you say otherwise. If a chat loads older messages at its top, these are the newest 50. */
  most?: number;
  /** Goes back to where the page begins first. */
  fromTop?: boolean;
  /** Milliseconds to wait at most until nothing moves any more. */
  patience?: number;
  /** Is told how many screenshots there are so far. */
  onScreenshot?: (count: number) => void;
}

/**
 * Scrolls until nothing new comes, and joins everything there was to see. With Playwright:
 *
 * ```ts
 * const long = await capture({
 *   look: () => page.screenshot(),
 *   scroll: () => page.mouse.wheel(0, 400),
 * });
 * ```
 */
export function capture(screen: Screen, options?: CaptureOptions): Promise<LongImage>;

/** A page that is already open, such as one of Playwright or Puppeteer. */
export interface OpenPage {
  evaluate(script: string): Promise<unknown>;
  screenshot(): Promise<Uint8Array>;
  /** Tells about requests. With that, it is known what is still on its way. */
  on?(event: string, listener: (request: any) => void): unknown;
  off?(event: string, listener: (request: any) => void): unknown;
}

export interface OpenPageOptions extends Omit<CaptureOptions, 'direction' | 'fromTop' | 'patience'> {
  /** A CSS selector for what scrolls, which can also be in a frame. Without it, that is the page, or else the largest part of it that does. */
  scroller?: string;
  /** A CSS selector for what should not be in the picture, such as a banner about cookies. */
  hide?: string;
  /** Milliseconds to wait before the first screenshot. */
  wait?: number;
}

export interface PageOptions extends OpenPageOptions {
  /** Size of the window, in pixels of the page. 1280 x 800 unless you say otherwise. */
  width?: number;
  height?: number;
  /** Pixels of the picture for one of the page. 1, or 3 on a phone. */
  scale?: number;
  /** Shows the page as a phone does. */
  phone?: boolean;
  dark?: boolean;
  /** Only the site itself gets them. */
  cookies?: Record<string, string>;
}

/**
 * Takes a screenshot of a whole web page. It scrolls like a person does. So it also gets what scrolls inside of
 * a page, such as a chat, and lists that only draw the lines that can be seen. What goes along with the reader,
 * such as a header, is there once.
 *
 * A page that is already open is photographed as it is, and it is as before afterwards:
 *
 * ```ts
 * await page.goto('http://localhost:3000'); // Playwright or Puppeteer
 * const long = await capturePage(page);
 * ```
 */
export function capturePage(page: OpenPage, options?: OpenPageOptions): Promise<LongImage>;
/**
 * An address is opened with the Chrome, Chromium, Edge or Brave that is installed on this computer, without a
 * window. `CHROME_PATH` says where the browser is, if that is not found out.
 */
export function capturePage(address: string | URL, options?: PageOptions): Promise<LongImage>;

/** An Android phone that is connected to this computer, or an emulator: `capture(await Android.connect())`. It needs adb. */
export class Android implements Screen {
  private constructor();
  /** Without a serial number, there has to be exactly one. */
  static connect(serial?: string): Promise<Android>;
  look(): Promise<Uint8Array>;
  scroll(): Promise<unknown>;
  back(): Promise<unknown>;
}

/** What a page looks like: a screenshot, or a long picture such as `capturePage` makes. */
export type Picture = Screenshot | LongImage;

export interface CompareOptions {
  /** How many pixels of the pictures there are for one of the page. Those that `capturePage` makes know that by themselves. For all others, it is 1 unless you say otherwise. */
  scale?: number;
  /** The second page once more, a moment later. What is different there changes by itself, such as a clock, and is left out. */
  again?: Picture;
}

/** A place on a picture, in pixels of it. */
export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Change {
  /**
   * What is `added` is only on the second picture, and what is `removed` only on the first one. What has `moved` looks
   * the same as before, but is somewhere else than the things around it. At a `space`, there is only more or less room
   * between two things.
   */
  kind: 'added' | 'removed' | 'changed' | 'moved' | 'space';
  /** Where it is on the first picture. */
  before: Place | null;
  /** Where it is on the second picture. */
  after: Place | null;
}

/** What is different between two pictures. */
export interface Comparison {
  /** From top to bottom. If there are none, nothing has changed. */
  readonly changes: Change[];
  /** How many places are a little different in a way that nobody can see: drawn a part of a pixel further, or in almost the same colour. If this is 0 and there are no changes, the pictures are the same. */
  readonly slight: number;
  /** Where the second page changes by itself. That is only known with `again`. What is different there is left out. */
  readonly unsteady: Place[];
  /**
   * Both of them beside each other, with the same things at the same height. What has changed has a frame and the number of
   * its place in `changes`. Where nothing has, a jagged line stands for all of it.
   */
  picture(): Promise<LongImage>;
}

/**
 * Finds what is different between two pictures of a page. If something was added at the top, everything below it is
 * somewhere else, but it is still the same. So it is not a change.
 *
 * ```ts
 * const before = await capturePage('http://localhost:3000');
 * // … change something …
 * const found = await compare(before, await capturePage('http://localhost:3000'));
 * if (found.changes.length > 0) await writeFile('changes.png', await (await found.picture()).png());
 * ```
 */
export function compare(before: Picture, after: Picture, options?: CompareOptions): Promise<Comparison>;
