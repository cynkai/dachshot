import type { Sight, Watching } from '../worker/watch.ts';
import { h } from './dom.ts';

/** Reads the frames of a stream one by one, also while the page is hidden. Only some browsers have it. */
interface Processor {
  readonly readable: ReadableStream<VideoFrame>;
}
declare const MediaStreamTrackProcessor: (new (options: { track: MediaStreamTrack; maxBufferSize?: number }) => Processor) | undefined;

/** Things that a browser can be asked for, but that not every one knows. */
interface Wishes extends DisplayMediaStreamOptions {
  selfBrowserSurface?: 'include' | 'exclude';
  monitorTypeSurfaces?: 'include' | 'exclude';
  surfaceSwitching?: 'include' | 'exclude';
  systemAudio?: 'include' | 'exclude';
}

/** Milliseconds after which a video that shows nothing yet is looked at again. */
const SHORTLY = 60;
/** Milliseconds after which a browser that has not handed over anything yet is asked for it, and how many times. */
const PATIENCE = 250;
const TRIES = 8;

/** Whether this browser can show a page what is in another window. Phones cannot, although some of them say so. */
export function canWatch(): boolean {
  return typeof navigator.mediaDevices?.getDisplayMedia === 'function' && !matchMedia('(pointer: coarse)').matches;
}

/** Lets somebody choose a window. This has to be called right after a click. */
export async function chooseWindow(): Promise<MediaStream> {
  const { mediaDevices } = navigator;
  // As sharp as the window is, without the mouse, and with neither this page nor the whole screen among the choices.
  const video = { displaySurface: 'window', cursor: 'never', width: { ideal: 7680 }, height: { ideal: 4320 }, frameRate: { ideal: 30 } };
  const wishes: Wishes = { video, audio: false, selfBrowserSurface: 'exclude', monitorTypeSurfaces: 'exclude', surfaceSwitching: 'exclude', systemAudio: 'exclude' };
  try {
    return await mediaDevices.getDisplayMedia(wishes);
  } catch (error) {
    // Some browsers refuse what they do not know. Nobody has been asked anything then.
    if (error instanceof DOMException && error.name !== 'OverconstrainedError') throw error;
    return mediaDevices.getDisplayMedia({ video: true });
  }
}

/** Whether somebody has chosen the whole screen. All other windows would be in the picture, and this page as well. */
export function isScreen(stream: MediaStream): boolean {
  const [track] = stream.getVideoTracks();
  const { displaySurface } = track.getSettings();
  // Firefox does not say what it is. But it calls windows by their title, and makes up a name for a screen.
  return displaySurface ? displaySurface === 'monitor' : /^(Primary Monitor|(Screen|Monitor) \d+)$/.test(track.label);
}

/** The other window, as the page sees it. It hands the newest screen to the worker whenever that is ready for it. */
export class Watch {
  /** Shows what is being watched. */
  readonly mirror = h('video', { playsinline: true, 'aria-hidden': 'true' });
  /** For the worker. */
  readonly port: MessagePort;
  private readonly track: MediaStreamTrack;
  private readonly own: MessagePort;
  private readonly reader: ReadableStreamDefaultReader<VideoFrame> | null;
  private newest: VideoFrame | ImageBitmap | null = null;
  private hasBegun = false;
  private isOver = false;
  private wake = (): void => {};
  private readonly canvas = new OffscreenCanvas(1, 1);

  constructor(stream: MediaStream, report: (state: Watching) => void) {
    const channel = new MessageChannel();
    this.port = channel.port1;
    this.own = channel.port2;
    [this.track] = stream.getVideoTracks();
    // Nobody has to come back to this page to say that it is done: the button of the browser does the same.
    this.track.addEventListener('ended', () => this.stop());
    this.mirror.muted = true;
    this.mirror.srcObject = stream;
    void this.mirror.play().catch(() => {});
    const Processor = typeof MediaStreamTrackProcessor === 'undefined' ? null : MediaStreamTrackProcessor;
    this.reader = Processor ? new Processor({ track: this.track, maxBufferSize: 2 }).readable.getReader() : null;
    if (this.reader) void this.read(this.reader);
    if (Processor) setTimeout(() => this.ask(Processor), PATIENCE);
    this.own.onmessage = ({ data }: MessageEvent<Watching>) => {
      if (data.pictures > 0) report(data);
      void this.answer();
    };
  }

  /**
   * Chrome shows a tab once when it is chosen, and then only when something changes on it. If the reader was
   * not there yet, the top of the page could be gone by then, and without it the mirror stays empty. As
   * soon as somebody else wants to see the tab, all of them get it once more.
   */
  private ask(Processor: NonNullable<typeof MediaStreamTrackProcessor>, left = TRIES): void {
    if (this.isOver || left === 0 || (this.hasBegun && this.mirror.readyState >= 2)) return;
    const other = new Processor({ track: this.track }).readable.getReader();
    void other.read().then(({ value }) => value?.close()).catch(() => {});
    setTimeout(() => {
      void other.cancel().catch(() => {});
      this.ask(Processor, left - 1);
    }, PATIENCE);
  }

  /** Ends the watch. The worker still gets to see the newest screen: it can have been busy until now. */
  stop(): void {
    if (this.isOver) return;
    this.isOver = true;
    if (!this.reader && this.mirror.readyState >= 2) this.newest = this.copy();
    this.track.stop();
    this.mirror.srcObject = null;
    this.wake();
  }

  /** Lets go of what nobody has asked for any more. */
  close(): void {
    this.stop();
    this.newest?.close();
    this.newest = null;
  }

  private async answer(): Promise<void> {
    const screen = await this.look();
    this.own.postMessage({ screen, time: performance.now() / 1000, isHidden: document.hidden } satisfies Sight, screen ? [screen] : []);
  }

  /** What the video shows right now. A picture that is taken from it directly turns into a later one before anybody has looked at it. */
  private copy(): ImageBitmap {
    const { videoWidth: width, videoHeight: height } = this.mirror;
    if (this.canvas.width !== width || this.canvas.height !== height) [this.canvas.width, this.canvas.height] = [width, height];
    // Without a graphics card, this is drawn at once. Otherwise, the video can have gone on by then.
    this.canvas.getContext('2d', { willReadFrequently: true })!.drawImage(this.mirror, 0, 0, width, height);
    return this.canvas.transferToImageBitmap();
  }

  /** The newest screen, or `null` when there will be no more. */
  private async look(): Promise<VideoFrame | ImageBitmap | null> {
    for (;;) {
      // Not every browser says so when somebody else has stopped it.
      if (this.track.readyState === 'ended') this.stop();
      if (this.newest) {
        const { newest } = this;
        this.newest = null;
        return newest;
      }
      if (this.isOver) return null;
      if (!this.reader && this.mirror.readyState >= 2) return this.copy();
      await new Promise<void>((resolve) => {
        this.wake = resolve;
        // There may be nothing to see for a moment, and no browser says when that is over.
        if (!this.reader) setTimeout(resolve, SHORTLY);
      });
    }
  }

  /** Frames that nobody has asked for yet make way for newer ones. A browser stops sending any if they are not given back. */
  private async read(reader: ReadableStreamDefaultReader<VideoFrame>): Promise<void> {
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
      if (done || !value || this.isOver) {
        value?.close();
        break;
      }
      this.hasBegun = true;
      this.newest?.close();
      this.newest = value;
      this.wake();
    }
    this.stop();
  }
}
