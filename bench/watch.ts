/**
 * Watching a window while somebody scrolls in it: node bench/watch.ts [first seed] [last seed] [scenario,...] [hand,...]
 * Draws every frame that a computer would get to see, lets the follower choose, and joins what it chose.
 */
import { isMainThread, parentPort } from 'node:worker_threads';
import type { Browser } from 'playwright-core';
import { COLUMNS, Follower } from '../src/core/follow.ts';
import { Aligner } from '../src/core/layout.ts';
import { toStrip } from '../src/core/strip.ts';
import type { Pixels, Strip } from '../src/core/types.ts';
import { launch } from './browser.ts';
import { readPng } from './png-read.ts';
import { runPool } from './pool.ts';
import { ACROSS, buildPage, rng, SCENARIOS, type Scenario } from './screens.ts';

/** Windows as they are on computers, from a small messenger to a whole screen. */
const WINDOWS = [
  { width: 1280, height: 800, dpr: 1 },
  { width: 1440, height: 860, dpr: 2 },
  { width: 1920, height: 1040, dpr: 1 },
  { width: 420, height: 720, dpr: 1 },
  { width: 460, height: 800, dpr: 1.5 },
  { width: 1000, height: 940, dpr: 1.25 },
  { width: 1192, height: 853, dpr: 1 },
];
/** Too narrow for anything beside the content. */
const WIDE_ONLY: Scenario[] = ['docs', 'split', 'files'];

/** Ways to scroll: a wheel with and without smooth movement, a touchpad, Page Down, back and forth, and pulling at the scroll bar. */
const HANDS = ['wheel', 'steps', 'touchpad', 'pages', 'back', 'pull'] as const;
type Hand = (typeof HANDS)[number];

interface Job {
  scenario: Scenario;
  hand: Hand;
  seed: number;
}

interface Result extends Job {
  frames: number;
  chosen: number;
  /** Runs of pictures whose distances are known without a doubt, and distances in them that are wrong all the same. */
  stretches: number;
  astray: number;
  /** Pictures with which it could have been done if each of them shared a quarter with the next one. */
  least: number;
  /** Rows that the page showed at some time, but none of the chosen pictures does. */
  holes: number;
  /** How often the page moved on by more than what two frames can share, and how often the follower lost its way. */
  jumps: number;
  breaks: number;
  joins: number;
  right: number;
  asked: number;
  silent: number;
  ms: number;
  notes: string[];
}

/**
 * What becomes of a screen on its way through a browser. Brightness is kept to within a step or two, but
 * four pixels share one colour.
 */
function throughVideo({ width, height, data }: Pixels): Pixels {
  const [w, h] = [Math.ceil(width / 2), Math.ceil(height / 2)];
  const light = new Uint8Array(width * height);
  const [blue, red] = [new Float32Array(w * h), new Float32Array(w * h)];
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const [r, g, b] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
      light[i] = Math.round(16 + 0.1826 * r + 0.6142 * g + 0.062 * b);
      const at = (y >> 1) * w + (x >> 1);
      blue[at] += (-0.1006 * r - 0.3386 * g + 0.4392 * b) / 4;
      red[at] += (0.4392 * r - 0.3989 * g - 0.0403 * b) / 4;
    }
  }
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const at = (y >> 1) * w + (x >> 1);
      const [l, u, v] = [1.1644 * (light[i] - 16), Math.round(blue[at]), Math.round(red[at])];
      out[i * 4] = l + 1.7927 * v;
      out[i * 4 + 1] = l - 0.2132 * u - 0.5329 * v;
      out[i * 4 + 2] = l + 2.1124 * u;
      out[i * 4 + 3] = 255;
    }
  }
  return { width, height, data: out };
}

/** A video has an even number of rows. If a window has one more, Chrome squeezes all of them a little, so that no row is what it was. */
function squeezed({ width, height, data }: Pixels): Pixels {
  if (height % 2 === 0) return { width, height, data };
  const out = new Uint8ClampedArray(width * (height - 1) * 4);
  for (let y = 0; y < height - 1; y++) {
    const at = Math.max(0, ((y + 0.5) * height) / (height - 1) - 0.5);
    const [row, part] = [Math.floor(at), at % 1];
    for (let i = 0, p = row * width * 4, q = Math.min(height - 1, row + 1) * width * 4, o = y * width * 4; i < width * 4; i++) out[o + i] = data[p + i] * (1 - part) + data[q + i] * part;
  }
  return { width, height: height - 1, data: out };
}

