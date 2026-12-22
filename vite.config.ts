import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative, so that the same build works at any address.
  base: './',
  build: {
    target: ['chrome100', 'firefox113', 'safari16.4'],
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
  },
  worker: { format: 'es' },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
