/**
 * Measures how well profile pictures and names are found without anybody pointing at them, in chats
 * that look like those of common apps. node bench/people.ts [first] [last] [wide] [-v]
 * `wide` puts them on computers and tablets, beside a list of other chats.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { phoneWidth } from '../src/core/patch.ts';
import { People } from '../src/core/people.ts';
import type { Rect } from '../src/core/plan.ts';
import type { Pixels } from '../src/core/types.ts';
import { launch } from './browser.ts';
import { readPng } from './png-read.ts';
import { DEVICES, treat, WIDE } from './render.ts';
import { rng } from './screens.ts';

const STYLES = ['kakao', 'line', 'whatsapp', 'discord', 'wechat', 'x'] as const;
type Style = (typeof STYLES)[number];
const NAMES = ['지우', '민준', 'Mina', 'Nina', 'さくら', '田中', '李娜', 'Alexander', '김서연', 'Omar', 'Dana Lee', '박 부장'];
const WORDS = '네 좋아요 ok see you there 今日は 三時から 가는 중 lol 谢谢 等我 내일 봐요 sounds good すみません 회의 자료 확인 부탁드려요 where are you now'.split(' ');
const TREATMENTS = ['png', 'jpeg', 'messenger'] as const;

interface Spot extends Rect {
  kind: 'picture' | 'name' | 'text';
  who: string;
  whole: boolean;
}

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
  let last = -2;
  const rows = Array.from({ length: 46 }, () => {
    const who = style !== 'x' && style !== 'discord' && r() < 0.35 ? -1 : pick(people);
    const again = who === last && r() < 0.8;
    last = who;
    const words = `<p><span data-kind="text">${text()}</span>${style === 'whatsapp' ? `<u>${time()}</u>` : ''}</p>`;
    if (who === -1) return `<div class="row me">${style === 'whatsapp' ? '' : `<u>${time()}</u>`}${words}${style === 'wechat' ? face(people[0]) : ''}</div>`;
    if (again && style !== 'x' && style !== 'wechat') return `<div class="row more"><i class="none"></i><div>${words}</div></div>`;
    if (style === 'whatsapp') return `<div class="row">${face(who)}<div><p><b data-kind="name" style="color:hsl(${(who * 57) % 360} 60% 38%)">${NAMES[who]}</b><br><span data-kind="text">${text()}</span><u>${time()}</u></p></div></div>`;
    const beside = style === 'discord' ? ` <u>Today at ${time()}</u>` : style === 'x' ? ` <u>@user${who} · ${1 + Math.floor(r() * 23)}h</u>` : '';
    return `<div class="row">${face(who)}<div><div>${name(who)}${beside}</div>${words}${style === 'x' ? '<u class="act">♡ 12　💬 3　↗</u>' : ''}</div></div>`;
  });
  const doodle = encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="140" height="170"><g fill="none" stroke="#d3c6b4" stroke-width="2"><circle cx="28" cy="34" r="13"/><path d="M80 20l18 24-30 6zM20 110q20-34 44 0t40 4M100 90h24v18h-24z"/></g></svg>');
  const css: Record<Style, string> = {
    kakao: `body{background:#b2c7d9}i{width:40px;height:40px;border-radius:16px}b{font-size:12px;font-weight:400;color:#4c5a66}p{background:#fff;border-radius:14px;padding:8px 11px}.me p{background:#fee500}`,
    line: `body{background:#8cabd8}i{width:34px;height:34px;border-radius:50%}b{font-size:11px;font-weight:400;color:#33475f}p{background:#fff;border-radius:18px;padding:8px 13px}.me p{background:#8de055}`,
    whatsapp: `body{background:#efe7dd url("data:image/svg+xml,${doodle}")}i{width:30px;height:30px;border-radius:50%}b{font-size:13px;font-weight:600}p{background:#fff;border-radius:10px;padding:6px 9px;font-size:16px}.me p{background:#d9fdd3}`,
    discord: `body{background:#313338;color:#dbdee1}i{width:40px;height:40px;border-radius:50%}b{font-size:16px;font-weight:500;color:#f2f3f5}u{color:#949ba4}p{padding:0}`,
    wechat: `body{background:#ededed}i{width:40px;height:40px;border-radius:5px}b{font-size:12px;font-weight:400;color:#8a8a8a}p{background:#fff;border-radius:5px;padding:9px 11px;font-size:16px}.me p{background:#95ec69}`,
    x: `body{background:#fff}i{width:40px;height:40px;border-radius:50%}b{font-size:15px;font-weight:700}u{color:#536471;font-size:15px}p{padding:0}.row{border-bottom:1px solid #eff3f4;padding-bottom:10px}`,
  };
  return `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font:15px/1.35 -apple-system,system-ui,sans-serif;color:#16181b;padding:96px 0 90px}
    .row{display:flex;gap:${8 + Math.floor(r() * 3)}px;padding:0 12px;margin:0 0 ${7 + Math.floor(r() * 6)}px;align-items:flex-start}.me{justify-content:flex-end}
    i{flex:none;display:grid;place-items:center;color:#fff;font:600 17px system-ui}i.none{background:none;height:1px}
    p{margin:2px 0 0;max-width:250px;width:fit-content;overflow-wrap:anywhere}u{text-decoration:none;font-size:11px;opacity:.75;align-self:flex-end;margin:0 6px}.act{display:block;margin:6px 0 0}
    header,footer{position:fixed;left:0;right:0;background:#fafafa;z-index:2;color:#111}header{top:0;height:88px;border-bottom:1px solid #ddd;padding:54px 0 0;text-align:center;font-weight:600}footer{bottom:0;height:78px;border-top:1px solid #ddd;padding:16px 30px;color:#999}
    ${css[style]}</style><header>모임방 ${people.length + 1}</header>${rows.join('')}<footer>메시지</footer>`;
}

const covers = (hit: Rect, spot: Rect, share = 0.7): boolean => {
  const w = Math.min(hit.x + hit.w, spot.x + spot.w) - Math.max(hit.x, spot.x);
  const h = Math.min(hit.y + hit.h, spot.y + spot.h) - Math.max(hit.y, spot.y);
  return w > 0 && h > 0 && w * h >= spot.w * spot.h * share;
};

const [first = 1, last = 12] = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number);
const verbose = process.argv.includes('-v');
const wide = process.argv.includes('wide');
/** Width of the list beside the chat. */
const BESIDE = 280;
const jobs = STYLES.flatMap((style) => Array.from({ length: last - first + 1 }, (_, k) => ({ style, seed: first + k })));
const browser = await launch();
const total = new Map<string, { faces: number; found: number; names: number; named: number; stray: number; text: number; counted: number; chats: number; ms: number }>();
await Promise.all(
  Array.from({ length: 5 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { style, seed } = job;
      const devices = wide ? WIDE : DEVICES;
      const device = devices[(seed + style.length) % devices.length];
      const treatment = TREATMENTS[seed % TREATMENTS.length];
      const context = await browser.newContext({ viewport: { width: device.width, height: device.height }, deviceScaleFactor: device.dpr });
      const page = await context.newPage();
      await page.setContent(chat(style, seed));
      if (wide) {
        await page.addStyleTag({ content: `body{padding-left:${BESIDE}px}header,footer{left:${BESIDE}px}aside{position:fixed;left:0;top:0;bottom:0;width:${BESIDE - 1}px;background:#f4f5f7;border-right:1px solid #ddd;color:#222}aside div{display:flex;gap:10px;padding:10px}aside s{width:40px;height:40px;border-radius:50%;background:#7a9}.row{padding:0 16px}` });
        await page.evaluate((names) => document.body.insertAdjacentHTML('beforeend', `<aside>${names.map((n) => `<div><s></s><div>${n}</div></div>`).join('')}</aside>`), NAMES);
      }
      const real: Spot[][] = [];
      const pictures: Buffer[] = [];
      const images: Pixels[] = [];
      let phone = 0;
      let ms = 0;
      for (let shot = 0; shot < 3; shot++) {
        const spots = (await page.evaluate((y) => {
          scrollTo(0, y);
          return [...document.querySelectorAll<HTMLElement>('[data-kind]')].flatMap((e) => {
            const range = document.createRange();
            range.selectNodeContents(e);
            const boxes = e.dataset.kind === 'picture' ? [e.getBoundingClientRect()] : [...range.getClientRects()];
            return boxes.map((b) => ({ kind: e.dataset.kind, who: e.dataset.who, x: b.x, y: b.y, w: b.width, h: b.height }));
          });
        }, shot * device.height * 0.62)) as Spot[];
        let png = await page.screenshot({ type: 'png' });
        if (treatment === 'jpeg') png = await treat(page, png, 1, 0.72);
        if (treatment === 'messenger') png = await treat(page, png, 0.72, 0.8);
        const full = readPng(png);
        const scale = full.width / device.width;
        const image = wide ? cropped(full, Math.round(BESIDE * scale)) : full;
        phone ||= phoneWidth(full);
        pictures.push(png);
        real.push(
          spots
            // Those that a bar covers in part may be hidden, but need not be.
            .map((s) => ({ ...s, whole: s.y >= 90 && s.y + s.h <= device.height - 80, x: (s.x - (wide ? BESIDE : 0)) * scale, y: s.y * scale, w: s.w * scale, h: s.h * scale }))
            .map((s) => (s.kind === 'picture' ? s : { ...s, y: s.y + s.h * 0.2, h: s.h * 0.6 })),
        );
        images.push(image);
      }
      const [top, bottom] = [88, 78].map((bar) => (bar * images[0].height) / device.height);
      const started = performance.now();
      const people = new People(phone);
      for (const image of images) people.look(image);
      images.forEach((image, k) => people.add(k, image, top, image.height - bottom));
      const groups = people.groups();
      ms += performance.now() - started;
      const t = total.get(style) ?? { faces: 0, found: 0, names: 0, named: 0, stray: 0, text: 0, counted: 0, chats: 0, ms: 0 };
      total.set(style, t);
      t.ms = Math.max(t.ms, ms / 3);
      const [faces, names] = [groups.flatMap((g) => g.faces), groups.flatMap((g) => g.names)];
      // Everybody of whom at least half a picture can be seen somewhere.
      const visible = real.flat().filter((s) => s.kind === 'picture' && s.y + s.h / 2 >= top && s.y + s.h / 2 <= images[0].height - bottom);
      const present = new Set(visible.map((s) => s.who)).size;
      t.chats++;
      const counted = groups.length === present;
      if (counted) t.counted++;
      const before = { ...t };
      real.forEach((spots, image) => {
        const here = (list: typeof faces): Rect[] => list.filter((p) => p.image === image).map((p) => p.rect);
        for (const s of spots.filter((spot) => spot.whole)) {
          if (s.kind === 'picture') (t.faces++, here(faces).some((h) => covers(h, s)) && t.found++);
          if (s.kind === 'name') (t.names++, here(names).some((h) => covers(h, s)) && t.named++);
          if (s.kind === 'text') here([...names, ...faces]).some((h) => covers(h, s, 0.3)) && t.text++;
        }
        for (const h of [...here(faces), ...here(names)]) if (!spots.some((s) => covers(s, h, 0.2) || covers(h, s, 0.3))) t.stray++;
      });
      if (verbose && (!counted || t.found - before.found < t.faces - before.faces || t.named - before.named < t.names - before.names || t.text > before.text || t.stray > before.stray)) {
        console.log(`${style}-${seed} ${treatment}: pictures ${t.found - before.found}/${t.faces - before.faces} names ${t.named - before.named}/${t.names - before.names} text ${t.text - before.text} other ${t.stray - before.stray} people ${groups.length}/${present}`);
        mkdirSync('bench/.out', { recursive: true });
        pictures.forEach((png, k) => writeFileSync(`bench/.out/people-${style}-${seed}-${k}.png`, png));
      }
      await context.close();
    }
  }),
);
await browser.close();

/** What is left of a screenshot without the columns at its left side. */
function cropped({ width, height, data }: Pixels, left: number): Pixels {
  const out = new Uint8ClampedArray((width - left) * height * 4);
  for (let y = 0; y < height; y++) out.set(data.subarray((y * width + left) * 4, (y + 1) * width * 4), y * (width - left) * 4);
  return { width: width - left, height, data: out };
}
for (const [style, t] of total) console.log(`${style.padEnd(10)} pictures found ${t.found}/${t.faces}   names found ${t.named}/${t.names}   messages hidden by mistake ${t.text}   other things hidden ${t.stray}   people counted right in ${t.counted}/${t.chats} chats   ${t.ms.toFixed(0)} ms per screenshot`);
