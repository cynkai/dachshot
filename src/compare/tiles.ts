import type { Rect } from '../core/plan.ts';
import { around, type Side, TILE } from './sheet.ts';

/** Squares that touch each other, and what is known about each of them. */
export interface Region<T> {
  squares: { at: Rect; own: T }[];
  /** The smallest box around all of them. */
  box: Rect;
}

/** Something about each square of a picture. */
export class Tiles<T extends object> {
  private readonly all = new Map<number, T>();
  private readonly side: Side;
  private readonly across: number;

  constructor(side: Side) {
    this.side = side;
    this.across = Math.ceil(side.width / TILE);
  }

  /** What is known about the square that a pixel is in. If that is nothing yet, `first` makes it. */
  at(i: number, first: () => T): T {
    const { width } = this.side;
    const tile = Math.floor(i / width / TILE) * this.across + Math.floor((i % width) / TILE);
    let own = this.all.get(tile);
    if (!own) this.all.set(tile, (own = first()));
    return own;
  }

  /** Puts together all squares that fit and touch each other, as long as neighbours are alike. */
  regions(isIn: (own: T, at: Rect) => boolean, isLike: (p: T, q: T) => boolean = () => true): Region<T>[] {
    const { side, across } = this;
    const open = new Map<number, { at: Rect; own: T }>();
    for (const [tile, own] of this.all) {
      const [x, y] = [(tile % across) * TILE, Math.floor(tile / across) * TILE];
      const at = { x, y, w: Math.min(TILE, side.width - x), h: Math.min(TILE, side.height - y) };
      if (isIn(own, at)) open.set(tile, { at, own });
    }
    const found: Region<T>[] = [];
    for (const [first, square] of open) {
      const [tiles, squares] = [[first], [square]];
      open.delete(first);
      for (const [k, tile] of tiles.entries()) for (const down of [-across, 0, across]) for (const right of [-1, 0, 1]) {
        const next = open.get(tile + down + right);
        // Not beyond the end of a row.
        if (!next || Math.abs(next.at.x - squares[k].at.x) > TILE || !isLike(squares[k].own, next.own)) continue;
        tiles.push(tile + down + right);
        squares.push(next);
        open.delete(tile + down + right);
      }
      found.push({ squares, box: boxAround(squares) });
    }
    return found;
  }
}

/** There can be more squares than a function takes arguments. */
function boxAround<T>(squares: { at: Rect; own: T }[]): Rect {
  let box = squares[0].at;
  for (const { at } of squares) box = around([box, at]);
  return box;
}
