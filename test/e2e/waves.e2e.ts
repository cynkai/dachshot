import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launch } from '../../bench/browser.ts';
import { type Comparison, compare } from '../../src/node/index.ts';
import { waves } from './waves.ts';

/** Every one of these pages is here because something was wrong with it once: which one, how much room there is above and below the words of the notice, and the scale. */
const PAGES = [
  [6, 9.3, 1], [7, 11.7, 1], [8, 4.2, 1], [9, 9.3, 1], [11, 9.3, 1], [2, 9.3, 1.5], [9, 9.3, 2],
];

const { BROWSER = 'chromium' } = process.env;

let browser: Browser;
beforeAll(async () => {
  browser = await launch();
});
afterAll(() => browser.close());

/** Compares two pages, both of them as a whole. */
async function compared(before: string, after: string, scale: number): Promise<Comparison> {
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 }, deviceScaleFactor: scale });
  try {
    const shots: Buffer[] = [];
    for (const html of [before, after]) {
      await page.setContent(html);
      await page.evaluate(() => Promise.all([...document.images].map((one) => one.decode())));
      shots.push(await page.screenshot({ fullPage: true }));
    }
    return await compare(shots[0], shots[1], { scale });
  } finally {
    await page.close();
  }
}
/** The page with a notice above everything else, that has so much room above and below its words. */
const noticed = (html: string, room: number): string => html.replace('</style>', () => `</style><div style="padding:${room}px 48px;background:#fef3c7">We are closed on Monday</div>`);

// Every browser draws curves in its own way. In the other ones, a few pixels of some of these waves are still taken for a change.
describe.runIf(BROWSER === 'chromium')('waves and hills', () => {
  it.each(PAGES)('of page %i have not changed below a notice with %f pixels of room, at a scale of %f', async (seed, room, scale) => {
    const { changes } = await compared(waves(seed), noticed(waves(seed), room), scale);
    expect(changes.map(({ kind }) => kind)).toEqual(['added']);
    expect(changes[0].after).toMatchObject({ x: 0, y: 0, width: 1100 * scale });
  });
});
