import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { sep } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { type Language, LANGUAGES } from './src/app/language.ts';
import { folderOf, renderPage, renderSitemap } from './src/pages/pages.ts';

/**
 * What the finished page may do. `connect-src 'none'` is the important part: neither the page nor
 * its worker can send anything anywhere.
 */
const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  'media-src blob:',
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function policy(): Plugin {
  return {
    name: 'policy',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' }],
  };
}

/** Makes one page for every language. While developing, there is only the English one. */
function pages(): Plugin {
  return {
    name: 'pages',
    enforce: 'post',
    transformIndexHtml: { order: 'pre', handler: (html, { server }) => (server ? renderPage(html, 'en') : html) },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const template = bundle['index.html'];
        if (template?.type !== 'asset') throw new Error('There is no page to translate');
        const html = String(template.source);
        for (const code of Object.keys(LANGUAGES) as Language[]) {
          const source = renderPage(html, code);
          if (code === 'en') template.source = source;
          else this.emitFile({ type: 'asset', fileName: `${folderOf(code)}index.html`, source });
        }
        this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: renderSitemap() });
      },
    },
  };
}

/** Tells the service worker which files there are, so that it can keep all of them. */
function offline(): Plugin {
  return {
    name: 'offline',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const hash = createHash('sha256');
        const files = ['./'];
        for (const [name, item] of Object.entries(bundle).sort(([a], [b]) => a.localeCompare(b))) {
          if (name === 'sw.js' || name === 'sitemap.xml') continue;
          hash.update(name).update(item.type === 'chunk' ? item.code : item.source);
          if (name !== 'index.html') files.push(name.replace(/\/index\.html$/, '/'));
        }
        // A page that the worker does not know is answered with the app, so the example pages have to be in there as well.
        for (const path of readdirSync('public', { recursive: true, encoding: 'utf8' }).sort()) {
          const name = path.replaceAll(sep, '/');
          if (name.startsWith('social') || statSync(`public/${name}`).isDirectory()) continue;
          hash.update(name).update(readFileSync(`public/${name}`));
          files.push(name.replace(/\/index\.html$/, '/'));
        }
        const worker = bundle['sw.js'];
        if (worker?.type !== 'chunk' || worker.imports.length > 0) throw new Error('The service worker has to be one file of its own');
        worker.code = worker.code.replaceAll('__VERSION__', JSON.stringify(hash.digest('hex').slice(0, 12))).replaceAll('__FILES__', JSON.stringify(files));
      },
    },
  };
}

export default defineConfig({
  // Relative, so that the same build works at any address.
  base: './',
  plugins: [policy(), pages(), offline()],
  build: {
    target: ['chrome111', 'firefox121', 'safari16.4'],
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    rollupOptions: {
      input: { main: 'index.html', sw: 'src/offline/sw.ts' },
      output: { entryFileNames: (chunk) => (chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js') },
    },
  },
  worker: { format: 'iife' },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // They are done much sooner, unless the computer has a lot of other things to do.
    testTimeout: 30_000,
  },
});
