/** Compares an ordinary full-page screenshot with ours, on pages where it is easy to miss something: node bench/whole.ts */
import { launch, chromiumShell } from './browser.ts';
import { capturePage } from '../src/node/index.ts';
import { readPng } from '../src/node/png.ts';
import { PAGES, ROWS, servePages } from '../test/node/pages.ts';
import { rowsOn } from '../test/node/rows.ts';

process.env.CHROME_PATH ??= chromiumShell();
const { address, stop } = await servePages();
const browser = await launch();
/** How many of the rows are there, once and in their order. */
const count = (png: Uint8Array): string => {
  const rows = rowsOn(readPng(png)).map(({ row }) => row);
  return `${new Set(rows).size} of ${ROWS}${rows.length > new Set(rows).size ? `, ${rows.length - new Set(rows).size} of them twice` : ''}`;
};
const names = Object.keys(PAGES).filter((name) => !['short', 'members', 'wide', 'never'].includes(name));
await Promise.all(names.map(async (name) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(address(name), { waitUntil: 'networkidle' });
  // Whatever moves at the beginning has come to rest.
  await page.waitForTimeout(3000);
  const usual = count(await page.screenshot({ fullPage: true }));
  await page.close();
  console.log(name.padEnd(12), usual.padEnd(28), count(await (await capturePage(address(name))).png()));
}));
await browser.close();
stop();
