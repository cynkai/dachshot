import { defineConfig } from 'vitest/config';

/** Runs against the finished build in dist/, in a real browser. */
export default defineConfig({
  test: {
    include: ['test/e2e/*.e2e.ts'],
    globalSetup: 'test/e2e/server.ts',
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
