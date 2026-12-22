import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright-core';

/** Uses the Playwright browser for this version, or any Chromium that Playwright already downloaded. */
export async function launch(): Promise<Browser> {
  const expected = chromium.executablePath();
  if (existsSync(expected)) return chromium.launch();
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    join(homedir(), 'Library/Caches/ms-playwright'),
    join(homedir(), '.cache/ms-playwright'),
  ].filter((p): p is string => Boolean(p) && existsSync(p as string));
  for (const root of roots) {
    for (const dir of readdirSync(root).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse()) {
      for (const sub of readdirSync(join(root, dir))) {
        const file = join(root, dir, sub, 'chrome-headless-shell');
        if (existsSync(file)) return chromium.launch({ executablePath: file });
      }
    }
  }
  throw new Error('No Chromium found. Run: npx playwright-core install chromium-headless-shell');
}
