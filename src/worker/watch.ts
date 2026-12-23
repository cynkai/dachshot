import { COLUMNS, Scout } from '../core/follow.ts';
import type { Landmark } from '../core/layout.ts';
import { toStrip } from '../core/strip.ts';
import type { Strip } from '../core/types.ts';
import { packCanvas } from '../encode/canvas.ts';

/** What the page sends whenever it is asked for the next screen. Without a screen, the watch has ended. `time` is in seconds. */
export interface Sight {
  screen: ImageBitmap | VideoFrame | null;
  time: number;
  /** Whether the page is hidden, because somebody looks at another tab. */
  isHidden: boolean;
}

/** What has been found so far. It is sent along with every request for the next screen. */
export interface Watching {
  pictures: number;
  width: number;
  /** Rows of the page that have gone by. */
  rows: number;
}

export interface Watched {
  pictures: { blob: Blob; landmark: Landmark }[];
  /** How many times the page could not be followed. */
  breaks: number;
  /** Whether it was scrolled to the side. */
  turned: boolean;
}

/** Pictures that may wait at a time until they are packed. Each of them takes many megabytes. */
const WAITING = 4;
/** Milliseconds from one screen to the next, at least. A page that is hidden has no clock that runs this fast, but its worker has. */
const PACE = 33;

/**
 * Follows what somebody scrolls in another window, and keeps the pictures that show all of it. `port`
 * leads to the page, which has the stream. `name` tells this watch from all others.
 */
export async function watch(port: MessagePort, name: string): Promise<Watched> {
  const scout = new Scout();
  /** Screens that may be needed, by their number. */
  const held = new Map<number, OffscreenCanvas>();
  const packed = new Map<number, Promise<Blob>>();
  const waiting = new Set<Promise<Blob>>();
  const small = new SmallCopy();
  const large = new LargeCopies();
  let state: Watching = { pictures: 0, width: 0, rows: 0 };
  let before: Strip | null = null;

  const keep = (frame: number): void => {
    const canvas = held.get(frame);
    if (!canvas) return;
    held.delete(frame);
    const file = packCanvas(canvas).finally(() => {
      waiting.delete(file);
      large.giveBack(canvas);
    });
    packed.set(frame, file);
    waiting.add(file);
  };

  let end: Sight;
  for (;;) {
    const started = performance.now();
    end = await next(port, state);
    const { screen, time, isHidden } = end;
    if (!screen) break;
    const strip = small.of(screen);
    const { width } = sizeOf(screen);
    const isNew = !before || !isEqual(before, strip);
    const frame = isNew ? scout.look(strip, () => small.of(screen, true), time, isHidden) : -1;
    if (isNew) held.set(frame, large.of(screen));
    screen.close();
    before = strip;
    if (!isNew) {
      await wait(PACE - (performance.now() - started));
      continue;
    }
    for (const settled of scout.settled) keep(settled);
    const { wanted } = scout;
    for (const [number, canvas] of held) {
      if (wanted.has(number)) continue;
      large.giveBack(canvas);
      held.delete(number);
    }
    if (waiting.size > WAITING) await Promise.race(waiting);
    state = { pictures: packed.size + 1, width, rows: scout.length };
    await wait(PACE - (performance.now() - started));
  }

  const { looks, breaks } = scout.finish(end.time, end.isHidden);
  const turned = scout.turned === true;
  const pictures: Watched['pictures'] = [];
  for (const { frame, y, stretch } of looks) {
    keep(frame);
    pictures.push({ blob: await packed.get(frame)!, landmark: { stretch: `${name} ${stretch}`, y, ...(turned && { turned }) } });
  }
  large.close();
  return { pictures, breaks, turned };
}

function next(port: MessagePort, state: Watching): Promise<Sight> {
  return new Promise((resolve) => {
    port.onmessage = (event: MessageEvent<Sight>) => resolve(event.data);
    port.postMessage(state);
  });
}

function wait(milliseconds: number): Promise<void> {
  return milliseconds > 0 ? new Promise((resolve) => setTimeout(resolve, milliseconds)) : Promise.resolve();
}

function sizeOf(screen: ImageBitmap | VideoFrame): { width: number; height: number } {
  return 'displayWidth' in screen ? { width: screen.displayWidth, height: screen.displayHeight } : screen;
}

/** Makes narrow copies of screens. Reading them back is quick enough to do it many times a second. */
class SmallCopy {
  private readonly pens = [false, true].map(() => new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!);

  /** With `turned`, rows and columns are swapped. */
  of(screen: ImageBitmap | VideoFrame, turned = false): Strip {
    const size = sizeOf(screen);
    const [across, rows] = turned ? [size.height, size.width] : [size.width, size.height];
    const pen = this.pens[Number(turned)];
    if (pen.canvas.height !== rows) [pen.canvas.width, pen.canvas.height] = [COLUMNS, rows];
    if (turned) pen.setTransform(0, 1, 1, 0, 0, 0);
    if (turned) pen.drawImage(screen, 0, 0, rows, COLUMNS);
    else pen.drawImage(screen, 0, 0, COLUMNS, rows);
    return { ...toStrip(pen.getImageData(0, 0, COLUMNS, rows), 1), group: across / COLUMNS };
  }
}

function isEqual({ data: a, rows }: Strip, b: Strip): boolean {
  return rows === b.rows && a.every((value, i) => value === b.data[i]);
}

/**
 * Makes whole copies of screens. They have to be drawn at once: what a browser hands out can still change
 * afterwards, because it goes on drawing in the same place, and it has only a few frames to give away.
 */
class LargeCopies {
  /** Canvases that nobody needs any more. A new one takes many megabytes. */
  private readonly free: OffscreenCanvas[] = [];

  of(screen: ImageBitmap | VideoFrame): OffscreenCanvas {
    const { width, height } = sizeOf(screen);
    const canvas = this.free.pop() ?? new OffscreenCanvas(width, height);
    if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
    canvas.getContext('2d', { willReadFrequently: true })!.drawImage(screen, 0, 0);
    return canvas;
  }

  giveBack(canvas: OffscreenCanvas): void {
    this.free.push(canvas);
  }

  /** Lets go of the memory at once. */
  close(): void {
    for (const canvas of this.free) canvas.width = 0;
  }
}
