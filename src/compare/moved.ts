import type { Rect } from '../core/plan.ts';
import type { Group } from './areas.ts';
import { around, meets, type Sheet } from './sheet.ts';
import { looksAlike, squaresOf, type Way, waysAround } from './slight.ts';

/** Something smaller than this is there more than once. */
const LEAST = { w: 16, h: 6 };
/** Boxes around the same thing can differ by so many pixels. */
const OFF = 3;

/** How far apart parts of one thing can be. */
const NEAR = 60;
/** Lines between two things are not thicker than this. */
const THIN = 2;

export interface Move {
  before: Rect;
  after: Rect;
}

/** What is gone at one place and new at another one has only moved. It is taken out of the groups. */
export function findMoved(sheet: Sheet, groups: Group[], scale: number): Move[] {
  const moves: Move[] = [];
  // What still looks nearly the same at its own place has not gone to another one.
  const others = groups.filter(({ before, after }) => before.length === 0 || after.length === 0 || !isStill(sheet, before, after, scale));
  const [from, to] = [others.filter(({ before }) => before.length > 0), others.filter(({ after }) => after.length > 0)];
  for (const p of from) {
    const own = withoutLines(p.before, scale);
    const before = around(own);
    if (before.w < LEAST.w || before.h < LEAST.h) continue;
    for (const q of to) {
      if (p === q || q.after.length === 0) continue;
      const other = withoutLines(q.after, scale);
      const after = around(other);
      if (Math.abs(before.w - after.w) > OFF || Math.abs(before.h - after.h) > OFF) continue;
      // Both corners say where it has gone to, and either can be off a little.
      const ways: Way[] = [];
      for (const dx of between(after.x - before.x, after.x + after.w - before.x - before.w)) for (const dy of between(after.y - before.y, after.y + after.h - before.y - before.h)) ways.push({ dx, dy });
      if (!looksAlike(sheet, squaresOf(sheet, { before: own, after: other }), ways, scale)) continue;
      moves.push({ before, after });
      [p.before, q.after] = [[], []];
      break;
    }
  }
  return joinMoves(moves);
}

/** A line between two things can belong to either of them. So if one of them has moved, it can be the line above it that is gone, but the one below it that is new. */
function withoutLines(boxes: Rect[], scale: number): Rect[] {
  const things = boxes.filter(({ w, h }) => Math.min(w, h) > THIN * scale);
  return things.length > 0 ? things : boxes;
}

function isStill(sheet: Sheet, before: Rect[], after: Rect[], scale: number): boolean {
  return looksAlike(sheet, squaresOf(sheet, { before, after }), waysAround(sheet, before, after, scale), scale);
}

/** What has gone the same way together is one thing, such as the heading of a card and the text below it. */
function joinMoves(moves: Move[]): Move[] {
  const joined: Move[] = [];
  for (const { before, after } of moves) {
    const own = joined.find((one) => Math.abs(one.after.x - one.before.x - after.x + before.x) <= OFF && Math.abs(one.after.y - one.before.y - after.y + before.y) <= OFF && meets(one.before, before, NEAR));
    if (own) [own.before, own.after] = [around([own.before, before]), around([own.after, after])];
    else joined.push({ before, after });
  }
  return joined;
}

/** All whole numbers from one to the other one. */
const between = (a: number, b: number): number[] => Array.from({ length: Math.abs(a - b) + 1 }, (_, k) => Math.min(a, b) + k);
