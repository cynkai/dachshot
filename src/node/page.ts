import type { CaptureOptions } from './capture.ts';
import { Chrome } from './chrome.ts';
import { type Inside, inside, type Place, type Settled } from './inside.ts';
import { type LongImage, type Shot, stitchShots } from './stitch.ts';
import { sleep, Traffic } from './traffic.ts';

/** A page that is already open, such as one of Playwright or Puppeteer. */
export interface OpenPage {
  evaluate(script: string): Promise<unknown>;
  screenshot(): Promise<Uint8Array>;
  /** Tells about requests. With that, it is known what is still on its way. */
  on?(event: string, listener: (request: any) => void): unknown;
  off?(event: string, listener: (request: any) => void): unknown;
}

export interface OpenPageOptions extends Omit<CaptureOptions, 'direction' | 'fromTop' | 'patience'> {
  /** A CSS selector for what scrolls. Without it, that is the page, or else the largest part of it that does. */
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
  /** Pixels of the picture for one of the page. */
  scale?: number;
  /** Shows the page as a phone does. */
  phone?: boolean;
  dark?: boolean;
  /** Only the site itself gets them. */
  cookies?: Record<string, string>;
}

const COMPUTER = { width: 1280, height: 800, scale: 1 };
const PHONE = { width: 390, height: 844, scale: 3 };
/** How far the page goes on from one screenshot to the next, as a part of what can be seen of it. */
const STEP = 0.7;
/** It goes on this much further if it comes to the end with that. Almost nothing would be left for a screenshot of its own. */
const REST = 0.1;
/** Milliseconds after which there may be more to a page that seemed to end on the first screen. */
const LATE = 400;
/** How many pages in a row can go on to the next one by themselves. */
const VISITS = 5;

/**
 * Takes a screenshot of a whole web page. For an address, that is done with the Chrome that is installed on this
 * computer. It scrolls like a person does. So it also gets what scrolls inside of a page, such as a chat, and
 * lists that only draw the lines that can be seen.
 */
export function capturePage(page: OpenPage, options?: OpenPageOptions): Promise<LongImage>;
export function capturePage(address: string | URL, options?: PageOptions): Promise<LongImage>;
export async function capturePage(page: string | URL | OpenPage, options: PageOptions = {}): Promise<LongImage> {
  const { width, height, scale, phone = false, dark = false, cookies = {}, ...rest } = options;
  if (typeof page !== 'string' && !(page instanceof URL)) {
    const [given] = (['width', 'height', 'scale', 'phone', 'dark', 'cookies'] as const).filter((name) => options[name] !== undefined);
    if (given) throw new TypeError(`${given} is for an address. This page is already open`);
    return watched(page, rest);
  }
  const usual = phone ? PHONE : COMPUTER;
  const chrome = new Chrome();
  try {
    const tab = await chrome.open({ width: width ?? usual.width, height: height ?? usual.height, scale: scale ?? usual.scale, phone, dark });
    await tab.go(String(page), cookies);
    for (let k = 1; ; k++) {
      const { visits } = tab;
      try {
        await tab.arrive();
        const long = await photograph(tab, tab.traffic, rest);
        [long.status, long.message] = [tab.status, tab.message];
        // Many a site that turns somebody away shows that in a frame. The page is not in there.
        if (tab.status !== undefined && tab.status >= 400) long.frame = undefined;
        return long;
      } catch (error) {
        // Many a page goes on to another one after a moment, such as to one for signing in. Then that is the one to photograph.
        if (!(await tab.hasLeft(visits))) throw error;
        if (k === VISITS) throw new Error(`${page} goes on to another page again and again`, { cause: error });
      }
    }
  } finally {
    await chrome.stop();
  }
}

async function watched(page: OpenPage, options: OpenPageOptions): Promise<LongImage> {
  const traffic = new Traffic();
  const begin = (request: { resourceType(): string }): void => traffic.begin(request, request.resourceType());
  const end = (request: unknown): void => traffic.end(request);
  const events = [['request', begin], ['requestfinished', end], ['requestfailed', end]] as const;
  for (const [event, listener] of events) page.on?.(event, listener);
  try {
    return await photograph(page, traffic, options);
  } finally {
    for (const [event, listener] of events) page.off?.(event, listener);
  }
}

