import type { Strings } from './strings/en.ts';

/** Every language has a page of its own, at an address that ends with its key. English is at the root. */
export const LANGUAGES = {
  en: { name: 'English', tag: 'en', load: () => import('./strings/en.ts').then((m) => m.en) },
  ko: { name: '한국어', tag: 'ko', load: () => import('./strings/ko.ts').then((m) => m.ko) },
  ja: { name: '日本語', tag: 'ja', load: () => import('./strings/ja.ts').then((m) => m.ja) },
  zh: { name: '简体中文', tag: 'zh-Hans', load: () => import('./strings/zh.ts').then((m) => m.zh) },
  'zh-hant': { name: '繁體中文', tag: 'zh-Hant', load: () => import('./strings/zh-hant.ts').then((m) => m.zhHant) },
  es: { name: 'Español', tag: 'es', load: () => import('./strings/es.ts').then((m) => m.es) },
  pt: { name: 'Português', tag: 'pt-BR', load: () => import('./strings/pt.ts').then((m) => m.pt) },
  fr: { name: 'Français', tag: 'fr', load: () => import('./strings/fr.ts').then((m) => m.fr) },
  de: { name: 'Deutsch', tag: 'de', load: () => import('./strings/de.ts').then((m) => m.de) },
} satisfies Record<string, { name: string; tag: string; load: () => Promise<Strings> }>;

export type Language = keyof typeof LANGUAGES;

const KEY = 'dachshot-language';

/** The strings of the current language. Only those are loaded. */
export let t: Strings;
export let language: Language = 'en';

export async function useLanguage(next: Language): Promise<void> {
  t = await LANGUAGES[next].load();
  language = next;
  document.documentElement.lang = LANGUAGES[next].tag;
}

/** The strings for screenshots that are below each other, or side by side. */
export function words(turned: boolean): Strings {
  return turned ? { ...t, ...t.sideways } : t;
}

/** Remembers a choice the user made. Private windows may refuse, which only means asking the browser again. */
export function rememberLanguage(next: Language): void {
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Nothing is lost but the memory of it.
  }
}

/** Finds the language for a tag such as `ko-KR` or `zh-TW`. */
export function languageFor(tag: string): Language | null {
  const [code, ...rest] = tag.toLowerCase().split('-');
  // Taiwan, Hong Kong and Macao write Chinese with traditional characters.
  if (code === 'zh' && rest.some((part) => ['hant', 'tw', 'hk', 'mo'].includes(part))) return 'zh-hant';
  return code in LANGUAGES ? (code as Language) : null;
}

/** What the address asks for, what was chosen before, or what the browser prefers. */
export function detectLanguage(): Language {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    // See above.
  }
  for (const tag of [new URLSearchParams(location.search).get('lang'), saved, ...navigator.languages]) {
    const found = tag ? languageFor(tag) : null;
    if (found) return found;
  }
  return 'en';
}
