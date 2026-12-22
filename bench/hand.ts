/**
 * Joins screenshots that were cut out by hand, each a little differently:
 * node bench/hand.ts [split] [filter] [window] [shuffled] [-v]
 * They are made from the screens that bench/render.ts has drawn. Usually somebody draws a rectangle around
 * the content. With `window`, it goes around everything there is, with the bars and what is beside the content.
 */
import { isMainThread, parentPort } from 'node:worker_threads';
import { isBetter, isGood, type Table, takePrint, waysToLay } from '../src/core/frame.ts';
import { Aligner, type Join } from '../src/core/layout.ts';
import { inPixels } from '../src/core/sides.ts';
import { columnGroup, commonWidth, toStrip } from '../src/core/strip.ts';
import { NO_MARGINS, type Pixels, type Strip } from '../src/core/types.ts';
import { loadSequence, sequences } from './load.ts';
import { runPool } from './pool.ts';
import { ACROSS, rng } from './screens.ts';

/** A piece of a screenshot, with the place in the whole content at which it begins. */
interface Shot {
  image: Pixels;
  x: number;
  y: number;
  /** Rows at both ends that belong to a bar. */
  bars: { top: number; bottom: number };
}

export function crop({ width, data }: Pixels, x: number, y: number, w: number, h: number): Pixels {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) out.set(data.subarray(((y + row) * width + x) * 4, ((y + row) * width + x + w) * 4), row * w * 4);
  return { width: w, height: h, data: out };
}

/** Puts a picture on a canvas, as wide as it is there. */
export function onCanvas(image: Pixels, width: number, span: { left: number; width: number }, rows: number): Pixels {
  const own = span.width === image.width ? image : resize(image, span.width, rows);
  const out = new Uint8ClampedArray(width * own.height * 4).fill(255);
  const [from, to] = [Math.max(0, -span.left), Math.min(own.width, width - span.left)];
  for (let row = 0; row < own.height; row++) out.set(own.data.subarray((row * own.width + from) * 4, (row * own.width + to) * 4), (row * width + span.left + from) * 4);
  return { width, height: own.height, data: out };
}

function resize({ width, height, data }: Pixels, w: number, h: number): Pixels {
  const out = new Uint8ClampedArray(w * h * 4);
  const steps = (size: number, whole: number): { a: number; b: number; share: number }[] =>
    Array.from({ length: size }, (_, k) => {
      const at = Math.max(0, Math.min(whole - 1, ((k + 0.5) * whole) / size - 0.5));
      return { a: Math.floor(at), b: Math.min(whole - 1, Math.floor(at) + 1), share: at % 1 };
    });
  const [columns, rows] = [steps(w, width), steps(h, height)];
  for (const [y, row] of rows.entries()) {
    for (const [x, column] of columns.entries()) {
      for (let c = 0; c < 4; c++) {
        const at = (r: number, k: number): number => data[(r * width + k) * 4 + c];
        const [upper, lower] = [row.a, row.b].map((r) => at(r, column.a) * (1 - column.share) + at(r, column.b) * column.share);
        out[(y * w + x) * 4 + c] = upper * (1 - row.share) + lower * row.share;
      }
    }
  }
  return { width: w, height: h, data: out };
}

/** The part of a picture on a canvas that is compared. */
export function stripOf(image: Pixels, { left, right, top, bottom } = NO_MARGINS): Strip {
  const width = image.width - left - right;
  return { ...toStrip(crop(image, left, top, width, image.height - top - bottom), columnGroup(width)), margins: { left, right, top, bottom } };
}

/** What the app does with pictures of different sizes. */
export function arrangeByHand(images: Pixels[]): { aligner: Aligner; joins: Join[]; table: Table | null; images: Pixels[]; strips: Strip[] } {
  const prints = images.map(({ width, height, data }) => takePrint(width, height, (from, to) => data.subarray(from * width * 4, to * width * 4)));
  const width = commonWidth(images.map((image) => image.width));
  let best: ReturnType<typeof arrangeByHand> | null = null;
  for (const table of [...waysToLay(prints), null]) {
    if (table === null && best?.joins.some((j) => j.confidence === 'exact')) break;
    const placed = images.map((image, k) => (table ? onCanvas(image, table.width, table.spans[k], table.rows[k]) : resize(image, width, Math.round((image.height * width) / image.width))));
    const strips = placed.map((image, k) => stripOf(image, table?.margins[k]));
    const aligner = new Aligner(strips);
    const next = { aligner, joins: aligner.arrange().joins, table, images: placed, strips };
    if (!best || isBetter(next, best)) best = next;
    if (isGood(next)) break;
  }
  return best!;
}

interface Result {
  key: string;
  scenario: string;
  treatment: string;
  overlaps: number;
  found: number;
  checked: number;
  wrong: number;
  silent: number;
  /** Columns beside the content that stay, on both sides of every right join, and how many were found. */
  columns: number;
  columnsFound: number;
  uneven: number;
  /** Joins at which the seam is outside of what both pictures show. */
  lost: number;
  way: string;
  notes: string[];
  ms: number;
}

interface Job {
  dir: string;
  isWindow: boolean;
  isShuffled: boolean;
}

