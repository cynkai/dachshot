import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '../../src/app/language.ts';

describe.each(Object.entries(LANGUAGES))('the strings in %s', (code, { strings }) => {
  const texts = Object.entries(strings).map(([key, value]): [string, string] => [key, typeof value === 'function' ? (value as (...args: number[]) => string)(12, 34) : value]);

  it('are complete', () => {
    for (const [key, text] of texts) expect(text.trim(), key).not.toBe('');
  });

  it('show the numbers they are given', () => {
    for (const [key, value] of Object.entries(strings)) {
      if (typeof value !== 'function') continue;
      const text = (value as (...args: number[]) => string)(12, 34);
      expect(text, key).toContain('12');
      if (value.length > 1) expect(text, key).toContain('34');
    }
  });

  it.skipIf(code === 'en')('are translated', () => {
    const same = texts.filter(([key, text]) => text === (LANGUAGES.en.strings as Record<string, unknown>)[key]);
    expect(same).toEqual([]);
  });
});
