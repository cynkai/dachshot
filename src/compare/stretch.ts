import type { Rect } from '../core/plan.ts';
import { nextThing } from './areas.ts';
import { isNear, type Sheet } from './sheet.ts';

/** How far away the things can be between which a gradient is stretched, and by how much it can be somewhere else because of what stands on it. */
const [FAR, LOOSE] = [2000, 3];

/**
 * If there is more room between two things, a gradient between them is longer, and its colours go over into each other more slowly.
 * Tells for a box on the second picture whether a pixel only has another colour because of that, or gives back null if there is as much room as before.
 */
export function stretchOf(sheet: Sheet, box: Rect): ((j: number) => boolean) | null {
  const { before, after } = sheet;
  const [across, down] = [between(sheet, box, false), between(sheet, box, true)];
  if (!across.isWider && !down.isWider) return null;
  return (j) => {
    const [u, v] = [across.place(j % after.width), down.place(Math.floor(j / after.width))];
    // Something may stand on it that has moved in another way.
    return [0, -LOOSE, LOOSE].some((off) => {
      const [x, y] = [across.isWider ? u + off : u, down.isWider ? v + off : v];
      return x >= 0 && y >= 0 && x < before.width && y < before.height && isNear(before.px[y * before.width + x], after.px[j]);
    });
  };
}

/** Where columns or rows of the second picture would be on the first one if everything between the things on both sides of a box was stretched. */
function between(sheet: Sheet, box: Rect, isRow: boolean): { isWider: boolean; place: (at: number) => number } {
  const [end, more] = isRow ? [sheet.after.height, sheet.before.height - sheet.after.height] : [sheet.after.width, sheet.before.width - sheet.after.width];
  const from = nextThing(sheet, false, box, isRow, -1, FAR) ?? { line: 0, by: 0 };
  const to = nextThing(sheet, false, box, isRow, 1, FAR) ?? { line: end, by: more };
  return { isWider: from.by !== to.by, place: (at) => Math.round(at + from.by + ((to.by - from.by) * (at - from.line)) / (to.line - from.line)) };
}
