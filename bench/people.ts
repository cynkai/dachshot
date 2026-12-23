/**
 * Measures how well profile pictures and names are found without anybody pointing at them, in chats
 * that look like those of common apps. node bench/people.ts [first] [last] [wide] [others] [single] [-v]
 * `wide` puts them on computers and tablets, beside a list of other chats. `others` are looks that were
 * drawn when the search for names was finished. Please do not adjust anything to them: they show what
 * to expect from an app that nobody here has thought of. `single` uses only one of the three screenshots
 * of every chat.
 * The chats stay in bench/.data/people, which is not part of the repository, and `-v` names those in
 * which something is wrong.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMainThread, parentPort } from 'node:worker_threads';
import { phoneWidth } from '../src/core/patch.ts';
import { People } from '../src/core/people.ts';
import type { Rect } from '../src/core/plan.ts';
import { endOfBar, startOfBar, titleIn } from '../src/core/title.ts';
import type { Pixels } from '../src/core/types.ts';
import { launch } from './browser.ts';
import { readPng } from '../src/node/png.ts';
import { runPool } from './pool.ts';
import { DEVICES, treat, WIDE } from './render.ts';
import { rng } from './screens.ts';

const STYLES = ['kakao', 'line', 'whatsapp', 'discord', 'wechat', 'x', 'imessage', 'telegram', 'instagram', 'slack'] as const;
/** Comments below a video, a chat at work, a dark one with names in the bubbles, a forum, and a chat with a photo as wallpaper. */
const OTHERS = ['comments', 'work', 'night', 'forum', 'photo'] as const;
type Style = (typeof STYLES)[number] | (typeof OTHERS)[number];
const NAMES = ['지우', '민준', 'Mina', 'Nina', 'さくら', '田中', '李娜', 'Alexander', '김서연', 'Omar', 'Dana Lee', '박 부장'];
const WORDS = '네 좋아요 ok see you there 今日は 三時から 가는 중 lol 谢谢 等我 내일 봐요 sounds good すみません 회의 자료 확인 부탁드려요 where are you now'.split(' ');
const TREATMENTS = ['png', 'jpeg', 'messenger'] as const;

interface Spot extends Rect {
  kind: 'picture' | 'name' | 'text' | 'title';
  who: string;
  whole: boolean;
}

/** Three screenshots of one chat, and what is on them. */
interface Chat {
  style: Style;
  seed: number;
  treatment: (typeof TREATMENTS)[number];
  spots: Spot[][];
  /** Width of the list beside the chat, in pixels of the screenshots. */
  beside: number;
  /** Heights of the bars above and below the chat. */
  top: number;
  bottom: number;
}

/**
 * Apps in which the picture stands beside the last of several messages in a row, and the name above
 * the first one. In others, both are at the same height.
 */
const APART: Style[] = ['imessage', 'telegram', 'instagram', 'night'];
/** Apps in which nobody has a side of their own. */
const ONE_SIDED: Style[] = ['x', 'discord', 'slack', 'comments', 'forum'];

