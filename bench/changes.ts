/**
 * Whether only that is marked which has changed: node bench/changes.ts <split> <first seed> <last seed> [edit,...] [site,...]
 * Draws made-up websites, changes one thing on each of them and compares the two pictures. Everything that was changed has to be
 * marked, and nothing else. `plain` is what one gets from comparing every pixel with the one at the same place.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMainThread, parentPort } from 'node:worker_threads';
import type { Rect } from '../src/core/plan.ts';
import { type Change, findChanges } from '../src/compare/changes.ts';
import { meets } from '../src/compare/sheet.ts';
import type { Pixels } from '../src/core/types.ts';
import { readPng } from '../src/node/png.ts';
import { launch } from './browser.ts';
import { applyEdit, buildSite, type Edit, EDITS, type Site, SITES, type Truth } from './pages.ts';
import { runPool } from './pool.ts';

type Changing = 'word' | 'title' | 'color' | 'ground' | 'size' | 'picture' | 'icon' | 'number' | 'dot' | 'digit' | 'letter' | 'weight' | 'tint' | 'round' | 'gradient';
/** What somebody would say has happened. A change that does something else as well, such as a card that makes others move, can be more than one. */
const EXPECTED: Record<Edit, (kinds: Change['kind'][]) => boolean> = {
  notice: (kinds) => kinds.join() === 'added',
  paragraph: (kinds) => kinds.join() === 'added',
  item: (kinds) => kinds.join() === 'added',
  menu: (kinds) => kinds.join() === 'added',
  row: (kinds) => kinds.join() === 'added',
  words: (kinds) => kinds.length === 1 && kinds[0] !== 'removed',
  remove: (kinds) => kinds.join() === 'removed',
  less: (kinds) => kinds.length === 1 && kinds[0] !== 'added',
  space: (kinds) => kinds.join() === 'space',
  swap: (kinds) => kinds.length > 0 && kinds.length <= 2,
  theme: (kinds) => kinds.length > 0,
  nothing: (kinds) => kinds.length === 0,
  ...(Object.fromEntries((['word', 'title', 'color', 'ground', 'size', 'picture', 'icon', 'number', 'dot', 'digit', 'letter', 'weight', 'tint', 'round', 'gradient'] as const).map((edit) => [edit, (kinds: Change['kind'][]) => kinds.join() === 'changed'])) as Record<Changing, (kinds: Change['kind'][]) => boolean>),
  border: (kinds) => kinds.length === 1,
  lines: (kinds) => kinds.length > 0,
  padding: (kinds) => kinds.length > 0,
};

const WINDOWS = [
  { width: 1280, height: 800, dpr: 1 },
  { width: 1440, height: 900, dpr: 1 },
  { width: 1280, height: 800, dpr: 2 },
  { width: 390, height: 844, dpr: 3 },
  { width: 1920, height: 1080, dpr: 1 },
  { width: 820, height: 1180, dpr: 2 },
];

interface Job { dir: string; site: Site; edit: Edit; seed: number }
interface Result extends Job { size: number; ms: number; missed: number; found: number; covered: number; wrong: number; plain: number; spots: string[]; changes: Change[] }

/** 1 where something is in one of these boxes, `more` pixels around it included. */
function cover({ width, height }: Pixels, boxes: [Rect[], number][]): Uint8Array {
  const out = new Uint8Array(width * height);
  for (const [own, more] of boxes) for (const { x, y, w, h } of own) {
    const [x0, x1] = [Math.max(0, Math.floor(x - more)), Math.min(width, Math.ceil(x + w + more))];
    for (let r = Math.max(0, Math.floor(y - more)); r < Math.min(height, y + h + more); r++) if (x1 > x0) out.fill(1, r * width + x0, r * width + x1);
  }
  return out;
}

