import type { Rect, Span } from '../core/plan.ts';

/** A picture that hands out its rows, scaled to a given size. */
export interface Picture {
  readonly width: number;
  readonly height: number;
  /** RGBA pixels of rows `from` up to `to`. */
  read(from: number, to: number): Uint8ClampedArray;
  close(): void;
}

/** A file that has been decoded. */
export interface Opened {
  readonly width: number;
  readonly height: number;
  /**
   * Shows it at a given size. A turned one hands out its columns as if they were rows. If it was cut out
   * by hand, it covers only an area of what is handed out, and the rest has one colour.
   */
  lay(width: number, height: number, turned?: boolean, area?: Rect, color?: Span['color']): Picture;
}

/** What the engine needs from the place in which it runs: a browser, or a computer without one. */
export interface Platform {
  /** Whether pictures can be read as they are. */
  canRead(): boolean;
  open(blob: Blob): Promise<Opened>;
  /** Lets waiting messages in, such as a request to stop. */
  pause(): Promise<void>;
}
