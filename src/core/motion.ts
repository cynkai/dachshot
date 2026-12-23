import { Aligner, grade } from './layout.ts';
import type { Strip } from './types.ts';

/** Brightness steps that are weaker than this count as nothing. */
const STEP = 24;

/** Part of the detail that a blinking cursor or a new clock time may change. */
const LITTLE = 0.012;
/** With less of a change than this, the page has not moved unless there is a sign of it. A picture may be moving on it. */
const SOME = 0.08;

/** How much of what is on a screen is not the same on another one, 0..1. */
export function changeBetween(a: Strip, b: Strip): number {
  const { cols } = a;
  let detail = 0;
  let changed = 0;
  for (let i = 0; i < a.data.length - 1; i++) {
    if ((i + 1) % cols === 0) continue;
    const step = a.data[i + 1] - a.data[i];
    if (step <= STEP && step >= -STEP) continue;
    detail++;
    const d = a.data[i] - b.data[i];
    if (d > STEP || d < -STEP) changed++;
  }
  if (detail > cols / 4) return changed / detail;
  // Hardly anything on the screen: compare all of it.
  let differs = 0;
  for (let i = 0; i < a.data.length; i++) if (Math.abs(a.data[i] - b.data[i]) > STEP) differs++;
  return differs < a.data.length * 0.001 ? 0 : 1;
}

export interface Movement {
  by: number;
  isSure: boolean;
  /** If it is not beyond all doubt, these may fit as well. */
  others: number[];
  /** Whether it is no more than the best of many that do not really fit. */
  isGuess: boolean;
}

/** Rows by which the page moved between two looks, and whether that is certain. `null` when it cannot be told. */
export function movement(a: Strip, b: Strip): Movement | null {
  const best = bestMovement(a, b);
  return best?.isGuess ? null : best;
}

/** The same, but whoever has another way to find out what is right gets to see what comes closest, too. */
export function bestMovement(a: Strip, b: Strip): Movement | null {
  if (a.rows !== b.rows || a.cols !== b.cols) return null;
  const change = changeBetween(a, b);
  if (change < LITTLE) return { by: 0, isSure: true, others: [], isGuess: false };
  const aligner = new Aligner([a, b], undefined, false, [], true);
  const result = aligner.match(0, 1);
  // There is no time to come to another picture that looks the same.
  const confidence = grade({ ...result, isPicture: false }, aligner.images[0], aligner.images[1], true);
  const others = result.others.map(({ offset }) => offset);
  // Above a wallpaper, or beside a menu, a page that moves slowly changes only little.
  if (confidence !== 'exact' && change < SOME) return { by: 0, isSure: true, others: result.best ? [result.best.offset, ...others] : others, isGuess: false };
  if (!result.best) return null;
  const { offset: by } = result.best;
  return confidence === 'exact' ? { by, isSure: true, others: [], isGuess: false } : { by, isSure: false, others, isGuess: confidence === 'none' };
}

/** For every row, whether there is anything on it. */
export function markedRows({ cols, rows, data }: Strip): Uint8Array {
  const marked = new Uint8Array(rows);
  const margin = Math.round(cols * 0.04);
  for (let y = 0; y < rows; y++) {
    let steps = 0;
    for (let i = y * cols + margin, stop = (y + 1) * cols - margin - 1; i < stop; i++) {
      const d = data[i + 1] - data[i];
      if (d > STEP || d < -STEP) steps++;
    }
    if (steps > 1) marked[y] = 1;
  }
  return marked;
}
