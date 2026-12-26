import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import about from '../../../package.json' with { type: 'json' };
import { readPng } from '../../../src/node/png.ts';
import { ROWS, servePages } from '../../node/pages.ts';
import { picturesOn, rowsOn } from '../../node/rows.ts';

/** Where a release is. Here, the package that was just built stands in for it. */
const RELEASE = 'https://github.com/cynkai/dachshot/releases/latest/download/dachshot.tgz';
/** The command that was just built. */
const BUILT = `node ${join(process.cwd(), 'dist-npm/cli.js')}`;
const all = [...Array(ROWS).keys()];

// Some of the Macs on which this runs need more than a minute to install something.
vi.setConfig({ testTimeout: 240_000 });

const folder = mkdtempSync(join(tmpdir(), 'dachshot-package-'));
let address: (name: string) => string;
let stop: () => void;
let server: Server;
let release: string;

beforeAll(async () => {
  const name = execFileSync('npm', ['pack', '--silent', '--pack-destination', folder, './dist-npm']).toString().trim();
  const file = readFileSync(join(folder, name));
  server = createServer((request, answer) => (request.url === '/dachshot.tgz' ? answer.end(file) : answer.writeHead(404).end()));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  release = `http://127.0.0.1:${(server.address() as AddressInfo).port}/dachshot.tgz`;
  ({ address, stop } = await servePages());
});
afterAll(() => {
  stop();
  server.close();
  rmSync(folder, { recursive: true });
});

/** A line that somebody copies from one of our texts, as it is there except for the address. */
function lineOf(file: string, start: string): string {
  const line = readFileSync(file, 'utf8').split('\n').find((text) => text.startsWith(start));
  expect(line, `${start} in ${file}`).toContain(RELEASE);
  return line!.replace(RELEASE, release);
}

/** An empty folder with an npm that has never heard of us, and a way to run commands there. */
function somewhere(name: string): { path: string; run: (command: string) => Promise<string> } {
  const path = join(folder, name);
  mkdirSync(join(path, 'home'), { recursive: true });
  const env = { ...process.env, npm_config_cache: join(path, 'home/cache'), npm_config_prefix: join(path, 'home/global'), PATH: `${join(path, 'home/global/bin')}:${process.env.PATH}` };
  const run = (command: string): Promise<string> =>
    new Promise((resolve, reject) => {
      execFile('sh', ['-c', command], { cwd: path, env }, (error, stdout, stderr) => (error ? reject(new Error(`${error.message}\n${stdout}\n${stderr}`)) : resolve(stdout)));
    });
  return { path, run };
}

const rowsIn = (path: string, files: string[]): number[] => files.flatMap((file) => rowsOn(readPng(readFileSync(join(path, file)))).map(({ row }) => row));
const picturesIn = (path: string, file: string): number => picturesOn(readPng(readFileSync(join(path, file))));

// All other tests have a Chrome that was made for tests. This one can open something in a window that waits for somebody.
it('the Chrome of this computer does not wait for anybody', async () => {
  const { path, run } = somewhere('chrome');
  for (const [name, count] of [['prints', ROWS], ['leaves', 3], ['locked', 3]] as const) {
    await run(`${BUILT} ${address(name).replace('//', '//dog:bone@')} -o ${name}.png`);
    expect(rowsIn(path, [`${name}.png`]), name).toHaveLength(count);
  }
  // A Chrome that was made for tests shows what the site says to somebody without a password.
  expect(await run(`${BUILT} ${address('locked')}`).catch((error: Error) => error.message)).toMatch(/asks for a name and a password|answered with 401/);
});

it.each(['photos', 'cards'])('the Chrome of this computer has all pictures, also if they are large: %s', async (name) => {
  const { path, run } = somewhere(name);
  await run(`${BUILT} ${address(name)} -o page.png`);
  expect(picturesIn(path, 'page.png')).toBe(ROWS);
});

