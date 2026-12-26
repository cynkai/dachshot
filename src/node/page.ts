import type { CaptureOptions } from './capture.ts';
import { Chrome, type Look } from './chrome.ts';
import { builtIn, type Inside, inside, type Place, type Settled, type Step } from './inside.ts';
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
/** Milliseconds after which there may be more to a page that seemed to end on the first screen. */
const LATE = 400;
/** Milliseconds between two looks at a page to find out whether it has come to rest, and until it is not waited for any more. */
const CALM = 250;
const RESTLESS = 2000;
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
  const look: Look = { width: width ?? usual.width, height: height ?? usual.height, scale: scale ?? usual.scale, phone, dark };
  const chrome = new Chrome();
  try {
    const tab = await chrome.open(look);
    await tab.go(String(page), cookies);
    for (let k = 1; ; k++) {
      const { visits } = tab;
      try {
        await tab.arrive();
        const long = await photograph(tab, tab.traffic, rest);
        [long.status, long.message, long.window] = [tab.status, tab.message, look];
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
    const isFound = await page.evaluate(`(${TOOLS} = ((Map, Set) => (${inside})(${JSON.stringify(scroller)}, ${JSON.stringify(hide)}))(...(${builtIn})())) !== null`);
    if (!isFound) throw new Error(`Nothing on the page fits ${scroller}`);
  };
  const ask = (what: keyof Inside, ...values: (number | boolean)[]): Promise<any> => page.evaluate(`${TOOLS}.${what}(${values.join()})`);
  const settle = async (isFirst: boolean, isEnough: boolean): Promise<Settled> => {
    const settled: Settled = await ask('settle', isFirst, isEnough);
    if (!settled.isLast) return settled;
    // It may only seem to be the end. A list that gets longer asks for more when somebody comes near, and needs a moment to show it.
    await traffic.rest(200, true);
    return ask('settle', isFirst, isEnough);
  };
  /** Goes to the top. Chats load what is older as soon as somebody gets there. If all of that is too much for one picture, it begins further down, and ends with the newest. */
  const rewind = async (quiet = 0, isPatient = false): Promise<void> => {
    for (let k = 1; ; k++) {
      signal?.throwIfAborted();
      const before: Step = await ask('move', 0);
      await traffic.rest(quiet, isPatient);
      const { y, end, step }: Place = await ask('where');
      // Nothing has come above it, or that never ends.
      if (y < 2 || end <= before.end || k === most) return;
      const newest = end - step * Math.max(0, most - 2);
      if (newest > 0) return void (await ask('move', newest));
    }
  };
  /** Goes to the end once. Pictures further down are only loaded on the way there, and would push everything along later on. */
  const explore = async (): Promise<void> => {
    await rewind();
    for (let k = 1; k < most; k++) {
      signal?.throwIfAborted();
      await traffic.rest();
      const { isLast, share } = await settle(true, true);
      // What seems to end on the first screen may only not be there yet.
      if (isLast && k === 1) await sleep(LATE);
      if (isLast) break;
      onProgress(Math.max(share, k / most) * 0.2);
      await ask('goOn');
    }
    // On a slow connection, much has only come in by now, and more of it will. But there are also pictures that no browser asks for.
    if (traffic.hasPictures) await ask('hope');
    await rewind(200, true);
  };
  /**
   * Takes a screenshot. Many a page does something as soon as somebody gets back to its top: the menu marks another line, or the
   * header gets higher. Most of that can only be seen on the first screenshot, so that one waits until it is over.
   */
  const look = async (isFirst: boolean, isEnough: boolean): Promise<Settled & { screenshot: Uint8Array }> => {
    let seen = { ...(await settle(isFirst, isEnough)), screenshot: await page.screenshot() };
    for (const end = Date.now() + RESTLESS; isFirst && Date.now() < end; ) {
      await sleep(CALM);
      const { screenshot } = seen;
      seen = { ...(await ask('settle', isFirst, isEnough)), screenshot: await page.screenshot() };
      if (Buffer.compare(screenshot, seen.screenshot) === 0) break;
    }
    return seen;
  };
  /** Finds what scrolls, and goes through it once. If something keeps everybody from doing that, it is opened first. */
  const prepare = async (): Promise<void> => {
    await begin();
    await explore();
    if (await ask('open')) await explore();
  };
  const shots: Shot[] = [];
  let frame: string | null = null;
  /** Whether there is more above, or below. */
  let [goesBack, goesOn] = [false, false];
  try {
    await prepare();
    // An app may only be there by now, and then something else scrolls than before.
    if (!(await ask('isCurrent'))) {
      await ask('restore');
      await prepare();
    }
    // How far it is to the first screenshot. Wherever that is not certain, a new stretch begins.
    let [stretch, far] = [0, 0];
    let isAgain = false;
    for (;;) {
      signal?.throwIfAborted();
      await traffic.rest();
      if (shots.length === 0) goesBack = ((await ask('where')) as Place).y >= 2;
      const { screenshot, isLast, below, share, pixels } = await look(shots.length === 0, shots.length === most - 1);
      shots.push({ screenshot, landmark: { stretch: `page ${stretch}`, y: far * pixels, isSure: true }, below: below * pixels });
      onScreenshot(shots.length);
      onProgress(0.2 + 0.4 * Math.max(share, shots.length / most));
      const step: Step | null = isLast || shots.length >= most ? null : await ask('goOn');
      const isOver = !step || step.y <= step.from;
      // Something came in front of the page, or so much has changed on it that nobody can tell how far it went. Once more, now that it has.
      const isLost = !isOver && step.moved === null && stretch === 0 && shots.length > 1;
      if (!isAgain && (isLost || (isOver && (await ask('open'))))) {
        isAgain = true;
        shots.length = far = 0;
        await rewind();
        continue;
      }
      goesOn = !isLast;
      if (isOver) break;
      if (step.moved === null) stretch++;
      far += step.moved ?? step.y - step.from;
    }
    frame = await ask('elsewhere');
  } finally {
    // If the page is gone, there is nothing to put back.
    await page.evaluate(`${TOOLS}.restore(), delete ${TOOLS}`).catch(() => {});
  }
  const long = await stitchShots(shots, { ...rest, signal, direction: 'down', onProgress: (share) => onProgress(0.6 + share * 0.4) });
  if (frame) long.frame = frame;
  if (goesBack || goesOn) long.goesOn = true;
  return long;
}