function evaluate({ dir, isWindow, isShuffled }: Job): Result {
  const { truth, images } = loadSequence(dir);
  const r = rng(truth.seed * 7177 + truth.scenario.length * 31 + (isWindow ? 5 : 0));
  // A hand is off by about as much on every screen.
  const dpr = truth.sides ? Math.max(1, Math.round(images[0].width / 1300)) : images[0].width / 390;
  const off = (most: number): number => Math.round((r() * 2 - 1) * most * dpr);
  const { left, right } = truth.sides ?? { left: 0, right: 0 };
  const shots = images.map((image, k): Shot => {
    const [top, bottom] = [truth.tops?.[k] ?? truth.top, truth.bottoms?.[k] ?? truth.bottom];
    const [x, end] = isWindow ? [9 * dpr + off(9), image.width - 9 * dpr + off(9)] : [left + 4 * dpr + off(9), image.width - right - 6 * dpr + off(9)];
    const [y, last] = isWindow ? [9 * dpr + off(9), image.height - 9 * dpr + off(9)] : [top + 12 * dpr + off(12), image.height - bottom - 12 * dpr + off(12)];
    const [x0, x1, y0, y1] = [Math.max(0, x), Math.min(image.width, end), Math.max(0, y), Math.min(image.height, last)].map(Math.round);
    return { image: crop(image, x0, y0, x1 - x0, y1 - y0), x: x0, y: truth.positions[k] + y0, bars: { top: Math.max(0, top - y0), bottom: Math.max(0, y1 - image.height + bottom) } };
  });
  if (isShuffled) shots.splice(0, shots.length, ...shots.map((shot) => ({ shot, key: r() })).sort((a, b) => a.key - b.key).map(({ shot }) => shot));
  const started = performance.now();
  const { joins, strips, images: placed, table } = arrangeByHand(shots.map((s) => s.image));
  const result: Result = { key: dir.split('/').at(-1)!, scenario: truth.scenario, treatment: truth.treatment, overlaps: 0, found: 0, checked: 0, wrong: 0, silent: 0, columns: 0, columnsFound: 0, uneven: table && table.uneven.left + table.uneven.right > 0 ? 1 : 0, lost: 0, way: !table ? 'equally wide' : table.isLevel ? 'level' : 'to the side', notes: [], ms: performance.now() - started };
  const found = new Set<string>();
  for (const { upper, lower, offset, seam, confidence, still } of joins) {
    if (confidence === 'none') continue;
    // Where nothing better was found, the pictures were made equally wide.
    const real = ((shots[lower].y - shots[upper].y) * placed[upper].height) / shots[upper].image.height;
    if (confidence === 'check') result.checked++;
    if (Math.abs(real - offset) > 2) {
      result.wrong++;
      if (confidence === 'exact') result.silent++;
      result.notes.push(`${upper}>${lower} real ${real.toFixed(0)} got ${offset} (${confidence})`);
      continue;
    }
    found.add(`${upper}>${lower}`);
    if (seam > shots[upper].image.height || seam < offset) result.lost++;
    const width = inPixels(still, strips[upper], placed[upper].width);
    for (const [side, size] of [['left', left], ['right', right]] as const) {
      if (!isWindow || size === 0) continue;
      result.columns++;
      // Some of it was cut off by hand.
      if (width[side] && Math.abs(width[side].width - size + 9 * dpr) < images[0].width * 0.012 + 9 * dpr) result.columnsFound++;
    }
  }
  const sorted = [...shots.keys()].sort((a, b) => shots[a].y - shots[b].y);
  for (const [k, lower] of sorted.slice(1).entries()) {
    const upper = sorted[k];
    const rows = shots[upper].y + shots[upper].image.height - shots[upper].bars.bottom - shots[lower].y - shots[lower].bars.top;
    if (rows < 24) continue;
    result.overlaps++;
    if (found.has(`${upper}>${lower}`)) result.found++;
    else result.notes.push(`${upper}>${lower} not found, ${Math.round(rows)} rows in common`);
  }
  return result;
}

if (isMainThread && process.argv[1] === import.meta.filename) {
  const args = process.argv.slice(2).filter((a) => !['window', 'shuffled', '-v'].includes(a));
  const [isWindow, isShuffled] = ['window', 'shuffled'].map((a) => process.argv.includes(a));
  const [split = 'dev', filter = ''] = args;
  const dirs = sequences(split, filter).filter((dir) => !ACROSS.some((scenario) => dir.split('/').at(-1)!.startsWith(`${scenario}-`)));
  const results = await runPool<Job, Result>(import.meta.filename, dirs.map((dir) => ({ dir, isWindow, isShuffled })));
  const line = (name: string, group: Result[]): void => {
    const sum = (key: { [K in keyof Result]: Result[K] extends number ? K : never }[keyof Result]): number => group.reduce((n, result) => n + result[key], 0);
    console.log(`${name.padEnd(16)} overlaps found ${String(sum('found')).padStart(3)}/${String(sum('overlaps')).padEnd(3)}  asked to check ${String(sum('checked')).padStart(3)}  wrong ${sum('wrong')}  without warning ${sum('silent')}  columns ${sum('columnsFound')}/${sum('columns')}  uneven sides ${sum('uneven')}/${group.length}  seams outside ${sum('lost')}  ${Math.round(sum('ms') / group.length)} ms`);
  };
  for (const key of ['scenario', 'treatment', 'way'] as const) {
    for (const value of [...new Set(results.map((result) => result[key]))].sort()) line(value, results.filter((result) => result[key] === value));
    console.log();
  }
  line('all', results);
  if (process.argv.includes('-v')) for (const { key, treatment, notes, way } of results) if (notes.length > 0) console.log(`  ${key} [${treatment}, ${way}] ${notes.join('; ')}`);
} else if (!isMainThread) parentPort!.on('message', (job: Job) => parentPort!.postMessage(evaluate(job)));
