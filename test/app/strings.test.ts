import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type Language, LANGUAGES, languageFor } from '../../src/app/language.ts';
import { PAGES, pictureOf, renderPage, renderSitemap } from '../../src/pages/pages.ts';

const all = await Promise.all((Object.keys(LANGUAGES) as Language[]).map(async (code) => ({ code, strings: await LANGUAGES[code].load() })));
const english = all.find(({ code }) => code === 'en')!.strings as unknown as Record<string, unknown>;

describe.each(all)('the strings in $code', ({ code, strings }) => {
  const { script, sideways, ...rest } = strings;
  const texts = [...Object.entries(rest), ...Object.entries(sideways).map(([key, value]) => [`sideways ${key}`, value] as const)].map(([key, value]): [string, string] => [key, typeof value === 'function' ? (value as (...args: number[]) => string)(12, 34) : value]);

  it('are complete', () => {
    for (const [key, text] of texts) expect(text.trim(), key).not.toBe('');
  });

  it('show the numbers they are given', () => {
    for (const [key, value] of Object.entries(rest)) {
      if (typeof value !== 'function') continue;
      const text = (value as (...args: number[]) => string)(12, 34);
      expect(text, key).toContain('12');
      if (value.length > 1) expect(text, key).toContain('34');
    }
  });

  it('tell the same story in the sample', () => {
    const { lines } = (english as { script: typeof script }).script;
    expect(script.lines.map(([who]) => who)).toEqual(lines.map(([who]) => who));
    expect(script.lines.map(([, text]) => text === '*')).toEqual(lines.map(([, text]) => text === '*'));
  });

  it.skipIf(code === 'en')('are translated', () => {
    const said = (key: string): unknown => (typeof english[key] === 'function' ? (english[key] as (...args: number[]) => string)(12, 34) : english[key]);
    // A few words are the same in more than one language.
    const same: Record<string, string[]> = { de: ['shot', 'format'], fr: ['size', 'format', 'images', 'pages'], pt: ['size'] };
    expect(texts.filter(([key, text]) => text === said(key)).map(([key]) => key)).toEqual(same[code] ?? []);
  });
});

describe('the pages', () => {
  const template = '<html lang="en"><head><link href="./icon.svg"><!-- head --></head><body><!-- guide --></body></html>';

  it.each(all)('in $code say as much as the English one', ({ code }) => {
    const { title, description, steps, answers } = PAGES[code];
    expect(steps).toHaveLength(PAGES.en.steps.length);
    expect(answers).toHaveLength(PAGES.en.answers.length);
    // Search engines cut off what is longer.
    expect(title.length).toBeLessThanOrEqual(70);
    expect(description.length).toBeLessThanOrEqual(200);
  });

  it.each(all)('in $code can be shared and found', ({ code }) => {
    const page = renderPage(template, code);
    const address = /rel="canonical" href="([^"]+)"/.exec(page)![1];
    expect(existsSync(`public/${pictureOf(code)}`)).toBe(true);
    expect(page).toContain(`<meta property="og:image" content="https://cynkai.github.io/dachshot/${pictureOf(code)}" />`);
    expect(JSON.parse(/<script type="application\/ld\+json">(.+?)<\/script>/.exec(page)![1])).toMatchObject({ '@type': 'WebApplication', url: address, description: PAGES[code].description });
    expect(renderSitemap()).toContain(`<loc>${address}</loc>`);
  });

  it('point to each other and to their files', () => {
    const page = renderPage(template, 'ko');
    expect(page).toContain('<html lang="ko">');
    expect(page).toContain('href="../icon.svg"');
    expect(page).toContain('<link rel="canonical" href="https://cynkai.github.io/dachshot/ko/" />');
    expect(page.match(/rel="alternate"/g)).toHaveLength(all.length + 1);
    expect(renderPage(template, 'en')).toContain('href="./icon.svg"');
  });
});

it('finds the language for what browsers say', () => {
  expect(['ko-KR', 'en', 'ja-JP', 'zh-CN', 'zh-Hans-SG', 'zh-TW', 'zh-Hant-HK', 'pt-PT', 'xx'].map(languageFor)).toEqual(['ko', 'en', 'ja', 'zh', 'zh', 'zh-hant', 'zh-hant', 'pt', null]);
});
