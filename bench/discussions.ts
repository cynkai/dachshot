/**
 * Hides everybody in real discussions, and compares that with what the pages say about where people are:
 * node bench/discussions.ts [phone|desktop] [seed=1] [only=name,...] [-v]
 * bench/discussions.json lists public pages, and how to find the pictures, the names and the texts on them.
 * Where it names a page with links, the seed decides which discussion is taken. So another seed always shows
 * something that nobody has seen here, and the same seed shows something else after some time. The
 * screenshots stay in bench/.data/discussions, which is not part of the repository. They show what real
 * people have written, so please delete them when you are done.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { findEverybody } from '../src/core/everybody.ts';
import { Aligner } from '../src/core/layout.ts';
import { commonPhoneWidth, phoneWidth } from '../src/core/patch.ts';
import { type Rect, sameSpot, startsOf } from '../src/core/plan.ts';
import { inPixels } from '../src/core/sides.ts';
import { toStrip } from '../src/core/strip.ts';
import type { Pixels } from '../src/core/types.ts';
import { launch } from './browser.ts';
import { readPng } from '../src/node/png.ts';
import { DEVICES } from './render.ts';
import { rng } from './screens.ts';

interface Site {
  name: string;
  address: string;
  /** Links to discussions, unless the page is one, and what comes after them. */
  link?: string;
  then?: string;
  picture: string;
  person: string;
  text: string;
}

/** Where something is on a screenshot. Bars may cover a part of it. */
interface Spot extends Rect {
  kind: 'picture' | 'person' | 'text';
  isWhole: boolean;
}

const SHOTS = 3;
const COMPUTERS = [
  { width: 1280, height: 720, dpr: 2 },
  { width: 1440, height: 900, dpr: 1 },
  { width: 1100, height: 800, dpr: 2 },
];
const args = process.argv.slice(2);
const option = (name: string): string | undefined => args.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1);
const seed = Number(option('seed') ?? 1);
const isDesktop = args.includes('desktop');
const only = option('only')?.split(',');
const sites = (JSON.parse(readFileSync(join(import.meta.dirname, 'discussions.json'), 'utf8')) as Site[]).filter(({ name }) => !only || only.includes(name));
const folder = ({ name }: Site): string => join(import.meta.dirname, '.data', 'discussions', `${name}-${isDesktop ? 'desktop' : 'phone'}-${seed}`);

/** Whether hardly anything is on a screenshot. An empty one takes a few kilobytes. */
const isEmpty = (png: Uint8Array): boolean => png.length < 30_000;

