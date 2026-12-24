/**
 * Whole-sequence accuracy: node bench/run.ts [split] [filter] [shuffled] [pairs]
 * Sequences come in the order in which they were taken, except for those with a gap. `shuffled` mixes all of them,
 * and with `pairs`, there are never more than two neighbours at a time. Give '' for a filter that leaves out nothing.
 */
import { isMainThread, parentPort } from 'node:worker_threads';
import { isApart } from '../src/app/model.ts';
import { Aligner } from '../src/core/layout.ts';
import { inPixels } from '../src/core/sides.ts';
import { toStrip } from '../src/core/strip.ts';
import { loadSequence, sequences, turned } from './load.ts';
import { sharedRows } from './render.ts';
import { runPool } from './pool.ts';
import { ACROSS, BESIDE, rng } from './screens.ts';

/** Rows by which two screenshots of the same place can be apart. */
const SAME = 4;

interface JoinResult {
  /** Rows of scrolled content that the two neighbours really share. Zero or less means a gap. */
  shared: number;
  right: boolean;
  confidence: string;
  note: string;
}

interface Result {
  key: string;
  scenario: string;
  treatment: string;
  orderRight: boolean;
  joins: JoinResult[];
  /** Neighbours that overlap, and how many of those were joined at the right place. `large` counts those that share a tenth of the screen. */
  overlaps: number;
  found: number;
  large: number;
  largeFound: number;
  /** Columns beside the content that stay, on both sides of every right join, and how many were found. `invented` counts those that are not there. */
  columns: { real: number; found: number; invented: number };
  /** Whether the app would notice by itself in which direction the page was scrolled. */
  direction: boolean;
  ms: number;
}

type Sequence = ReturnType<typeof loadSequence>;

/** Every two neighbours, as if nobody had taken more than those. */
function inPairs({ truth, images }: Sequence): Sequence[] {
  const sorted = [...images.keys()].sort((a, b) => truth.positions[a] - truth.positions[b]);
  return sorted.slice(1).map((lower, k) => {
    const both = <T>(list: T[]): T[] => [list[sorted[k]], list[lower]];
    return { truth: { ...truth, positions: both(truth.positions), tops: truth.tops && both(truth.tops), bottoms: truth.bottoms && both(truth.bottoms) }, images: both(images) };
  });
}

function evaluate(dir: string, { truth, images: upright }: Sequence): Result {
  const images = truth.turned ? upright.map(turned) : upright;
  if (process.env.SHUFFLED) {
    const r = rng(truth.seed * 613 + truth.scenario.length);
    const mixed = images.map((_, i) => ({ i, key: r() })).sort((a, b) => a.key - b.key).map(({ i }) => i);
    const mix = <T>(list: T[] | undefined): void => void list?.splice(0, list.length, ...mixed.map((i) => list[i]));
    mix(images);
    mix(truth.positions);
    mix(truth.tops);
    mix(truth.bottoms);
  }
  const started = performance.now();
  const aligner = new Aligner(images.map((i) => toStrip(i)), undefined, truth.turned);
  const layout = aligner.arrange();
  const ms = performance.now() - started;
  // Nobody is asked: only if nothing fits below each other, but side by side, it was scrolled to the side.
  const other = !truth.turned && !isApart(layout) ? null : new Aligner(images.map((i) => toStrip(turned(i))), undefined, !truth.turned).arrange();
  const [below, beside] = truth.turned ? [other!, layout] : [layout, other];
  const direction = (isApart(below) && beside!.joins.some((j) => j.confidence === 'exact')) === (truth.turned ?? false);
  const tolerance = truth.treatment === 'messenger' ? 2 : 1;
  const joins = layout.joins.map((j): JoinResult => {
    const real = truth.positions[j.lower] - truth.positions[j.upper];
    const shared = Math.round(sharedRows(truth, j.upper, j.lower));
    const right = j.confidence === 'none' ? shared < 24 : Math.abs(j.offset - real) <= tolerance;
    return { shared, right, confidence: j.confidence, note: `${j.upper}>${j.lower} real ${real.toFixed(1)} got ${j.confidence === 'none' ? 'gap' : j.offset} (${j.confidence}), shares ${shared}` };
  });
  // At the end of a page, the same can be on two screenshots. One of them is left out then, whichever it is.
  const isSame = (a: number, b: number): boolean => Math.abs(truth.positions[a] - truth.positions[b]) < SAME;
  const sorted = [...images.keys()].sort((a, b) => truth.positions[a] - truth.positions[b]).filter((i, k, all) => k === 0 || !isSame(all[k - 1], i));
  const pairs = sorted.slice(1).map((lower, k) => ({ upper: sorted[k], lower, real: truth.positions[lower] - truth.positions[sorted[k]] })).filter((p) => sharedRows(truth, p.upper, p.lower) >= 24);
  const isFound = (p: (typeof pairs)[number]): boolean => layout.joins.some((j) => j.confidence !== 'none' && isSame(j.upper, p.upper) && isSame(j.lower, p.lower) && Math.abs(j.offset - (truth.positions[j.lower] - truth.positions[j.upper])) <= tolerance);
  const large = pairs.filter((p) => sharedRows(truth, p.upper, p.lower) >= truth.height * 0.1);
  // Order is only knowable inside a run of overlapping images.
  const orderRight = layout.joins.every((j) => j.confidence === 'none' || truth.positions[j.lower] >= truth.positions[j.upper]);
  const columns = { real: 0, found: 0, invented: 0 };
  for (const [k, join] of layout.joins.entries()) {
    const strip = toStrip(images[join.upper]);
    const still = inPixels(join.still, strip, images[join.upper].width);
    // Two screenshots of the end of the page show the same everywhere.
    if (!joins[k].right || (join.confidence !== 'none' && join.offset < truth.height * 0.03)) continue;
    for (const side of ['left', 'right'] as const) {
      const [real, width] = [truth.sides?.[side] ?? 0, still[side]?.width ?? 0];
      if (real > 0) columns.real++;
      if (real > 0 && Math.abs(width - real) < images[0].width * 0.012) columns.found++;
      if (real === 0 && width > 0) columns.invented++;
    }
  }
  return { key: dir.split('/').at(-1)!, scenario: truth.scenario, treatment: truth.treatment, orderRight, joins, overlaps: pairs.length, found: pairs.filter(isFound).length, large: large.length, largeFound: large.filter(isFound).length, columns, direction, ms };
}