function check(job: Job): Result {
  const truth = JSON.parse(readFileSync(join(job.dir, 'truth.json'), 'utf8')) as Truth & { dpr: number };
  const [a, b] = ['before', 'after'].map((name) => readPng(readFileSync(join(job.dir, `${name}.png`))));
  const started = performance.now();
  const { sheet, changes } = findChanges(a, b, truth.dpr);
  const ms = performance.now() - started;
  const scale = (all: Rect[]): Rect[] => all.map(({ x, y, w, h }) => ({ x: x * truth.dpr, y: y * truth.dpr, w: w * truth.dpr, h: h * truth.dpr }));
  let [ink, covered, wrong] = [0, 0, 0];
  /** For each part of the edit on both pictures, whether something was found there. */
  const hits: (boolean | null)[][] = [[], []];
  const spots: string[] = [];
  const words = (p: Pixels): Uint32Array => new Uint32Array(p.data.buffer, p.data.byteOffset, p.width * p.height);
  for (const [name, picture, own, must, may, places, hit] of [['A', a, sheet.before.state, scale(truth.before), scale(truth.mayBefore), changes.map(({ before }) => before), hits[0]], ['B', b, sheet.after.state, scale(truth.after), scale(truth.mayAfter), changes.map(({ after }) => after), hits[1]]] as const) {
    const px = words(picture);
    for (const r of must) {
      const [x0, y0, x1, y1] = [Math.max(0, Math.floor(r.x)), Math.max(0, Math.floor(r.y)), Math.min(picture.width, Math.ceil(r.x + r.w)), Math.min(picture.height, Math.ceil(r.y + r.h))];
      const colours = new Map<number, number>();
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) colours.set(px[y * picture.width + x], (colours.get(px[y * picture.width + x]) ?? 0) + 1);
      const ground = [...colours].sort((p, q) => q[1] - p[1])[0]?.[0];
      let [all, marked, any] = [0, 0, 0];
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = y * picture.width + x;
        if (own[i] === 3) any++;
        if (px[i] === ground) continue;
        all++;
        if (own[i] === 3) marked++;
      }
      // More room, or something that stands elsewhere, has no marks.
      hit.push(all === 0 ? null : any > 0 || places.some((place) => place !== null && meets(place, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 })));
      if (all === 0) continue;
      ink += all;
      covered += marked;
    }
    const allowed = cover(picture, [[must, 4 * truth.dpr], [may, 0]]);
    const tiles = new Map<number, number>();
    for (let i = 0; i < own.length; i++) {
      if (own[i] !== 3 || allowed[i] === 1) continue;
      wrong++;
      const tile = (Math.floor(i / picture.width) >> 6) * 1000 + ((i % picture.width) >> 6);
      tiles.set(tile, (tiles.get(tile) ?? 0) + 1);
    }
    for (const [tile, count] of [...tiles].sort((p, q) => q[1] - p[1]).slice(0, 3)) spots.push(`${name} ${(tile % 1000) * 64},${Math.floor(tile / 1000) * 64}: ${count}`);
  }
  // A new outline is only on one of them.
  const isBoth = hits[0].length === hits[1].length;
  const all = hits.flatMap((own, side) => own.flatMap((hit, k) => (hit === null ? [] : [hit || (isBoth && hits[1 - side][k] === true)])));
  const found = all.filter(Boolean).length;
  const missed = all.length - found;
  // Without knowing that something has moved.
  let plain = 0;
  if (a.width === b.width) {
    const [pa, pb] = [words(a), words(b)];
    const allowed = cover(b, [[scale(truth.after), 4 * truth.dpr], [scale(truth.mayAfter), 0]]);
    for (let i = 0; i < pb.length; i++) if (pa[i] !== pb[i] && allowed[i] === 0) plain++;
  }
  const size = a.width * a.height + b.width * b.height;
  return { ...job, size, ms, missed: job.edit === 'swap' && found > 0 ? 0 : missed, found, covered: ink > 0 ? covered / ink : 1, wrong, plain: (plain * 2) / size, spots, changes };
}

