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

/** Fills the template with the texts of one language. Pages other than the English one are one folder further down. */
export function renderPage(template: string, code: Language): string {
  const { title, description, how, steps, questions, answers } = PAGES[code];
  const root = code === 'en' ? './' : '../';
  const address = SITE + folderOf(code);
  const head = [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}" />`,
    `<link rel="canonical" href="${address}" />`,
    ...CODES.map((other) => `<link rel="alternate" hreflang="${LANGUAGES[other].tag}" href="${SITE}${folderOf(other)}" />`),
    `<link rel="alternate" hreflang="x-default" href="${SITE}" />`,
    `<meta property="og:url" content="${address}" />`,
    `<meta property="og:title" content="${escape(title)}" />`,
    `<meta property="og:description" content="${escape(description)}" />`,
  ];
  const guide = [
    `<section class="guide" lang="${LANGUAGES[code].tag}">`,
    `<h2>${escape(how)}</h2>`,
    `<ol class="steps">${steps.map(([name, text]) => `<li><h3>${escape(name)}</h3><p>${escape(text)}</p></li>`).join('')}</ol>`,
    `<h2>${escape(questions)}</h2>`,
    ...answers.map(([question, answer]) => `<details><summary>${escape(question)}</summary><p>${escape(answer)}</p></details>`),
    `<nav>${CODES.map((other) => `<a href="${root}${folderOf(other)}${other === 'en' ? '?lang=en' : ''}" hreflang="${LANGUAGES[other].tag}" lang="${LANGUAGES[other].tag}">${LANGUAGES[other].name}</a>`).join('')}</nav>`,
    '</section>',
  ];
  return template
    .replace('<html lang="en">', `<html lang="${LANGUAGES[code].tag}">`)
    .replaceAll('"./', `"${root}`)
    .replace('<!-- head -->', head.join('\n    '))
    .replace('<!-- guide -->', guide.join('\n      '));
}
