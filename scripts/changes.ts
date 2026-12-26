/** Draws the picture that shows what `dachshot diff` finds on the two demo pages: node scripts/changes.ts */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch } from '../bench/browser.ts';
import type { Pixels } from '../src/core/types.ts';
import { capturePage, compare, type LongImage } from '../src/node/index.ts';

const root = join(import.meta.dirname, '..');
const [WIDTH, SCALE] = [420, 2];
const TEXTS = {
  en: ['Compared pixel by pixel', 'One new line at the top has moved the rest', 'dachshot diff', (count: number) => `${count} changes. Everything else is the same`],
  ko: ['픽셀끼리 비교하면', '맨 위의 새 줄 하나에 전부 밀렸습니다', 'dachshot diff', (count: number) => `바뀐 곳 ${count}군데. 나머지는 그대로입니다`],
} as const;

/** The second picture in a pale grey, and red wherever the first one has another colour at the same place. */
function apart(before: Pixels, after: Pixels): Pixels {
  const data = new Uint8ClampedArray(after.data.length);
  for (let i = 0; i < data.length; i += 4) {
    const isSame = i < before.data.length && [0, 1, 2].every((k) => Math.abs(before.data[i + k] - after.data[i + k]) <= 8);
    const pale = 255 - (255 - (after.data[i] + after.data[i + 1] + after.data[i + 2]) / 3) * 0.15;
    data.set(isSame ? [pale, pale, pale, 255] : [235, 30, 45, 255], i);
  }
  return { width: after.width, height: after.height, data };
}

const browser = await launch();
const page = await browser.newPage({ viewport: { width: WIDTH, height: 900 }, deviceScaleFactor: SCALE });
const shots: LongImage[] = [];
for (const name of ['before', 'after']) {
  await page.goto(pathToFileURL(join(root, `public/demo/${name}/index.html`)).href);
  shots.push(await capturePage(page));
}
const found = await compare(shots[0], shots[1], { scale: SCALE });
console.log(found.changes.map(({ kind, before, after }) => `${kind} ${JSON.stringify(before)} > ${JSON.stringify(after)}`).join('\n'));
const picture = await found.picture();
const [plain, high] = [apart(await shots[0].pixels(), await shots[1].pixels()), picture.height];

const board = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1.4 });
await board.setContent(`<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0}main{display:flex;gap:30px;width:1400px;padding:26px 30px 30px;background:#eef2f6;color:#1b2733;font:500 19px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif}
h2{margin:0;font-size:25px;line-height:1.3}h2.code{font-family:ui-monospace,Menlo,monospace;font-size:23px;line-height:32.5px}p{margin:2px 0 14px;color:#51606f;white-space:nowrap}
div{overflow:hidden;border-radius:10px;box-shadow:0 0 0 1px #cdd7e1}img,canvas{display:block;width:100%}</style><main><section><h2></h2><p></p><div><canvas></canvas></div></section><section><h2 class="code"></h2><p></p><div><img alt=""></div></section></main>`);
for (const [language, [left, why, right, count]] of Object.entries(TEXTS)) {
  await board.evaluate(async ({ texts, rows, width, high, wide, data, src }) => {
    const [canvas, image] = [document.querySelector('canvas')!, document.querySelector('img')!];
    document.querySelectorAll('h2, p').forEach((one, k) => { one.textContent = texts[k]; });
    const free = 1400 - 60 - 30;
    const sections = document.querySelectorAll('section');
    sections[0].style.width = `${(free * width) / (width + wide)}px`;
    sections[1].style.width = `${(free * wide) / (width + wide)}px`;
    [canvas.width, canvas.height] = [width, high];
    const bytes = Uint8ClampedArray.from(atob(data), (one) => one.charCodeAt(0));
    canvas.getContext('2d')!.putImageData(new ImageData(bytes, width, rows), 0, 0);
    image.src = src;
    await image.decode();
  }, { texts: [left, why, right, count(found.changes.length)], rows: high, width: plain.width, high, wide: picture.width, data: Buffer.from(plain.data.buffer, 0, plain.width * high * 4).toString('base64'), src: `data:image/png;base64,${Buffer.from(await picture.png()).toString('base64')}` });
  await board.locator('main').screenshot({ path: join(root, 'docs', language, 'changes.png') });
}
await browser.close();
