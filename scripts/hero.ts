/**
 * Draws the moving picture at the top of the README with the tool itself, and the still one that GitHub shows with a link
 * to the repository, once somebody has chosen it in the settings: node scripts/hero.ts
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch } from '../bench/browser.ts';
import { HEAD, PAW, REAR } from '../src/app/dog.ts';
import { FRONT, COLORS, REAR as PIXEL_REAR } from '../src/node/dog.ts';
import { capturePage } from '../src/node/index.ts';

const root = join(import.meta.dirname, '..');
const PAGE = pathToFileURL(join(root, 'public/demo/index.html')).href;
const COMMAND = 'dachshot https://cynkai.github.io/dachshot/demo/';
const WORDS = {
  en: { usual: 'An ordinary full-page screenshot', why: 'The chat scrolls inside of the page, so it ends after one screen.', about: 'A terminal in which a dog gets longer with every screenshot. Beside it, a very long dachshund holds a picture of a whole chat. Below, an ordinary full-page screenshot of the same page shows one screen of it.' },
  ko: { usual: '보통의 전체 페이지 캡처', why: '대화는 페이지 안에서 따로 스크롤되기 때문에 한 화면에서 끝납니다.', about: '터미널에서 스크린샷을 찍을 때마다 개가 길어진다. 그 옆에서는 아주 긴 닥스훈트가 대화 전체가 담긴 그림을 안고 있다. 아래에는 같은 페이지의 한 화면만 담긴 보통의 전체 페이지 캡처가 있다.' },
};

/* What becomes of the page */

const long = await capturePage(PAGE, { scale: 2 });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
await page.goto(PAGE);
const usual = await page.screenshot({ fullPage: true });
/** The same picture with another width, small enough to be a part of a drawing. */
const small = (png: Uint8Array, width: number): Promise<string> =>
  page.evaluate(async ([source, across]) => {
    const image = Object.assign(new Image(), { src: `data:image/png;base64,${source}` });
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: across, height: Math.round((image.naturalHeight * across) / image.naturalWidth) });
    const pen = canvas.getContext('2d')!;
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.86);
  }, [Buffer.from(png).toString('base64'), width] as const);
await page.goto('about:blank');
const [whole, one] = [await small(await long.png(), 660), await small(usual, 1040)];

/* When it happens, in seconds */

const SHOTS = long.order.length;
const TYPED = [0.7, 2.1];
const START = 2.5;
const PACE = 0.55;
const DONE = START + SHOTS * PACE + 0.5;
const END = DONE + 8.5;
const at = (time: number): string => `${((time / END) * 100).toFixed(2)}%`;

/* The long dog. Its measures are those of the app, where it is 400 pixels wide */

const DOG = { x: 806, y: 26, scale: 0.75 };
const INSET = 14;
const TOP = 186;
const across = 400 - 2 * INSET;
const tall = (across * long.height) / long.width;
const end = TOP + tall;
/** How much of the picture there is after that many screenshots. */
const seen = (k: number): number => (k === 0 ? 40 : tall * Math.min(1, (800 + ((long.height / 2 - 800) * (k - 1)) / (SHOTS - 1)) / (long.height / 2)));
const inner = (svg: string): string => svg.replace(/^<svg[^>]*>|<\/svg>$/g, '').replaceAll('\n', '');
const GROUND = '#dfe9f1';
const longDog = `<g transform="translate(${DOG.x} ${DOG.y}) scale(${DOG.scale})">
<path class="fur" d="M0 210a74 74 0 0 1 74-74h252a74 74 0 0 1 74 74V${end + 1}H0z"/>
<image href="${whole}" x="${INSET}" y="${TOP}" width="${across}" height="${tall.toFixed(1)}"/>
<g class="rear"><path fill="${GROUND}" d="M-40 ${end - 32}H${INSET}V${end}H${400 - INSET}V${end - 32}H470v1400H-40z"/>
<g transform="translate(24 ${end + 20}) scale(${352 / 240})">${inner(REAR)}</g>
<path class="fur" d="M0 ${end - 32}a62 62 0 0 0 62 62h276a62 62 0 0 0 62-62h-${INSET}v32H${INSET}v-32z"/></g>
<path fill="#d63a34" d="M132 141a68 34 0 0 0 136 0a68 20 0 0 1-136 0z"/><circle cx="200" cy="176" r="9" fill="#f3b62f"/>
<g transform="translate(-19 210) rotate(16 19 25)"><g transform="scale(${38 / 48})">${inner(PAW)}</g></g>
<g transform="translate(381 210) rotate(-16 19 25)"><g transform="scale(${38 / 48})">${inner(PAW)}</g></g>
<g transform="translate(84 0) scale(${232 / 240})">${inner(HEAD)}</g></g>`;

