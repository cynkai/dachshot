/** Pairwise accuracy: node bench/pairs.ts <split> [filter] */
import { isMainThread, parentPort } from 'node:worker_threads';
import { matchPair, measureRepetition, verify } from '../src/core/align.ts';
import { fixedMasks, measureBars, prepare } from '../src/core/signature.ts';
import { toStrip } from '../src/core/strip.ts';
import { loadSequence, sequences } from './load.ts';
import { runPool } from './pool.ts';

interface Row {
  key: string;
  scenario: string;
  treatment: string;
  bars: string;
  even: number;
  pair: string;
  truth: number;
  /** Rows of scrolled content both screenshots really share. */
  shared: number;
  found: number | null;
  evidence: number;
  purity: number;
  score: number;
  second: number;
  truthScore: number;
  ms: number;
}

function evaluate(dir: string): Row[] {
  const { truth, images } = loadSequence(dir);
  const strips = images.map((i) => toStrip(i));
  const masks = fixedMasks(strips);
  const bars = measureBars(strips, masks);
  const maxRows = Math.max(...strips.map((s) => s.rows));
  const prepared = strips.map((s, i) => prepare(s, masks[i], maxRows));
  for (const p of prepared) p.repetition = measureRepetition(p, bars);
  const order = truth.positions.map((_, i) => i).sort((a, b) => truth.positions[a] - truth.positions[b]);
  const rows: Row[] = [];
  const clean = truth.height - truth.top - truth.bottom;
  for (let i = 0; i < order.length; i++) {
    for (let j = i + 1; j < order.length; j++) {
      const a = order[i];
      const b = order[j];
      const d = truth.positions[b] - truth.positions[a];
      const started = performance.now();
      const { best, others } = matchPair(prepared[a], prepared[b], bars);
      const ms = performance.now() - started;
      rows.push({
        key: dir.split('/').at(-1)!,
        scenario: truth.scenario,
        treatment: truth.treatment,
        bars: `${bars.top}/${Math.round(truth.top)} ${bars.bottom}/${Math.round(truth.bottom)}`,
        even: Math.max(prepared[a].repetition, prepared[b].repetition),
        pair: `${a}>${b}`,
        truth: d,
        shared: clean - d,
        found: best?.offset ?? null,
        evidence: best?.evidence ?? 0,
        purity: best?.purity ?? 0,
        score: best?.score ?? 0,
        second: others.find((o) => Math.abs(o.offset - (best?.offset ?? 0)) > 3)?.score ?? 0,
        truthScore: d < truth.height - 60 ? Math.max(...[-1, 0, 1].map((e) => verify(prepared[a], prepared[b], Math.round(d) + e, bars).score)) : 0,
        ms,
      });
    }
  }
  return rows;
}

if (isMainThread) {
  const [split = 'dev', filter = ''] = process.argv.slice(2);
  const started = Date.now();
  const rows = (await runPool<string, Row[]>(import.meta.filename, sequences(split, filter))).flat();
  const tolerance = (r: Row): number => (r.treatment === 'messenger' ? 2 : 1);
  const hit = (r: Row): boolean => r.found !== null && Math.abs(r.found - r.truth) <= tolerance(r);
  const real = rows.filter((r) => r.shared >= 40);
  const none = rows.filter((r) => r.shared < 0);
  const table = (name: (r: Row) => string): void => {
    for (const key of [...new Set(real.map(name))].sort()) {
      const g = real.filter((r) => name(r) === key);
      const f = none.filter((r) => name(r) === key);
      console.log(
        `${key.padEnd(16)} overlap ${String(g.filter(hit).length).padStart(3)}/${String(g.length).padEnd(3)}   no overlap: strongest false score ${Math.max(0, ...f.map((r) => r.score)).toFixed(0)}`,
      );
    }
  };
  table((r) => r.scenario);
  console.log();
  table((r) => r.treatment);
  console.log(`\ntotal ${real.filter(hit).length}/${real.length}; ${(rows.reduce((s, r) => s + r.ms, 0) / rows.length).toFixed(0)} ms per pair; ${((Date.now() - started) / 1000).toFixed(1)}s`);
  const show = (r: Row): string =>
    `${r.key.padEnd(18)} ${r.treatment.padEnd(9)} ${r.pair} truth ${r.truth.toFixed(1).padStart(7)} shared ${r.shared.toFixed(0).padStart(5)} found ${String(r.found).padStart(6)} score ${r.score.toFixed(0).padStart(6)} truthScore ${r.truthScore.toFixed(0).padStart(6)} purity ${r.purity.toFixed(2)} second ${r.second.toFixed(0)} even ${r.even.toFixed(2)}`;
  if (process.argv.includes('--bars')) console.log('\nbars (measured/real): ' + [...new Set(rows.map((r) => `${r.key} ${r.bars}`))].join(' | '));
  console.log('\nmisses:');
  for (const r of real.filter((x) => !hit(x)).sort((p, q) => q.shared - p.shared).slice(0, 30)) console.log(show(r));
  console.log('\nweakest hits:');
  for (const r of real.filter(hit).sort((p, q) => p.score - q.score).slice(0, 8)) console.log(show(r));
  console.log('\nstrongest false matches:');
  for (const r of none.sort((p, q) => q.score - p.score).slice(0, 10)) console.log(show(r));
} else {
  parentPort!.on('message', (dir: string) => parentPort!.postMessage(evaluate(dir)));
}
