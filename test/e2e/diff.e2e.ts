import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { chromiumShell } from '../../bench/browser.ts';
import { capturePage, compare } from '../../src/node/index.ts';
import { readPng } from '../../src/node/png.ts';
import { servePages } from '../node/pages.ts';

const { BROWSER = 'chromium' } = process.env;
if (BROWSER === 'chromium') process.env.CHROME_PATH ??= chromiumShell();

let address: (name: string) => string;
let stop: () => void;
beforeAll(async () => {
  ({ address, stop } = await servePages());
});
afterAll(() => stop());

let here: string;
beforeEach(() => {
  here = mkdtempSync(join(tmpdir(), 'dachshot-diff-'));
});
afterEach(() => rmSync(here, { recursive: true }));

/** Runs the command in an empty folder. */
const dachshot = (...args: string[]): Promise<{ code: number; out: string; error: string }> =>
  new Promise((done) => {
    execFile(process.execPath, [resolve('src/node/cli.ts'), ...args], { cwd: here }, (error, out, message) => done({ code: error ? Number(error.code) : 0, out, error: message }));
  });

// The command brings its own way to talk to a browser, and only one kind of browser understands it.
describe.runIf(BROWSER === 'chromium')('dachshot diff', () => {
  it('shows what is new on a page, and nothing else', async () => {
    const { code, out, error } = await dachshot('diff', address('plain'), address('noticed'), '--strict');
    expect([code, error]).toEqual([2, '']);
    expect(out).toMatch(/^changes\.png {2}2,576 x \d+, 1 change\. Everything else is the same\n {2}1 {2}added {4}1,280 x 4\d at 0, 0\n$/);
    expect(readPng(readFileSync(join(here, 'changes.png'))).width).toBe(2576);
    // The other way round, it is gone.
    expect((await dachshot('diff', address('noticed'), address('plain'))).out).toContain('1  removed  1,280 x 4');
  });

  it.each([[[]], [['--phone']]])('shows on the pages of the README what the README says: %j', async (options) => {
    const [before, after] = ['before', 'after'].map((name) => resolve(`public/demo/${name}/index.html`));
    const { changes } = JSON.parse((await dachshot('diff', before, after, '--json', ...options)).out);
    // The new line at the top, the collar, the price, and the new row of the table.
    expect(changes.map(({ kind }: { kind: string }) => kind)).toEqual(['added', expect.stringMatching(/^(removed|changed)$/), 'changed', 'added']);
  });

  it('says so if nothing is different', async () => {
    expect(await dachshot('diff', address('docs'), address('docs'), '--strict')).toEqual({ code: 0, out: 'Nothing has changed\n', error: '' });
    expect(readdirSync(here)).toEqual([]);
  });

  it('leaves out what changes by itself', async () => {
    const { code, out } = await dachshot('diff', address('dice'), address('dice'), '--strict');
    expect(out).toMatch(/^Nothing has changed\nLeft out, because it changes by itself: \d+ x \d+ at .+\n$/);
    expect(code).toBe(0);
  });

  it.each([[['--phone', '--dark']], [['--width', '700', '--height', '500', '--scale', '2']]])('opens a page in the window of an earlier picture: %j', async (options) => {
    const write = (day: string): void => writeFileSync(join(here, 'page.html'), `<!doctype html><meta name="viewport" content="width=device-width"><style>:root{color-scheme:light dark}</style>${'<p>We are open</p>'.repeat(30)}<p>Closed on ${day}</p>`);
    write('Monday');
    await dachshot('page.html', ...options, '-o', 'before.png');
    expect((await dachshot('diff', 'before.png', 'page.html', '--strict')).out).toBe('Nothing has changed\n');
    write('Sunday');
    // It does not matter which of them is the picture.
    const told = JSON.parse((await dachshot('diff', 'page.html', 'before.png', '--json')).out);
    expect(told).toMatchObject({ files: ['changes.png'], changed: true, certain: true, changes: [{ kind: 'changed' }] });
  });

  it('says why nobody can be sure', async () => {
    const [members, nothing] = [await dachshot('diff', address('members'), address('members'), '--strict'), await dachshot('diff', address('plain'), 'http://127.0.0.1:9/')];
    expect(members.code).toBe(2);
    expect(members.out).toMatch(/^Nothing has changed\nThe site answered with 403, so this may be something else than the page\./);
    expect(nothing).toMatchObject({ code: 1, out: '' });
    expect(nothing.error).toContain('http://127.0.0.1:9/ could not be opened');
  });

  it('is there for programs as well', async () => {
    const [before, after, again] = await Promise.all([1, 2, 3].map(() => capturePage(address('dice'))));
    expect((await compare(before, after)).changes).not.toEqual([]);
    const { changes, unsteady } = await compare(before, after, { again });
    expect(changes).toEqual([]);
    expect(unsteady).not.toEqual([]);
  });
});
