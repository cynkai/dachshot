/**
 * Takes screenshots of real web pages the way a person would, and checks what becomes of them:
 * node bench/web.ts <address or file with addresses> ... [seed=1] [shuffled]
 * The pictures stay in bench/.data/web, which is not part of the repository.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { Aligner } from '../src/core/layout.ts';
import { toStrip } from '../src/core/strip.ts';
import { launch } from './browser.ts';
import { readPng } from './png-read.ts';
import { DEVICES } from './render.ts';
import { rng } from './screens.ts';

const SHOTS = 6;
const args = process.argv.slice(2);
const seed = Number(args.find((a) => a.startsWith('seed='))?.slice(5) ?? 1);
const shuffled = args.includes('shuffled');
const addresses = args.flatMap((a) => (existsSync(a) ? readFileSync(a, 'utf8').split(/\s+/) : [a])).filter((a) => a.startsWith('http'));
const root = join(import.meta.dirname, '.data', 'web');
const folder = (address: string): string => join(root, `${address.replace(/^https?:\/\/(www\.)?/, '').replace(/[^\w.-]+/g, '-').slice(0, 60)}-${seed}`);

/** Resolves to the reason why a page cannot be used, or to nothing. */
async function shoot(page: Page, address: string, height: number, dpr: number, r: () => number): Promise<string | undefined> {
  await page.goto(address, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  await page.waitForLoadState('load', { timeout: 8_000 }).catch(() => {});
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
  const positions: number[] = [];
  let y = r() * height * 0.7;
  const dir = folder(address);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (let k = 0; k < SHOTS; k++) {
    if (k > 0) y += height * (0.45 + r() * 0.3);
    const at = await page.evaluate(async (top) => {
      scrollTo({ top, behavior: 'instant' });
      await new Promise((resolve) => setTimeout(resolve, 350));
      // Pages that are too wide are shown smaller than they are.
      return [scrollY, document.documentElement.scrollHeight, visualViewport!.scale];
    }, y);
    if (Math.abs(at[1] - length) > 2) return `changes while it is read (${length} to ${at[1]} pixels)`;
    const position = at[0] * at[2] * dpr;
    if (k > 0 && position - positions[k - 1] < 8) break;
    positions.push(position);
    writeFileSync(join(dir, `${k}.png`), await page.screenshot({ type: 'png' }));
  }
  writeFileSync(join(dir, 'truth.json'), JSON.stringify({ address, positions }));
}

const browser = await launch();
const waiting = addresses.filter((a) => !existsSync(join(folder(a), 'truth.json')));
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (let address = waiting.shift(); address; address = waiting.shift()) {
      const r = rng(seed * 977 + address.length * 31);
      const device = DEVICES[Math.floor(r() * DEVICES.length)];
      const context = await browser.newContext({ viewport: { width: device.width, height: device.height }, deviceScaleFactor: device.dpr, isMobile: true, hasTouch: true, locale: 'en-US' });
      const problem = await shoot(await context.newPage(), address, device.height, device.dpr, r).catch((error: Error) => error.message.split('\n')[0]);
      if (problem) console.log(`  left out: ${address}: ${problem}`);
      await context.close();
    }
  }),
);
await browser.close();

const total = { joins: 0, right: 0, check: 0, silent: 0 };
for (const address of addresses) {
  const dir = folder(address);
  if (!existsSync(join(dir, 'truth.json'))) continue;
  const { positions } = JSON.parse(readFileSync(join(dir, 'truth.json'), 'utf8')) as { positions: number[] };
  const r = rng(seed + positions.length);
  const shots = positions.map((at, k) => ({ at, file: `${k}.png`, key: shuffled ? r() : k })).sort((a, b) => a.key - b.key);
  if (readdirSync(dir).length <= positions.length || positions.length < 2) continue;
  const aligner = new Aligner(shots.map((s) => toStrip(readPng(readFileSync(join(dir, s.file))))));
  const { joins, bars, duplicates } = aligner.arrange();
  const notes: string[] = [];
  for (const { upper, lower, offset, confidence } of joins) {
    const real = shots[lower].at - shots[upper].at;
    const next = Math.min(...positions.filter((p) => p > shots[upper].at));
    const right = confidence !== 'none' && Math.abs(real - offset) <= 2.5 && shots[lower].at === next;
    total.joins++;
    if (right) total.right++;
    if (confidence === 'check') total.check++;
    if (!right && confidence === 'exact') total.silent++;
    if (!right || confidence === 'check') notes.push(`${upper}>${lower} ${right ? 'right, but asks' : `real ${real.toFixed(0)} got ${confidence === 'none' ? 'gap' : `${offset} (${confidence})`}`}`);
  }
  if (duplicates.length > 0) notes.push(`left out ${duplicates.join(' ')}`);
  console.log(`${notes.length === 0 ? 'ok  ' : 'LOOK'} ${address.slice(0, 78).padEnd(78)} ${joins.length} joins, bars ${[...new Set(bars.map((b) => `${b.top}/${b.bottom}`))].join(' ')} ${notes.join('; ')}`);
}
console.log(`\n${total.right} of ${total.joins} joins right, ${total.check} asked to check, ${total.silent} wrong without warning`);