function chat(style: Style, seed: number): string {
  const r = rng(seed * 6007 + style.length);
  const pick = <T>(list: T[]): T => list[Math.floor(r() * list.length)];
  const people = Array.from({ length: 2 + Math.floor(r() * 5) }, (_, k) => (k * 5 + seed) % NAMES.length);
  const photos = r() < 0.6;
  const picture = (who: number): string => {
    const q = rng(who * 7919 + seed);
    if (!photos) return `background:hsl(${Math.floor(q() * 360)} 50% 52%)`;
    const dots = Array.from({ length: 6 }, () => `radial-gradient(circle at ${q() * 100}% ${q() * 100}%, hsl(${q() * 360} 60% ${25 + q() * 60}%) ${8 + q() * 20}%, transparent ${30 + q() * 20}%)`);
    return `background:${dots.join(',')}, hsl(${q() * 360} 40% ${40 + q() * 40}%)`;
  };
  const face = (who: number): string => `<i data-kind="picture" data-who="${who}" style="${picture(who)}">${photos ? '' : NAMES[who][0]}</i>`;
  const text = (): string => Array.from({ length: 1 + Math.floor(r() * (r() < 0.3 ? 16 : 5)) }, () => pick(WORDS)).join(' ');
  const time = (): string => `${1 + Math.floor(r() * 12)}:${String(Math.floor(r() * 60)).padStart(2, '0')}`;
  const name = (who: number): string => `<b data-kind="name">${NAMES[who]}</b>`;
  /** Several messages in a row by one person. */
  const run = (): string => {
    const who = r() < 0.35 ? -1 : pick(people);
    const count = 1 + Math.floor(r() * (r() < 0.4 ? 4 : 1.6));
    const isInside = style === 'telegram' || style === 'night';
    const stamp = isInside ? ` <u>${time()}</u>` : '';
    const words = Array.from({ length: count }, (_, k) => `<p>${isInside && who >= 0 && k === 0 ? `<b data-kind="name" style="color:hsl(${(who * 57) % 360} 65% ${style === 'night' ? 70 : 42}%)">${NAMES[who]}</b><br>` : ''}<span data-kind="text">${text()}</span>${stamp}</p>`);
    const day = r() < 0.08 ? `<div class="day">Today ${time()}</div>` : '';
    if (who === -1) return `${day}<div class="row me"><div>${words.join('')}</div></div>`;
    return `${day}<div class="row apart">${face(who)}<div>${isInside ? '' : `<div class="over">${name(who)}</div>`}${words.join('')}</div></div>`;
  };
  let last = -2;
  const rows = APART.includes(style) ? Array.from({ length: 34 }, run) : Array.from({ length: 46 }, () => {
    const who = !ONE_SIDED.includes(style) && r() < 0.35 ? -1 : pick(people);
    const again = who === last && r() < 0.8;
    last = who;
    const words = `<p><span data-kind="text">${text()}</span>${style === 'whatsapp' ? `<u>${time()}</u>` : ''}</p>`;
    if (who === -1) return `<div class="row me">${style === 'whatsapp' ? '' : `<u>${time()}</u>`}${words}${style === 'wechat' ? face(people[0]) : ''}</div>`;
    if (again && !['x', 'wechat', 'comments', 'forum'].includes(style)) return `<div class="row more"><i class="none"></i><div>${words}</div></div>`;
    if (style === 'whatsapp') return `<div class="row">${face(who)}<div><p><b data-kind="name" style="color:hsl(${(who * 57) % 360} 60% 38%)">${NAMES[who]}</b><br><span data-kind="text">${text()}</span><u>${time()}</u></p></div></div>`;
    const beside = style === 'discord' ? ` <u>Today at ${time()}</u>` : style === 'slack' ? ` <u>${time()} PM</u>` : style === 'x' ? ` <u>@user${who} · ${1 + Math.floor(r() * 23)}h</u>` : style === 'comments' ? ` <u>· ${1 + Math.floor(r() * 11)} months ago</u>` : style === 'work' ? ` <u>${time()}</u>` : '';
    const below = style === 'x' ? '♡ 12　💬 3　↗' : style === 'comments' ? '👍 12　👎　💬 3' : style === 'forum' ? `${1 + Math.floor(r() * 23)}시간 전 · 답글쓰기` : '';
    return `<div class="row">${face(who)}<div><div>${name(who)}${beside}</div>${words}${below && `<u class="act">${below}</u>`}</div></div>`;
  });
  const doodle = encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="140" height="170"><g fill="none" stroke="#d3c6b4" stroke-width="2"><circle cx="28" cy="34" r="13"/><path d="M80 20l18 24-30 6zM20 110q20-34 44 0t40 4M100 90h24v18h-24z"/></g></svg>');
  const css: Record<Style, string> = {
    kakao: `body{background:#b2c7d9}i{width:40px;height:40px;border-radius:16px}b{font-size:12px;font-weight:400;color:#4c5a66}p{background:#fff;border-radius:14px;padding:8px 11px}.me p{background:#fee500}`,
    line: `body{background:#8cabd8}i{width:34px;height:34px;border-radius:50%}b{font-size:11px;font-weight:400;color:#33475f}p{background:#fff;border-radius:18px;padding:8px 13px}.me p{background:#8de055}`,
    whatsapp: `body{background:#efe7dd url("data:image/svg+xml,${doodle}")}i{width:30px;height:30px;border-radius:50%}b{font-size:13px;font-weight:600}p{background:#fff;border-radius:10px;padding:6px 9px;font-size:16px}.me p{background:#d9fdd3}`,
    discord: `body{background:#313338;color:#dbdee1}i{width:40px;height:40px;border-radius:50%}b{font-size:16px;font-weight:500;color:#f2f3f5}u{color:#949ba4}p{padding:0}`,
    wechat: `body{background:#ededed}i{width:40px;height:40px;border-radius:5px}b{font-size:12px;font-weight:400;color:#8a8a8a}p{background:#fff;border-radius:5px;padding:9px 11px;font-size:16px}.me p{background:#95ec69}`,
    imessage: `body{background:#fff}i{width:28px;height:28px;border-radius:50%}b{font-size:11px;font-weight:400;color:#8a8a8e}.over{padding-left:13px;margin-bottom:1px}p{background:#e9e9eb;border-radius:18px;padding:7px 13px;font-size:17px;line-height:1.3}.me p{background:#0b84fe;color:#fff}`,
    telegram: `body{background:#cfe0c8 url("data:image/svg+xml,${doodle}")}i{width:36px;height:36px;border-radius:50%}b{font-size:14px;font-weight:600}p{background:#fff;border-radius:16px;padding:6px 10px;font-size:16px}.me p{background:#e1fec6}`,
    instagram: `body{background:#fff}i{width:28px;height:28px;border-radius:50%}b{font-size:12px;font-weight:400;color:#737373}.over{padding-left:12px;margin-bottom:2px}p{background:#efefef;border-radius:20px;padding:8px 13px;font-size:15px}.me p{background:#7a3ff0;color:#fff}`,
    slack: `body{background:#fff}i{width:36px;height:36px;border-radius:8px}b{font-size:15px;font-weight:700;color:#1d1c1d}u{color:#616061;font-size:12px}p{padding:0;font-size:15px}`,
    x: `body{background:#fff}i{width:40px;height:40px;border-radius:50%}b{font-size:15px;font-weight:700}u{color:#536471;font-size:15px}p{padding:0}.row{border-bottom:1px solid #eff3f4;padding-bottom:10px}`,
    comments: `body{background:#fff}i{width:32px;height:32px;border-radius:50%}b{font-size:12.5px;font-weight:500;color:#606060}u{color:#606060;font-size:12.5px;opacity:1;margin:0}p{padding:0;font-size:14.5px;max-width:300px}.act{margin:8px 0 6px}`,
    work: `body{background:#f0f0f0}i{width:32px;height:32px;border-radius:50%;margin-top:18px}b{font-size:12px;font-weight:400;color:#616161}u{font-size:12px;color:#616161;opacity:1}p{background:#fff;border-radius:8px;padding:8px 12px}.me p{background:#dfe3fa}`,
    night: `body{background:#1b1b1d;color:#e9e9eb}i{width:28px;height:28px;border-radius:50%}b{font-size:13px;font-weight:600}p{background:#3a3a3d;border-radius:18px;padding:7px 12px;font-size:16px}.me p{background:#2c6bed;color:#fff}`,
    forum: `body{background:#fff}i{width:36px;height:36px;border-radius:50%}b{font-size:14px;font-weight:700}p{padding:0;font-size:15px;max-width:310px}.act{color:#8b95a1;font-size:12px}.row{border-bottom:1px solid #edf0f3;padding:4px 14px 12px}`,
    photo: `body{background:radial-gradient(circle at 78% 20%,#ffe9b8 0 7%,transparent 16%),linear-gradient(172deg,transparent 58%,#3d5a45 58.5% 70%,#2c4434 71%),linear-gradient(186deg,transparent 48%,#6d8791 48.5% 60%,transparent 61%),linear-gradient(#7fa6c9,#d9c3b0 62%,#5b7560) fixed;background-attachment:fixed}i{width:40px;height:40px;border-radius:16px}b{font-size:12px;font-weight:400;color:#fff;text-shadow:0 0 2px rgb(0 0 0/.55)}p{background:#fff;border-radius:14px;padding:8px 11px}.me p{background:#fee500}`,
  };
  const room = ['우리 가족', 'Weekend hike', '週末の会', '项目讨论组', '김서연', 'Dana Lee'][seed % 6];
  const icons = '<s style="right:14px">⌕　☰</s>';
  const bars: Record<Style, string> = {
    kakao: `<s style="left:12px">‹ 12</s><b data-kind="title">${room}</b> <small>${people.length + 1}</small>${icons}`,
    line: `<s style="left:12px">‹</s><div style="text-align:left;padding-left:40px"><b data-kind="title">${room}</b> <small>(${people.length + 1})</small></div>${icons}`,
    whatsapp: `<s style="left:10px">‹</s><i data-kind="picture" data-who="room" style="position:absolute;left:36px;top:50px;background:linear-gradient(135deg,#7ab,#357)"></i><div style="text-align:left;padding-left:78px;line-height:1.15;margin-top:-4px"><b data-kind="title">${room}</b><br><small data-kind="title">${people.slice(0, 3).map((who) => NAMES[who]).join(', ')}</small></div>${icons}`,
    discord: `<s style="left:14px">☰</s><div style="text-align:left;padding-left:44px"><b data-kind="title"># ${room}</b></div>${icons}`,
    wechat: `<s style="left:12px">‹</s><b data-kind="title">${room}(${people.length + 1})</b><s style="right:14px">···</s>`,
    imessage: `<s style="left:12px;color:#0b84fe">‹ 12</s><b data-kind="title" style="font-size:12px">${room} ›</b>`,
    telegram: `<s style="left:12px">‹ 12</s><div style="line-height:1.1;margin-top:-4px"><b data-kind="title">${room}</b><br><small data-kind="title">${people.length + 1} members, 2 online</small></div>`,
    instagram: `<s style="left:12px">‹</s><i data-kind="picture" data-who="room" style="position:absolute;left:40px;top:50px;background:linear-gradient(135deg,#f9a,#639)"></i><div style="text-align:left;padding-left:78px"><b data-kind="title">${room}</b></div>${icons}`,
    slack: `<s style="left:14px">‹</s><div style="text-align:left;padding-left:44px"><b data-kind="title"># ${room}</b></div>${icons}`,
    x: `<s style="left:14px">←</s><div style="text-align:left;padding-left:52px"><b data-kind="title">Post</b></div>`,
    comments: `<div style="text-align:left;padding-left:16px"><b data-kind="title">Comments</b></div><s style="right:14px">✕</s>`,
    work: `<s style="left:12px">‹</s><div style="line-height:1.1;margin-top:-4px"><b data-kind="title">${room}</b><br><small data-kind="title">${people.length + 1} people</small></div>`,
    night: `<s style="left:10px">‹</s><i data-kind="picture" data-who="room" style="position:absolute;left:36px;top:50px;background:linear-gradient(135deg,#87c,#246)"></i><div style="text-align:left;padding-left:76px"><b data-kind="title">${room}</b></div>${icons}`,
    forum: `<s style="left:14px">←</s><b data-kind="title">${room}</b>`,
    photo: `<s style="left:12px">‹ 12</s><b data-kind="title">${room}</b> <small>${people.length + 1}</small>${icons}`,
  };
  return `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font:15px/1.35 -apple-system,system-ui,sans-serif;color:#16181b;padding:96px 0 90px}
    .row{display:flex;gap:${8 + Math.floor(r() * 3)}px;padding:0 12px;margin:0 0 ${7 + Math.floor(r() * 6)}px;align-items:flex-start}.me{justify-content:flex-end}.apart{align-items:flex-end}.apart p+p,.me p+p{margin-top:3px}.me p{margin-left:auto}.day{text-align:center;font-size:11px;color:#8a8a8e;padding:6px}
    i{flex:none;display:grid;place-items:center;color:#fff;font:600 17px system-ui}i.none{background:none;height:1px}
    p{margin:2px 0 0;max-width:250px;width:fit-content;overflow-wrap:anywhere}u{text-decoration:none;font-size:11px;opacity:.75;align-self:flex-end;margin:0 6px}.act{display:block;margin:6px 0 0}
    header,footer{position:fixed;left:0;right:0;background:#fafafa;z-index:2;color:#111}header{top:0;height:88px;border-bottom:1px solid #ddd;padding:54px 0 0;text-align:center;font-weight:600;font-size:16px}header b{font-size:17px;font-weight:600;color:#111!important;text-shadow:none}header small{font-size:12px;font-weight:400;color:#777}header s{position:absolute;top:53px;text-decoration:none;font-weight:400}header em{position:absolute;top:15px;font-style:normal;font-size:14px}footer{bottom:0;height:78px;border-top:1px solid #ddd;padding:16px 30px;color:#999}
    ${css[style]}</style><header><em style="left:26px">9:41</em><em style="right:22px">▮▮▮ 87</em>${bars[style]}</header>${rows.join('')}<footer>메시지</footer>`;
}

