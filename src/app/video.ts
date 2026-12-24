import { chooseMoments, type Frame } from '../core/moments.ts';
import { toStrip } from '../core/strip.ts';
import type { Strip } from '../core/types.ts';
import { packCanvas } from '../encode/canvas.ts';
import { h } from './dom.ts';

export interface Frames {
  pictures: Blob[];
  /** Scenes that were left out because nothing was scrolled in them. */
  still: number;
}

/** Seconds from one frame that is looked at to the next: when jumping, and at least when playing. */
const JUMP = 0.2;
const PLAY = 0.12;
/** Milliseconds for one jump, above which it is quicker to let the recording play. */
const SLOW = 40;
const FASTEST = 10;
/** Milliseconds that the last picture may take until it is shown. */
const LAST = 500;
/** Width of the small copies on which movement is measured, and how many of their columns are joined into one. */
const SMALL = 360;
const GROUP = 2;
/** The longest that a single step may take, in milliseconds, before the recording counts as broken. */
const PATIENCE = 20_000;

/** Picks still pictures from a screen recording that together show everything that was scrolled. */
export async function framesOf(file: Blob, signal: AbortSignal, progress: (value: number) => void): Promise<Frames> {
  const film = new Film(signal);
  try {
    await film.open(file);
    try {
      return await pick(film, true, progress);
    } catch {
      signal.throwIfAborted();
      // Some pictures were not where they had been, mostly because the recording was playing. Jumping is slower, but exact.
      return await pick(film, false, progress);
    }
  } finally {
    film.close();
  }
}

/** The first time, nothing but the right pictures will do. */
async function pick(film: Film, isFirst: boolean, progress: (value: number) => void): Promise<Frames> {
  const pictures = new Map<number, Blob>();
  const take = async (time: number, share: number): Promise<Strip> => {
    await film.at(time);
    const { blob, strip } = await film.picture();
    pictures.set(time, blob);
    progress(0.8 + 0.2 * share);
    return strip;
  };
  const { times, still } = await chooseMoments(watch(film, isFirst, (share) => progress(share * 0.8)), (time) => film.at(time), take, isFirst);
  return { pictures: times.map((time) => pictures.get(time)!), still };
}

/**
 * Runs through the recording, some frames per second. Which way is quicker depends on the browser:
 * Safari jumps to any time at once, but shows next to nothing while it plays fast. Chrome plays fast
 * without trouble, but for every jump it decodes the video again from its last complete frame.
 */
async function* watch(film: Film, mayPlay: boolean, progress: (share: number) => void): AsyncGenerator<Frame> {
  let time = 0;
  /** Milliseconds that a jump took lately. */
  let cost = 0;
  yield { time, strip: await film.at(time) };
  while (time < film.end) {
    if (mayPlay && cost > SLOW) {
      const [from, started] = [time, performance.now()];
      for await (const frame of film.play(time)) {
        // The time runs ahead of the picture. At the end, that would hide what comes last.
        if (frame.time > film.end) break;
        time = frame.time;
        yield frame;
        progress(Math.min(1, time / film.end));
      }
      mayPlay = (time - from) / (performance.now() - started) > JUMP / cost;
    }
    time = Math.min(film.end, time + JUMP);
    const strip = await film.at(time);
    cost += (film.took - cost) * 0.3;
    yield { time, strip };
    progress(time / film.end);
  }
  // A busy phone records few pictures. What moved last may be on the very last one only, and that can come late as well.
  yield { time: film.last, strip: await film.at(film.last) };
}

/** A recording that shows whichever frame is asked for. */
class Film {
  /** A time shortly before the end, at which every browser has something to show. */
  end = 0;
  /** The end itself. */
  last = 0;
  /** Milliseconds that the latest jump took. */
  took = 0;
  private readonly signal: AbortSignal;
  private readonly video = h('video', { playsinline: true, preload: 'auto' });
  private readonly small = h('canvas', { width: SMALL });
  private readonly pen = this.small.getContext('2d', { willReadFrequently: true })!;
  private readonly large = h('canvas');
  private url = '';
  /** Whether the latest jump brought up another picture than the one before. */
  private lively = true;

  constructor(signal: AbortSignal) {
    this.signal = signal;
    this.video.muted = true;
  }

  async open(file: Blob): Promise<void> {
    const { video, small, large } = this;
    const known = this.event('loadedmetadata');
    this.url = URL.createObjectURL(file);
    video.src = this.url;
    await known;
    // Phones load no picture before a video has been started once. When they do not allow that, a jump will do.
    await Promise.race([video.play().catch(() => {}), wait(2000)]);
    video.pause();
    if (video.duration === Infinity) {
      // Recordings made by a web page often do not know how long they are until someone looks for the end.
      const measured = this.event('durationchange');
      video.currentTime = 1e9;
      await measured;
    }
    this.last = Number.isFinite(video.duration) ? video.duration : 0;
    this.end = Math.max(0, this.last - 0.05);
    [large.width, large.height] = [video.videoWidth, video.videoHeight];
    small.height = Math.round((SMALL * video.videoHeight) / video.videoWidth);
  }

