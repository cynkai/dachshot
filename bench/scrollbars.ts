/**
 * What is left of scroll bars: node bench/scrollbars.ts [first seed] [last seed] [scenario,...] [look,...] [-v]
 * Every window is drawn twice, with the thumb of the scroll bar and without it. After joining, both
 * should look the same.
 */
import { isMainThread, parentPort } from 'node:worker_threads';
import type { Browser } from 'playwright-core';
import { Aligner } from '../src/core/layout.ts';
import { buildPlan, type ByImage, type Plan } from '../src/core/plan.ts';
import { findMarks } from '../src/core/scrollbar.ts';
import { toStrip } from '../src/core/strip.ts';
import { chooseThumbs, measureThumb, type Thumb } from '../src/core/thumb.ts';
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

const DARK: Scenario[] = ['chat-dark', 'code'];
/** These have more than one column, and make no sense in a narrow window. */
const WIDE: Scenario[] = ['docs', 'split', 'files'];

interface Job {
  scenario: Scenario;
  look: string;
  seed: number;
}

interface Result extends Job {
  /** Size of the window, and what is special about it. */
  size: string;
  joined: boolean;
  /** Pixels that differ from the picture without a scroll bar: before anything is done about it, and after. */
  before: number;
  after: number;
  /** Pixels that were the same before, and are not any more. */
  spoiled: number;
  /** Screenshots on which the thumb was found, and those that show it. */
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
function crop({ width, height, data }: Pixels, left: number, w: number): Pixels {
  const out = new Uint8ClampedArray(w * height * 4);
  for (let y = 0; y < height; y++) out.set(data.subarray((y * width + left) * 4, (y * width + left + w) * 4), y * w * 4);
  return { width: w, height, data: out };
}

const differs = (a: Pixels['data'], b: Pixels['data'], p: number): boolean => Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2]) > 12;

function looksLike(a: Pixels, b: Pixels): boolean {
  for (let p = 0; p < a.data.length; p += 4) if (differs(a.data, b.data, p)) return false;
  return true;
}

/**
 * At some sizes, a browser draws the edges of the whole scroll bar in another way as soon as the style
 * changes. Such lines have nothing to do with the thumb, so they are made the same on both.
 */
function forgetLines(shots: Pixels[], clean: Pixels[]): void {
  const [{ width, height }] = shots;
  const [rows, columns] = [new Uint32Array(height), new Uint32Array(width)];
  const maps = shots.map(({ data }, k) => {
    const map = new Uint8Array(width * height);
    for (let i = 0; i < map.length; i++) if (differs(data, clean[k].data, i * 4)) map[i] = 1;
    return map;
  });
  for (const map of maps) {
    for (let i = 0; i < map.length; i++) {
      if (!map[i]) continue;
      if (!map[i - width] && !map[i + width]) rows[Math.floor(i / width)]++;
      if (!map[i - 1] && !map[i + 1]) columns[i % width]++;
    }
  }
  for (const [k, map] of maps.entries()) {
    for (let i = 0; i < map.length; i++) {
      if (map[i] && (rows[Math.floor(i / width)] >= 8 || columns[i % width] >= 8)) clean[k].data.set(shots[k].data.subarray(i * 4, i * 4 + 4), i * 4);
    }
  }
}