if (isMainThread) {
  const [split = 'dev', filter = '', ...options] = process.argv.slice(2);
  if (options.includes('shuffled')) process.env.SHUFFLED = '1';
  if (options.includes('pairs')) process.env.PAIRS = '1';
  const started = Date.now();
  const results = (await runPool<string, Result[]>(import.meta.filename, sequences(split, filter))).flat();
  const line = (name: string, group: Result[]): void => {
    const joins = group.flatMap((r) => r.joins);
    const right = joins.filter((j) => j.right).length;
    const silent = joins.filter((j) => !j.right && j.confidence === 'exact').length;
    const flagged = joins.filter((j) => j.confidence === 'check');
    const perfect = group.filter((r) => r.orderRight && r.joins.every((j) => j.right)).length;
    const [found, overlaps] = [group.reduce((n, r) => n + r.found, 0), group.reduce((n, r) => n + r.overlaps, 0)];
    console.log(`${name.padEnd(16)} overlaps found ${String(found).padStart(3)}/${String(overlaps).padEnd(3)} joins right ${String(right).padStart(4)}/${String(joins.length).padEnd(4)} sequences ${String(perfect).padStart(3)}/${String(group.length).padEnd(3)} asked to check ${String(flagged.length).padStart(3)} (${flagged.filter((j) => j.right).length} right)   wrong without warning ${silent}`);
  };
  const columns = (group: Result[], key: keyof Result['columns']): number => group.reduce((n, r) => n + r.columns[key], 0);
  for (const s of [...new Set(results.map((r) => r.scenario))].sort()) line(s, results.filter((r) => r.scenario === s));
  console.log();
  for (const t of [...new Set(results.map((r) => r.treatment))].sort()) line(t, results.filter((r) => r.treatment === t));
  console.log();
  const kinds = { phones: results.filter((r) => ![...BESIDE, ...ACROSS].some((s) => s === r.scenario)), computers: results.filter((r) => BESIDE.some((s) => s === r.scenario)), 'to the side': results.filter((r) => ACROSS.some((s) => s === r.scenario)) };
  for (const [name, group] of Object.entries(kinds)) if (group.length > 0) line(name, group);
  console.log();
  line('all', results);
  const total = (key: 'large' | 'largeFound'): number => results.reduce((n, r) => n + r[key], 0);
  console.log(`overlaps of a tenth of the screen or more: found ${total('largeFound')}/${total('large')}`);
  console.log(`columns that stay: found ${Object.entries(kinds).map(([name, group]) => `${columns(group, 'found')}/${columns(group, 'real')} (${name})`).join(', ')}, invented ${columns(results, 'invented')}`);
  console.log(`direction noticed: ${results.filter((r) => r.direction).length}/${results.length}${results.filter((r) => !r.direction).map((r) => ` ${r.key}`).join('')}`);
  const ms = results.map((r) => r.ms / (r.joins.length + 1)).sort((a, b) => a - b);
  console.log(`${ms[ms.length >> 1].toFixed(0)} ms per image (median); ${((Date.now() - started) / 1000).toFixed(1)}s in total`);
  for (const r of results) for (const j of r.joins) if (!j.right) console.log(`  ${r.key} [${r.treatment}] ${j.note}`);
} else {
  parentPort!.on('message', (dir: string) => {
    const sequence = loadSequence(dir);
    parentPort!.postMessage((process.env.PAIRS ? inPairs(sequence) : [sequence]).map((one) => evaluate(dir, one)));
  });
}
