import { type Cover, coversFor, type Hidden } from '../core/cover.ts';
import type { Join, Landmark, Offset } from '../core/layout.ts';
import { NO_COLUMNS } from '../core/sides.ts';
import type { Found as Person } from '../core/people.ts';
import { type Arrangement, buildPlan, type Edge, type Place, type Plan, type PlanOptions, type Span, startsOf, type Trim, turn, UNCUT } from '../core/plan.ts';
import type { Arranged } from '../worker/protocol.ts';

/** A picture the user added. */
export interface Shot {
  id: number;
  url: string;
  blob: Blob;
  /** Where it is on a page that was watched while somebody scrolled it. */
  landmark?: Landmark;
}

export interface HiddenItem extends Hidden {
  /** The spot that was tapped, from which all others were found. */
  origin: Place;
  everywhere: boolean;
}

/** Everything that undo brings back. Never changed in place. */
export interface Doc extends Arrangement {
  /** Whether the screenshots are beside each other instead of below each other. Then all rows and columns are swapped, see `Plan`. */
  turned: boolean;
  /** Whether somebody has decided that. */
  chosen: boolean;
  /** Whether they are pictures that have nothing to do with each other. Then all of each is shown, whatever looks alike on them. */
  plain: boolean;
  /** All pictures that were compared, including those that were left out. */
  ids: number[];
  width: number;
  duplicates: number[];
  hidden: HiddenItem[];
  /** Joins that a person has looked at and accepted. */
  approved: string[];
  options: PlanOptions;
  trim: Trim;
  /** Columns at both sides on which only some of the pictures show something, because they were cut out by hand. */
  uneven?: { left: number; right: number };
}

/** What was found, before anybody has changed anything about it. */
export function docOf(found: Arranged, ids: number[]): Doc {
  const doc: Doc = { ...found, ids, chosen: false, plain: false, hidden: [], approved: [], options: SHOW_ALL, trim: UNCUT };
  return { ...doc, trim: evenSides(doc, null) };
}

/** Whether none of the pictures continues another one. */
export function isApart({ joins }: Pick<Doc, 'joins'>): boolean {
  return joins.length > 0 && joins.every((join) => join.confidence === 'none');
}

/** Whether new screenshots belong beside the ones that are there already, or `null` as long as that is open. */
export function directionOf(doc: Doc): boolean | null {
  return doc.chosen || (doc.joins.length > 0 && !isApart(doc)) ? doc.turned : null;
}

/** Puts pictures next to each other that have nothing to do with each other: completely, and without a question. */
export function asTheyAre(doc: Doc): Doc {
  if (!doc.plain) return doc;
  if (!isApart(doc)) return { ...doc, plain: false };
  const joins = doc.joins.map((join) => ({ ...join, offset: doc.rows[join.upper], seam: doc.rows[join.upper], still: NO_COLUMNS }));
  const bars = Object.fromEntries(Object.keys(doc.bars).map((id) => [id, { top: 0, bottom: 0, softTop: 0, softBottom: 0 }]));
  return { ...doc, joins, bars, approved: [...new Set([...doc.approved, ...joins.map(joinKey)])] };
}

/** With `whole`, both sides are shown although they are cut off, so that they can be moved. */
export function planOf(doc: Doc, whole = false): Plan {
  const trim = whole ? { ...doc.trim, left: 0, right: 0 } : doc.trim;
  // Once somebody has said that nothing is missing between two screenshots, there is nothing to mark.
  const joins = doc.joins.map((join) => (join.confidence === 'none' && doc.approved.includes(joinKey(join)) ? { ...join, confidence: 'check' as const } : join));
  return buildPlan(doc.width, doc.rows, doc.order, joins, doc.bars, doc.options, trim, doc.turned, doc.thumbs);
}

export function coversOf(doc: Doc): Cover[] {
  return coversFor(doc.hidden, doc.width, doc);
}

/** What is shown unless somebody decides otherwise. */
export const SHOW_ALL: PlanOptions = { topBar: true, bottomBar: true, marks: true, columns: true };

