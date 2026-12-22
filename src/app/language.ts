import { en, type Strings } from './strings/en.ts';
import { ja } from './strings/ja.ts';
import { ko } from './strings/ko.ts';
import { zh } from './strings/zh.ts';

export const LANGUAGES = {
  en: { name: 'English', strings: en },
  ko: { name: '한국어', strings: ko },
  ja: { name: '日本語', strings: ja },
  zh: { name: '简体中文', strings: zh },
} satisfies Record<string, { name: string; strings: Strings }>;

export type Language = keyof typeof LANGUAGES;

const KEY = 'dachshot-language';

/** The strings of the current language. */
export let t: Strings = en;
export let language: Language = 'en';

export function useLanguage(next: Language): void {
  language = next;
  t = LANGUAGES[next].strings;
  document.documentElement.lang = next === 'zh' ? 'zh-Hans' : next;
}

/** Remembers a choice the user made. Private windows may refuse, which only means asking the browser again. */
export function chooseLanguage(next: Language): void {
  useLanguage(next);
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Nothing is lost but the memory of it.
  }
}

export function detectLanguage(): Language {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    // See above.
  }
  const wanted = [new URLSearchParams(location.search).get('lang'), saved, ...navigator.languages];
  for (const tag of wanted) {
    const code = tag?.toLowerCase().split('-')[0];
    if (code && code in LANGUAGES) return code as Language;
  }
  return 'en';
}
