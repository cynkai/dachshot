/**
 * Measures "hide one, hide all": taps one name or profile picture in a group chat and checks which
 * others get hidden. The chats are full of names that look alike. node bench/hide.ts [first] [last] [wide]
 */
import type { Page } from 'playwright-core';
import { compare, findSame, makePatch, phoneWidth, pick, searchable } from '../src/core/patch.ts';
import type { Rect } from '../src/core/plan.ts';
import { launch } from './browser.ts';
import { readPng } from '../src/node/png.ts';
import { DEVICES, treat, WIDE } from './render.ts';
import { rng } from './screens.ts';

const FAMILIES = [
  ['김민수', '김민주', '김민지', '김만수', '박민수', '김민'],
  ['Mina', 'Nina', 'Mira', 'Minah', 'Mila', 'Tina'],
  ['田中', '中田', '田口', '由中', '山中', '山田'],
  ['李娜', '李那', '季娜', '李明', '李朋', '王明'],
];
const WORDS = '네 좋아요 ok see you there 今日は 三時から 가는 중 lol 谢谢 等我 내일 봐요 sounds good すみません'.split(' ');
const TREATMENTS = ['png', 'jpeg', 'messenger'] as const;

interface Spot extends Rect {
  kind: 'name' | 'picture';
  who: number;
}

function chat(seed: number): string {
  const r = rng(seed * 104729);
  const pickOne = <T>(list: T[]): T => list[Math.floor(r() * list.length)];
  const names = FAMILIES[seed % FAMILIES.length];
  const dark = r() < 0.35;
  const [ground, bubble, ink, faint] = dark
    ? ['#101214', '#2a2d31', '#eeeeee', pickOne(['#9aa0a6', '#c5c8cc'])]
    : [pickOne(['#ffffff', '#f2f3f5', '#b9ccdc']), pickOne(['#ffffff', '#eceff3']), '#17181a', pickOne(['#444b53', '#5f6770', '#1d1f22'])];
  const size = 11 + Math.floor(r() * 4);
  // Half of the chats have photos, the other half what most apps show without one: an initial on a plain colour.
  const initials = seed % 2 === 0;
  const looks = names.map((name, who) => ({ letter: name[0], color: `hsl(${[14, 200, 288, 140][(who + seed) % 4]} 50% ${dark ? 42 : 52}%)` }));
  const look = (who: number): number => (initials ? looks.findIndex((l) => l.letter === looks[who].letter && l.color === looks[who].color) : who);
  const picture = (who: number): string => {
    if (initials) return looks[who].color;
    const q = rng(who * 7919 + seed);
    const dots = Array.from({ length: 5 }, () => `radial-gradient(circle at ${q() * 100}% ${q() * 100}%, hsl(${q() * 360} 60% ${30 + q() * 50}%) ${10 + q() * 20}%, transparent ${30 + q() * 20}%)`);
    return `${dots.join(',')}, hsl(${q() * 360} 40% 55%)`;
  };
  const rows = Array.from({ length: 13 }, () => {
    const who = Math.floor(r() * names.length);
    const text = Array.from({ length: 1 + Math.floor(r() * 6) }, () => pickOne(WORDS)).join(' ');
    return `<div class="row"><i data-kind="picture" data-who="${look(who)}" style="background:${picture(who)}">${initials ? names[who][0] : ''}</i><div><span class="name" data-kind="name" data-who="${who}">${names[who]}</span><p>${text}</p></div></div>`;
  });
  return `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;background:${ground};color:${ink};font:15px/1.4 system-ui,sans-serif;overflow:hidden;padding-top:${(r() * 8).toFixed(2)}px}
    .row{display:flex;gap:8px;padding:0 10px;margin-bottom:${(9 + r() * 4).toFixed(2)}px} i{width:36px;height:36px;border-radius:${pickOne(['50%', '13px'])};flex:none;display:grid;place-items:center;color:#fff;font:600 16px system-ui}
    .name{font-size:${size}px;color:${faint};font-weight:${pickOne([400, 500, 600])}} p{margin:2px 0 0;background:${bubble};border-radius:14px;padding:7px 11px;width:fit-content;max-width:230px}
  </style>${rows.join('')}`;
}

function covers(hit: Rect, spot: Rect): boolean {
  const w = Math.min(hit.x + hit.w, spot.x + spot.w) - Math.max(hit.x, spot.x);
  const h = Math.min(hit.y + hit.h, spot.y + spot.h) - Math.max(hit.y, spot.y);
  return w > 0 && h > 0 && w * h >= spot.w * spot.h * 0.7;
}

