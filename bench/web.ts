/**
 * Takes screenshots of real web pages the way a person would, and checks what becomes of them:
 * node bench/web.ts <address or file with addresses> ... [seed=1] [shuffled] [screen=phone|tablet|desktop] [bars] [gaps]
 * With `bars`, a scroll bar can be seen all the time, as on Windows, and with `gaps`, some parts of the page are skipped.
 * The pictures stay in bench/.data/web, which is not part of the repository.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { Aligner } from '../src/core/layout.ts';
import { toStrip } from '../src/core/strip.ts';
import { launch } from './browser.ts';
import { readPng } from '../src/node/png.ts';
import { DEVICES } from './render.ts';
import { rng } from './screens.ts';
import { LOOKS } from './windows.ts';

const SHOTS = 6;
const args = process.argv.slice(2);
const seed = Number(args.find((a) => a.startsWith('seed='))?.slice(5) ?? 1);
const [shuffled, bars, gaps] = ['shuffled', 'bars', 'gaps'].map((word) => args.includes(word));
const SCREENS: Record<string, { width: number; height: number; dpr: number }[]> = {
  phone: DEVICES,
  tablet: [
    { width: 820, height: 1180, dpr: 2 },
    { width: 1180, height: 820, dpr: 2 },
  ],
  desktop: [
    { width: 1280, height: 720, dpr: 2 },
    { width: 1440, height: 900, dpr: 1 },
    { width: 1920, height: 1080, dpr: 1 },
  ],
};
const screen = args.find((a) => a.startsWith('screen='))?.slice(7) ?? 'phone';
const addresses = args.flatMap((a) => (existsSync(a) ? readFileSync(a, 'utf8').split(/\s+/) : [a])).filter((a) => a.startsWith('http'));
const root = join(import.meta.dirname, '.data', 'web');

interface Shot {
  at: number;
  /** One digit for every row of CSS pixels: 1 where the page itself can be seen, 0 where something fixed covers it. */
  open: string;
}
const folder = (address: string): string => join(root, `${address.replace(/^https?:\/\/(www\.)?/, '').replace(/[^\w.-]+/g, '-').slice(0, 60)}-${screen === 'phone' ? '' : `${screen}-`}${bars ? 'bars-' : ''}${gaps ? 'gaps-' : ''}${seed}`);

/** Resolves to the reason why a page cannot be used, or to nothing. */
async function shoot(page: Page, address: string, height: number, dpr: number, r: () => number): Promise<string | undefined> {
  await page.goto(address, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  await page.waitForLoadState('load', { timeout: 8_000 }).catch(() => {});
  if (bars) await page.addStyleTag({ content: LOOKS[['windows', 'fluent', 'mac'][Math.floor(r() * 3)]].replaceAll('#scroll', 'html') });
  // Pictures further down are only loaded on the way there, and would push everything along while the screenshots are taken.
  const length = await page.evaluate(async (step) => {
    const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
    for (let y = 0; y < Math.min(9000, document.documentElement.scrollHeight); y += step) {
      scrollTo({ top: y, behavior: 'instant' });
      await wait(90);
    }
    await wait(500);
    return document.documentElement.scrollHeight;
  }, height * 0.8);
  if (length < height * 3) return `too short (${length} pixels)`;
  const shots: Shot[] = [];
  let y = r() * height * 0.7;
  const dir = folder(address);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (let k = 0; k < SHOTS; k++) {
    if (k > 0) y += height * (gaps && r() < 0.3 ? 1.1 + r() * 1.5 : 0.45 + r() * 0.3);
    const at = await page.evaluate(async (top) => {
      scrollTo({ top, behavior: 'instant' });
      await new Promise((resolve) => setTimeout(resolve, 350));
      // Pages that are too wide are shown smaller than they are.
      const zoom = visualViewport!.scale;
      const covered = (x: number, y: number): boolean => {
        let element = document.elementFromPoint(x, y);
        for (let inner = element?.shadowRoot?.elementFromPoint(x, y); inner && inner !== element; inner = element?.shadowRoot?.elementFromPoint(x, y)) element = inner;
        for (let e: Node | null = element; e; e = e.parentNode ?? (e as ShadowRoot).host ?? null) {
          if (e instanceof Element && ['fixed', 'sticky'].includes(getComputedStyle(e).position)) return true;
        }
        return false;
      };
      let open = '';
      for (let y = 0; y < innerHeight; y++) open += [0.1, 0.3, 0.5, 0.7, 0.9].filter((x) => covered(innerWidth * x, y)).length < 3 ? '1' : '0';
      return { y: scrollY, length: document.documentElement.scrollHeight, zoom, open };
    }, y);
    if (Math.abs(at.length - length) > 2) return `changes while it is read (${length} to ${at.length} pixels)`;
    const position = at.y * at.zoom * dpr;
    if (k > 0 && position - shots[k - 1].at < 8) break;
    shots.push({ at: position, open: at.open });
    writeFileSync(join(dir, `${k}.png`), await page.screenshot({ type: 'png' }));
  }
  writeFileSync(join(dir, 'truth.json'), JSON.stringify({ address, shots, scale: dpr }));
}

/** How many rows of the page can be seen on both screenshots. A dialog about cookies may leave none of them. */
function common(upper: Shot, lower: Shot, scale: number): number {
  const distance = Math.round((lower.at - upper.at) / scale);
  let rows = 0;
  for (let y = Math.max(0, distance); y < upper.open.length; y++) if (upper.open[y] === '1' && lower.open[y - distance] === '1') rows++;
  return distance < 0 ? 0 : rows * scale;
}

const browser = await launch(bars ? ['--hide-scrollbars'] : []);
const waiting = addresses.filter((a) => !existsSync(join(folder(a), 'truth.json')));
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let address = waiting.shift(); address; address = waiting.shift()) {
      const r = rng(seed * 977 + address.length * 31);
      const device = SCREENS[screen][Math.floor(r() * SCREENS[screen].length)];
      const context = await browser.newContext({ viewport: { width: device.width, height: device.height }, deviceScaleFactor: device.dpr, isMobile: screen !== 'desktop', hasTouch: screen !== 'desktop', locale: 'en-US', bypassCSP: bars });
      const problem = await shoot(await context.newPage(), address, device.height, device.dpr, r).catch((error: Error) => error.message.split('\n')[0]);
      if (problem) console.log(`  left out: ${address}: ${problem}`);
      await context.close();
    }
  }),
);
await browser.close();

