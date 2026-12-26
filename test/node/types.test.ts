import type { Page } from 'playwright-core';
import { expect, test } from 'vitest';
import type * as told from '../../npm/index.d.ts';
import * as actual from '../../src/node/index.ts';

/** What other programs are told about this one is written by hand. TypeScript checks here that it is true. */
const { stitch, capture, capturePage, compare }: Pick<typeof told, 'stitch' | 'capture' | 'capturePage' | 'compare'> = actual;
const connect: (serial?: string) => Promise<Pick<told.Android, 'look' | 'scroll' | 'back'>> = actual.Android.connect;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const options: [Same<told.Options, actual.Options>, Same<told.CaptureOptions, actual.CaptureOptions>, Same<told.PageOptions, actual.PageOptions>, Same<told.OpenPageOptions, actual.OpenPageOptions>] = [true, true, true, true];
const others: [Same<told.Screen, actual.Screen>, Same<told.OpenPage, actual.OpenPage>, Same<told.Join, actual.Join>, Same<told.Change, actual.Change>, Same<told.Place, actual.Place>] = [true, true, true, true, true];
/** One of Playwright is a page that is already open. */
const isPage: Page extends told.OpenPage ? true : never = true;
const long: Same<told.LongImage, Pick<actual.LongImage, keyof actual.LongImage>> = true;
/** That its picture is a long one is checked with `compare`. */
const compared: Same<Omit<told.Comparison, 'picture'>, Omit<Pick<actual.Comparison, keyof actual.Comparison>, 'picture'>> = true;

test('there is nothing else than what is described', () => {
  expect(Object.keys(actual).sort()).toEqual(['Android', 'capture', 'capturePage', 'compare', 'stitch']);
  for (const one of [stitch, capture, capturePage, compare, connect]) expect(one).toBeTypeOf('function');
  expect([...options, ...others, long, compared, isPage]).not.toContain(false);
});