it('the Chrome of this computer shows a page in the same way every time, whatever moves on it', async () => {
  const { run } = somewhere('diff');
  expect(await run(`${BUILT} diff ${address('lively')} ${address('lively')}`)).toBe('Nothing has changed\n');
  expect(await run(`${BUILT} diff ${address('plain')} ${address('noticed')}`)).toMatch(/1 change\. Everything else is the same\n {2}1 {2}added {4}1,280 x 4\d at 0, 0\n$/);
});

describe.concurrent('what we say about installing it is true', () => {
  it.each(['README.md', 'README.ko.md'])('in %s', async (file) => {
    const { path, run } = somewhere(file);
    await run(lineOf(file, 'npm install -g'));
    expect(await run('dachshot --version')).toBe(`${about.version}\n`);
    expect(await run(`dachshot ${address('messenger')} -o page.png`)).toContain('Every join is certain');
    expect(rowsIn(path, ['page.png'])).toEqual(all);
  });

  it('in the skill for agents', async () => {
    const { path, run } = somewhere('skill');
    const skill = readFileSync('skills/dachshot/SKILL.md', 'utf8');
    const dachshot = lineOf('skills/dachshot/SKILL.md', 'npx');
    /** Does what it says in the first line that begins like this, but with one of our pages. */
    const follow = (start: string, name: string, more = ''): Promise<string> => {
      const line = skill.split('\n').find((text) => text.startsWith(start))!;
      return run(`${line.replace('dachshot', dachshot).replace('http://localhost:3000', address(name)).replaceAll('/tmp/', '')} ${more}`);
    };
    // The first thing that it tells an agent to do.
    const { files, certain } = JSON.parse(await follow('dachshot http://localhost:3000', 'virtual', '--phone'));
    expect(certain).toBe(true);
    expect(files.length).toBeGreaterThan(1);
    // A row that is cut in two would be there twice.
    expect(rowsIn(path, files)).toEqual(all);
    // And how it sees what it has changed.
    await follow('dachshot http://localhost:3000 -o /tmp/before.png', 'plain');
    expect(JSON.parse(await follow('dachshot diff', 'noticed'))).toMatchObject({ files: ['changes.png'], changed: true, certain: true, changes: [{ kind: 'added' }] });
  });

  // Puppeteer comes from the network, and it wants a real Chrome.
  it.skipIf(!process.env.CI)('in the skill, with the browser of somebody else', async () => {
    const { path, run } = somewhere('code');
    await run('npm init --yes');
    await run('npm install puppeteer-core@24');
    await run(lineOf('skills/dachshot/SKILL.md', 'npm install'));
    writeFileSync(join(path, 'shot.mjs'), `
      import { writeFile } from 'node:fs/promises';
      import { capturePage, compare, stitch } from 'dachshot';
      import puppeteer from 'puppeteer-core';
      const browser = await puppeteer.launch({ channel: 'chrome' });
      const page = await browser.newPage();
      await page.goto('${address('photos')}');
      await writeFile('photos.png', await (await capturePage(page)).png());
      await page.goto('${address('feed')}');
      const long = await capturePage(page);
      await writeFile('feed.png', await long.png());
      const { files } = JSON.parse(process.argv[2]);
      for (const [k, piece] of (await long.pieces(3)).entries()) await writeFile(files[k], piece);
      const again = await stitch(files);
      await page.evaluate(() => [...document.querySelectorAll('.row')].slice(0, 2).forEach((row) => row.remove()));
      const { changes } = await compare(long, await capturePage(page));
      console.log(JSON.stringify([long.isCertain, again.isApart, changes.map(({ kind }) => kind)]));
      await browser.close();
    `);
    const files = ['1.png', '2.png', '3.png'];
    expect(JSON.parse(await run(`node shot.mjs '${JSON.stringify({ files })}'`))).toEqual([true, true, ['removed']]);
    expect(picturesIn(path, 'photos.png')).toBe(ROWS);
    expect(rowsIn(path, ['feed.png'])).toEqual(all);
    expect(rowsIn(path, files)).toEqual(all);
  });
});
