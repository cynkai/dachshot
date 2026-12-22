import { type Cover, coversFor, type Hidden } from '../core/cover.ts';
import type { Join, Offset } from '../core/layout.ts';
import type { Found as Person } from '../core/people.ts';
import { type Arrangement, buildPlan, type Edge, type Place, type Plan, type PlanOptions, startsOf, type Trim } from '../core/plan.ts';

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

/** With `whole`, both sides are shown although they are cut off, so that they can be moved. */
export function planOf(doc: Doc, whole = false): Plan {
  const trim = whole ? { ...doc.trim, left: 0, right: 0 } : doc.trim;
  return buildPlan(doc.width, doc.rows, doc.order, doc.joins, doc.bars, doc.options, trim);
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