  close(): void {
    this.video.removeAttribute('src');
    this.video.load();
    URL.revokeObjectURL(this.url);
  }

  /**
   * Jumps to a time and returns a small copy of what is there. Safari ends a jump before it shows the
   * new frame, and says nothing when the frame stays the same. A busy Chrome does the same. So this
   * waits, but not for long again and again while nothing changes.
   */
  async at(time: number): Promise<Strip> {
    const { video, signal } = this;
    signal.throwIfAborted();
    video.pause();
    if (Math.abs(video.currentTime - time) < 0.001 && video.readyState >= 2 && !video.seeking) return this.copy();
    let drawn = false;
    const frame = new Promise<void>((resolve) => {
      if (!('requestVideoFrameCallback' in video)) return;
      video.requestVideoFrameCallback(() => {
        drawn = true;
        resolve();
      });
    });
    const started = performance.now();
    const arrived = this.event('seeked');
    video.currentTime = time;
    await arrived;
    this.took = performance.now() - started;
    if (!drawn) await Promise.race([frame, wait(time === this.last ? LAST : this.lively ? 100 : 25)]);
    this.lively = drawn;
    return this.copy();
  }

  /** The current frame in full size, and a small copy of exactly that. */
  async picture(): Promise<{ blob: Blob; strip: Strip }> {
    this.large.getContext('2d')!.drawImage(this.video, 0, 0);
    const strip = this.copy(this.large);
    return { blob: await packCanvas(this.large, 'image/jpeg'), strip };
  }

  /** Plays on from a given time and hands out frames until the end, or until nothing moves on any more. */
  async *play(from: number): AsyncGenerator<Frame> {
    const { video, signal } = this;
    if (!('requestVideoFrameCallback' in video)) return;
    const frames: Frame[] = [];
    let last = from;
    let over = false;
    let wake = (): void => {};
    const keep = (time: number): void => {
      last = time;
      frames.push({ time, strip: this.copy() });
      wake();
    };
    const take = (_: number, { mediaTime }: VideoFrameCallbackMetadata): void => {
      if (over) return;
      video.requestVideoFrameCallback(take);
      // A busy Firefox announces frames that are still seconds ahead, and shows older ones.
      if (Math.abs(mediaTime - video.currentTime) > Math.max(0.15, video.playbackRate * 0.04)) return;
      const gap = mediaTime - last;
      if (gap < PLAY) return;
      // As fast as the device can decode, but not so fast that too much is skipped.
      const skips = gap > PLAY * 2 && gap < PLAY * 5;
      const rate = skips ? video.playbackRate / 1.5 : gap < PLAY * 1.4 ? video.playbackRate * 1.1 : video.playbackRate;
      video.playbackRate = Math.max(1, Math.min(FASTEST, rate));
      // Slightly more, so that a jump to this time does not end up at the frame before.
      keep(mediaTime + 0.002);
      if (frames.length > 30) video.pause();
    };
    video.requestVideoFrameCallback(take);
    try {
      video.playbackRate = 4;
      let idle = 0;
      while (idle < 5) {
        signal.throwIfAborted();
        const frame = frames.shift();
        if (frame) {
          idle = 0;
          yield frame;
          continue;
        }
        if (video.ended) return;
        if (video.paused && !(await video.play().then(() => true, () => false))) return;
        await Promise.race([new Promise<void>((resolve) => (wake = resolve)), wait(150)]);
        if (frames.length > 0) continue;
        // Phones record no new frame while nothing changes on the screen, so there may be none for a while.
        idle++;
        if (video.currentTime > last + PLAY) keep(video.currentTime);
      }
    } finally {
      over = true;
      video.pause();
      video.playbackRate = 1;
    }
  }

  private copy(source: HTMLVideoElement | HTMLCanvasElement = this.video): Strip {
    const { small, pen } = this;
    pen.drawImage(source, 0, 0, small.width, small.height);
    return toStrip(pen.getImageData(0, 0, small.width, small.height), GROUP);
  }

  private event(name: string): Promise<void> {
    const { video, signal } = this;
    return new Promise((resolve, reject) => {
      const settle = (end: () => void) => (): void => {
        clearTimeout(timer);
        video.removeEventListener(name, done);
        video.removeEventListener('error', failed);
        signal.removeEventListener('abort', stopped);
        end();
      };
      const done = settle(resolve);
      const failed = settle(() => reject(new Error(video.error?.message || 'The recording cannot be played')));
      const stopped = settle(() => reject(signal.reason as Error));
      const timer = setTimeout(failed, PATIENCE);
      video.addEventListener(name, done);
      video.addEventListener('error', failed);
      signal.addEventListener('abort', stopped);
    });
  }
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
