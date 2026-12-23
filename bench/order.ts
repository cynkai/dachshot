/**
 * Order and distance of screenshots on which a scroll bar can be seen: node bench/order.ts [first seed] [last seed] [page,...] [look,...] [-v]
 * They are mixed, some of them do not overlap, and on some pages hardly anything changes from line to line.
 */
import { isMainThread, parentPort } from 'node:worker_threads';
import type { Browser } from 'playwright-core';
import { Aligner } from '../src/core/layout.ts';
import { toStrip } from '../src/core/strip.ts';
import type { Pixels } from '../src/core/types.ts';
import { launch } from './browser.ts';
import { readPng } from '../src/node/png.ts';
import { runPool } from './pool.ts';
import { buildPage, rng, type Scenario } from './screens.ts';
import { LOOKS, PHONES, styleOf, WIDE, WINDOWS } from './windows.ts';

/** Ordinary pages, and three more on which lines repeat themselves: a log, a ledger, and a list in which only a tick tells one line from another. */
const PAGES = ['list', 'chat', 'article', 'repeat', 'table', 'code', 'docs', 'files', 'log', 'ledger', 'ticks'] as const;
type Page = (typeof PAGES)[number];

interface Job {
  page: Page;
  look: string;
  seed: number;
}

interface Join {
  right: boolean;
  confidence: string;
  note: string;
}

interface Result extends Job {
  size: string;
  /** Whether all of them are in the right order, also beyond a gap. */
  ordered: boolean;
  joins: Join[];
  /** Neighbours on the page, and how many of those are next to each other at the right distance, or with a gap if there is one. */
  pairs: number;
  found: number;
  gaps: number;
  gapsFound: number;
  ms: number;
}

/** The lines of the three pages that repeat themselves. */
function linesOf(page: Page, r: () => number): string | null {
  const pick = <T>(list: T[]): T => list[Math.floor(r() * list.length)];
  if (page === 'log') {
    const high = 20 + Math.floor(r() * 10);
    const calls = Array.from({ length: 2 + Math.floor(r() * 4) }, () => `${pick(['GET', 'POST', 'PUT'])} /api/${pick(['items', 'users', 'orders', 'health', 'login'])} ${pick([200, 200, 201, 304, 404])}`);
    let minute = 540 + Math.floor(r() * 300);
    return `<div style="background:#fff;font:13px/${high}px Menlo,monospace;padding:0 14px;white-space:pre">${Array.from({ length: 900 }, () => {
      if (r() < 0.12) minute++;
      return `<div>${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}  INFO   ${pick(calls)}  ${r() < 0.8 ? '12 ms' : `${10 + Math.floor(r() * 80)} ms`}</div>`;
    }).join('')}</div>`;
  }
  if (page === 'ledger') {
    const high = 30 + Math.floor(r() * 16);
    let number = 10000 + Math.floor(r() * 80000);
    return `<div style="background:#fff;font:14px/${high}px sans-serif">${Array.from({ length: 500 }, () => `<div style="display:flex;border-bottom:1px solid #e3e6ea;padding:0 18px;gap:30px"><span>#${number++}</span><span style="flex:1">Paid</span><span>$12.00</span><span>Dec 23</span></div>`).join('')}</div>`;
  }
  if (page === 'ticks') {
    const high = 34 + Math.floor(r() * 14);
    return `<div style="background:#fff;font:15px/${high}px sans-serif">${Array.from({ length: 420 }, () => `<div style="border-bottom:1px solid #e3e6ea;padding:0 18px">${r() < 0.5 ? '☑' : '☐'}  Walk the dog</div>`).join('')}</div>`;
  }
  return null;
}

