/** Draws the icons in public/ from the logo: node scripts/icons.ts */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from '../bench/browser.ts';
import { LOGO } from '../src/app/dog.ts';

const target = join(import.meta.dirname, '../public');
const GROUND = '#dfe9f1';
const COLORS = { ear: '#5b2f1a', fur: '#8b5030', tan: '#dba36f', dark: '#24150e' };
const style = `<style>${Object.entries(COLORS).map(([name, color]) => `.${name}{fill:${color}}`).join('')}</style>`;
const logo = LOGO.replace('viewBox="0 0 64 64">', `viewBox="0 0 64 64">${style}`);

writeFileSync(join(target, 'icon.svg'), `${logo}\n`);

const browser = await launch();
const page = await browser.newPage();
const draw = async (name: string, size: number, share: number, corner: number): Promise<void> => {
  await page.setViewportSize({ width: size, height: size });
  const inner = Math.round(size * share);
  await page.setContent(`<body style="margin:0;display:grid;place-items:center;height:100vh"><div style="position:fixed;inset:0;background:${GROUND};border-radius:${corner * 100}%"></div>${logo.replace('<svg ', `<svg style="position:relative;width:${inner}px;height:${inner}px" `)}`);
  await page.screenshot({ path: join(target, name), omitBackground: true });
};
await draw('icon-192.png', 192, 0.8, 0.22);
await draw('icon-512.png', 512, 0.8, 0.22);
// Android cuts these into any shape, so everything important stays in the middle. iOS rounds them itself.
await draw('icon-maskable-512.png', 512, 0.6, 0);
await draw('apple-touch-icon.png', 180, 0.74, 0);
await browser.close();
