/** Compares an ordinary full-page screenshot with ours, on pages where it is easy to miss something: node bench/whole.ts */
import { launch, chromiumShell } from './browser.ts';
import { capturePage } from '../src/node/index.ts';
import { readPng } from '../src/node/png.ts';
import { PAGES, ROWS, servePages } from '../test/node/pages.ts';
import { picturesOn, rowsOn } from '../test/node/rows.ts';

process.env.CHROME_PATH ??= chromiumShell();
const { address, stop } = await servePages();
const browser = await launch();
/** How many of the rows are there, once and in their order. If each of them has a photograph, those count. */
const count = (name: string, png: Uint8Array): string => {
  if (name === 'photos') return `${Math.floor(picturesOn(readPng(png)))} of ${ROWS}`;
  const rows = rowsOn(readPng(png)).map(({ row }) => row);
  return `${new Set(rows).size} of ${ROWS}${rows.length > new Set(rows).size ? `, ${rows.length - new Set(rows).size} of them twice` : ''}`;
};
const others = ['short', 'members', 'gate', 'wide', 'never', 'menus', 'foreign', 'list', 'locked', 'prints', 'leaves', 'circle', 'renews', 'restless', 'carousel', 'book', 'history', 'log', 'gallery', 'shy', 'timid', 'begun', 'album', 'cards', 'ticker'];
const names = Object.keys(PAGES).filter((name) => !others.includes(name));
await Promise.all([1, 2, 3, 4, 5, 6].map(async () => {
  for (let name = names.shift(); name; name = names.shift()) await compare(name);
}));
await browser.close();
stop();

async function compare(name: string): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(address(name), { waitUntil: 'networkidle' });
  // Whatever moves at the beginning has come to rest.
  await page.waitForTimeout(3000);
  const usual = count(name, await page.screenshot({ fullPage: true }));
  await page.close();
  console.log(name.padEnd(12), usual.padEnd(28), count(name, await (await capturePage(address(name))).png()));
}
