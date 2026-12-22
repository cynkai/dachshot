import type { Arrangement, Cover, Hidden } from '../core/cover.ts';
import { coversFor } from '../core/cover.ts';
import type { Join, Offset } from '../core/layout.ts';
import { buildPlan, type Place, type Plan, type PlanOptions } from '../core/plan.ts';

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
}

export function planOf(doc: Doc): Plan {
  return buildPlan(doc.width, doc.rows, doc.order, doc.joins, doc.bars, doc.options);
}

export function coversOf(doc: Doc): Cover[] {
  return coversFor(doc.hidden, doc);
}

export function joinKey(join: Join): string {
  return `${join.upper}:${join.lower}:${join.confidence === 'none' ? 'apart' : join.offset}`;
}

/** Positions of the joins a person should still look at. */
export function openJoins(doc: Doc): number[] {
  return doc.joins.flatMap((join, k) => (join.confidence === 'exact' || doc.approved.includes(joinKey(join)) ? [] : [k]));
}

/** Offsets for a new order: neighbours that stay neighbours keep theirs, new ones are looked up. */
export function offsetsFor(order: number[], doc: Doc): Offset[] {
  return order.slice(1).map((lower, k) => {
    const join = doc.joins.find((j) => j.upper === order[k] && j.lower === lower);
    if (!join) return 'auto';
    return join.confidence === 'none' ? null : join.offset;
  });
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