/** Whether something covers a part of a spot at least. The space around the letters does not count. */
const covers = (hit: Rect, spot: Rect, share = 0.7): boolean => {
  const w = Math.min(hit.x + hit.w, spot.x + spot.w) - Math.max(hit.x, spot.x);
  const h = Math.min(hit.y + hit.h, spot.y + spot.h) - Math.max(hit.y, spot.y);
  return w > 0 && h > 0 && w * h >= spot.w * spot.h * share;
};
/** The part of a spot in which something is written. Every letter has a little space around it. */
function inkOf({ width, data }: Pixels, { x, y, w, h }: Rect): Rect {
  const [x0, x1, y0, y1] = [Math.max(0, Math.floor(x)), Math.min(width, Math.ceil(x + w)), Math.floor(y), Math.ceil(y + h)];
  const light = (col: number, row: number): number => (data[(row * width + col) * 4] + data[(row * width + col) * 4 + 1] * 2 + data[(row * width + col) * 4 + 2]) / 4;
  const values: number[] = [];
  for (let row = y0; row < y1; row++) for (let col = x0; col < x1; col++) values.push(light(col, row));
  const sorted = values.sort((a, b) => a - b);
  const [dark, bright, middle] = [sorted[Math.floor(sorted.length * 0.02)], sorted[Math.floor(sorted.length * 0.98)], sorted[sorted.length >> 1]];
  const isInk = (col: number): boolean => {
    for (let row = y0; row < y1; row++) if (Math.abs(light(col, row) - middle) > (bright - dark) * 0.45) return true;
    return false;
  };
  let [left, right] = [x0, x1 - 1];
  while (left < right && !isInk(left)) left++;
  while (right > left && !isInk(right)) right--;
  return { x: left, y, w: right - left + 1, h };
}

