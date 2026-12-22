/** Renders the benchmark screenshots: node bench/render.ts <split> <first seed> <last seed> [scenario,...] */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { launch } from './browser.ts';
import { buildPage, rng, SCENARIOS, type Scenario } from './screens.ts';

export const DEVICES = [
  { width: 390, height: 844, dpr: 3 },
  { width: 360, height: 780, dpr: 3 },
  { width: 402, height: 874, dpr: 3 },
  { width: 375, height: 667, dpr: 2 },
  { width: 412, height: 915, dpr: 2.625 },
];
export const TREATMENTS = ['png', 'jpeg', 'messenger', 'gap'] as const;

export interface Truth {
  scenario: Scenario;
  seed: number;
  treatment: (typeof TREATMENTS)[number];
  /** Top of each saved file in the full scrolled content, in pixels of the saved file. */
  positions: number[];
  /** Screen area covered by fixed bars, in pixels of the saved file. */
  top: number;
  bottom: number;
  height: number;
}

export async function treat(page: Page, png: Buffer, scale: number, quality: number): Promise<Buffer> {
  const out = await page.evaluate(
    async ([data, s, q]) => {
      const bytes = Uint8Array.from(atob(data as string), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes]));
      const c = new OffscreenCanvas(Math.round(bmp.width * (s as number)), Math.round(bmp.height * (s as number)));
      const g = c.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(bmp, 0, 0, c.width, c.height);
      const jpeg = await createImageBitmap(await c.convertToBlob({ type: 'image/jpeg', quality: q as number }));
      g.drawImage(jpeg, 0, 0);
      const buf = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
      let str = '';
      for (let i = 0; i < buf.length; i += 32768) str += String.fromCharCode(...buf.subarray(i, i + 32768));
      return btoa(str);
    },
    [png.toString('base64'), scale, quality] as const,
  );
  return Buffer.from(out, 'base64');
}

async function main(): Promise<void> {
  const [split = 'dev', a = '1', b = '4', only] = process.argv.slice(2);
  const root = join(import.meta.dirname, '.data', split);
  const jobs: { scenario: Scenario; seed: number }[] = [];
  for (const scenario of SCENARIOS) {
    if (only && !only.split(',').includes(scenario)) continue;
    for (let seed = Number(a); seed <= Number(b); seed++) jobs.push({ scenario, seed });
  }
  const browser = await launch();
  let shots = 0;
  const started = Date.now();

  const worker = async (): Promise<void> => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { scenario, seed } = job;
      const dir = join(root, `${scenario}-${seed}`);
      if (existsSync(join(dir, 'truth.json'))) continue;
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      const r = rng(seed * 31337 + SCENARIOS.indexOf(scenario));
      const device = DEVICES[Math.floor(r() * DEVICES.length)];
      const treatment = TREATMENTS[(seed + SCENARIOS.indexOf(scenario)) % TREATMENTS.length];
      const context = await browser.newContext({ viewport: { width: device.width, height: device.height }, deviceScaleFactor: device.dpr });
      const page = await context.newPage();
      await page.setContent(buildPage(scenario, seed), { waitUntil: 'load' });
      const info = await page.evaluate(() => {
        const s = document.getElementById('scroll')!;
        const top = document.getElementById('top')!.getBoundingClientRect();
        const bottom = document.getElementById('bottom')!.getBoundingClientRect();
        return { max: s.scrollHeight - s.clientHeight, top: top.bottom, bottom: innerHeight - bottom.top };
      });
      const clean = device.height - info.top - info.bottom;
      const count = 4 + Math.floor(r() * 2);
      const gapAt = treatment === 'gap' ? 1 + Math.floor(r() * (count - 1)) : -1;
      let pos = Math.min(info.max * 0.3, r() * 900);
      const raw: { pos: number; png: Buffer }[] = [];
      for (let i = 0; i < count; i++) {
        if (i > 0) pos += i === gapAt ? clean * (1.1 + r() * 0.4) : clean * (1 - (0.05 + r() * 0.5));
        const actual = await page.evaluate(
          ([p, n, s, bar]) => {
            const el = document.getElementById('scroll')!;
            el.scrollTop = p as number;
            (window as unknown as { step(n: number, s: number): void }).step(n as number, s as number);
            const b = document.getElementById('bar')!;
            b.style.display = bar ? 'block' : 'none';
            b.style.top = `${110 + ((p as number) / el.scrollHeight) * 560}px`;
            return el.scrollTop;
          },
          [Math.round(pos * device.dpr) / device.dpr, i, seed, r() < 0.5] as const,
        );
        pos = actual;
        raw.push({ pos: actual * device.dpr, png: await page.screenshot({ type: 'png' }) });
        shots++;
      }
      const scale = treatment === 'messenger' ? 0.72 : 1;
      for (const shot of raw) {
        if (treatment === 'jpeg') shot.png = await treat(page, shot.png, 1, 0.72);
        if (treatment === 'messenger') shot.png = await treat(page, shot.png, scale, 0.8);
      }
      if (treatment === 'gap') raw.sort(() => r() - 0.5);
      raw.forEach((shot, i) => writeFileSync(join(dir, `${i}.png`), shot.png));
      const truth: Truth = {
        scenario,
        seed,
        treatment,
        positions: raw.map((s) => s.pos * scale),
        top: info.top * device.dpr * scale,
        bottom: info.bottom * device.dpr * scale,
        height: Math.round(device.height * device.dpr * scale),
      };
      writeFileSync(join(dir, 'truth.json'), JSON.stringify(truth));
      await context.close();
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  await browser.close();
  console.log(`${shots} screenshots in ${((Date.now() - started) / 1000).toFixed(1)}s -> ${root}`);
}

if (process.argv[1] === import.meta.filename) await main();
