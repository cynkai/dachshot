/** 8-bit RGBA pixels, row-major. Matches `ImageData`. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

/**
 * Luminance with neighbouring columns averaged together.
 * Every row is kept, so vertical offsets stay exact to the pixel.
 */
export interface Strip {
  cols: number;
  rows: number;
  /** How many columns of the picture were averaged into one. */
  group: number;
  data: Uint8Array;
  /** What the picture has around the part that is compared, in pixels. Without it, all of the picture is compared. */
  margins?: Margins;
}

export interface Margins {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export const NO_MARGINS: Margins = { left: 0, right: 0, top: 0, bottom: 0 };

/** How image B sits relative to image A, in pixels of the original images. */
export interface Match {
  /** B's first row lines up with this row of A. Negative when B is above A. */
  offset: number;
  /** First and last (exclusive) row of A in the longest stretch where the two agree. */
  from: number;
  to: number;
  /** Amount of matching detail in the shared area. Blank rows count for nothing. */
  evidence: number;
  /** Share of the detail in the shared area that agrees, 0..1. */
  purity: number;
  /** Share of the detail in the shared area that is the same to the last pixel, 0..1. */
  identical: number;
  /** Detail that agrees minus detail that does not. Comparable between offsets of one pair. */
  score: number;
  /** The same two figures for the stretch `from..to` alone. */
  runPurity: number;
  runScore: number;
  /** Disagreement that floating bars at either end cannot explain. */
  stray: number;
}

export interface PairResult {
  /** What the two have in common is somewhere else on one of them as well, so it does not prove that this is the right place. */
  repeated?: boolean;
  /** There is hardly anything that agrees but one picture. Somebody can have posted it twice. */
  isPicture?: boolean;
  /** Score of the stretch that agrees, if a picture proves no more than a few lines of text. Without it, the score is as good as it looks. */
  worth?: number;
  /** The distance was known before. It comes from somebody who has watched the page while it was scrolled. */
  isKnown?: boolean;
  /** Whether nothing that can be seen would change that. */
  isSure?: boolean;
  /** A long stretch is the same to the last pixel at this distance. It is `exact` if there is nothing like it at any other one. */
  same?: 'exact' | 'check';
  /** The scroll bar says something else, or not enough to be certain. */
  isDoubted?: boolean;
  /** Found by forgiving disagreement below a keyboard or another bar that only one of the two has. */
  loose?: boolean;
  best: Match | null;
  /** Other offsets that also fit, best first. Repeating content produces these. */
  others: Match[];
}

export type Confidence = 'exact' | 'check' | 'none';
