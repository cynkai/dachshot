/**
 * Whole-sequence accuracy: node bench/run.ts [split] [filter] [shuffled]
 * Sequences come in the order in which they were taken, except for those with a gap. `shuffled` mixes all of them.
 */
import { isMainThread, parentPort } from 'node:worker_threads';
import { Aligner } from '../src/core/layout.ts';
import { toStrip } from '../src/core/strip.ts';
import { loadSequence, sequences } from './load.ts';
import { sharedRows } from './render.ts';
import { runPool } from './pool.ts';
import { rng } from './screens.ts';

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
  /** Neighbours that overlap, and how many of those were joined at the right place. */
  overlaps: number;
  found: number;
  ms: number;
}

function evaluate(dir: string): Result {
  const { truth, images } = loadSequence(dir);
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
  const aligner = new Aligner(images.map((i) => toStrip(i)));
  const layout = aligner.arrange();
  const ms = performance.now() - started;
  const tolerance = truth.treatment === 'messenger' ? 2 : 1;
  const joins = layout.joins.map((j): JoinResult => {
    const real = truth.positions[j.lower] - truth.positions[j.upper];
    const shared = Math.round(sharedRows(truth, j.upper, j.lower));
    const right = j.confidence === 'none' ? shared < 24 : Math.abs(j.offset - real) <= tolerance;
    return { shared, right, confidence: j.confidence, note: `${j.upper}>${j.lower} real ${real.toFixed(1)} got ${j.confidence === 'none' ? 'gap' : j.offset} (${j.confidence}), shares ${shared}` };
  });
  const sorted = [...images.keys()].sort((a, b) => truth.positions[a] - truth.positions[b]);
  const pairs = sorted.slice(1).map((lower, k) => ({ upper: sorted[k], lower, real: truth.positions[lower] - truth.positions[sorted[k]] })).filter((p) => sharedRows(truth, p.upper, p.lower) >= 24);
  const found = pairs.filter((p) => layout.joins.some((j) => j.confidence !== 'none' && j.upper === p.upper && j.lower === p.lower && Math.abs(j.offset - p.real) <= tolerance)).length;
  // Order is only knowable inside a run of overlapping images.
  const orderRight = layout.joins.every((j) => j.confidence === 'none' || truth.positions[j.lower] >= truth.positions[j.upper]);
  return { key: dir.split('/').at(-1)!, scenario: truth.scenario, treatment: truth.treatment, orderRight, joins, overlaps: pairs.length, found, ms };
}

if (isMainThread) {
  const [split = 'dev', filter = '', order] = process.argv.slice(2);
  if (order === 'shuffled') process.env.SHUFFLED = '1';
  const started = Date.now();
  const results = await runPool<string, Result>(import.meta.filename, sequences(split, filter));
  const line = (name: string, group: Result[]): void => {
    const joins = group.flatMap((r) => r.joins);
    const right = joins.filter((j) => j.right).length;
    const silent = joins.filter((j) => !j.right && j.confidence === 'exact').length;
    const flagged = joins.filter((j) => j.confidence === 'check').length;
    const perfect = group.filter((r) => r.orderRight && r.joins.every((j) => j.right)).length;
    const [found, overlaps] = [group.reduce((n, r) => n + r.found, 0), group.reduce((n, r) => n + r.overlaps, 0)];
    console.log(`${name.padEnd(16)} overlaps found ${String(found).padStart(3)}/${String(overlaps).padEnd(3)} joins right ${String(right).padStart(4)}/${String(joins.length).padEnd(4)} sequences ${String(perfect).padStart(3)}/${String(group.length).padEnd(3)} asked to check ${String(flagged).padStart(3)}   wrong without warning ${silent}`);
  };
  for (const s of [...new Set(results.map((r) => r.scenario))].sort()) line(s, results.filter((r) => r.scenario === s));
  console.log();
  for (const t of [...new Set(results.map((r) => r.treatment))].sort()) line(t, results.filter((r) => r.treatment === t));
  console.log();
  line('all', results);
  const ms = results.map((r) => r.ms / (r.joins.length + 1)).sort((a, b) => a - b);
  console.log(`${ms[ms.length >> 1].toFixed(0)} ms per image (median); ${((Date.now() - started) / 1000).toFixed(1)}s in total`);
  for (const r of results) for (const j of r.joins) if (!j.right) console.log(`  ${r.key} [${r.treatment}] ${j.note}`);
} else {
  parentPort!.on('message', (dir: string) => parentPort!.postMessage(evaluate(dir)));
}