async function draw(jobs: Job[]): Promise<Job[]> {
  const open = jobs.filter(({ dir }) => !existsSync(join(dir, 'truth.json')));
  if (open.length > 0) {
    const browser = await launch();
    const worker = async (): Promise<void> => {
      for (let job = open.shift(); job; job = open.shift()) {
        const { width, height, dpr } = WINDOWS[(job.seed + SITES.indexOf(job.site) + EDITS.indexOf(job.edit)) % WINDOWS.length];
        const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
        const page = await context.newPage();
        await page.setContent(buildSite(job.site, job.seed));
        await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
        const before = await page.screenshot({ fullPage: true });
        const truth = await applyEdit(page, job.edit, job.seed * 101 + EDITS.indexOf(job.edit));
        await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
        const after = await page.screenshot({ fullPage: true });
        // Not every font has bold letters. If there is no difference at all, nobody could find one.
        const isEdit = truth !== null && (job.edit === 'nothing' || !after.equals(before));
        mkdirSync(job.dir, { recursive: true });
        if (isEdit) {
          writeFileSync(join(job.dir, 'before.png'), before);
          writeFileSync(join(job.dir, 'after.png'), after);
        }
        writeFileSync(join(job.dir, 'truth.json'), JSON.stringify(isEdit ? { ...truth, dpr } : null));
        await context.close();
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    await browser.close();
  }
  return jobs.filter(({ dir }) => existsSync(join(dir, 'after.png')));
}

async function main(): Promise<void> {
  const [split = 'dev', a = '1', b = '1', edits, sites] = process.argv.slice(2);
  const jobs: Job[] = [];
  for (const edit of EDITS) for (const site of SITES) for (let seed = Number(a); seed <= Number(b); seed++) {
    if ((edits && !edits.split(',').includes(edit)) || (sites && !sites.split(',').includes(site))) continue;
    jobs.push({ dir: join(import.meta.dirname, '.data', `pages-${split}`, `${site}-${edit}-${seed}`), site, edit, seed });
  }
  const results = await runPool<Job, Result>(import.meta.filename, await draw(jobs));
  const isExpected = ({ edit, changes }: Result): boolean => EXPECTED[edit](changes.map(({ kind }) => kind));
  const percent = (n: number, digits = 2): string => `${(n * 100).toFixed(digits)}%`;
  const line = (name: string, own: Result[]): void => {
    if (own.length === 0) return;
    const sum = (pick: (r: Result) => number): number => own.reduce((n, r) => n + pick(r), 0);
    console.log(`${name.padEnd(11)} ${String(own.length).padStart(4)} pairs   missed ${String(sum((r) => (r.missed > 0 ? 1 : 0))).padStart(3)}   covered ${percent(sum((r) => r.covered) / own.length, 0).padStart(4)}   clean ${String(own.filter((r) => r.wrong === 0).length).padStart(4)}   wrong ${percent(sum((r) => r.wrong / r.size) / own.length, 3).padStart(7)}   plain ${percent(sum((r) => r.plain) / own.length, 1).padStart(6)}   ${(sum((r) => r.ms) / own.length).toFixed(0).padStart(5)} ms   as expected ${String(own.filter(isExpected).length).padStart(3)}`);
  };
  for (const edit of EDITS) line(edit, results.filter((r) => r.edit === edit));
  line('all', results);
  const most = Number(process.env.LIST ?? 0);
  const box = (rect: Rect | null): string => (rect ? `${rect.x},${rect.y} ${rect.w}x${rect.h}` : '-');
  for (const r of results.filter((r) => r.missed > 0 || r.wrong > 0).sort((p, q) => q.missed - p.missed || q.wrong / q.size - p.wrong / p.size).slice(0, most)) console.log(`${r.site}-${r.edit}-${r.seed}`.padEnd(24), `missed ${r.missed} of ${r.missed + r.found}`, `covered ${percent(r.covered, 0)}`, `wrong ${r.wrong} px`, r.spots.join('  '));
  for (const r of results.filter((r) => !isExpected(r)).slice(0, most)) console.log(`${r.site}-${r.edit}-${r.seed}`.padEnd(24), `${r.changes.length} changes: ${r.changes.slice(0, 6).map(({ kind, before, after }) => `${kind} ${box(before)} => ${box(after)}`).join('; ')}`);
}

if (isMainThread) await main();
else parentPort!.on('message', (job: Job) => parentPort!.postMessage(check(job)));
