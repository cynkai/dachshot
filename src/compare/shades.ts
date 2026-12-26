import { meets, type Sheet, type Side, TILE } from './sheet.ts';
import { type Region, Tiles } from './tiles.ts';

/** What is known about a square with colours that are almost the same as before. */
interface Shade {
  /** How many of its pixels are different at all, and how much lighter or darker they are together, in red, green and blue. */
  count: number;
  sums: number[];
  from: number;
  to: number;
  /** Whether all of them had one colour before, and have another one now. */
  isPlain: boolean;
  /** How far it has moved. */
  dx: number;
  dy: number;
}

/** So many pixels of a square have to be different to count, and each of them by about so much in the same direction. What is different by chance is lighter here and darker there. */
const [FEW, SYSTEMATIC] = [12, 0.75];
/** If a plain area goes over into another colour along this share of its longer side, it is a part of a gradient. A few such places are only chance. */
const [LOOSE, FEWEST] = [0.15, 2];

/** Colours that are so close to what they were that they count as the same. */
export class Shades {
  private readonly before: Side;
  private readonly after: Side;
  private readonly tiles: Tiles<Shade>;

  constructor({ before, after }: Sheet) {
    [this.before, this.after] = [before, after];
    this.tiles = new Tiles(after);
  }

  /** A pixel of the second picture, and the same place on the first one. */
  add(j: number, i: number): void {
    const { before, after } = this;
    const [from, to] = [before.px[i], after.px[j]];
    const own = this.tiles.at(j, () => ({ count: 0, sums: [0, 0, 0], from, to, isPlain: true, dx: (j % after.width) - (i % before.width), dy: Math.floor(j / after.width) - Math.floor(i / before.width) }));
    own.count++;
    own.isPlain &&= own.from === from && own.to === to;
    for (let k = 0; k < 3; k++) own.sums[k] += ((to >> (8 * k)) & 255) - ((from >> (8 * k)) & 255);
  }

  /**
   * Plain areas that have another colour now. Hardly anybody can see that, but it is no chance: a browser fills them with the very
   * colour that it is told. Only a slow gradient that begins elsewhere also has other colours at the same place.
   */
  plain(): Region<Shade>[] {
    return this.tiles.regions(({ isPlain, count }, { w, h }) => isPlain && count === w * h, (p, q) => p.from === q.from && p.to === q.to).filter((region) => region.squares.length > 1 && !this.isGradient(region));
  }

  /** How many places are a little lighter or darker as a whole, other than these. */
  others(regions: Region<Shade>[]): number {
    return this.tiles.regions(({ count, sums }) => count >= FEW && Math.max(...sums.map(Math.abs)) >= count * SYSTEMATIC).filter(({ box }) => !regions.some((region) => meets(region.box, box, TILE))).length;
  }

  /**
   * An area that only has another colour begins and ends where it did before. In a gradient that has become longer, every colour goes
   * over into the next one somewhere else. If it does so at the same place by chance, it is lighter on one side and darker on the other one.
   */
  private isGradient({ squares, box }: Region<Shade>): boolean {
    const { before, after } = this;
    const keyOf = (x: number, y: number): number => Math.floor(y / TILE) * after.width + Math.floor(x / TILE);
    const own = new Set(squares.map(({ at: { x, y } }) => keyOf(x, y)));
    let [loose, lighter, darker] = [0, 0, 0];
    for (const { at: { x, y, w, h }, own: { from, to, dx, dy } } of squares) {
      const [middle, half] = [x + (w >> 1), y + (h >> 1)];
      for (const [u, v, right, down] of [[x - 1, half, -1, 0], [x + w, half, 1, 0], [middle, y - 1, 0, -1], [middle, y + h, 0, 1]]) {
        if (u >= 0 && u < after.width && own.has(keyOf(u, v))) continue;
        for (let n = 0; n < TILE; n++) {
          const [p, q] = [at(before, u + n * right - dx, v + n * down - dy), at(after, u + n * right, v + n * down)];
          if (p === from && q === to) continue;
          const [isGone, isOver] = [p === from || isStep(p, from), q === to || isStep(q, to)];
          if (isGone && isOver) {
            if (p === from || q === to) loose++;
            else if (lightOf(q) > lightOf(to)) lighter++;
            else darker++;
          }
          break;
        }
      }
    }
    return (loose + Math.min(lighter, darker)) * TILE > Math.max(FEWEST * TILE, Math.max(box.w, box.h) * LOOSE);
  }
}

/** The colour of a pixel, or -1 outside of the picture. */
const at = ({ px, width, height }: Side, x: number, y: number): number => (x < 0 || y < 0 || x >= width || y >= height ? -1 : px[y * width + x]);

/** Whether two colours are as close as they are beside each other in a slow gradient. */
const isStep = (p: number, q: number): boolean => p >= 0 && [0, 8, 16].every((k) => Math.abs(((p >> k) & 255) - ((q >> k) & 255)) <= 1);
const lightOf = (color: number): number => (color & 255) + ((color >> 8) & 255) + ((color >> 16) & 255);