/* The terminal, with the dog that the command draws */

const TERMINAL = { x: 48, y: 48, width: 640, height: 318 };
const LEFT = TERMINAL.x + 28;
const CELL = 9;
const LETTER = 10.2;
const BODY = 36;
const pixels = (rows: string[], from: number): string => rows.flatMap((row, y) => [...row.matchAll(/([A-Z])\1*/g)].map((run) => `<path fill="rgb(${COLORS[run[1]][0].replaceAll(';', ' ')})" d="M${from + run.index * CELL} ${y * CELL}h${run[0].length * CELL}v${CELL}h-${run[0].length * CELL}z"/>`)).join('');
const front = (PIXEL_REAR[0].length + BODY) * CELL;
const line = (y: number, text: string, name = ''): string => `<text class="mono ${name}" x="${LEFT}" y="${y}" xml:space="preserve">${text}</text>`;
const label = (k: number): string => `Screenshot ${k + 1}`;
const result = [`dachshot.png  ${long.width / 2} x ${(long.height / 2).toLocaleString('en')}, from ${SHOTS} screenshots.`, 'Every join is certain'].map((text) => text.replace(/^(dachshot\.png {2})(\d)(\d{3})/, '$1$2,$3'));
const terminal = `<rect x="${TERMINAL.x}" y="${TERMINAL.y}" width="${TERMINAL.width}" height="${TERMINAL.height}" rx="16" fill="#17212b"/>
<g fill="#4d5e6c"><circle cx="${LEFT}" cy="74" r="6.500"/><circle cx="${LEFT + 21}" cy="74" r="6.500"/><circle cx="${LEFT + 42}" cy="74" r="6.500"/></g>
<text class="mono" x="${LEFT}" y="126"><tspan fill="#7fd3a5">$</tspan> ${COMMAND}</text>
<g clip-path="url(#terminal)"><g class="typed"><rect x="${LEFT + 2 * LETTER - 1}" y="106" width="${TERMINAL.width - 50}" height="30" fill="#17212b"/><rect x="${LEFT + 2 * LETTER}" y="109" width="${LETTER}" height="23" fill="#dbe5ec"/></g></g>
<g class="running"><g transform="translate(${LEFT} 158)">${pixels(PIXEL_REAR, 0)}<rect class="body" x="${PIXEL_REAR[0].length * CELL}" y="${3 * CELL}" width="${BODY * CELL}" height="${5 * CELL}" fill="rgb(${COLORS.B[0].replaceAll(';', ' ')})"/><g class="front">${pixels(FRONT, front)}</g></g>
${[...Array(SHOTS).keys()].map((k) => line(288, label(k), `label l${k}`)).join('')}</g>
<g class="done">${line(292, result[0])}${line(320, result[1], 'good')}</g>`;

