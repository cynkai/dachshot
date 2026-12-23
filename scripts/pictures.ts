/** Draws the pictures for the README and for link previews with the app itself: npm run build && node scripts/pictures.ts */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { preview } from 'vite';
import { launch } from '../bench/browser.ts';
import { type Language, LANGUAGES } from '../src/app/language.ts';
import { PAGES, pictureOf } from '../src/pages/pages.ts';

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
async function social(language: Language): Promise<void> {
  const page = await open(language, 1200, 630, 1);
  await page.addStyleTag({
    content: `.scene{position:fixed;inset:0;background:var(--ground);overflow:hidden}
      .scene .dog{position:absolute;left:770px;top:34px;width:380px;margin:0}
      .scene .text{position:absolute;left:76px;top:0;bottom:0;width:max-content;display:grid;align-content:center;justify-items:start;gap:26px}
      .scene .brand{font-size:44px}.scene .logo{width:74px;height:74px}
      .scene h1{font-size:64px;line-height:1.1}.scene p.more{font-size:30px;color:var(--soft)}`,
  });
  const words = [(await LANGUAGES[language].load()).title, PAGES[language].promise];
  await page.evaluate(([large, small]) => {
    const scene = document.createElement('div');
    scene.className = 'scene';
    const text = document.createElement('div');
    text.className = 'text';
    const title = document.createElement('h1');
    title.textContent = large;
    const more = document.createElement('p');
    more.className = 'more';
    more.textContent = small;
    text.append(document.querySelector('.brand')!, title, more);
    scene.append(text, document.querySelector('.dog')!);
    document.body.append(scene);
    // Some languages need more room than there is beside the dog.
    title.style.fontSize = `${Math.min(64, (64 * 640) / title.offsetWidth)}px`;
  }, words);
  await page.screenshot({ path: join(root, 'public', pictureOf(language)) });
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

const BUDGET: Record<string, { title: string; first: string; months: string[]; rows: string[]; tabs: string[] }> = {
  en: { title: 'Budget 2027', first: 'In $', months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October'], rows: ['Rent', 'Groceries', 'Dog food', 'Vet', 'Train', 'Phone', 'Heating', 'Presents', 'Holidays', 'Total'], tabs: ['Today', 'Budget', 'More'] },
  ko: { title: '2027년 가계부', first: '천 원', months: ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월'], rows: ['월세', '장보기', '강아지 밥', '동물병원', '교통비', '휴대폰', '난방비', '선물', '여행', '합계'], tabs: ['오늘', '가계부', '더 보기'] },
};

/** A table that is wider than a phone, screenshot by screenshot, and what becomes of it. */
async function beside(language: string, path: string): Promise<void> {
  const { title, first, months, rows, tabs } = BUDGET[language];
  const phone = await browser.newPage({ viewport: { width: 390, height: 560 }, deviceScaleFactor: 2 });
  const amounts = rows.slice(0, -1).map((_, y) => months.map((__, x) => [640, 180 + ((x * 37) % 60), 42, x % 4 === 2 ? 95 : 0, 58, 25, Math.max(0, 90 - Math.abs(x - 11.5 * Math.round(x / 11.5)) * 28), (x * 53) % 70, x === 6 ? 720 : 0][y]));
  const cells = [...amounts, months.map((_, x) => amounts.reduce((sum, row) => sum + Math.round(row[x]), 0))].map((row) => row.map((n) => (n > 0 ? Math.round(n).toLocaleString('en') : '–')));
  await phone.setContent(`<style>*{box-sizing:border-box}body{margin:0;height:100vh;display:flex;flex-direction:column;font:15px -apple-system,"Apple SD Gothic Neo",sans-serif;color:#1b2733;background:#fff}
    header{height:88px;padding-top:50px;text-align:center;font-weight:700;font-size:17px;border-bottom:1px solid #d5dde4}footer{height:58px;display:flex;justify-content:space-around;padding-top:16px;color:#7a8894;border-top:1px solid #d5dde4;font-size:13px}footer b{color:#2f6f5e}
    #scroll{flex:1;overflow:scroll hidden;scrollbar-width:none}table{border-collapse:collapse;height:100%}td,th{min-width:96px;padding:0 14px;text-align:right;white-space:nowrap;border-bottom:1px solid #e6ebef}th{font-weight:600;background:#f3f6f8}tr>:first-child{position:sticky;left:0;text-align:left;border-right:1px solid #d5dde4}tr:last-child td{font-weight:700;background:#e7f1ed}</style>
    <header>${title}</header><div id="scroll"><table><tr>${[first, ...months].map((m) => `<th>${m}</th>`).join('')}</tr>${rows.map((name, y) => `<tr><th>${name}</th>${cells[y].map((n) => `<td>${n}</td>`).join('')}</tr>`).join('')}</table></div>
    <footer>${tabs.map((tab, k) => (k === 1 ? `<b>${tab}</b>` : `<span>${tab}</span>`)).join('')}</footer>`);
  const files: { name: string; mimeType: string; buffer: Buffer }[] = [];
  for (const [k, x] of [0, 190, 400, 580, 720].entries()) {
    await phone.evaluate((left) => (document.getElementById('scroll')!.scrollLeft = left), x);
    files.push({ name: `${k}.png`, mimeType: 'image/png', buffer: await phone.screenshot() });
  }
  await phone.close();
  const context = await browser.newContext({ viewport: { width: 1160, height: 630 }, deviceScaleFactor: 1.5, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(`http://localhost:${port}/?lang=${language}`);
  await page.setInputFiles('input[type=file]', files);
  await page.waitForSelector('.strip[data-turned]');
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
  await page.waitForTimeout(400);
  await page.screenshot({ path });
  await context.close();
}

const WALKS: Record<string, { title: string; names: string[]; more: (km: string, minutes: number) => string }> = {
  en: { title: 'Walks for long dogs', names: ['Around the pond', 'To the bakery and back', 'Along the old railway', 'Through the orchard', 'Up to the water tower', 'The long meadow', 'Down by the river', 'Past the sheep', 'Over the seven bridges', 'Round the castle', 'Into the beech wood', 'To the lighthouse', 'Across the heath', 'Home the other way'], more: (km, minutes) => `${km} km · ${minutes} minutes` },
  ko: { title: '긴 개를 위한 산책길', names: ['연못 한 바퀴', '빵집까지 갔다 오기', '옛 철길 따라', '과수원 사이로', '물탱크 언덕까지', '긴 풀밭', '강가를 따라', '양 떼 옆으로', '다리 일곱 개 건너기', '성곽 한 바퀴', '너도밤나무 숲', '등대까지', '들판을 가로질러', '다른 길로 집에 오기'], more: (km, minutes) => `${km}km · ${minutes}분` },
};

/** A window on a computer that somebody scrolls through, as the page sees it. */
async function capture(language: string, path: string): Promise<void> {
  const { title, names, more } = WALKS[language];
  const desk = await browser.newPage({ viewport: { width: 760, height: 560 }, deviceScaleFactor: 2 });
  await desk.setContent(`<style>*{box-sizing:border-box}body{margin:0;height:100vh;display:flex;flex-direction:column;font:17px -apple-system,"Apple SD Gothic Neo",sans-serif;color:#1b2733;background:#fff}
    header{height:44px;display:flex;align-items:center;gap:8px;padding:0 16px;background:#e9edf1;border-bottom:1px solid #d2dae1;font-weight:600;font-size:15px}header i{width:13px;height:13px;border-radius:50%;background:#c3cdd6}header b{flex:1;text-align:center;margin-right:55px}
    #scroll{flex:1;overflow:hidden scroll;scrollbar-width:none}p{display:flex;align-items:center;gap:22px;margin:0;padding:16px 28px;border-bottom:1px solid #e6ebef}p i{width:128px;height:84px;border-radius:12px}p b{display:block;font-size:21px;margin-bottom:5px}span{color:#66747f}</style>
    <header><i></i><i></i><i></i><b>${title}</b></header><div id="scroll">${names.map((name, k) => `<p><i style="background:linear-gradient(${20 + ((k * 47) % 120)}deg,hsl(${(k * 53 + 95) % 360} 42% 72%) 45%,hsl(${(k * 53 + 60) % 360} 38% 55%) 46% 62%,hsl(${(k * 53 + 190) % 360} 50% 82%) 63%)"></i><span><b>${name}</b>${more((1.8 + ((k * 7) % 11) * 0.6).toFixed(1), 25 + ((k * 7) % 11) * 9)}</span></p>`).join('')}</div>`);
  const frames: string[] = [];
  for (let y = 0; y <= 1080; y += 90) {
    await desk.evaluate((top) => (document.getElementById('scroll')!.scrollTop = top), y);
    frames.push(`data:image/png;base64,${(await desk.screenshot()).toString('base64')}`);
  }
  await desk.close();
  const context = await browser.newContext({ viewport: { width: 1160, height: 630 }, deviceScaleFactor: 1.5, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(`http://localhost:${port}/?lang=${language}`);
  await page.evaluate(async (sources) => {
    const images = await Promise.all(sources.map(async (src) => Object.assign(new Image(), { src }).decode().then(() => Object.assign(new Image(), { src }))));
    await Promise.all(images.map((image) => image.decode()));
    MediaDevices.prototype.getDisplayMedia = async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: images[0].naturalWidth, height: images[0].naturalHeight });
      const pen = canvas.getContext('2d')!;
      images.forEach((image, k) => setTimeout(() => pen.drawImage(image, 0, 0), k * 120));
      pen.drawImage(images[0], 0, 0);
      return canvas.captureStream(30);
    };
  }, frames);
  await page.locator('.capture button').click();
  await page.waitForTimeout(frames.length * 120 + 1500);
  await page.screenshot({ path });
  await context.close();
}

const docs = join(root, 'docs');
for (const language of ['en', 'ko']) mkdirSync(join(docs, language), { recursive: true });
await Promise.all([
  ...(Object.keys(LANGUAGES) as Language[]).map(social),
  ...['en', 'ko'].flatMap((language) => [hero(language, join(docs, language, 'phones.png')), features(language, join(docs, language)), beside(language, join(docs, language, 'beside.png')), capture(language, join(docs, language, 'capture.png'))]),
]);
await browser.close();
await server.close();
