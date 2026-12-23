/**
 * What is left of scroll bars: node bench/scrollbars.ts [first seed] [last seed] [scenario,...] [look,...] [-v]
 * Every window is drawn twice, with the thumb of the scroll bar and without it. After joining, both
 * should look the same.
 */
import { isMainThread, parentPort } from 'node:worker_threads';
import type { Browser } from 'playwright-core';
import { Aligner } from '../src/core/layout.ts';
import { buildPlan, type Plan } from '../src/core/plan.ts';
import { areaAround, findMarks, measureThumb, type Thumb } from '../src/core/scrollbar.ts';
import { toStrip } from '../src/core/strip.ts';
import type { Pixels } from '../src/core/types.ts';
import { launch } from './browser.ts';
import { readPng } from './png-read.ts';
import { runPool } from './pool.ts';
import { ACROSS, buildPage, rng, SCENARIOS, type Scenario } from './screens.ts';

const WINDOWS = [
  { width: 1280, height: 800, dpr: 1 },
  { width: 1440, height: 860, dpr: 2 },
  { width: 1920, height: 1040, dpr: 1 },
  { width: 420, height: 720, dpr: 1 },
  { width: 460, height: 800, dpr: 1.5 },
  { width: 1000, height: 940, dpr: 1.25 },
];
const PHONES = [
  { width: 390, height: 844, dpr: 3 },
  { width: 412, height: 915, dpr: 2.625 },
];

const track = (width: number, ground: string, thumb: string, inset = 0, more = ''): string =>
  `#scroll{scrollbar-width:auto!important}#scroll::-webkit-scrollbar{display:block!important;width:${width}px;background:${ground}}#scroll::-webkit-scrollbar-thumb{background:${thumb};background-clip:content-box;border:${inset}px solid transparent;border-radius:${inset > 0 ? width : 0}px}${more}`;
/** Scroll bars as systems and programs draw them. */
const LOOKS: Record<string, string> = {
  windows: track(17, '#f1f1f1', '#c1c1c1', 0, '#scroll::-webkit-scrollbar-button:single-button{display:block;height:17px;background:linear-gradient(135deg,#f1f1f1 40%,#505050 40% 60%,#f1f1f1 60%)}'),
  fluent: track(15, '#fcfcfc', '#8b8b8b', 4, '#scroll::-webkit-scrollbar-button:single-button{display:block;height:15px;background:#fcfcfc}'),
  mac: track(15, '#fafafa', '#c1c1c1', 3, '#scroll::-webkit-scrollbar-track{border-left:1px solid #e7e7e7}'),
  dark: track(14, '#1e1e1e', '#4f4f4f', 0),
  slim: track(8, 'transparent', 'rgba(0,0,0,.28)', 1),
  /** Above the content, and only as wide as a line. */
  overlay: '#bar{display:block!important;right:2px!important;width:7px!important;border-radius:4px!important;background:rgba(0,0,0,.5)!important}',
  phone: '#bar{display:block!important}',
  /** Nothing should be found on these. */
  none: '',
};

interface Job {
  scenario: Scenario;
  look: string;
  seed: number;
}

interface Result extends Job {
  size: string;
  joined: boolean;
  /** Pixels that differ from the picture without a scroll bar: before anything is done about it, and after. */
  before: number;
  after: number;
  /** Pixels that were the same before, and are not any more. */
  spoiled: number;
  thumbs: number;
  shots: number;
}

function compose(images: Pixels[], plan: Plan): Uint8ClampedArray {
  const out = new Uint8ClampedArray(plan.full * plan.height * 4);
  const { full } = plan;
  for (const { image, from, to, y } of plan.slices) out.set(images[image].data.subarray(from * full * 4, to * full * 4), y * full * 4);
  for (const { image, from, x, w, y, h, empty } of plan.patches) {
    for (let row = 0; row < h; row++) {
      const source = ((empty ? from : from + row) * full + x) * 4;
      out.set(images[image].data.subarray(source, source + w * 4), ((y + row) * full + x) * 4);
    }
  }
  for (const { image, x, w, y, h, empty } of plan.wipes) {
    for (let row = y; row < y + h; row++) {
      const at = (row * full + x) * 4;
      if (empty !== null) out.set(images[image].data.subarray((empty * full + x) * 4, (empty * full + x + w) * 4), at);
      else for (let k = 0; k < w; k++) out.copyWithin(at + k * 4, at - 4, at);
    }
  }
  return out;
}

/** Some columns of a picture. */
function crop({ width, height, data }: Pixels, { left, width: w }: { left: number; width: number }): Pixels {
  const out = new Uint8ClampedArray(w * height * 4);
  for (let y = 0; y < height; y++) out.set(data.subarray((y * width + left) * 4, (y * width + left + w) * 4), y * w * 4);
  return { width: w, height, data: out };
}

