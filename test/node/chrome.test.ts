import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { downloaded, findChrome } from '../../src/node/chrome.ts';

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'dachshot-test-'));
});
afterEach(() => rmSync(folder, { recursive: true }));

function put(name: string): string {
  const file = join(folder, name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, '');
  return file;
}
const find = (): string | undefined => downloaded({ PLAYWRIGHT_BROWSERS_PATH: join(folder, 'playwright'), PUPPETEER_CACHE_DIR: join(folder, 'puppeteer') });

describe('a browser', () => {
  test('is where somebody says', () => {
    const file = put('chrome');
    expect(findChrome({ CHROME_PATH: file })).toBe(file);
    expect(() => findChrome({ CHROME_PATH: `${file}?` })).toThrow('There is nothing at CHROME_PATH');
  });

  test('can be one that was downloaded for tests, the newest one first', () => {
    expect(find()).toBeUndefined();
    const puppeteer = put('puppeteer/chrome/linux-131.0.6778.204/chrome-linux64/chrome');
    put('puppeteer/chrome/linux-99.0.1.2/chrome-linux64/chrome');
    put('puppeteer/chrome/linux-131.0.6778.204/chrome-linux64/chrome_crashpad_handler');
    expect(find()).toBe(puppeteer);
    put('playwright/chromium_headless_shell-999/chrome-linux/headless_shell');
    put('playwright/firefox-1500/firefox/firefox');
    const shell = put('playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell');
    expect(find()).toBe(shell);
    const app = put('playwright/chromium-1208/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
    rmSync(dirname(shell), { recursive: true });
    expect(find()).toBe(app);
    rmSync(join(folder, 'playwright/chromium-1208'), { recursive: true });
    const windows = put('playwright/chromium-1300/chrome-win64/chrome.exe');
    expect(find()).toBe(windows);
  });
});