const times = [...Array(SHOTS + 1).keys()].map((k) => START + k * PACE);
const styles = `
.fur{fill:#8b5030}.ear{fill:#5b2f1a}.tan{fill:#dba36f}.dark{fill:#24150e}.light{fill:#fff}.line{fill:none;stroke:#24150e;stroke-width:2.6;stroke-linecap:round}.tail{fill:none;stroke:#8b5030;stroke-width:13;stroke-linecap:round}
text{font-family:system-ui,-apple-system,"Segoe UI","Apple SD Gothic Neo","Noto Sans KR",sans-serif;fill:#1b2733}
.mono{font:17px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;fill:#dbe5ec;white-space:pre}.good{fill:#7fd3a5}
.typed,.label{opacity:0}.body{transform-box:fill-box;transform-origin:0 0}
@media (prefers-reduced-motion:no-preference){
.typed{opacity:1;animation:typed ${END}s infinite}.body,.front,.rear,.running,.done,.label{animation-duration:${END}s;animation-iteration-count:infinite}
.body{animation-name:body;animation-timing-function:steps(6)}.front{animation-name:front;animation-timing-function:steps(6)}.rear{animation-name:rear;animation-timing-function:cubic-bezier(.2,.9,.25,1)}
.running{animation-name:running;animation-timing-function:step-end}.done{animation-name:done;animation-timing-function:step-end}.label{animation-timing-function:step-end}
${[...Array(SHOTS).keys()].map((k) => `.l${k}{animation-name:l${k}}`).join('')}
@keyframes typed{0%,${at(TYPED[0])}{transform:none;opacity:1;animation-timing-function:steps(${COMMAND.length})}${at(TYPED[1])}{transform:translateX(${(COMMAND.length * LETTER).toFixed(1)}px);opacity:1;animation-timing-function:step-end}${at(START - 0.2)},100%{transform:translateX(${(COMMAND.length * LETTER).toFixed(1)}px);opacity:0}}
@keyframes running{0%{opacity:0}${at(START - 0.2)},100%{opacity:1}}
@keyframes done{0%{opacity:0}${at(DONE)},100%{opacity:1}}
@keyframes body{0%{transform:scaleX(${2 / BODY})}${times.map((time, k) => `${at(time)}{transform:scaleX(${((2 + ((BODY - 2) * k) / SHOTS) / BODY).toFixed(4)})}`).join('')}100%{transform:none}}
@keyframes front{0%{transform:translateX(${-(BODY - 2) * CELL}px)}${times.map((time, k) => `${at(time)}{transform:translateX(${(-(BODY - 2) * CELL * (1 - k / SHOTS)).toFixed(1)}px)}`).join('')}100%{transform:none}}
@keyframes rear{0%,${at(START)}{transform:translateY(${(seen(0) - tall).toFixed(1)}px)}${times.slice(1).map((time, k) => `${at(time)}{transform:translateY(${(seen(k + 1) - tall).toFixed(1)}px)}`).join('')}100%{transform:none}}
${times.slice(0, -1).map((time, k) => `@keyframes l${k}{0%{opacity:0}${at(time)}{opacity:1}${at(k === SHOTS - 1 ? DONE : times[k + 1])},100%{opacity:0}}`).join('\n')}
}`;

for (const [language, { usual: title, why, about }] of Object.entries(WORDS)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 940" width="1200" height="940" role="img" aria-label="${about}">
<style>${styles}</style>
<defs><clipPath id="terminal"><rect x="${TERMINAL.x}" y="${TERMINAL.y}" width="${TERMINAL.width}" height="${TERMINAL.height}"/></clipPath><clipPath id="round"><rect x="48" y="462" width="560" height="350" rx="14"/></clipPath></defs>
<rect width="1200" height="940" rx="28" fill="${GROUND}"/>
${terminal}
<text x="48" y="440" font-size="23" font-weight="700">${title}</text>
<rect x="46.500" y="460.500" width="563" height="353" rx="15.500" fill="#bfcedb"/><image href="${one}" x="48" y="462" width="560" height="350" clip-path="url(#round)"/>
<text x="48" y="848" font-size="18.500" style="fill:#4d5e6c">${why}</text>
${longDog}
</svg>
`;
  writeFileSync(join(root, 'docs', language, 'hero.svg'), svg);
  console.log(language, `${(svg.length / 1024).toFixed(0)} KB`);
}

/* The same dog and the same terminal on a still picture, where a small preview has to be enough */

const still = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 640" width="1280" height="640"><style>${styles.replace(/@media[^]*$/, '')}</style>
<rect width="1280" height="640" fill="${GROUND}"/>
<text x="64" y="138" font-size="92" font-weight="800" letter-spacing="-2.500">Dachshot</text>
<text x="67" y="196" font-size="33" font-weight="600">One long picture of anything that scrolls</text>
<g transform="translate(16 200)">${terminal.replace('clip-path="url(#terminal)"', '')}</g>
<g transform="translate(20 -6) scale(1.02)">${longDog}</g></svg>`;
await page.setViewportSize({ width: 1280, height: 640 });
await page.setContent(`<body style="margin:0">${still}`);
await page.evaluate(() => document.querySelector('image')!.decode());
writeFileSync(join(root, 'docs/social.png'), await page.screenshot());
await browser.close();