async function main(): Promise<void> {
  const [first = 1, last = 60] = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number);
  const verbose = process.argv.includes('-v');
  const devices = process.argv.includes('wide') ? WIDE : DEVICES;
  const seeds = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const browser = await launch();
  const total = new Map<string, { taps: number; aimed: number; same: number; hidden: number; other: number; wrong: number; slowest: number }>();
  const work = async (): Promise<void> => {
    for (let seed = seeds.shift(); seed !== undefined; seed = seeds.shift()) {
      const device = devices[seed % devices.length];
      const treatment = TREATMENTS[seed % TREATMENTS.length];
      const context = await browser.newContext({ viewport: { width: device.width, height: device.height }, deviceScaleFactor: device.dpr });
      const page: Page = await context.newPage();
      await page.setContent(chat(seed));
      const spots = (await page.evaluate(
        () =>
          [...document.querySelectorAll<HTMLElement>('[data-kind]')].map((e) => {
            const range = document.createRange();
            range.selectNodeContents(e);
            const b = e.dataset.kind === 'name' ? range.getBoundingClientRect() : e.getBoundingClientRect();
            return { kind: e.dataset.kind, who: Number(e.dataset.who), x: b.x, y: b.y, w: b.width, h: b.height };
          }),
      )) as Spot[];
      let png = await page.screenshot({ type: 'png' });
      if (treatment === 'jpeg') png = await treat(page, png, 1, 0.72);
      if (treatment === 'messenger') png = await treat(page, png, 0.72, 0.8);
      await context.close();
      const image = readPng(png);
      const ready = searchable(image);
      const phone = phoneWidth(image);
      const scale = image.width / device.width;
      const real = spots
        .map((s) => ({ ...s, x: s.x * scale, y: s.y * scale, w: s.w * scale, h: s.h * scale }))
        // Text boxes include empty space above and below the letters.
        .map((s) => (s.kind === 'name' ? { ...s, y: s.y + s.h * 0.2, h: s.h * 0.6 } : s))
        .filter((s) => s.y >= 0 && s.y + s.h <= image.height);
      for (const kind of ['name', 'picture'] as const) {
        const all = real.filter((s) => s.kind === kind);
        for (const who of new Set(all.map((s) => s.who))) {
          const target = all.find((s) => s.who === who)!;
          const key = `${(kind === 'name' ? kind : seed % 2 === 0 ? 'initial' : 'photo').padEnd(8)} ${treatment}`;
          const t = total.get(key) ?? { taps: 0, aimed: 0, same: 0, hidden: 0, other: 0, wrong: 0, slowest: 0 };
          total.set(key, t);
          t.taps++;
          const rect = pick(image, target.x + target.w / 2, target.y + target.h / 2, phone);
          if (!rect || !covers(rect, target) || rect.w * rect.h > target.w * target.h * 3.6) {
            if (verbose) console.log(`seed ${seed} ${key}: aimed at ${JSON.stringify(target)} got ${JSON.stringify(rect)}`);
            continue;
          }
          t.aimed++;
          const patch = makePatch(image, rect);
          const started = performance.now();
          const hits = patch ? findSame(ready, patch) : [rect];
          t.slowest = Math.max(t.slowest, performance.now() - started);
          for (const s of all) {
            const hit = hits.some((h) => covers(h, s));
            if (s === target) continue;
            if (patch && process.env.DIST) {
              let best = 1;
              const at = { x: Math.round(s.x + rect.x - target.x), y: Math.round(s.y + rect.y - target.y) };
              for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                const px = at.x + dx - patch.inner.x, py = at.y + dy - patch.inner.y;
                if (px >= 0 && py >= 0 && px + patch.w <= image.width && py + patch.h <= image.height) best = Math.min(best, compare(ready, patch, px, py));
              }
              console.log(`D ${kind} ${treatment} ${s.who === who ? 'same' : 'other'} ${best.toFixed(3)} ${FAMILIES[seed % 4][who]} ${FAMILIES[seed % 4][s.who]}`);
            }
            if (s.who === who) {
              t.same++;
              if (hit) t.hidden++;
              else if (verbose) console.log(`seed ${seed} ${key}: missed one of ${FAMILIES[seed % 4][who]}, ${Math.round(s.y)} to ${Math.round(s.y + s.h)} of ${image.height} rows`);
            } else {
              t.other++;
              if (hit) t.wrong++;
              if (hit && verbose) console.log(`seed ${seed} ${key}: ${FAMILIES[seed % 4][who]} also hid ${FAMILIES[seed % 4][s.who]}`);
            }
          }
        }
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, work));
  await browser.close();
  for (const [key, t] of [...total].sort()) {
    console.log(`${key.padEnd(20)} tapped right ${t.aimed}/${t.taps}   same ones hidden ${t.hidden}/${t.same}   others hidden by mistake ${t.wrong}/${t.other}   slowest search ${t.slowest.toFixed(0)} ms`);
  }
}

await main();
