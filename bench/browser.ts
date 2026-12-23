import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { type Browser, chromium, firefox, webkit } from 'playwright-core';

/** Starts a browser without a window. BROWSER=firefox or BROWSER=webkit picks another one than Chromium. `without` takes away arguments that Chromium is usually started with. */
export async function launch(without: string[] = []): Promise<Browser> {
  if (process.env.BROWSER === 'firefox') return firefox.launch();
  if (process.env.BROWSER === 'webkit') return webkit.launch();
  return chromium.launch({ ignoreDefaultArgs: without }).catch((error: unknown) => {
    // Any Chromium that Playwright downloaded for another version does as well.
    const executablePath = chromiumShell();
    if (!executablePath) throw error;
    return chromium.launch({ executablePath, ignoreDefaultArgs: without });
  });
}

/** Where the newest Chromium without windows is that Playwright has downloaded. */
export function chromiumShell(): string | undefined {
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, join(homedir(), 'Library/Caches/ms-playwright'), join(homedir(), '.cache/ms-playwright')];
  for (const root of roots) {
    if (!root || !existsSync(root)) continue;
    for (const dir of readdirSync(root).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse()) {
      for (const sub of readdirSync(join(root, dir))) {
        const file = join(root, dir, sub, 'chrome-headless-shell');
        if (existsSync(file)) return file;
      }
    }
  }
}