/** Goes through a page once, so that everything on the way is loaded. */
async function walk(page: Page, step: number, count: number): Promise<void> {
  await page.evaluate(
    async ([by, times]) => {
      for (let k = 0; k < times; k++) {
        (window as unknown as { scroller: Element }).scroller.scrollBy({ top: by, behavior: 'instant' });
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    },
    [step, count] as const,
  );
}

async function shoot(page: Page, site: Site, height: number, dpr: number, r: () => number): Promise<void> {
  const open = async (address: string): Promise<void> => {
    await page.goto(address, { waitUntil: 'domcontentloaded', timeout: 25_000 });
    await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => {});
  };
  await open(site.address);
  if (site.link) {
    const links = await page.evaluate((selector) => [...new Set([...document.querySelectorAll<HTMLAnchorElement>(selector)].map((a) => a.href))], site.link);
    if (links.length === 0) throw new Error('no discussions');
    await open(links[seed % links.length] + (site.then ?? ''));
  }
  await page.evaluate(() => Object.assign(window, { scroller: document.scrollingElement }));
  await walk(page, height * 0.7, 8);
  // Some pages scroll only a part of themselves.
  const isAlone = await page.evaluate((selector) => {
    const first = [...document.querySelectorAll(selector)].find((e) => e.getBoundingClientRect().width > 8);
    let box = first?.parentElement ?? null;
    while (box && !(box.scrollHeight > box.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    if (box && box !== document.body) Object.assign(window, { scroller: box });
    return !first;
  }, site.picture);
  if (isAlone) throw new Error('nobody there');
  await walk(page, height * 0.7, 6);
  await page.waitForTimeout(600);
  const start = await page.evaluate(
    ([selector, share]) => {
      const { scroller } = window as unknown as { scroller: Element };
      const tops = [...document.querySelectorAll(selector)].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 8).map((b) => b.top + scroller.scrollTop);
      return Math.max(0, tops.sort((a, b) => a - b)[Math.floor(tops.length * share)] - 160);
    },
    [site.picture, r() * 0.4] as const,
  );
  const dir = folder(site);
  mkdirSync(dir, { recursive: true });
  const all: Spot[][] = [];
  const spotsAt = (top: number): Promise<Spot[]> =>
    page.evaluate(
      async ([top, { picture, person, text }]) => {
        const { scroller } = window as unknown as { scroller: Element };
        scroller.scrollTo({ top, behavior: 'instant' });
        await new Promise((resolve) => setTimeout(resolve, 350));
        const isShown = (e: Element | null): boolean => e?.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ?? false;
        /** A date, a sign or a button beside a name is no name. */
        const isName = (words: string): boolean => /[\p{L}\p{N}]{2,}/u.test(words) && !/^\W*(\d+\s*[a-z]+\b.*|[a-z]{3,9}\.?\s+\d+.*|\d{4}.*|edited.*|follow|more|reply.*)$/iu.test(words);
        const found: Spot[] = [];
        for (const [kind, selector] of [['picture', picture], ['person', person], ['text', text]] as const) {
          for (const e of document.querySelectorAll(selector)) {
            if (!isShown(e)) continue;
            const boxes = kind === 'picture' ? [e.getBoundingClientRect()] : [];
            const words = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
            for (let node = words.nextNode(); kind !== 'picture' && node; node = words.nextNode()) {
              if (!node.textContent!.trim() || !isShown(node.parentElement) || (kind === 'person' && !isName(node.textContent!.trim()))) continue;
              const range = document.createRange();
              range.selectNodeContents(node);
              // The end of a long name may be left out.
              let clip = node.parentElement;
              while (clip && getComputedStyle(clip).overflowX === 'visible') clip = clip.parentElement;
              const { left, right } = (clip ?? document.documentElement).getBoundingClientRect();
              boxes.push(...[...range.getClientRects()].map((b) => new DOMRect(Math.max(left, b.x), b.y, Math.min(right, b.right) - Math.max(left, b.x), b.height)));
            }
            for (const b of boxes) {
              if (b.width < 8 || b.height < 8 || b.bottom < 0 || b.top > innerHeight || b.right < 0 || b.left > innerWidth) continue;
              const open = [0.15, 0.5, 0.85].map((part) => {
                const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height * part);
                return top !== null && (e.contains(top) || top.contains(e));
              });
              if (found.some((one) => one.kind === kind && Math.abs(one.x - b.x) < 3 && Math.abs(one.y - b.y) < 3)) continue;
              if (open.some(Boolean)) found.push({ kind, x: b.x, y: b.y, w: b.width, h: b.height, isWhole: open.every(Boolean) && b.top >= 0 && b.bottom <= innerHeight });
            }
          }
        }
        return found;
      },
      [top, site] as const,
    );
  for (let k = 0; k < SHOTS; k++) {
    const top = start + k * height * 0.55;
    let spots = await spotsAt(top);
    // Now and then, a screenshot is empty although the page is not.
    let shot = await page.screenshot({ type: 'png' });
    for (let again = 0; again < 3 && isEmpty(shot); again++) {
      await page.waitForTimeout(700);
      shot = await page.screenshot({ type: 'png' });
    }
    if (isEmpty(shot)) throw new Error('nothing on the screen');
    // Something that is loaded late can move everything else.
    for (let again = 0, then = await spotsAt(top); JSON.stringify(then) !== JSON.stringify(spots); again++, then = await spotsAt(top)) {
      if (again === 5) throw new Error('nothing stays where it is');
      spots = then;
      shot = await page.screenshot({ type: 'png' });
    }
    writeFileSync(join(dir, `${k}.png`), shot);
    all.push(spots.map((s) => ({ ...s, x: s.x * dpr, y: s.y * dpr, w: s.w * dpr, h: s.h * dpr })));
  }
  if (!all.flat().some(({ kind, isWhole }) => kind === 'picture' && isWhole)) throw new Error('nobody there');
  writeFileSync(join(dir, 'spots.json'), JSON.stringify(all));
}

