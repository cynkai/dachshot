import type { Rect } from '../core/plan.ts';
import type { Pixels } from '../core/types.ts';
import { boxOf, type Group, groupsOf, type Neighbours, neighboursOf, SIGHT } from './areas.ts';
import { grow } from './grow.ts';
import { findMoved } from './moved.ts';
import { findPaper } from './paper.ts';
import { findParts } from './parts.ts';
import { around, between, CHANGED, meets, Sheet, type Side, SLIGHT } from './sheet.ts';
import { compareStill, type Slack } from './slack.ts';
import { findSlight } from './slight.ts';
import { type Cause, findSpaces } from './spaces.ts';
import { findWords } from './words.ts';

/** One thing that is different. */
export interface Change {
  /** What has `moved` is on both pictures, but not at the same place. At a `space`, there is only more or less room than before. */
  kind: 'added' | 'removed' | 'changed' | 'moved' | 'space';
  /** Where it is on the first picture, or `null` if it is not there. */
  before: Rect | null;
  after: Rect | null;
  /** The parts of it that really are different, such as single words of a paragraph. */
  parts: Group;
}

/** What is different, and everything that is known about both pictures. */
export interface Found {
  /** From top to bottom. */
  changes: Change[];
  /** How many places only look as if they had been drawn a fraction of a pixel further, or are hardly lighter or darker. */
  slight: number;
  sheet: Sheet;
}

/**
 * Finds what has changed from one picture to another one, wherever everything else has gone. `scale` is how many pixels
 * there are for one of the page that they show: things are only drawn at whole ones, so they can be off by one of them.
 */
export function findChanges(before: Pixels, after: Pixels, scale = 1): Found {
  const sheet = new Sheet(before, after);
  findParts(sheet, scale);
  grow(sheet);
  const shades = findPaper(sheet);
  const flows = findWords(sheet, scale);
  const { slight, slack } = findSlight(sheet, flows, scale);
  compareStill(sheet, slack, scale);
  let changes = assemble(sheet, flows, slack, scale);
  // What is not at the same place any more has either been found by now, or it is lost.
  if (compareStill(sheet, slack, scale, changes)) changes = assemble(sheet, flows, slack, scale);
  const count = shades + slight.filter((group) => isStill(sheet, group)).length;
  return { changes: sorted(sheet, changes), slight: changes.length + count > 0 || isIdentical(sheet) ? count : 1, sheet };
}

/** Whether something still counts as slight. */
function isStill(sheet: Sheet, { before, after }: Group): boolean {
  return ([[sheet.before, before], [sheet.after, after]] as const).some(([side, boxes]) => marksIn(side, boxes, SLIGHT) > 0);
}

/** Puts together everything that is marked. */
function assemble(sheet: Sheet, flows: Group[], slack: Slack, scale: number): Change[] {
  const groups = joinNear(joinFlows(joinNew(sheet, groupsOf(sheet)), flows).map((group) => withoutTraces(sheet, group)), scale);
  // If a paragraph gets longer, it is not only the new word that moves what is below.
  const causes = [...groups, ...flows].flatMap((group) => causesOf(sheet, group));
  const spaces = findSpaces(sheet, causes, slack, scale);
  const changes: Change[] = findMoved(sheet, groups, scale).map((move) => ({ kind: 'moved', ...move, parts: { before: [move.before], after: [move.after] } }));
  const larger = spaces.flatMap(({ kind, before, after }): Group[] => (kind === 'changed' ? [{ before: [before], after: [after] }] : []));
  for (const group of joinNear([...groups.filter(({ before, after }) => before.length + after.length > 0), ...larger], scale)) {
    const [from, to] = [boxOf(group.before), boxOf(group.after)];
    if (from || to) changes.push({ kind: !from ? 'added' : !to ? 'removed' : 'changed', before: from, after: to, parts: group });
  }
  // The same words, but other ones are at the end of a line.
  for (const flow of flows) {
    const [from, to] = [around(flow.before), around(flow.after)];
    if (!changes.some((change) => (change.before && meets(change.before, from)) || (change.after && meets(change.after, to)))) changes.push({ kind: 'moved', before: from, after: to, parts: flow });
  }
  for (const { kind, before: from, after: to } of spaces) if (kind !== 'changed') changes.push({ kind, before: from, after: to, parts: { before: [from], after: [to] } });
  return changes;
}

function isIdentical({ before, after }: Sheet): boolean {
  return before.width === after.width && before.height === after.height && before.px.every((color, i) => color === after.px[i]);
}