const total = { pages: 0, ordered: 0, overlaps: 0, found: 0, apart: 0, check: 0, wrong: 0, silent: 0 };
for (const address of addresses) {
  const dir = folder(address);
  if (!existsSync(join(dir, 'truth.json'))) continue;
  const { shots: taken, scale } = JSON.parse(readFileSync(join(dir, 'truth.json'), 'utf8')) as { shots: Shot[]; scale: number };
  const r = rng(seed + taken.length);
  const shots = taken.map((shot, k) => ({ ...shot, file: `${k}.png`, key: shuffled ? r() : k })).sort((a, b) => a.key - b.key);
  if (readdirSync(dir).length <= taken.length || taken.length < 2) continue;
  const aligner = new Aligner(shots.map((s) => toStrip(readPng(readFileSync(join(dir, s.file))))));
  const { order, joins, bars, duplicates } = aligner.arrange();
  const notes: string[] = [];
  total.pages++;
  if (order.every((image, k) => k === 0 || shots[image].at >= shots[order[k - 1]].at)) total.ordered++;
  else notes.push(`order ${order.map((image) => shots[image].file[0]).join('')}`);
  const right = new Set<string>();
  for (const { upper, lower, offset, confidence } of joins) {
    if (confidence === 'none') continue;
    const real = shots[lower].at - shots[upper].at;
    const fits = Math.abs(real - offset) <= 2.5;
    if (fits) right.add(`${shots[upper].file}>${shots[lower].file}`);
    else total.wrong++;
    if (confidence === 'check') total.check++;
    if (!fits && confidence === 'exact') total.silent++;
    if (!fits || confidence === 'check') notes.push(`${shots[upper].file[0]}>${shots[lower].file[0]} ${fits ? 'right, but asks' : `real ${real.toFixed(0)} got ${offset} (${confidence})`}`);
  }
  for (let k = 0; k + 1 < taken.length; k++) {
    const rows = common(taken[k], taken[k + 1], scale);
    const found = right.has(`${k}.png>${k + 1}.png`);
    if (rows < 24 && !found) total.apart++;
    else total.overlaps++;
    if (found) total.found++;
    else notes.push(`${k}>${k + 1} ${rows < 24 ? 'has nothing in common to see' : `not found, ${rows} rows in common`}`);
  }
  if (duplicates.length > 0) notes.push(`left out ${duplicates.join(' ')}`);
  const beside = [...new Set(joins.map(({ still }) => `${still.left?.width ?? 0}/${still.right?.width ?? 0}`))].filter((widths) => widths !== '0/0');
  console.log(`${notes.length === 0 ? 'ok  ' : 'LOOK'} ${address.slice(0, 78).padEnd(78)} ${taken.length} screenshots, bars ${[...new Set(bars.map((b) => `${b.top}/${b.bottom}`))].join(' ')}${beside.length > 0 ? `, columns ${beside.join(' ')}` : ''} ${notes.join('; ')}`);
}
console.log(`\n${total.ordered} of ${total.pages} in the right order, ${total.found} of ${total.overlaps} overlaps found, ${total.apart} neighbours with nothing in common to see, ${total.check} asked to check, ${total.wrong} wrong, ${total.silent} of them without warning`);
