/**
 * Thirty screenshots of one long page, in order and shuffled: node bench/many.ts [scenario,...] [seed] [count]
 * Every fourth page has two gaps. The others are saved as PNG, as JPEG, or like a messenger does it.
 */
import { Aligner } from '../src/core/layout.ts';
import { toStrip } from '../src/core/strip.ts';
import type { Strip } from '../src/core/types.ts';
import { launch } from './browser.ts';
import { readPng } from '../src/node/png.ts';
import { DEVICES, treat } from './render.ts';
import { buildPage, rng, SCENARIOS, type Scenario } from './screens.ts';

const [only = SCENARIOS.join(), seedText = '1', countText = '30'] = process.argv.slice(2);
const seed = Number(seedText);
const count = Number(countText);
const browser = await launch();
const total = { joins: 0, right: 0, silent: 0 };

for (const scenario of only.split(',') as Scenario[]) {
  const r = rng(seed * 7717 + SCENARIOS.indexOf(scenario));
  const treatment = (['png', 'jpeg', 'messenger', 'gap'] as const)[(seed + SCENARIOS.indexOf(scenario)) % 4];
  const device = DEVICES[Math.floor(r() * DEVICES.length)];
  const context = await browser.newContext({ viewport: { width: device.width, height: device.height }, deviceScaleFactor: device.dpr });
  const page = await context.newPage();
  await page.setContent(buildPage(scenario, seed + 9000, count / 4), { waitUntil: 'load' });
  const info = await page.evaluate(() => ({ top: document.getElementById('top')!.getBoundingClientRect().bottom, bottom: innerHeight - document.getElementById('bottom')!.getBoundingClientRect().top }));
  const clean = device.height - info.top - info.bottom;
  const gaps = treatment === 'gap' ? [Math.floor(count / 3), Math.floor(count / 1.5)] : [];
  const scale = treatment === 'messenger' ? 0.72 : 1;
  const shots: { at: number; strip: Strip }[] = [];
  let at = 40;
  for (let k = 0; k < count; k++) {
    if (k > 0) at += gaps.includes(k) ? clean * 1.2 : clean * (0.9 - r() * 0.5);
    const real = await page.evaluate(
      ([y, k, seed]) => {
        const scroll = document.getElementById('scroll')!;
        scroll.scrollTop = y;
        (window as unknown as { step(n: number, s: number): void }).step(k, seed);
        return scroll.scrollTop;
      },
      [Math.round(at * device.dpr) / device.dpr, k, seed],
    );
    let png = await page.screenshot({ type: 'png' });
    if (treatment === 'jpeg') png = await treat(page, png, 1, 0.72);
    if (treatment === 'messenger') png = await treat(page, png, scale, 0.8);
    shots.push({ at: real * device.dpr * scale, strip: toStrip(readPng(png)) });
    at = real;
  }
  await context.close();

  const shuffled = shots.map((shot) => ({ shot, key: r() })).sort((a, b) => a.key - b.key).map(({ shot }) => shot);
  for (const [name, list] of [['in order', shots], ['shuffled', shuffled]] as const) {
    const started = performance.now();
    const layout = new Aligner(list.map((s) => s.strip)).arrange();
    const seconds = (performance.now() - started) / 1000;
    const sorted = [...list].sort((a, b) => a.at - b.at);
    const after = new Map(sorted.map((s, k) => [s, sorted[k + 1]]));
    let right = 0;
    let silent = 0;
    for (const join of layout.joins) {
      const [upper, lower] = [list[join.upper], list[join.lower]];
      const real = lower.at - upper.at;
      const apart = real > (clean - 8) * device.dpr * scale;
      const good = after.get(upper) === lower && (join.confidence === 'none' ? apart : Math.abs(real - join.offset) <= 2.5);
      // Around a gap, nobody can know which part comes first.
      if (good || (join.confidence === 'none' && gaps.length > 0 && (after.get(upper)?.at ?? Infinity) - upper.at > clean * device.dpr * scale)) right++;
      else if (join.confidence === 'exact') silent++;
    }
    total.joins += layout.joins.length;
    total.right += right;
    total.silent += silent;
    console.log(`${scenario.padEnd(15)} ${treatment.padEnd(10)} ${name}   joins ${right}/${layout.joins.length}   wrong without warning ${silent}   left out ${layout.duplicates.length}   ${seconds.toFixed(1)} s`);
  }
}
await browser.close();
console.log(`all   joins ${total.right}/${total.joins}   wrong without warning ${total.silent}`);