/** How everything beside a change has moved, as each of the pictures shows it: what is gone was beside other things than what is new. */
function causesOf(sheet: Sheet, group: Group): Cause[] {
  const [before, after] = [boxOf(group.before), boxOf(group.after)];
  return [true, false].flatMap((isBefore): Cause[] => {
    const box = isBefore ? before : after;
    if (!box) return [];
    const near = neighboursOf(sheet, isBefore, box);
    // Seen from the second picture, everything has moved the other way.
    const turned = (by: number | null): number | null => (by === null || isBefore ? by : -by);
    // Both begin at the same corner.
    return [{ before, after, up: turned(near.up ?? (box.y < SIGHT ? 0 : null)), down: turned(near.down), left: turned(near.left ?? (box.x < SIGHT ? 0 : null)), right: turned(near.right) }];
  });
}

/** How far apart new things can be that belong together. */
const ROOM = 160;
/** With more of them than this, it does not matter any more how many there are. */
const MOST = 300;

/** What is new and stands together is one change, such as all cells of a row, or a heading and the text below it. The same goes for what is gone. */
export function joinNew(sheet: Sheet, groups: Group[]): Group[] {
  const joined = groups.filter(({ before, after }) => before.length > 0 && after.length > 0);
  for (const isBefore of [true, false]) {
    const side = isBefore ? sheet.before : sheet.after;
    const see = (boxes: Rect[]): Piece => ({ boxes, box: around(boxes), near: neighboursOf(sheet, isBefore, around(boxes)) });
    let open = groups.map(({ before, after }) => (isBefore ? after.length === 0 && before : before.length === 0 && after) || []).filter((boxes) => boxes.length > 0).map(see);
    for (let isAgain = open.length <= MOST; isAgain; ) {
      isAgain = false;
      const next: Piece[] = [];
      for (const piece of open.sort((p, q) => p.box.y - q.box.y)) {
        const k = next.findIndex((other) => belongs(sheet, side, other, piece));
        if (k < 0) next.push(piece);
        else [next[k], isAgain] = [see([...next[k].boxes, ...piece.boxes]), true];
      }
      open = next;
    }
    for (const { boxes } of open) joined.push(isBefore ? { before: boxes, after: [] } : { before: [], after: boxes });
  }
  return joined;
}

interface Piece {
  boxes: Rect[];
  box: Rect;
  near: Neighbours;
}

function belongs(sheet: Sheet, side: Side, p: Piece, q: Piece): boolean {
  const isLike = (a: number | null, b: number | null): boolean => a === null || b === null || Math.abs(a - b) <= 2;
  const [up, down] = [p.near.up ?? q.near.up, p.near.down ?? q.near.down];
  /** Whether there was no room for it, so that everything below has moved. */
  const isPushed = up !== null && down !== null && Math.abs(up - down) > 3;
  const isLikely = isLike(p.near.up, q.near.up) && isLike(p.near.down, q.near.down);
  const [a, b] = [p.box, q.box];
  const [right, below] = [Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w), Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h)];
  if (below < 0 && isPushed && isLikely) return true;
  if (right >= 0 || below > (isPushed ? ROOM : ROOM / 4)) return false;
  return isEmpty(sheet, side, between(Math.max(a.x, b.x), Math.min(a.y + a.h, b.y + b.h), Math.min(a.x + a.w, b.x + b.w), Math.max(a.y, b.y)));
}

/** Whether nothing that was there before is in a box. */
function isEmpty(sheet: Sheet, side: Side, { x, y, w, h }: Rect): boolean {
  for (let r = y; r < y + h; r++) for (let i = r * side.width + x; i < r * side.width + x + w; i++) if (sheet.isThing(side, i)) return false;
  return true;
}

/** If one word is replaced by two, something is new in this line and in the next one. That is still one change. */
function joinFlows(groups: Group[], flows: Group[]): Group[] {
  const isIn = (boxes: Rect[], others: Rect[]): boolean => boxes.some((p) => others.some((q) => meets(p, q)));
  for (const flow of flows) {
    const [first, ...others] = groups.filter(({ before, after }) => isIn(before, flow.before) || isIn(after, flow.after));
    for (const { before, after } of others) {
      first.before.push(...before);
      first.after.push(...after);
    }
    groups = groups.filter((group) => !others.includes(group));
  }
  return groups;
}

/** If this share of the marks at most is on one of the pictures, they are only traces that something new leaves on what is beside it, such as a shadow. */
const TRACE = 0.02;

/** Something new is new, even if a shadow falls on what was there before. */
function withoutTraces(sheet: Sheet, group: Group): Group {
  if (group.before.length === 0 || group.after.length === 0) return group;
  const [p, q] = [marksIn(sheet.before, group.before, CHANGED), marksIn(sheet.after, group.after, CHANGED)];
  return p < q * TRACE ? { before: [], after: group.after } : q < p * TRACE ? { before: group.before, after: [] } : group;
}

