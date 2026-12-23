import { SOURCE } from '../about.ts';
import { type Language, LANGUAGES } from '../app/language.ts';
import { de } from './de.ts';
import { en } from './en.ts';
import { es } from './es.ts';
import { fr } from './fr.ts';
import { ja } from './ja.ts';
import { ko } from './ko.ts';
import { pt } from './pt.ts';
import { zh } from './zh.ts';
import { zhHant } from './zh-hant.ts';

/** What stands around the app on the page of one language. Search engines read this too. */
export interface PageText {
  title: string;
  description: string;
  /** The small print of the picture that comes with a link. */
  promise: string;
  how: string;
  steps: [title: string, text: string][];
  questions: string;
  answers: [question: string, answer: string][];
}

export const PAGES: Record<Language, PageText> = { en, ko, ja, zh, 'zh-hant': zhHant, es, pt, fr, de };

const SITE = 'https://cynkai.github.io/dachshot/';
const CODES = Object.keys(LANGUAGES) as Language[];

/** The folder of a language, seen from the folder of the English page. */
export const folderOf = (code: Language): string => (code === 'en' ? '' : `${code}/`);

const escape = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

/** Where a text names the repository, one can go there. */
const withLink = (text: string): string => text.replace(SOURCE.replace('https://', ''), `<a href="${SOURCE}">$&</a>`);

/** The picture that messengers and other pages show with a link. */
export const pictureOf = (code: Language): string => (code === 'en' ? 'social.png' : `social-${code}.png`);

/** All pages, for search engines. */
export function renderSitemap(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${CODES.map((code) => `  <url><loc>${SITE}${folderOf(code)}</loc></url>\n`).join('')}</urlset>\n`;
}

/** Fills the template with the texts of one language. Pages other than the English one are one folder further down. */
export function renderPage(template: string, code: Language): string {
  const { title, description, how, steps, questions, answers } = PAGES[code];
  const root = code === 'en' ? './' : '../';
  const address = SITE + folderOf(code);
  const picture = SITE + pictureOf(code);
  const about = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'Dachshot',
    url: address,
    description,
    image: picture,
    inLanguage: LANGUAGES[code].tag,
    applicationCategory: 'MultimediaApplication',
    operatingSystem: 'Any',
    offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
    license: 'https://opensource.org/license/mit',
    sameAs: SOURCE,
  };
  const head = [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}" />`,
    `<link rel="canonical" href="${address}" />`,
    ...CODES.map((other) => `<link rel="alternate" hreflang="${LANGUAGES[other].tag}" href="${SITE}${folderOf(other)}" />`),
    `<link rel="alternate" hreflang="x-default" href="${SITE}" />`,
    `<meta property="og:url" content="${address}" />`,
    `<meta property="og:title" content="${escape(title)}" />`,
    `<meta property="og:description" content="${escape(description)}" />`,
    `<meta property="og:image" content="${picture}" />`,
    `<meta property="og:image:alt" content="${escape(title)}" />`,
    `<script type="application/ld+json">${JSON.stringify(about).replaceAll('<', '\\u003c')}</script>`,
  ];
  const guide = [
    `<section class="guide" lang="${LANGUAGES[code].tag}">`,
    `<h2>${escape(how)}</h2>`,
    `<ol class="steps">${steps.map(([name, text]) => `<li><h3>${escape(name)}</h3><p>${escape(text)}</p></li>`).join('')}</ol>`,
    `<h2>${escape(questions)}</h2>`,
    ...answers.map(([question, answer]) => `<details><summary>${escape(question)}</summary><p>${withLink(escape(answer))}</p></details>`),
    `<nav>${CODES.map((other) => `<a href="${root}${folderOf(other)}${other === 'en' ? '?lang=en' : ''}" hreflang="${LANGUAGES[other].tag}" lang="${LANGUAGES[other].tag}">${LANGUAGES[other].name}</a>`).join('')}</nav>`,
    '</section>',
  ];
  return template
    .replace('<html lang="en">', `<html lang="${LANGUAGES[code].tag}">`)
    .replaceAll('"./', `"${root}`)
    .replace('<!-- head -->', head.join('\n    '))
    .replace('<!-- guide -->', guide.join('\n      '));
}