async function evaluate(browser: Browser, { scenario, look, seed }: Job): Promise<Result> {
  const r = rng(seed * 5557 + SCENARIOS.indexOf(scenario) * 17 + Object.keys(LOOKS).indexOf(look));
  const devices = look === 'phone' ? PHONES : WIDE.includes(scenario) ? WINDOWS.filter((w) => w.width >= 1000) : WINDOWS;
  const { width, height, dpr } = devices[Math.floor(r() * devices.length)];
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
  const page = await context.newPage();
  await page.setContent(buildPage(scenario, seed + 700), { waitUntil: 'load' });
  // On a dark page, a thumb that lets the page through is light.
  const style = DARK.includes(scenario) ? LOOKS[look].replace('rgba(0,0,0,', 'rgba(255,255,255,') : LOOKS[look];
  await page.addStyleTag({ content: `${style}.nothumb #scroll::-webkit-scrollbar-thumb{background:none!important}.nothumb #bar{display:none!important}` });
  const pairs: Pixels[][] = [[], []];
  const more = rng(seed * 77 + SCENARIOS.indexOf(scenario) * 5 + Object.keys(LOOKS).indexOf(look));
  const steps = Array.from({ length: 1 + Math.floor(more() * 4) }, () => Math.round((height - 180) * (0.45 + r() * 0.4)));
  const way = steps.reduce((sum, step) => sum + step, 0);
  // Many begin at the very top of a page, or go on to its end. The thumb is right beside a bar then.
  const place = more();
  // The shorter a page is, the taller the thumb.
  const isShort = more() < 0.5 && !WIDE.includes(scenario);
  // The header of a page can stay where it is, too. The scroll bar is beside it, not below it.
  const hasHeader = more() < 0.35;
  let at = await page.evaluate(
    ([place, way, isShort, hasHeader, isDark]) => {
      const scroll = document.getElementById('scroll')!;
      // A button floats above the page, but not above a scroll bar beside it.
      for (const button of document.querySelectorAll<HTMLElement>('#screen > [style*="right:16px"]')) button.style.right = `${16 + scroll.offsetWidth - scroll.clientWidth}px`;
      const start = place < 1 / 3 ? 0 : 60 + Math.round(place * 600);
      if (isShort) {
        const page = document.createElement('div');
        page.append(...scroll.childNodes);
        page.style.cssText = `height:${start + way + scroll.clientHeight + (place > 2 / 3 ? 0 : 200)}px;overflow:hidden`;
        scroll.append(page);
      }
      if (hasHeader) {
        const header = document.createElement('div');
        header.textContent = 'Overview   Prices   Help';
        header.style.cssText = `position:absolute;z-index:3;left:0;top:${scroll.offsetTop}px;width:${scroll.clientWidth}px;height:52px;padding:14px 20px;white-space:pre;border-bottom:1px solid #8884;background:${isDark ? '#22262b' : '#eef3fb'}`;
        scroll.parentElement!.append(header);
      }
      return place > 2 / 3 ? Math.max(0, scroll.scrollHeight - scroll.clientHeight - way) : start;
    },
    [place, way, isShort, hasHeader, DARK.includes(scenario)] as const,
  );
  // On a phone, it is gone soon after somebody has scrolled.
  const gone = [...steps, 0].map(() => look === 'phone' && more() < 0.4);
  if (gone.every(Boolean)) gone[0] = false;
  for (const [k, isGone] of gone.entries()) {
    await page.evaluate(
      ([y, k, seed, isGone]) => {
        const s = document.getElementById('scroll')!;
        s.scrollTop = y;
        (window as unknown as { step(n: number, s: number): void }).step(k, seed);
        // It is as high as the part of the page that is visible, but not too small to be hit.
        const room = s.clientHeight - 8;
        const tall = Math.max(36, (room * s.clientHeight) / s.scrollHeight);
        const { style } = document.getElementById('bar')!;
        style.visibility = isGone ? 'hidden' : 'visible';
        style.height = `${tall}px`;
        style.top = `${s.getBoundingClientRect().top + 4 + (s.scrollTop / (s.scrollHeight - s.clientHeight)) * (room - tall)}px`;
      },
      [Math.round(at * dpr) / dpr, k, seed, isGone] as const,
    );
    for (const [n, list] of pairs.entries()) {
      await page.evaluate((isHidden) => document.documentElement.classList.toggle('nothumb', isHidden), n === 1);
      list.push(readPng(await page.screenshot()));
    }
    at += steps[k] ?? 0;
  }
  await context.close();
  const [shots, clean] = pairs;
  forgetLines(shots, clean);
  const visible = shots.filter((shot, k) => !looksLike(shot, clean[k])).length;
  const strips = shots.map((s) => toStrip(s));
  const { order, joins, bars } = new Aligner(strips).arrange();
  const ways = Object.entries(findMarks(strips, bars, joins)).map(([i, marks]) => [i, measureThumb(marks, strips[Number(i)].group, shots[0].width, (left, w) => crop(shots[Number(i)], left, w))]);
  const thumbs = chooseThumbs(Object.fromEntries(ways) as Record<number, Thumb[]>);
  const options = { topBar: true, bottomBar: true, marks: true, columns: true };
  const rows = Object.fromEntries(shots.map((s, i) => [i, s.height]));
  const planFor = (found: ByImage<Thumb>): Plan => buildPlan(shots[0].width, rows, order, joins, bars, options, undefined, false, found);
  const [ideal, before, after] = [compose(clean, planFor({})), compose(shots, planFor({})), compose(shots, planFor(thumbs))];
  let [left, still, spoiled] = [0, 0, 0];
  for (let p = 0; p < ideal.length; p += 4) {
    const was = differs(before, ideal, p);
    const is = differs(after, ideal, p);
    if (was) left++;
    if (is) still++;
    if (is && !was) spoiled++;
  }
  return { scenario, look, seed, size: `${width}x${height}@${dpr}${place < 1 / 3 ? ' top' : place > 2 / 3 ? ' end' : ''}${isShort ? ' short' : ''}${hasHeader ? ' header' : ''}`, joined: joins.every((j) => j.confidence !== 'none'), before: left, after: still, spoiled, thumbs: Object.keys(thumbs).length, shots: visible };
}

if (isMainThread) {
  const [first = '1', last = '2', scenarios = SCENARIOS.filter((s) => !ACROSS.includes(s)).join(), looks = Object.keys(LOOKS).join()] = process.argv.slice(2).filter((a) => a !== '-v');
  const jobs: Job[] = [];
  for (let seed = Number(first); seed <= Number(last); seed++) {
    for (const scenario of scenarios.split(',') as Scenario[]) for (const look of looks.split(',')) if (look !== 'phone' || !WIDE.includes(scenario)) jobs.push({ scenario, look, seed });
  }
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
  if (process.argv.includes('-v')) for (const one of results) if ((one.after > 0 || (one.look === 'none' && one.thumbs > 0)) && one.joined) console.log(`  ${one.scenario} ${one.look} ${one.seed} ${one.size}: found ${one.thumbs} of ${one.shots}, left ${one.after - one.spoiled} of ${one.before}, spoiled ${one.spoiled}`);
} else {
  const browser = launch(['--hide-scrollbars']);
  parentPort!.on('message', (job: Job) => void browser.then(async (one) => parentPort!.postMessage(await evaluate(one, job))));
}
