/** Draws the pictures for the README and for link previews with the app itself: npm run build && node scripts/pictures.ts */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { preview } from 'vite';
import { launch } from '../bench/browser.ts';

const root = join(import.meta.dirname, '..');
const server = await preview({ root, preview: { port: 0, host: 'localhost' }, logLevel: 'error' });
const { port } = server.httpServer.address() as { port: number };
const browser = await launch();

/** Opens the app with its sample in it. */
async function open(language: string, width: number, height: number, scale: number, phone = false): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, isMobile: phone, hasTouch: phone, bypassCSP: true, reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(`http://localhost:${port}/?lang=${language}`);
  await page.click('.drop .link');
  await page.waitForSelector('body[data-stage=ready]');
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
  return page;
}

/** Five shuffled screenshots on one side, the dog with all of them on the other. */
async function hero(language: string, path: string): Promise<void> {
  const page = await open(language, 1200, 940, 1.5);
  await page.addStyleTag({
    content: `.scene{position:fixed;inset:0;background:var(--ground);overflow:hidden}
      .card{position:absolute;width:158px;border-radius:14px;box-shadow:0 0 0 5px var(--ink),0 14px 30px rgb(27 39 51/.28)}
      .arrow{position:absolute;left:640px;top:430px;width:120px;fill:none;stroke:var(--ink);stroke-width:7;stroke-linecap:round;stroke-linejoin:round}
      .scene .dog{position:absolute;left:845px;top:24px;width:400px;margin:0;transform-origin:0 0;transform:scale(.47)}`,
  });
  await page.evaluate(() => {
    const sources = [...new Set([...document.querySelectorAll<HTMLImageElement>('.strip img')].map((i) => i.src))];
    const spots = [[70, 70, -8], [262, 34, 5], [448, 96, -4], [150, 480, 6], [356, 520, -7]];
    const scene = document.createElement('div');
    scene.className = 'scene';
    [2, 0, 4, 3, 1].forEach((shot, k) => {
      const card = document.createElement('img');
      card.className = 'card';
      card.src = sources[shot];
      const [x, y, angle] = spots[k];
      Object.assign(card.style, { left: `${x}px`, top: `${y}px`, transform: `rotate(${angle}deg)` });
      scene.append(card);
    });
    scene.insertAdjacentHTML('beforeend', '<svg class="arrow" viewBox="0 0 120 60"><path d="M6 30h104M84 6l26 24-26 24"/></svg>');
    scene.append(document.querySelector('.dog')!);
    document.body.append(scene);
  });
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
  await page.screenshot({ path });
  await page.context().close();
}

/** What a link to the app looks like in a message. */
async function social(path: string): Promise<void> {
  const page = await open('en', 1200, 630, 1);
  await page.addStyleTag({
    content: `.scene{position:fixed;inset:0;background:var(--ground);overflow:hidden}
      .scene .dog{position:absolute;left:770px;top:34px;width:380px;margin:0}
      .scene .text{position:absolute;left:76px;top:0;bottom:0;display:grid;align-content:center;gap:26px}
      .scene .brand{font-size:44px}.scene .logo{width:74px;height:74px}
      .scene h1{font-size:64px;line-height:1.1}.scene p.more{font-size:30px;color:var(--soft)}`,
  });
  await page.evaluate(() => {
    const scene = document.createElement('div');
    scene.className = 'scene';
    const text = document.createElement('div');
    text.className = 'text';
    const title = document.createElement('h1');
    title.textContent = 'Many screenshots in.\nOne long image out.';
    const more = document.createElement('p');
    more.className = 'more';
    more.textContent = 'Free and open source. Nothing is uploaded.';
    text.append(document.querySelector('.brand')!, title, more);
    scene.append(text, document.querySelector('.dog')!);
    document.body.append(scene);
  });
  await page.screenshot({ path });
  await page.context().close();
}

/** The things that need a word of explanation, on a phone. */
async function features(language: string, folder: string): Promise<void> {
  const page = await open(language, 390, 800, 2, true);
  const actions = page.locator('.actions button');
  const shot = (name: string): Promise<Buffer> => page.screenshot({ path: join(folder, `${name}.png`) });

  await actions.nth(2).tap();
  await page.evaluate(() => scrollTo(0, 430));
  const tap = async (y: number): Promise<void> => {
    const lines = await page.locator('.cut-line').count();
    const box = (await page.locator('.strip').boundingBox())!;
    await page.touchscreen.tap(box.x + box.width * 0.6, y);
    await page.waitForFunction((n) => document.querySelectorAll('.cut-line').length > n, lines);
  };
  await tap(190);
  await tap(430);
  await page.waitForTimeout(300);
  await shot('cut');
  await page.keyboard.press('Escape');

  await actions.nth(3).tap();
  await page.evaluate(() => scrollTo(0, 430));
  await page.locator('.tools > button').tap();
  await page.waitForFunction(() => /\d/.test(document.querySelector('.toast p')?.textContent ?? ''));
  await page.waitForTimeout(600);
  await shot('hide');
  await page.locator('.tools .primary').tap();

  await actions.nth(1).tap();
  // The sample overlaps generously. Without the three in the middle, something is missing.
  for (const left of [4, 3, 2]) {
    await page.locator('.shots li').nth(1).locator('button').last().tap();
    await page.waitForFunction((n) => document.querySelectorAll('.shots li').length === n, left);
  }
  await page.locator('dialog > header button').tap();
  await page.locator('.join-none').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await shot('gap');

  await page.evaluate(() => scrollTo(0, 0));
  await actions.nth(4).tap();
  await page.waitForSelector('.save-dialog footer button.primary:not(:disabled)');
  // The button that was tapped keeps its highlight for a moment.
  await page.waitForTimeout(600);
  await shot('save');
  await page.context().close();
}

const docs = join(root, 'docs');
for (const language of ['en', 'ko']) mkdirSync(join(docs, language), { recursive: true });
await Promise.all([
  social(join(root, 'public/social.png')),
  ...['en', 'ko'].flatMap((language) => [hero(language, join(docs, language, 'hero.png')), features(language, join(docs, language))]),
]);
await browser.close();
await server.close();
