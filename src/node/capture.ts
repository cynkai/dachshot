import { isSameScreen } from '../core/signature.ts';
import { toStrip } from '../core/strip.ts';
import type { Strip } from '../core/types.ts';
import { decode } from './platform.ts';
import { type LongImage, type Options, type Shot, stitchShots } from './stitch.ts';

/** Anything that can take a screenshot and scroll: a phone, a page in a test, a window. */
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
  /** The most screenshots that are taken. A page can go on forever. 50 unless you say otherwise. */
  most?: number;
  /** Goes back to where the page begins first. */
  fromTop?: boolean;
  /** Milliseconds to wait at most until nothing moves any more. */
  patience?: number;
  /** Is told how many screenshots there are so far. */
  onScreenshot?: (count: number) => void;
}

/** Milliseconds between two looks at a screen that still moves. */
const PAUSE = 100;
/** How often it goes back at most to get to where the page begins. */
const TO_TOP = 100;

/** Scrolls until nothing new comes, and joins everything there was to see. */
export async function capture(screen: Screen, { most = 50, fromTop = false, patience = 2000, onScreenshot = () => {}, onProgress = () => {}, ...options }: CaptureOptions = {}): Promise<LongImage> {
  const isTurned = options.direction === 'right';
  const isSame = (a: Strip, b: Strip): boolean => a.cols === b.cols && a.rows === b.rows && isSameScreen(a, b, isTurned);
  /** Looks until two screenshots in a row show the same. Where something always moves, the last one has to do. */
  const still = async (): Promise<{ file: Uint8Array; strip: Strip }> => {
    let last: { file: Uint8Array; strip: Strip } | null = null;
    for (const start = Date.now(); ; ) {
      const file = await screen.look();
      const next = { file, strip: toStrip(decode(file)) };
      if ((last && isSame(last.strip, next.strip)) || Date.now() - start > patience) return next;
      last = next;
      await new Promise((resolve) => setTimeout(resolve, PAUSE));
      options.signal?.throwIfAborted();
    }
  };
  let now = await still();
  for (let k = 0; fromTop && screen.back && k < TO_TOP; k++) {
    await screen.back();
    const before = now;
    now = await still();
    if (isSame(before.strip, now.strip)) break;
  }
  const shots: Shot[] = [];
  let goesOn = false;
  for (;;) {
    const y = await screen.position?.();
    shots.push({ screenshot: now.file, ...(y !== undefined && { landmark: { stretch: 'page', y, turned: isTurned } }) });
    onScreenshot(shots.length);
    // Nobody knows how long the page is, so this only comes ever closer.
    onProgress(0.6 * (1 - 1 / (1 + shots.length / 8)));
    goesOn = shots.length >= most;
    if (goesOn) break;
    await screen.scroll();
    const before = now;
    now = await still();
    if (isSame(before.strip, now.strip)) break;
  }
  const long = await stitchShots(shots, { ...options, onProgress: (share) => onProgress(0.6 + share * 0.4) });
  if (goesOn) long.goesOn = true;
  return long;
}
