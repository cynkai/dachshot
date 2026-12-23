import type { Page } from 'playwright-core';
import { expect, test } from 'vitest';
import type * as told from '../../npm/index.d.ts';
import * as actual from '../../src/node/index.ts';

/** What other programs are told about this one is written by hand. TypeScript checks here that it is true. */
const { stitch, capture, capturePage }: Pick<typeof told, 'stitch' | 'capture' | 'capturePage'> = actual;
const connect: (serial?: string) => Promise<Pick<told.Android, 'look' | 'scroll' | 'back'>> = actual.Android.connect;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const options: [Same<told.Options, actual.Options>, Same<told.CaptureOptions, actual.CaptureOptions>, Same<told.PageOptions, actual.PageOptions>, Same<told.OpenPageOptions, actual.OpenPageOptions>] = [true, true, true, true];
const others: [Same<told.Screen, actual.Screen>, Same<told.OpenPage, actual.OpenPage>, Same<told.Join, actual.Join>] = [true, true, true];
/** One of Playwright is a page that is already open. */
const isPage: Page extends told.OpenPage ? true : never = true;
const long: Same<told.LongImage, Pick<actual.LongImage, keyof actual.LongImage>> = true;

test('there is nothing else than what is described', () => {
  expect(Object.keys(actual).sort()).toEqual(['Android', 'capture', 'capturePage', 'stitch']);
  for (const one of [stitch, capture, capturePage, connect]) expect(one).toBeTypeOf('function');
  expect([...options, ...others, long, isPage]).not.toContain(false);
});
