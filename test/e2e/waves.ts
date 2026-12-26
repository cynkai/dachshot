import { hills } from '../../bench/pages.ts';

/** Four colours for a page. */
const PALETTES = [
  ['#eef2ff', '#6366f1', '#312e81', '#c7d2fe'],
  ['#fff7ed', '#fb923c', '#7c2d12', '#fed7aa'],
  ['#ecfdf5', '#34d399', '#064e3b', '#a7f3d0'],
  ['#fdf2f8', '#f472b6', '#831843', '#fbcfe8'],
];
/** Numbers between 0 and 1 that are the same every time. */
const random = (seed: number) => (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const WORDS = ['some', 'words', 'about', 'nothing', 'that', 'matters', 'here', 'and', 'more', 'of', 'them'];

/**
 * A page with waves between its parts and with pictures of hills, as many that sell something have them. Every seed gives another one.
 * Where a wave is flat, it looks quite different if it is only a fraction of a pixel further down.
 */
export function waves(seed: number): string {
  const rand = random(seed * 7919);
  const colors = PALETTES[seed % PALETTES.length];
  const words = (count: number): string => Array.from({ length: count }, () => WORDS[Math.floor(rand() * WORDS.length)]).join(' ');
  const wave = (height: number, color: string): string =>
    `<svg class="wave" viewBox="0 0 1440 120" preserveAspectRatio="none" style="height:${height}px"><path d="${hills(rand, 1440, 120, 1 + Math.floor(rand() * 4), 60, 20 + rand() * 35)}" fill="${color}"/></svg>`;
  const landscape = (width: number, height: number, styles: string): string => {
    const sun = `<circle cx="${width * (0.2 + rand() * 0.6)}" cy="${height * 0.3}" r="${height * 0.12}" fill="${colors[3]}"/>`;
    const chains = [0.45, 0.6, 0.78].map((at, k) => `<path d="${hills(rand, width, height, 1 + Math.floor(rand() * 3), height * at, height * (0.05 + rand() * 0.12))}" fill="${colors[k + 1]}"/>`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${colors[0]}"/>${sun}${chains}</svg>`;
    return `<img alt="" style="${styles}" src="data:image/svg+xml,${encodeURIComponent(svg)}">`;
  };
  const small = (styles: string): string => `<div>${landscape(400, 260, styles)}<h3>${words(2)}</h3><p>${words(12)}</p></div>`;
  return `<!doctype html><meta charset="utf-8"><title>Waves</title><style>body{margin:0;font:16px/1.6 Helvetica,Arial,sans-serif;color:#222}section{padding:31px 48px}
img,.wave{display:block;width:100%;height:auto}.strong{background:${colors[1]};color:#fff}.grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:21px}</style>
<section><h1>${words(4)}</h1><p>${words(40)}</p></section>${wave(60, colors[1])}<section class="strong"><h2>${words(3)}</h2><p>${words(30)}</p></section>
<section>${landscape(1000, 420, '')}<p>${words(25)}</p></section>${wave(80.5, colors[2])}
<section class="grid">${small('')}${small('height:171.5px;object-fit:cover')}${small('border-radius:12px')}</section>${wave(97.3, colors[1])}<section><p>${words(30)}</p></section>`;
}