/** Where a page keeps what it is asked for here. */
const TOOLS = `globalThis[Symbol.for('dachshot')]`;

async function photograph(page: OpenPage, traffic: Traffic, options: OpenPageOptions): Promise<LongImage> {
  const { most = 50, wait = 0, onScreenshot = () => {}, onProgress = () => {}, scroller = null, hide = null, signal, ...rest } = options;
  await sleep(wait);
  const begin = async (): Promise<void> => {
    const isFound = await page.evaluate(`(${TOOLS} = (${inside})(${JSON.stringify(scroller)}, ${JSON.stringify(hide)})) !== null`);
    if (!isFound) throw new Error(`Nothing on the page fits ${scroller}`);
  };
  const ask = (what: keyof Inside, ...values: (number | boolean)[]): Promise<any> => page.evaluate(`${TOOLS}.${what}(${values.join()})`);
  const move = (y: number): Promise<Place> => ask('move', y);
  const goOn = ({ y, view, end }: Place): Promise<Place> => move(end - y <= view * (STEP + REST) ? end : y + view * STEP);
  const settle = (isFirst: boolean, isEnough: boolean): Promise<Settled> => ask('settle', isFirst, isEnough);
  /** Goes to the end once. Pictures further down are only loaded on the way there, and would push everything along later on. */
  const explore = async (): Promise<Place> => {
    let place = await move(0);
    for (let k = 1; k < most; k++) {
      signal?.throwIfAborted();
      await traffic.rest();
      const { isLast, share } = await settle(true, true);
      if (isLast) break;
      onProgress(Math.max(share, k / most) * 0.2);
      place = await goOn(place);
    }
    if (place.y === 0) await sleep(LATE);
    place = await move(0);
    await traffic.rest(200, true);
    return place;
  };
  /** Finds what scrolls, and goes through it once. If something keeps everybody from doing that, it is opened first. */
  const prepare = async (): Promise<Place> => {
    await begin();
    const place = await explore();
    return (await ask('open')) ? explore() : place;
  };
  const shots: Shot[] = [];
  let frame: string | null = null;
  try {
    let place = await prepare();
    // An app may only be there by now, and then something else scrolls than before.
    if (!(await ask('isCurrent'))) {
      await ask('restore');
      place = await prepare();
    }
    // How far it is to the first screenshot. Wherever that is not certain, a new stretch begins.
    let [stretch, far] = [0, 0];
    let isAgain = false;
    for (;;) {
      signal?.throwIfAborted();
      await traffic.rest();
      const { isLast, below, share, pixels } = await settle(shots.length === 0, shots.length === most - 1);
      shots.push({ screenshot: await page.screenshot(), landmark: { stretch: `page ${stretch}`, y: far * pixels, isSure: true }, below: below * pixels });
      onScreenshot(shots.length);
      onProgress(0.2 + 0.4 * Math.max(share, shots.length / most));
      const before = place.y;
      let isOver = isLast || shots.length >= most;
      if (!isOver) place = await goOn(place);
      isOver ||= place.y <= before;
      // Something came in front of the page, or so much has changed on it that nobody can tell how far it went. Once more, now that it has.
      const isLost = !isOver && place.moved === null && stretch === 0 && shots.length > 1;
      if (!isAgain && (isLost || (isOver && (await ask('open'))))) {
        isAgain = true;
        shots.length = far = 0;
        place = await move(0);
        continue;
      }
      if (isOver) break;
      if (place.moved === null) stretch++;
      far += place.moved ?? place.y - before;
    }
    frame = await ask('elsewhere');
  } finally {
    // If the page is gone, there is nothing to put back.
    await page.evaluate(`${TOOLS}.restore(), delete ${TOOLS}`).catch(() => {});
  }
  const long = await stitchShots(shots, { ...rest, signal, direction: 'down', onProgress: (share) => onProgress(0.6 + share * 0.4) });
  if (frame) long.frame = frame;
  return long;
}