/** A copy with fewer columns, made in the way in which browsers draw a picture that much narrower. */
function smallCopy({ width, height, data }: Pixels): Strip {
  const cols = Math.min(COLUMNS, width);
  const out = new Uint8Array(cols * height);
  for (let c = 0; c < cols; c++) {
    const at = Math.max(0, ((c + 0.5) * width) / cols - 0.5);
    const [x, part] = [Math.floor(at), at % 1];
    for (let y = 0; y < height; y++) {
      const p = (y * width + x) * 4;
      const light = (i: number): number => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      out[y * cols + c] = light(p) * (1 - part) + (part > 0 ? light(p + 4) * part : 0);
    }
  }
  return { cols, rows: height, group: width / cols, data: out };
}

/** Where the page is at which time, in steps of a sixtieth of a second. */
function pathOf(hand: Hand, visible: number, most: number, r: () => number): number[] {
  const path: number[] = [];
  let y = Math.min(most * 0.3, r() * 1500);
  const wait = (seconds: number): void => void path.push(...Array.from({ length: Math.round(seconds * 60) }, () => y));
  const glide = (to: number, seconds: number): void => {
    const from = y;
    const count = Math.max(1, Math.round(seconds * 60));
    for (let k = 1; k <= count; k++) path.push((y = Math.max(0, Math.min(most, from + (to - from) * (1 - (1 - k / count) ** 3)))));
  };
  const fling = (speed: number): void => {
    for (let v = speed; Math.abs(v) > 20; v *= Math.exp(-1 / 60 / 0.325)) path.push((y = Math.max(0, Math.min(most, y + v / 60))));
  };
  wait(0.6 + r());
  const notch = 57 + Math.floor(r() * 64);
  const isUp = r() < 0.4;
  if (isUp) y = path.fill(Math.max(y, most * 0.6))[0];
  const heading = isUp ? -1 : 1;
  const start = y;
  const enough = visible * (3 + r() * 3);
  while (Math.abs(y - start) < enough && path.length < 60 * 14) {
    if (hand === 'wheel') for (let k = 4 + Math.floor(r() * 7); k > 0; k--) glide(y + heading * notch, 0.08 + r() * 0.12);
    else if (hand === 'steps') {
      for (let k = 4 + Math.floor(r() * 7); k > 0; k--) {
        y = Math.max(0, Math.min(most, y + heading * notch));
        wait(0.04 + r() * 0.12);
      }
    } else if (hand === 'pages') glide(y + heading * visible * 0.88, r() < 0.5 ? 0.01 : 0.2);
    else if (hand === 'pull') glide(y + heading * visible * (0.6 + r() * 2.5), 0.3 + r() * 0.5);
    else fling(heading * (hand === 'back' && r() < 0.3 ? -0.7 : 1) * (1200 + r() * 3300));
    wait(0.15 + r() * 0.9);
    if ((y <= 0 && heading < 0) || (y >= most && heading > 0)) break;
  }
  if (hand === 'back') {
    // Back to where it began, and further.
    while ((y - start) * heading > -visible * 0.7 && path.length < 60 * 26 && y > 0 && y < most) {
      fling(-heading * (2000 + r() * 3000));
      wait(0.1 + r() * 0.3);
    }
  }
  wait(0.5);
  return path;
}