/** Width of the list beside the chat. */
const BESIDE = 280;
const root = join(import.meta.dirname, '.data', 'people');
const folder = (style: Style, seed: number, wide: boolean): string => join(root, `${wide ? 'wide-' : ''}${style}-${seed}`);

async function draw(jobs: { style: Style; seed: number }[], wide: boolean): Promise<void> {
  const missing = jobs.filter(({ style, seed }) => !existsSync(join(folder(style, seed, wide), 'chat.json')));
  if (missing.length === 0) return;
  const browser = await launch();
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let job = missing.shift(); job; job = missing.shift()) {
        const { style, seed } = job;
        const devices = wide ? WIDE : DEVICES;
        const device = devices[(seed + style.length) % devices.length];
        const treatment = TREATMENTS[seed % TREATMENTS.length];
        const context = await browser.newContext({ viewport: { width: device.width, height: device.height }, deviceScaleFactor: device.dpr });
        const page = await context.newPage();
        await page.setContent(chat(style, seed));
        if (wide) {
          await page.addStyleTag({ content: `body{padding-left:${BESIDE}px}header,footer{left:${BESIDE}px}header em{display:none}aside{position:fixed;left:0;top:0;bottom:0;width:${BESIDE - 1}px;background:#f4f5f7;border-right:1px solid #ddd;color:#222}aside div{display:flex;gap:10px;padding:10px}aside s{width:40px;height:40px;border-radius:50%;background:#7a9}.row{padding:0 16px}` });
          await page.evaluate((names) => document.body.insertAdjacentHTML('beforeend', `<aside>${names.map((n) => `<div><s></s><div>${n}</div></div>`).join('')}</aside>`), NAMES);
        }
        const dir = folder(style, seed, wide);
        mkdirSync(dir, { recursive: true });
        const spots: Spot[][] = [];
        let scale = device.dpr;
        for (let shot = 0; shot < 3; shot++) {
          const seen = (await page.evaluate((y) => {
            scrollTo(0, y);
            return [...document.querySelectorAll<HTMLElement>('[data-kind]')].flatMap((e) => {
              const range = document.createRange();
              range.selectNodeContents(e);
              const boxes = e.dataset.kind === 'picture' ? [e.getBoundingClientRect()] : [...range.getClientRects()];
              return boxes.map((b) => ({ kind: e.dataset.kind, who: e.dataset.who, x: b.x, y: b.y, w: b.width, h: b.height, fixed: e.closest('header') !== null }));
            });
          }, shot * device.height * 0.62)) as (Spot & { fixed: boolean })[];
          let png = await page.screenshot({ type: 'png' });
          if (treatment === 'jpeg') png = await treat(page, png, 1, 0.72);
          if (treatment === 'messenger') png = await treat(page, png, 0.72, 0.8);
          writeFileSync(join(dir, `${shot}.png`), png);
          scale = png.readUInt32BE(16) / device.width;
          spots.push(
            seen
              // Those that a bar covers in part may be hidden, but need not be.
              .map(({ fixed, ...s }) => ({ ...s, whole: fixed || (s.y >= 90 && s.y + s.h <= device.height - 80), x: (s.x - (wide ? BESIDE : 0)) * scale, y: s.y * scale, w: s.w * scale, h: s.h * scale }))
              .map((s) => (s.kind === 'picture' ? s : { ...s, y: s.y + s.h * 0.2, h: s.h * 0.6 })),
          );
        }
        const told: Chat = { style, seed, treatment, spots, beside: wide ? Math.round(BESIDE * scale) : 0, top: 88 * scale, bottom: 78 * scale };
        writeFileSync(join(dir, 'chat.json'), JSON.stringify(told));
        await context.close();
      }
    }),
  );
  await browser.close();
}

