import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vite';
import about from './package.json' with { type: 'json' };

/** What a package needs besides the program. */
function rest(): Plugin {
  return {
    name: 'rest',
    generateBundle() {
      const { name, version, homepage, license } = about;
      const own = {
        name,
        version,
        description: 'One long picture of anything that scrolls: a pile of overlapping screenshots, a whole web page, or an Android app. And a diff that shows what has really changed on a page.',
        keywords: ['screenshot', 'scrolling-screenshot', 'long-screenshot', 'full-page-screenshot', 'stitch', 'webpage-screenshot', 'visual-regression', 'visual-diff', 'image-diff', 'screenshot-diff', 'android', 'adb', 'cli', 'ai-agents'],
        homepage,
        repository: { type: 'git', url: 'git+https://github.com/cynkai/dachshot.git' },
        bugs: 'https://github.com/cynkai/dachshot/issues',
        license,
        type: 'module',
        bin: { dachshot: 'cli.js' },
        exports: { '.': { types: './index.d.ts', default: './index.js' }, './package.json': './package.json' },
        types: './index.d.ts',
        engines: { node: '>=22' },
      };
      this.emitFile({ type: 'asset', fileName: 'package.json', source: `${JSON.stringify(own, null, 2)}\n` });
      for (const [fileName, from] of [['index.d.ts', 'npm/index.d.ts'], ['README.md', 'README.md'], ['LICENSE', 'LICENSE']]) this.emitFile({ type: 'asset', fileName, source: readFileSync(from) });
    },
  };
}

/** Builds the command and the library for Node. In a package, Node does not read TypeScript. */
export default defineConfig({
  publicDir: false,
  plugins: [rest()],
  build: {
    ssr: true,
    target: 'node22',
    outDir: 'dist-npm',
    emptyOutDir: true,
    rollupOptions: {
      input: { cli: 'src/node/cli.ts', index: 'src/node/index.ts' },
      output: { entryFileNames: '[name].js', chunkFileNames: 'dachshot.js' },
    },
  },
});