async function evaluate(browser: Browser, { page: name, look, seed }: Job): Promise<Result> {
  const r = rng(seed * 7331 + PAGES.indexOf(name) * 41 + Object.keys(LOOKS).indexOf(look));
  const scenario: Scenario = name === 'log' || name === 'ledger' || name === 'ticks' ? 'list' : name;
  const windows = look === 'phone' ? PHONES : WIDE.includes(scenario) ? WINDOWS.filter((w) => w.width >= 1000) : WINDOWS;
  const { width, height, dpr } = windows[Math.floor(r() * windows.length)];
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
  const page = await context.newPage();
  const long = r() < 0.35 ? 3 : 1;
  await page.setContent(buildPage(scenario, seed + 1300, long), { waitUntil: 'load' });
  await page.addStyleTag({ content: `${styleOf(scenario, look)} ` });
  const lines = linesOf(name, r);
  // Some pages go on and on, so that the handle hardly moves.
  const rest = r() < 0.2 ? 40_000 + r() * 160_000 : 0;
  const { most, visible } = await page.evaluate(
    ({ lines, rest }) => {
      const scroll = document.getElementById('scroll')!;
      if (lines) scroll.innerHTML = lines;
      const most = scroll.scrollHeight - scroll.clientHeight;
      scroll.insertAdjacentHTML('beforeend', `<div style="height:${rest}px"></div>`);
      return new Promise<{ most: number; visible: number }>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done({ most, visible: scroll.clientHeight }))));
    },
    { lines, rest },
  );
  // Mostly they overlap well. Some hardly do, and between some there is a gap.
  const steps = Array.from({ length: 2 + Math.floor(r() * 4) }, () => {
    const kind = r();
    return visible * (kind < 0.7 ? 0.4 + r() * 0.45 : kind < 0.82 ? 0.86 + r() * 0.1 : 1.05 + r() * 1.6);
  });
  const way = steps.reduce((sum, step) => sum + step, 0);
  let at = Math.max(0, most - way) * r();
  const shots: { y: number; image: Pixels }[] = [];
  for (const [k, step] of [...steps, 0].entries()) {
    const y = await page.evaluate(
      ([y, k, seed]) => {
        const s = document.getElementById('scroll')!;
        s.scrollTop = y;
        (window as unknown as { step(n: number, s: number): void }).step(k, seed);
        const room = s.clientHeight - 8;
        const tall = Math.max(36, (room * s.clientHeight) / s.scrollHeight);
        const { style } = document.getElementById('bar')!;
        style.height = `${tall}px`;
        style.top = `${s.getBoundingClientRect().top + 4 + (s.scrollTop / (s.scrollHeight - s.clientHeight)) * (room - tall)}px`;
        // Otherwise it can be photographed before anything has been drawn.
        return new Promise<number>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(s.scrollTop))));
      },
      [Math.round(Math.min(most, at) * dpr) / dpr, k, seed],
    );
    shots.push({ y: y * dpr, image: readPng(await page.screenshot()) });
    at += step;
  }
  await context.close();
  const mixed = shots.map((shot) => ({ shot, key: r() })).sort((a, b) => a.key - b.key).map(({ shot }) => shot);
  const strips = mixed.map(({ image }) => toStrip(image));
  const started = performance.now();
  const { order, joins } = new Aligner(strips).arrange();
  const ms = performance.now() - started;
  const shared = (upper: number, lower: number): number => visible * dpr - (mixed[lower].y - mixed[upper].y);
  const isRight = (upper: number, lower: number, offset: number | null): boolean => (offset === null ? shared(upper, lower) < 24 * dpr && mixed[lower].y >= mixed[upper].y : Math.abs(offset - (mixed[lower].y - mixed[upper].y)) <= 1.5);
  const all = joins.map(({ upper, lower, offset, confidence }): Join => {
    const right = isRight(upper, lower, confidence === 'none' ? null : offset);
    return { right, confidence, note: `${upper}>${lower} real ${(mixed[lower].y - mixed[upper].y).toFixed(0)} got ${confidence === 'none' ? 'gap' : offset} (${confidence}), shares ${shared(upper, lower).toFixed(0)}` };
  });
  const sorted = [...mixed.keys()].sort((a, b) => mixed[a].y - mixed[b].y);
  const pairs = sorted.slice(1).map((lower, k) => ({ upper: sorted[k], lower })).filter(({ upper, lower }) => mixed[lower].y - mixed[upper].y > 2);
  const isFound = ({ upper, lower }: { upper: number; lower: number }): boolean => {
    const join = joins.find((one) => one.upper === upper && one.lower === lower);
    return !!join && isRight(upper, lower, join.confidence === 'none' ? null : join.offset);
  };
  const gaps = pairs.filter(({ upper, lower }) => shared(upper, lower) < 24 * dpr);
  return { page: name, look, seed, size: `${width}x${height}@${dpr}${rest > 0 ? ' endless' : long > 1 ? ' long' : ''}`, ordered: order.every((i, k) => k === 0 || mixed[i].y >= mixed[order[k - 1]].y - 2), joins: all, pairs: pairs.length, found: pairs.filter(isFound).length, gaps: gaps.length, gapsFound: gaps.filter(isFound).length, ms: ms / mixed.length };
}

if (isMainThread) {
  const [first = '1', last = '2', pages = PAGES.join(), looks = Object.keys(LOOKS).filter((look) => look !== 'none').join()] = process.argv.slice(2).filter((a) => a !== '-v');
  const jobs: Job[] = [];
  for (let seed = Number(first); seed <= Number(last); seed++) for (const page of pages.split(',') as Page[]) for (const look of looks.split(',')) if (look !== 'phone' || !WIDE.some((wide) => wide === page)) jobs.push({ page, look, seed });
  const started = Date.now();
  const results = await runPool<Job, Result>(import.meta.filename, jobs);
  const line = (name: string, list: Result[]): void => {
    const joins = list.flatMap((one) => one.joins);
    const sum = (key: 'pairs' | 'found' | 'gaps' | 'gapsFound' | 'ms'): number => list.reduce((n, one) => n + one[key], 0);
    const count = (is: (join: Join) => boolean): number => joins.filter(is).length;
    console.log(`${name.padEnd(9)} in order ${String(list.filter((one) => one.ordered).length).padStart(3)}/${String(list.length).padEnd(3)}   neighbours found ${String(sum('found')).padStart(4)}/${String(sum('pairs')).padEnd(4)} (gaps ${sum('gapsFound')}/${sum('gaps')})   asked ${String(count((join) => join.confidence === 'check')).padStart(3)}   wrong without warning ${count((join) => !join.right && join.confidence === 'exact')}   ${(sum('ms') / list.length).toFixed(0)} ms`);
  };
  for (const page of new Set(results.map((one) => one.page))) line(page, results.filter((one) => one.page === page));
  console.log();
  for (const look of looks.split(',')) line(look, results.filter((one) => one.look === look));
  console.log();
  line('all', results);
  console.log(`${((Date.now() - started) / 1000).toFixed(0)} s`);
  if (process.argv.includes('-v')) for (const one of results) for (const join of one.joins) if (!join.right) console.log(`  ${one.page} ${one.look} ${one.seed} ${one.size}: ${join.note}`);
} else {
  const browser = launch(['--hide-scrollbars']);
  parentPort!.on('message', (job: Job) => void browser.then(async (one) => parentPort!.postMessage(await evaluate(one, job))));
}