async function evaluate(browser: Browser, { scenario, hand, seed }: Job): Promise<Result> {
  const r = rng(seed * 9176 + SCENARIOS.indexOf(scenario) * 131 + HANDS.indexOf(hand));
  const windows = WIDE_ONLY.includes(scenario) ? WINDOWS.filter((w) => w.width >= 1000) : WINDOWS;
  const { width, height, dpr } = windows[Math.floor(r() * windows.length)];
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
  const page = await context.newPage();
  await page.setContent(buildPage(scenario, seed + 500), { waitUntil: 'load' });
  const info = await page.evaluate(() => {
    const s = document.getElementById('scroll')!;
    const [top, bottom] = ['top', 'bottom'].map((id) => document.getElementById(id)!.getBoundingClientRect());
    return { most: s.scrollHeight - s.clientHeight, top: top.bottom, bottom: bottom.height > 0 ? innerHeight - bottom.top : 0 };
  });
  const visible = height - info.top - info.bottom;
  /** Rows of a frame for one row of the page. */
  const rows = Math.floor((height * dpr) / 2) * 2;
  const scale = rows / height;
  const path = pathOf(hand, visible, info.most, r);
  /** Milliseconds that a computer needs for one frame, from a fast one to a slow one. */
  const busy = [33, 60, 110][Math.floor(r() * 3)];
  const follower = new Follower();
  const kept = new Map<number, { y: number; image: Pixels }>();
  const ys: number[] = [];
  let before: { y: number; image: Pixels; strip: Strip; bar: boolean } | null = null;
  let moved = -10;
  let spent = 0;
  for (let time = 0; time * 60 < path.length; time += (busy / 1000) * (0.8 + r() * 0.5)) {
    const wanted = Math.round(path[Math.floor(time * 60)] * dpr) / dpr;
    if (!before || Math.abs(wanted - before.y) > 0.01) moved = time;
    // A Mac shows its scroll bar while something moves, and for a moment after that.
    const bar = time - moved < 0.6;
    if (!before || Math.abs(wanted - before.y) > 0.01 || bar !== before.bar) {
      const y: number = await page.evaluate(
        ([y, n, seed, bar]) => {
          const s = document.getElementById('scroll')!;
          s.scrollTop = y as number;
          (window as unknown as { step(n: number, s: number): void }).step(n as number, seed as number);
          const b = document.getElementById('bar')!;
          b.style.display = bar ? 'block' : 'none';
          b.style.top = `${s.getBoundingClientRect().top + 4 + (s.scrollTop / s.scrollHeight) * (s.clientHeight - 80)}px`;
          return s.scrollTop;
        },
        [wanted, Math.floor(time / 3), seed, bar] as const,
      );
      const image = throughVideo(squeezed(readPng(await page.screenshot({ type: 'png' }))));
      before = { y, image, strip: smallCopy(image), bar };
    }
    const started = performance.now();
    const frame = follower.look(before.strip, time);
    spent += performance.now() - started;
    ys.push(before.y * scale);
    kept.set(frame, { y: before.y * scale, image: before.image });
    const needed = follower.wanted;
    for (const key of kept.keys()) if (!needed.has(key)) kept.delete(key);
    if (kept.size > 7 + follower.settled.length) throw new Error('Too much is kept');
  }
  await context.close();
  const { looks, breaks } = follower.finish(path.length / 60);
  const area = visible * scale;
  const seen = [...new Set(ys)].sort((a, b) => a - b);
  const jumps = ys.slice(1).filter((y, k) => Math.abs(y - ys[k]) > area * 0.95).length;
  const pictures = looks.map(({ frame }) => kept.get(frame)!);
  const notes: string[] = [];
  // Within a stretch, the follower has to know every distance.
  let astray = 0;
  for (const [k, look] of looks.entries()) {
    const before = looks.slice(0, k).findLast(({ stretch }) => stretch === look.stretch);
    if (!before) continue;
    const [real, told] = [kept.get(look.frame)!.y - kept.get(before.frame)!.y, look.y - before.y];
    if (Math.abs(real - told) <= 2.5) continue;
    astray++;
    notes.push(`followed ${told} rows instead of ${real.toFixed(1)}`);
  }
  // Every row that was on the screen at some time has to be on one of the pictures.
  const covered = pictures.map(({ y }) => [y, y + area]).sort((a, b) => a[0] - b[0]);
  let holes = 0;
  for (let k = 0, at = seen[0]; k <= covered.length; k++) {
    const next = covered[k]?.[0] ?? seen[seen.length - 1] + area;
    if (next > at + 2) {
      // Only what one of the frames has shown.
      const shown = seen.filter((y) => y < next && y + area > at);
      const rows = new Set<number>();
      for (const y of shown) for (let row = Math.ceil(Math.max(y, at)); row < Math.min(y + area, next); row++) rows.add(row);
      holes += rows.size;
    }
    at = Math.max(at, covered[k]?.[1] ?? at);
  }
  if (holes > 0) notes.push(`${holes} rows are missing`);
  const landmarks = looks.map(({ stretch, y }) => ({ stretch: `${stretch}`, y }));
  const layout = new Aligner(pictures.map(({ image }) => toStrip(image)), undefined, false, process.env.BLIND ? [] : landmarks).arrange();
  let [right, silent, asked] = [0, 0, 0];
  for (const join of layout.joins) {
    const real = pictures[join.lower].y - pictures[join.upper].y;
    const isRight = join.confidence === 'none' ? real > area - 24 : Math.abs(join.offset - real) <= 1.5;
    if (isRight) right++;
    else notes.push(`${join.upper}>${join.lower} real ${real.toFixed(0)} got ${join.confidence === 'none' ? 'gap' : join.offset} (${join.confidence}) of ${area.toFixed(0)}`);
    if (!isRight && join.confidence === 'exact') silent++;
    if (join.confidence === 'check') asked++;
  }
  const least = Math.ceil((seen[seen.length - 1] - seen[0]) / (area * 0.75)) + 1;
  return { scenario, hand, seed, frames: ys.length, chosen: looks.length, stretches: new Set(looks.map(({ stretch }) => stretch)).size, astray, least, holes, jumps, breaks, joins: layout.joins.length, right, asked, silent, ms: spent / ys.length, notes: notes.map((note) => `${width}x${height}@${dpr} ${busy}ms ${note}`) };
}