const NOTHING = { faces: 0, found: 0, names: 0, named: 0, partly: 0, cut: 0, hidden: 0, titles: 0, titled: 0, buttons: 0, text: 0, stray: 0, counted: 0, chats: 0, ms: 0 };
type Counts = typeof NOTHING;

interface Job {
  dir: string;
  isSingle: boolean;
}

function evaluate({ dir, isSingle }: Job): { chat: Omit<Chat, 'spots'>; counts: Counts; missed: string[] } {
  const { spots, ...told } = JSON.parse(readFileSync(join(dir, 'chat.json'), 'utf8')) as Chat;
  const used = isSingle ? [1] : [0, 1, 2];
  const real = used.map((k) => spots[k]);
  const full = used.map((k) => readPng(readFileSync(join(dir, `${k}.png`))));
  const phone = phoneWidth(full[0]);
  const images = full.map((image) => (told.beside > 0 ? cropped(image, told.beside) : image));
  // Nothing tells where the bars of a single screenshot are, but a line.
  if (isSingle) Object.assign(told, { top: endOfBar(images[0], phone), bottom: 0 });
  const started = performance.now();
  const people = new People(phone);
  // The last message is on all three pages, if not on all three screens. So it tells how far each was scrolled.
  const last = real.map((spots) => spots[spots.length - 1].y);
  images.forEach((image, k) => people.look(image, told.top, image.height - told.bottom, last[0] - last[k]));
  const start = startOfBar(images[0], phone);
  if (isSingle && !people.isAnybodyBelow(images[0], start)) told.bottom = images[0].height - start;
  images.forEach((image, k) => people.add(k, image, told.top, image.height - told.bottom, last[0] - last[k]));
  const groups = people.groups();
  const t: Counts = { ...NOTHING, chats: 1, ms: (performance.now() - started) / 3 };
  const [faces, names] = [groups.flatMap((g) => g.faces), groups.flatMap((g) => g.names)];
  // Everybody of whom at least half a picture can be seen somewhere.
  const visible = real.flat().filter((s) => s.kind === 'picture' && s.who !== 'room' && s.y + s.h / 2 >= told.top && s.y + s.h / 2 <= images[0].height - told.bottom);
  if (groups.length === new Set(visible.map((s) => s.who)).size) t.counted++;
  const missed: string[] = [];
  const titles = images.map((image) => titleIn(image, told.top, phone));
  real.forEach((spots, image) => {
    // As in the app, whatever is hidden on one screenshot is hidden on all that show the same spot.
    const here = (list: typeof faces): Rect[] => list.map((p) => ({ ...p.rect, y: p.rect.y + last[image] - last[p.image] })).filter((r) => r.y + r.h > told.top && r.y < images[image].height - told.bottom);
    // Of names that a bar covers in part, those that can still be read.
    for (const s of spots.filter((spot) => spot.kind === 'name' && !spot.whole)) {
      const [y, end] = [Math.max(s.y, told.top), Math.min(s.y + s.h, images[image].height - told.bottom)];
      if (end - y < s.h * 0.35 || end - y > s.h * 0.999) continue;
      t.cut++;
      if (here(names).some((h) => h.x <= s.x + 3 && h.x + h.w >= s.x + s.w - 3 && h.y <= y + 2 && h.y + h.h >= end - 2)) t.hidden++;
      else missed.push(`cut name ${image}.png at ${Math.round(s.x)},${Math.round(s.y)}`);
    }
    for (const s of spots.filter((spot) => spot.whole)) {
      const miss = (what: string): void => void missed.push(`${what} ${image}.png at ${Math.round(s.x)},${Math.round(s.y)}`);
      if (s.kind === 'title' || s.who === 'room') {
        t.titles++;
        const ink = s.kind === 'title' ? inkOf(images[image], s) : s;
        if (titles[image].some((h) => h.x <= ink.x + 1 && h.x + h.w >= ink.x + ink.w - 1 && covers(h, ink, 0.9))) t.titled++;
        else miss(s.kind === 'title' ? 'title' : 'picture of the group');
      } else if (s.kind === 'picture') {
        t.faces++;
        if (here(faces).some((h) => covers(h, s))) t.found++;
        else miss('picture');
      }
      if (s.kind === 'name') {
        t.names++;
        // One letter that can still be read is one too many.
        const ink = inkOf(images[image], s);
        if (here(names).some((h) => h.x <= ink.x + 1 && h.x + h.w >= ink.x + ink.w - 1 && covers(h, ink, 0.9))) t.named++;
        else if (here(names).some((h) => covers(h, s, 0.2))) (t.partly++, miss('part of a name'));
        else miss('name');
      }
      if (s.kind === 'text' && here([...names, ...faces]).some((h) => covers(h, s, 0.3))) (t.text++, miss('message hidden'));
    }
    for (const h of titles[image]) if (!spots.some((s) => (s.kind === 'title' || s.who === 'room') && (covers(s, h, 0.2) || covers(h, s, 0.3)))) (t.buttons++, missed.push(`button hidden ${image}.png at ${Math.round(h.x)},${Math.round(h.y)} ${Math.round(h.w)}x${Math.round(h.h)}`));
    for (const h of [...here(faces), ...here(names)]) if (!spots.some((s) => covers(s, h, 0.2) || covers(h, s, 0.3))) t.stray++;
  });
  return { chat: told, counts: t, missed };
}