async function evaluate(browser: Browser, { scenario, look, seed }: Job): Promise<Result> {
  const r = rng(seed * 5557 + SCENARIOS.indexOf(scenario) * 17 + Object.keys(LOOKS).indexOf(look));
  const isWide = scenario === 'docs' || scenario === 'split' || scenario === 'files';
  const devices = look === 'phone' ? PHONES : isWide ? WINDOWS.filter((w) => w.width >= 1000) : WINDOWS;
  const { width, height, dpr } = devices[Math.floor(r() * devices.length)];
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
  const page = await context.newPage();
  await page.setContent(buildPage(scenario, seed + 700), { waitUntil: 'load' });
  await page.addStyleTag({ content: `${LOOKS[look]}.nothumb #scroll::-webkit-scrollbar-thumb{background:none!important}.nothumb #bar{display:none!important}` });
  const pairs: Pixels[][] = [[], []];
  let at = 60 + r() * 900;
  for (let k = 0; k < 5; k++) {
    await page.evaluate(
      ([y, k, seed]) => {
        const s = document.getElementById('scroll')!;
        s.scrollTop = y;
        (window as unknown as { step(n: number, s: number): void }).step(k, seed);
        document.getElementById('bar')!.style.top = `${s.getBoundingClientRect().top + 4 + (s.scrollTop / s.scrollHeight) * (s.clientHeight - 90)}px`;
      },
      [Math.round(at * dpr) / dpr, k, seed],
    );
    for (const [n, list] of pairs.entries()) {
      await page.evaluate((isHidden) => document.documentElement.classList.toggle('nothumb', isHidden), n === 1);
      list.push(readPng(await page.screenshot()));
    }
    at += (height - 180) * (0.45 + r() * 0.4);
  }
  await context.close();
  const [shots, clean] = pairs;
  const strips = shots.map((s) => toStrip(s));
  const { order, joins, bars } = new Aligner(strips).arrange();
  const thumbs: Record<number, Thumb> = {};
  for (const [key, mark] of Object.entries(findMarks(strips, bars, joins))) {
    const i = Number(key);
    const area = areaAround(mark, strips[i].group, shots[i].width);
    const thumb = measureThumb(crop(shots[i], area), area.left, mark, strips[i].group);
    if (thumb) thumbs[i] = thumb;
  }
  const options = { topBar: true, bottomBar: true, marks: true, columns: true };
  const rows = Object.fromEntries(shots.map((s, i) => [i, s.height]));
  const planFor = (found: Record<number, Thumb>): Plan => buildPlan(shots[0].width, rows, order, joins, bars, options, undefined, false, found);
  const [ideal, before, after] = [compose(clean, planFor({})), compose(shots, planFor({})), compose(shots, planFor(thumbs))];
  let [left, still, spoiled] = [0, 0, 0];
  const differs = (a: Uint8ClampedArray, b: Uint8ClampedArray, p: number): boolean => Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2]) > 12;
  for (let p = 0; p < ideal.length; p += 4) {
    const was = differs(before, ideal, p);
    const is = differs(after, ideal, p);
    if (was) left++;
    if (is) still++;
    if (is && !was) spoiled++;
  }
  return { scenario, look, seed, size: `${width}x${height}@${dpr}`, joined: joins.every((j) => j.confidence !== 'none'), before: left, after: still, spoiled, thumbs: Object.keys(thumbs).length, shots: shots.length };
}

if (isMainThread) {
  const [first = '1', last = '2', scenarios = SCENARIOS.filter((s) => !ACROSS.includes(s)).join(), looks = Object.keys(LOOKS).join()] = process.argv.slice(2).filter((a) => a !== '-v');
  const jobs: Job[] = [];
  for (let seed = Number(first); seed <= Number(last); seed++) for (const scenario of scenarios.split(',') as Scenario[]) for (const look of looks.split(',')) jobs.push({ scenario, look, seed });
  const started = Date.now();
  const results = await runPool<Job, Result>(import.meta.filename, jobs);
  const line = (name: string, list: Result[]): void => {
    const sum = (key: 'before' | 'after' | 'spoiled' | 'thumbs' | 'shots'): number => list.reduce((n, one) => n + one[key], 0);
    console.log(`${name.padEnd(15)} pictures ${String(list.length).padStart(3)}   thumbs found ${String(sum('thumbs')).padStart(4)}/${String(sum('shots')).padEnd(4)}   clean afterwards ${String(list.filter((one) => one.after === 0).length).padStart(3)}   pixels of it left ${String(sum('after') - sum('spoiled')).padStart(7)}/${String(sum('before')).padEnd(7)}   spoiled ${sum('spoiled')}`);
  };
  for (const scenario of new Set(results.map((one) => one.scenario))) line(scenario, results.filter((one) => one.scenario === scenario));
  console.log();
  for (const look of looks.split(',')) line(look, results.filter((one) => one.look === look));
  console.log();
  line('all', results);
  console.log(`${((Date.now() - started) / 1000).toFixed(0)} s`);
  if (process.argv.includes('-v')) for (const one of results) if ((one.after > 0 || (one.look === 'none' && one.thumbs > 0)) && one.joined) console.log(`  ${one.scenario} ${one.look} ${one.seed} ${one.size}: found ${one.thumbs}, left ${one.after - one.spoiled} of ${one.before}, spoiled ${one.spoiled}`);
} else {
  const browser = launch(['--hide-scrollbars']);
  parentPort!.on('message', (job: Job) => void browser.then(async (one) => parentPort!.postMessage(await evaluate(one, job))));
}