if (isMainThread) {
  const [first = '1', last = '2', scenarios = SCENARIOS.filter((s) => !ACROSS.includes(s)).join(), hands = HANDS.join()] = process.argv.slice(2);
  const jobs: Job[] = [];
  for (let seed = Number(first); seed <= Number(last); seed++) {
    for (const scenario of scenarios.split(',') as Scenario[]) for (const hand of hands.split(',') as Hand[]) if (scenarios.includes(',') === false || (seed + SCENARIOS.indexOf(scenario) + HANDS.indexOf(hand)) % 3 === 0) jobs.push({ scenario, hand, seed });
  }
  const started = Date.now();
  const results = await runPool<Job, Result>(import.meta.filename, jobs);
  const sum = (list: Result[], key: 'frames' | 'chosen' | 'stretches' | 'astray' | 'least' | 'holes' | 'jumps' | 'breaks' | 'joins' | 'right' | 'asked' | 'silent'): number => list.reduce((n, one) => n + one[key], 0);
  const line = (name: string, list: Result[]): void =>
    console.log(
      `${name.padEnd(15)} windows ${String(list.length).padStart(3)}   pictures ${String(sum(list, 'chosen')).padStart(4)} (least ${String(sum(list, 'least')).padStart(4)})   rows missing ${String(sum(list, 'holes')).padStart(5)}   lost ${sum(list, 'breaks')} (jumps ${sum(list, 'jumps')})   stretches ${sum(list, 'stretches')}, astray ${sum(list, 'astray')}   joins right ${sum(list, 'right')}/${sum(list, 'joins')}   asked ${sum(list, 'asked')}   wrong without warning ${sum(list, 'silent')}   ${(list.reduce((n, one) => n + one.ms, 0) / list.length).toFixed(1)} ms`,
    );
  for (const scenario of new Set(results.map((one) => one.scenario))) line(scenario, results.filter((one) => one.scenario === scenario));
  console.log();
  for (const hand of HANDS) if (results.some((one) => one.hand === hand)) line(hand, results.filter((one) => one.hand === hand));
  console.log();
  line('all', results);
  console.log(`${((Date.now() - started) / 1000).toFixed(0)} s`);
  for (const { scenario, hand, seed, notes } of results) for (const note of notes) console.log(`  ${scenario} ${hand} ${seed}: ${note}`);
} else {
  const browser = launch();
  parentPort!.on('message', (job: Job) => void browser.then(async (one) => parentPort!.postMessage(await evaluate(one, job))));
}
