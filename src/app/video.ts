import { chooseMoments, type Frame } from '../core/moments.ts';
import { toStrip } from '../core/strip.ts';
import type { Strip } from '../core/types.ts';
import { h } from './dom.ts';

export interface Frames {
  pictures: Blob[];
  /** Scenes that were left out because nothing was scrolled in them. */
  still: number;
}

/** Width of the small copies on which movement is measured. */
const SMALL = 360;
/** The longest that a single step may take, in milliseconds, before the recording counts as broken. */
const PATIENCE = 20_000;

/** Picks still pictures from a screen recording that together show everything that was scrolled. */
export async function framesOf(file: Blob, signal: AbortSignal, progress: (value: number) => void): Promise<Frames> {
  const video = h('video', { playsinline: true, preload: 'auto' });
  video.muted = true;
  const url = URL.createObjectURL(file);
  try {
    const loaded = event(video, 'loadeddata', signal);
    video.src = url;
    await loaded;
    // Some phones do not decode anything until a video has been started once.
    await video.play().catch(() => {});
    video.pause();
    const duration = await lengthOf(video, signal);
    const { videoWidth: width, videoHeight: height } = video;

    const small = h('canvas', { width: SMALL, height: Math.round((SMALL * height) / width) });
    const pen = small.getContext('2d', { willReadFrequently: true })!;
    const shown = (): Strip => {
      pen.drawImage(video, 0, 0, small.width, small.height);
      return toStrip(pen.getImageData(0, 0, small.width, small.height), 1);
    };
    const look = async (time: number): Promise<Strip> => {
      video.pause();
      await seek(video, time, signal);
      return shown();
    };
    const { times, still } = await chooseMoments(watch(video, duration, shown, signal, (share) => progress(share * 0.8)), look);

    const large = h('canvas', { width, height });
    const pictures: Blob[] = [];
    for (const time of times) {
      await seek(video, time, signal);
      large.getContext('2d')!.drawImage(video, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => large.toBlob(resolve, 'image/jpeg', 0.95));
      if (blob) pictures.push(blob);
      progress(0.8 + (0.2 * pictures.length) / times.length);
    }
    return { pictures, still };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

/** Seconds between two frames that are looked at. */
const STEP = 0.12;
const FASTEST = 10;

/**
 * Runs through the recording at several times its speed. That is far quicker than jumping from one
 * time to the next, for which a video has to be decoded from its last complete frame every time.
 */
async function* watch(video: HTMLVideoElement, duration: number, shown: () => Strip, signal: AbortSignal, progress: (share: number) => void): AsyncGenerator<Frame> {
  const end = Math.max(0, duration - 0.05);
  let time = 0;
  await seek(video, 0, signal);
  yield { time, strip: shown() };
  for (;;) {
    for await (const frame of play(video, time, shown, signal)) {
      time = frame.time;
      yield frame;
      progress(Math.min(1, time / end));
    }
    signal.throwIfAborted();
    // Playing can stop early, for example when the page is hidden. Then the way there is on foot.
    if (time + STEP * 2 >= end) break;
    time += STEP * 2;
    await seek(video, time, signal);
    yield { time, strip: shown() };
    progress(Math.min(1, time / end));
  }
  if (time < end) {
    await seek(video, end, signal);
    yield { time: end, strip: shown() };
  }
}

/** Plays from a given time and hands out frames for as long as they keep coming. */
async function* play(video: HTMLVideoElement, from: number, shown: () => Strip, signal: AbortSignal): AsyncGenerator<Frame> {
  if (!('requestVideoFrameCallback' in video)) return;
  const frames: Frame[] = [];
  let last = from;
  let over = false;
  let wake = (): void => {};
  const take = (_: number, { mediaTime }: VideoFrameCallbackMetadata): void => {
    if (over) return;
    video.requestVideoFrameCallback(take);
    const gap = mediaTime - last;
    if (gap < STEP) return;
    // As fast as the device can decode, but not so fast that too much is skipped.
    const rate = gap > STEP * 2 ? video.playbackRate / 1.5 : gap < STEP * 1.4 ? video.playbackRate * 1.1 : video.playbackRate;
    video.playbackRate = Math.max(1, Math.min(FASTEST, rate));
    last = mediaTime;
    frames.push({ time: mediaTime, strip: shown() });
    if (frames.length > 30) video.pause();
    wake();
  };
  video.requestVideoFrameCallback(take);
  try {
    video.playbackRate = 4;
    for (;;) {
      signal.throwIfAborted();
      const frame = frames.shift();
      if (frame) {
        yield frame;
        continue;
      }
      if (video.ended) return;
      const started = !video.paused || (await video.play().then(() => true, () => false));
      const more = started && (await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), 700);
        wake = () => {
          clearTimeout(timer);
          resolve(true);
        };
        if (frames.length > 0) wake();
      }));
      if (!more && frames.length === 0) return;
    }
  } finally {
    over = true;
    video.pause();
    video.playbackRate = 1;
  }
}

/** Recordings made by a web page often do not know how long they are until someone looks for the end. */
async function lengthOf(video: HTMLVideoElement, signal: AbortSignal): Promise<number> {
  if (video.duration === Infinity) {
    const known = event(video, 'durationchange', signal);
    video.currentTime = 1e9;
    await known;
  }
  return Number.isFinite(video.duration) ? video.duration : 0;
}

async function seek(video: HTMLVideoElement, time: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  if (Math.abs(video.currentTime - time) < 0.001 && video.readyState >= 2 && !video.seeking) return;
  let drawn = false;
  const frame = new Promise<void>((resolve) => {
    if (!('requestVideoFrameCallback' in video)) return;
    video.requestVideoFrameCallback(() => {
      drawn = true;
      resolve();
    });
  });
  const arrived = event(video, 'seeked', signal);
  video.currentTime = time;
  await arrived;
  // Safari reports the end of a seek before it shows the new frame. When the frame stays the same, it says nothing.
  if (!drawn) await Promise.race([frame, new Promise((resolve) => setTimeout(resolve, 60))]);
}

function event(video: HTMLVideoElement, name: string, signal: AbortSignal): Promise<void> {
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
