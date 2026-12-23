import { defineConfig } from 'vitest/config';

/** Runs against the finished build in dist/, in a browser. With REAL=1, that is the Chrome that is installed on this computer, with windows that can be seen. */
export default defineConfig({
  test: {
    include: [process.env.REAL ? 'test/e2e/real/*.e2e.ts' : 'test/e2e/*.e2e.ts'],
    globalSetup: 'test/e2e/server.ts',
    // Mostly, a few seconds are enough. But with a dozen pages side by side on a busy machine, WebKit takes its time, also to close.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
