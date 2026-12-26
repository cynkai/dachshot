import { defineConfig } from 'vitest/config';

const { REAL, ANDROID, PACKAGE } = process.env;
const special = ANDROID ? 'android' : PACKAGE ? 'package' : REAL ? 'real' : null;

/**
 * Runs against the finished build in dist/, in a browser. With REAL=1, that is the Chrome that is installed on this computer,
 * with windows that can be seen. ANDROID=1 needs a phone or an emulator instead, and PACKAGE=1 the finished build in dist-npm/.
 */
export default defineConfig({
  test: {
    include: [`test/e2e/${special ?? '.'}/*.e2e.ts`],
    globalSetup: ANDROID || PACKAGE ? [] : 'test/e2e/server.ts',
    // Mostly, a few seconds are enough. But with a dozen pages side by side on a busy machine, WebKit takes its time, also to close,
    // and long pictures are compared there while others are photographed.
    testTimeout: 120_000,
    hookTimeout: 60_000,
  },
});