/** What is left of a screenshot without the columns at its left side. */
function cropped({ width, height, data }: Pixels, left: number): Pixels {
  const out = new Uint8ClampedArray((width - left) * height * 4);
  for (let y = 0; y < height; y++) out.set(data.subarray((y * width + left) * 4, (y + 1) * width * 4), y * (width - left) * 4);
  return { width: width - left, height, data: out };
}

if (isMainThread) {
  const [first = 1, last = 12] = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number);
  const wide = process.argv.includes('wide');
  const styles = process.argv.includes('others') ? OTHERS : STYLES;
  const jobs = styles.flatMap((style) => Array.from({ length: last - first + 1 }, (_, k) => ({ style, seed: first + k })));
  await draw(jobs, wide);
  const isSingle = process.argv.includes('single');
  const results = await runPool<Job, ReturnType<typeof evaluate>>(import.meta.filename, jobs.map(({ style, seed }) => ({ dir: folder(style, seed, wide), isSingle })));
  const sum = (list: typeof results): Counts => list.reduce((all, { counts }) => Object.fromEntries(Object.entries(all).map(([key, n]) => [key, key === 'ms' ? Math.max(n, counts.ms) : n + counts[key as keyof Counts]])) as Counts, NOTHING);
  const line = (name: string, t: Counts): void =>
    console.log(`${name.padEnd(9)} pictures ${t.found}/${t.faces}   names ${t.named}/${t.names}, ${t.partly} only in part, ${t.hidden}/${t.cut} cut by a bar   titles ${t.titled}/${t.titles}, ${t.buttons} buttons   messages hidden by mistake ${t.text}   other things ${t.stray}   people counted right in ${t.counted}/${t.chats}   ${t.ms.toFixed(0)} ms per screenshot`);
  for (const style of styles) line(style, sum(results.filter((r) => r.chat.style === style)));
  line('all', sum(results));
  if (process.argv.includes('-v')) for (const { chat: { style, seed, treatment }, missed } of results) if (missed.length > 0) console.log(`  ${style}-${seed} [${treatment}] ${missed.join('; ')}`);
} else {
  parentPort!.on('message', (job: Job) => parentPort!.postMessage(evaluate(job)));
}
