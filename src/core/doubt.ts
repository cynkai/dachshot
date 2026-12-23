import { pullBetween, speaksAgainst } from './pull.ts';
import type { Area, Step } from './step.ts';
import type { Strip } from './types.ts';

/** Rows by which a scroll bar has to move if the page did not, at least, and the part of its length. */
const SLACK = 4;
const PART = 0.1;
/** So many steps have to be so different, and what the bar says about them so alike, that this is simply how it moves. */
const USUAL = 3;
const UNLIKE = 0.7;
const ALIKE = 0.8;
/** After so many steps that it speaks against, it is probably no scroll bar. */
const TOO_MANY = 40;
/** Lines that have to look different if a page is said to have stayed although its scroll bar moved, and what makes a row different. */
const LINES = 3;
const NOISE = 8;
const SPECKS = 1;
/** Part of the screen without a difference that separates two lines, and columns at the right end that do not count. */
const GAP = 0.004;
const EDGE = 0.04;

/**
 * Some pages look the same a screen further down: a table with a number on every row, or a log. If somebody jumps on
 * them, they seem to have moved only a little. This remembers what the scroll bar has said so far, and so it can tell.
 */
export class Doubt {
  /** The steps that it spoke against, and how far it moved for every row of the page. */
  private readonly against: { by: number; pace: number }[] = [];
  /** How far it always moves for every row of the page, if that is not what its length says. */
  private pace: number | null = null;
  /** Whether it was somewhere else on the two screens that were compared last. */
  hasMoved = false;

  /**
   * Whether the scroll bar has moved in another way than it would have if the step was right. `bar` is an earlier
   * screen of the same place as the first one, on which the bar can still be seen.
   */
  about(a: Strip, b: Strip, { by }: Step, area: Area, bar = a): boolean {
    const pull = this.against.length > TOO_MANY ? null : pullBetween(bar, b, by, area);
    this.hasMoved = pull !== null;
    if (!pull) return false;
    // A page can grow while somebody is looking at it. Then the bar moves, but nothing else.
    if (by === 0) return Math.abs(pull.by) >= Math.max(SLACK, (pull.long ?? 0) * PART) && differentLines(a, b, area) >= LINES;
    if (!speaksAgainst(pull, by, area)) return false;
    const pace = pull.by / by;
    if (this.pace !== null && isAlike(pace, this.pace)) return false;
    // Not every bar is as long as it should be. But if it is always the same, the steps are right.
    this.against.push({ by, pace });
    const latest = this.against.slice(-USUAL);
    const steps = latest.map((one) => Math.abs(one.by));
    if (latest.length < USUAL || Math.min(...steps) > Math.max(...steps) * UNLIKE || !latest.every((one) => isAlike(one.pace, pace))) return true;
    this.pace = pace;
    return false;
  }
}

const isAlike = (a: number, b: number): boolean => Math.min(a / b, b / a) > ALIKE;

/** How many lines look different on two screens, although they are in the same place. */
function differentLines(a: Strip, b: Strip, [top, bottom]: Area): number {
  const { cols, rows } = a;
  const end = Math.round(cols * (1 - EDGE));
  let lines = 0;
  let last = -Infinity;
  for (let y = top; y < bottom; y++) {
    let count = 0;
    for (let i = y * cols, stop = i + end; i < stop; i++) if (Math.abs(a.data[i] - b.data[i]) > NOISE) count++;
    if (count <= SPECKS) continue;
    if (y - last > Math.max(2, rows * GAP)) lines++;
    last = y;
  }
  return lines;
}