/** What the app hides on every screenshot. */
async function hide(images: Pixels[]): Promise<Rect[][]> {
  const strips = images.map((image) => toStrip(image));
  const aligner = new Aligner(strips);
  const { order, joins: found } = aligner.arrange();
  const joins = found.map((join) => ({ ...join, still: inPixels(join.still, strips[join.upper], images[0].width) }));
  const [left, right] = (['left', 'right'] as const).map((side) => Math.max(0, ...joins.map(({ still }) => still[side]?.width ?? 0)));
  const starts = startsOf({ order, joins });
  const views = images.map((image, k) => ({ image: k, ...aligner.bars[k], start: order.includes(k) ? starts[order.indexOf(k)] : undefined, pixels: () => image }));
  const { people, title } = await findEverybody(views, commonPhoneWidth(images.map(phoneWidth)), { left, right });
  const hidden: Rect[][] = images.map((_, k) => title.places.filter(({ image }) => image === k).map(({ rect }) => rect));
  const rows = images.map((image) => image.height);
  for (const { image, rect } of people.flatMap(({ faces, names }) => [...faces, ...names])) {
    for (const spot of sameSpot({ image, rect }, images[0].width, { order, joins, rows, bars: aligner.bars })) hidden[spot.image].push(spot.rect);
  }
  return hidden;
}

/** The part of the second rectangle that the first one covers. */
function share(a: Rect, b: Rect): number {
  const [w, h] = [Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)];
  return w > 0 && h > 0 ? (w * h) / (b.w * b.h) : 0;
}

const waiting = sites.filter((site) => !existsSync(join(folder(site), 'spots.json')));
if (waiting.length > 0) {
  const browser = await launch();
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let site = waiting.shift(); site; site = waiting.shift()) {
        const r = rng(seed * 977 + site.name.length * 31 + (isDesktop ? 7 : 0));
        const list = isDesktop ? COMPUTERS : DEVICES;
        const { width, height, dpr } = list[Math.floor(r() * list.length)];
        const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, isMobile: !isDesktop, hasTouch: !isDesktop, locale: 'en-US', colorScheme: r() < 0.3 ? 'dark' : 'light', reducedMotion: 'reduce' });
        await shoot(await context.newPage(), site, height, dpr, r).catch((error: Error) => {
          console.log(`  left out: ${site!.name}: ${error.message.split('\n')[0]}`);
          rmSync(folder(site!), { recursive: true, force: true });
        });
        await context.close();
      }
    }),
  );
  await browser.close();
}

const total = { pictures: 0, found: 0, names: 0, named: 0, texts: 0, hidden: 0 };
for (const site of sites) {
  if (!existsSync(join(folder(site), 'spots.json'))) continue;
  const spots = JSON.parse(readFileSync(join(folder(site), 'spots.json'), 'utf8')) as Spot[][];
  const hidden = await hide(spots.map((_, k) => readPng(readFileSync(join(folder(site), `${k}.png`)))));
  const own = { ...total, pictures: 0, found: 0, names: 0, named: 0, texts: 0, hidden: 0 };
  const missed: string[] = [];
  spots.forEach((list, k) => {
    for (const spot of list) {
      const miss = (what: string): number => missed.push(`${what} ${k}.png at ${Math.round(spot.x)},${Math.round(spot.y)}`);
      if (spot.kind === 'text') {
        own.texts++;
        if (hidden[k].some((one) => share(one, spot) > 0.3)) (own.hidden++, miss('text hidden'));
      } else if (spot.isWhole && spot.kind === 'picture') {
        own.pictures++;
        if (hidden[k].some((one) => share(one, spot) > 0.7)) own.found++;
        else miss('picture');
      } else if (spot.isWhole) {
        // Every letter has some space around it.
        const ink = { x: spot.x + 1, y: spot.y + spot.h * 0.22, w: spot.w - 2, h: spot.h * 0.56 };
        own.names++;
        if (hidden[k].some((one) => share(one, ink) > 0.97)) own.named++;
        else miss('name');
      }
    }
  });
  for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += own[key];
  console.log(`${site.name.padEnd(16)} pictures ${own.found}/${own.pictures}   names ${own.named}/${own.names}   texts hidden by mistake ${own.hidden}/${own.texts}${args.includes('-v') && missed.length > 0 ? `\n    ${missed.join('; ')}` : ''}`);
}
console.log(`${'all'.padEnd(16)} pictures ${total.found}/${total.pictures}   names ${total.named}/${total.names}   texts hidden by mistake ${total.hidden}/${total.texts}`);