/** How wide the columns beside the content are that do not scroll. */
export function columnsOf({ joins }: Pick<Doc, 'joins'>): { left: number; right: number } {
  const widest = (side: 'left' | 'right'): number => Math.max(0, ...joins.map(({ still }) => still[side]?.width ?? 0));
  return { left: widest('left'), right: widest('right') };
}

export function joinKey(join: Join): string {
  return `${join.upper}:${join.lower}:${join.confidence === 'none' ? 'apart' : join.offset}`;
}

/** Positions of the joins a person should still look at. Those that were cut away do not matter any more. */
export function openJoins(doc: Doc): number[] {
  const { seams } = planOf(doc);
  return doc.joins.flatMap((join, k) => (join.confidence === 'exact' || seams[k] === null || doc.approved.includes(joinKey(join)) ? [] : [k]));
}

/** Keeps every cut where it is when the screenshot that it was made on is taken out. */
export function trimWithout(image: number, doc: Doc): Trim {
  const at = doc.order.indexOf(image);
  const next = doc.order[at + 1] === undefined ? at - 1 : at + 1;
  if (at < 0 || next < 0) return doc.trim;
  const starts = startsOf(doc);
  const moved = (edge: Edge): Edge => (edge.image === image ? { image: doc.order[next], row: edge.row + starts[at] - starts[next] } : edge);
  return { ...doc.trim, cuts: doc.trim.cuts.map(({ from, to }) => ({ from: moved(from), to: moved(to) })) };
}

/** Everything that decides where a picture is on the canvas, and how large it is there. */
type Laid = Pick<Doc, 'turned' | 'width' | 'rows' | 'spans'>;

/** The columns that a picture covers. */
export function spanOf({ width, spans }: Pick<Doc, 'width' | 'spans'>, image: number): Pick<Span, 'left' | 'width'> {
  return spans?.[image] ?? { left: 0, width };
}

/** Finds a place again after the pictures have been laid out in another way: at another size, further to the side, or side by side. */
export function movedPlace({ image, rect }: Place, before: Laid, next: Laid): Place {
  // One that was taken out has no place any more.
  if (before.rows[image] === undefined || next.rows[image] === undefined) return { image, rect };
  const [from, to] = [spanOf(before, image), spanOf(next, image)];
  const own = { ...rect, x: rect.x - from.left };
  // Side by side, rows and columns are swapped.
  const isTurned = before.turned !== next.turned;
  const seen = isTurned ? turn(own) : own;
  const factor = to.width / (isTurned ? before.rows[image] : from.width);
  const { x, y, w, h } = factor === 1 ? seen : { x: Math.floor(seen.x * factor), y: Math.floor(seen.y * factor), w: Math.ceil(seen.w * factor) + 1, h: Math.ceil(seen.h * factor) + 1 };
  return { image, rect: { x: x + to.left, y, w, h } };
}

export function movedItems(items: HiddenItem[], before: Laid, next: Laid): HiddenItem[] {
  return items.map((item) => ({ ...item, origin: movedPlace(item.origin, before, next), places: item.places.map((place) => movedPlace(place, before, next)) }));
}

/** Adapts what was cut away to pictures that are laid out in another way, but not turned. At the sides, that goes by the one at the top. */
export function movedTrim({ cuts, left, right }: Trim, before: Doc, next: Laid): Trim {
  const move = (edge: Edge): Edge => ({ ...edge, row: Math.round((edge.row * next.rows[edge.image]) / before.rows[edge.image]) });
  const [first] = before.order;
  const [from, to] = [spanOf(before, first), spanOf(next, first)];
  const x = (column: number): number => Math.round(((column - from.left) * to.width) / from.width + to.left);
  return {
    cuts: cuts.map((cut) => ({ from: move(cut.from), to: move(cut.to) })),
    // What nobody has cut off stays, however wide the pictures are that come in later.
    left: left > 0 ? Math.max(0, x(left)) : 0,
    right: right > 0 ? Math.max(0, next.width - x(before.width - right)) : 0,
  };
}

