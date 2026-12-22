import { type Cover, coversFor, type Hidden } from '../core/cover.ts';
import type { Join, Offset } from '../core/layout.ts';
import { NO_COLUMNS } from '../core/sides.ts';
import type { Found as Person } from '../core/people.ts';
import { type Arrangement, buildPlan, type Edge, type Place, type Plan, type PlanOptions, startsOf, type Trim, turn } from '../core/plan.ts';

/** A picture the user added. */
export interface Shot {
  id: number;
  url: string;
  blob: Blob;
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
  return buildPlan(doc.width, doc.rows, doc.order, joins, doc.bars, doc.options, trim, doc.turned);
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

/** Adapts what was cut away to screenshots that are now shown at another size. */
export function scaledTrim({ cuts, left, right }: Trim, factor: number): Trim {
  const scale = (edge: Edge): Edge => ({ ...edge, row: Math.round(edge.row * factor) });
  return { cuts: cuts.map(({ from, to }) => ({ from: scale(from), to: scale(to) })), left: Math.round(left * factor), right: Math.round(right * factor) };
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

/** Adapts a place to a screenshot that is now shown at another size. */
export function scaledPlace(place: Place, factor: number): Place {
  if (factor === 1) return place;
  const { x, y, w, h } = place.rect;
  return { image: place.image, rect: { x: Math.floor(x * factor), y: Math.floor(y * factor), w: Math.ceil(w * factor) + 1, h: Math.ceil(h * factor) + 1 } };
}

export function scaled(items: HiddenItem[], factor: number): HiddenItem[] {
  return items.map((item) => ({ ...item, origin: scaledPlace(item.origin, factor), places: item.places.map((p) => scaledPlace(p, factor)) }));
}

/** Finds hidden things again after the screenshots have been put side by side, or below each other. */
export function turnedItems(items: HiddenItem[], before: Pick<Doc, 'turned' | 'width' | 'rows'>, next: Pick<Doc, 'turned' | 'width' | 'rows'>): HiddenItem[] {
  // Side by side, all are equally high, and otherwise equally wide. So each of them can have another size now.
  const wide = ({ turned, width, rows }: typeof before, image: number): number => (turned ? rows[image] : width);
  const moved = (place: Place): Place => {
    const upright = before.turned ? turn(place.rect) : place.rect;
    const { image, rect } = scaledPlace({ image: place.image, rect: upright }, wide(next, place.image) / wide(before, place.image));
    return { image, rect: next.turned ? turn(rect) : rect };
  };
  return items.map((item) => ({ ...item, origin: moved(item.origin), places: item.places.map(moved) }));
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