function marksIn({ state, width }: Side, boxes: Rect[], wanted: number): number {
  let n = 0;
  for (const { x, y, w, h } of boxes) for (let r = y; r < y + h; r++) for (let i = r * width + x; i < r * width + x + w; i++) if (state[i] === wanted) n++;
  return n;
}

/** On a page, lines and borders are not thicker than this, and round corners are not larger. Parts of the same thing are not further apart. */
const [LINE, CORNER, NEAR] = [4, 16, 40];

/** If a button gets another size, its text, its border and its corners are different. That is still one change. */
export function joinNear(groups: Group[], scale: number): Group[] {
  // What has become larger can be close to something else then.
  for (let count = Infinity; groups.length < count; ) {
    count = groups.length;
    groups = joinSmall(groups, scale);
  }
  return joinCorners(groups, scale);
}

function joinSmall(groups: Group[], scale: number): Group[] {
  const isLine = ({ w, h }: Rect): boolean => Math.min(w, h) <= LINE * scale;
  const isSmall = (box: Rect): boolean => isLine(box) || Math.max(box.w, box.h) <= CORNER * scale;
  const joined: Group[] = [];
  const bySize = groups.map((group) => ({ group, box: boxOf([...group.after, ...group.before])! })).sort((p, q) => q.box.w * q.box.h - p.box.w * p.box.h);
  for (const { group } of bySize) {
    const boxes = [boxOf(group.before), boxOf(group.after)];
    const own = joined.find((other) => [other.before, other.after].some((all, k) => {
      const [box, small] = [boxOf(all), boxes[k]];
      if (!box || !small || boxes.some((one) => one && !isSmall(one))) return false;
      if (!isSmall(box)) return meets(box, small, NEAR * scale);
      // Parts of one line.
      return isLine(box) && isLine(small) && meets(box, small, NEAR * scale) && (box.w > box.h ? Math.abs(box.y - small.y) <= scale : Math.abs(box.x - small.x) <= scale);
    }));
    if (!own) joined.push({ before: [...group.before], after: [...group.after] });
    else {
      own.before.push(...group.before);
      own.after.push(...group.after);
    }
  }
  return joined;
}

/** If a box gets rounder, only its four corners are different. */
function joinCorners(groups: Group[], scale: number): Group[] {
  const corners = groups.flatMap((group) => {
    const box = boxOf([...group.after, ...group.before])!;
    return Math.max(box.w, box.h) <= 2 * CORNER * scale ? [{ group, box }] : [];
  });
  const isNear = (p: number, q: number): boolean => Math.abs(p - q) <= 2 * scale;
  const sizeOf = ({ w, h }: Rect): number => Math.max(w, h);
  const isLike = (p: Rect, q: Rect): boolean => sizeOf(p) <= 2 * sizeOf(q) && sizeOf(q) <= 2 * sizeOf(p);
  const [endOf, footOf] = [({ x, w }: Rect): number => x + w, ({ y, h }: Rect): number => y + h];
  const gone = new Set<Group>();
  for (const first of corners) {
    if (gone.has(first.group)) continue;
    const others = corners.filter(({ group, box }) => group !== first.group && !gone.has(group) && isLike(box, first.box));
    // A part of a corner can look as before, but not where the straight lines begin.
    const right = others.filter(({ box }) => isNear(box.y, first.box.y) && box.x > first.box.x).sort((p, q) => p.box.x - q.box.x)[0];
    const below = others.filter(({ box }) => isNear(box.x, first.box.x) && box.y > first.box.y).sort((p, q) => p.box.y - q.box.y)[0];
    const last = right && below && others.find(({ box }) => isNear(endOf(box), endOf(right.box)) && isNear(footOf(box), footOf(below.box)));
    if (!last) continue;
    for (const { group } of [right, below, last]) {
      first.group.before.push(...group.before);
      first.group.after.push(...group.after);
      gone.add(group);
    }
  }
  return groups.filter((group) => !gone.has(group));
}

/** From top to bottom, and in a line from left to right, as one sees them on the second picture. What is gone stands where it would be. */
function sorted(sheet: Sheet, changes: Change[]): Change[] {
  const placeOf = ({ before, after }: Change): Rect => {
    if (after) return after;
    const { up, down } = neighboursOf(sheet, true, before!);
    return { ...before!, y: before!.y + (up ?? down ?? 0) };
  };
  const placed = changes.map((change) => ({ change, place: placeOf(change) })).sort((p, q) => p.place.y - q.place.y);
  const lines: (typeof placed)[] = [];
  for (const one of placed) {
    const first = lines.at(-1)?.[0].place;
    // Letters of one line do not all begin at the same height.
    if (first && one.place.y < first.y + Math.min(first.h, one.place.h) / 2) lines.at(-1)!.push(one);
    else lines.push([one]);
  }
  return lines.flatMap((line) => line.sort((p, q) => p.place.x - q.place.x)).map(({ change }) => change);
}