/** Whether a picture is shown at the same size as before. */
export function isSameSize(image: number, before: Laid, next: Laid): boolean {
  return before.rows[image] === next.rows[image] && spanOf(before, image).width === spanOf(next, image).width;
}

/** Whether all pictures are where the worker would put them. */
export function isLaidLike(doc: Doc, found: Laid): boolean {
  return doc.width === found.width && doc.ids.every((id) => doc.rows[id] === found.rows[id] && spanOf(doc, id).left === spanOf(found, id).left && spanOf(doc, id).width === spanOf(found, id).width);
}

/** At the sides, so much can be left out without asking, as a part of the width. */
const CROOKED = 0.06;

/**
 * Pictures that were cut out by hand begin and end at slightly different places. What only some of them
 * show at the sides is left out then, unless there is a lot of it. If somebody has already changed that,
 * it stays as it is.
 */
export function evenSides(doc: Doc, before: Doc | null): Trim {
  const { trim, uneven, width } = doc;
  const side = (name: 'left' | 'right'): number => {
    if (before && before.trim[name] !== (before.uneven?.[name] ?? 0)) return trim[name];
    return uneven && uneven[name] <= width * CROOKED ? uneven[name] : 0;
  };
  return { ...trim, left: side('left'), right: side('right') };
}

/** Whether something was left out at the sides because only some of the pictures show it. */
export function isEvened({ trim, uneven }: Doc): boolean {
  return uneven !== undefined && (['left', 'right'] as const).some((side) => uneven[side] > 0 && trim[side] === uneven[side]);
}

/** Offsets for a new order: neighbours that stay neighbours keep theirs, new ones are looked up. */
export function offsetsFor(order: number[], doc: Doc): Offset[] {
  return order.slice(1).map((lower, k) => {
    const join = doc.joins.find((j) => j.upper === order[k] && j.lower === lower);
    if (!join) return 'auto';
    return join.confidence === 'none' ? null : join.offset;
  });
}

/**
 * Leaves out pictures of people that a bar covers in part, if a neighbouring screenshot shows them as
 * a whole. They would be counted twice, and what is left of them does not look like that person.
 */
export function withoutHalves(people: Person[], doc: Doc): Person[] {
  const starts = startsOf(doc);
  const isWhole = ({ image, rect }: Place): boolean => rect.y >= doc.bars[image].top && rect.y + rect.h <= doc.rows[image] - doc.bars[image].bottom;
  const at = ({ image, rect }: Place): number => starts[doc.order.indexOf(image)] + rect.y;
  const whole = people.flatMap(({ faces }) => faces.filter(isWhole));
  const isKnown = (face: Place): boolean => whole.some((other) => Math.abs(other.rect.x - face.rect.x) < face.rect.w * 0.5 && Math.abs(at(other) - at(face)) < face.rect.h * 0.5);
  return people.map((person) => ({ ...person, faces: person.faces.filter((face) => isWhole(face) || !isKnown(face)) })).filter(({ faces }) => faces.length > 0);
}

/** Undo and redo. */
export class History {
  private past: Doc[] = [];
  private future: Doc[] = [];
  current: Doc | null = null;

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  commit(doc: Doc | null): void {
    if (this.current) this.past.push(this.current);
    this.current = doc;
    this.future = [];
  }

  undo(): void {
    const previous = this.past.pop();
    if (!previous) return;
    if (this.current) this.future.push(this.current);
    this.current = previous;
  }

  redo(): void {
    const next = this.future.pop();
    if (!next) return;
    if (this.current) this.past.push(this.current);
    this.current = next;
  }

  /** Changes something in every state, so that it does not come back on undo. */
  rewrite(change: (doc: Doc) => Doc): void {
    this.past = this.past.map(change);
    this.future = this.future.map(change);
    if (this.current) this.current = change(this.current);
  }
}
