import { execFile } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import about from '../../package.json' with { type: 'json' };
import { readJpeg } from '../../src/node/jpeg.ts';
import { readPng } from '../../src/node/png.ts';
import { fill, page, screen } from '../pictures.ts';
import { pngOf } from '../png.ts';

const [WIDTH, HEIGHT] = [390, 844];
const content = page(5, WIDTH, 9000);
const folder = mkdtempSync(join(tmpdir(), 'dachshot-cli-'));
const shots = join(folder, 'shots');
const here = join(folder, 'here');

/** Runs the command in an empty folder. */
function dachshot(args: string[], env: Record<string, string> = {}): Promise<{ code: number; out: string; error: string }> {
  return new Promise((done) => {
    execFile(process.execPath, [resolve('src/node/cli.ts'), ...args], { cwd: here, env: { ...process.env, ...env } }, (error, stdout, stderr) => done({ code: error ? Number(error.code) : 0, out: stdout, error: stderr }));
  });
}

beforeAll(async () => {
  mkdirSync(shots);
  // The way a shell sorts them, 10 and 11 come before 2.
  for (const [name, y] of [['1', 0], ['2', 480], ['10', 1000], ['11', 2200]] as const) writeFileSync(join(shots, `${name}.png`), await pngOf(screen(content, y, HEIGHT, { top: 80, bottom: 60 })));
});
beforeEach(() => {
  rmSync(here, { recursive: true, force: true });
  mkdirSync(here);
});
afterAll(() => rmSync(folder, { recursive: true }));

const shot = (name: string): string => join(shots, `${name}.png`);

describe.concurrent('says what it can do', () => {
  test('and which version it is', async () => {
    const [help, nothing, version] = await Promise.all([dachshot(['--help']), dachshot([]), dachshot(['-v'])]);
    expect(help).toMatchObject({ code: 0, error: '' });
    expect(help.out).toContain('dachshot android');
    // Fits into a terminal of the usual width.
    for (const line of help.out.split('\n')) expect(line.length).toBeLessThan(100);
    expect(nothing.out).toBe(help.out);
    expect(version.out).toBe(`${about.version}\n`);
  });

  test.each([
    [['nothing.png'], 'There is no nothing.png'],
    [['example.com'], 'If that is a web page: https://example.com'],
    [['--long'], "Unknown option '--long'"],
    [['.'], 'There are no PNGs or JPEGs in .'],
    [[resolve('README.md')], 'neither a PNG nor a JPEG'],
    [['a.png', '-o', 'x.gif'], 'has to end with .png, .jpg or .pdf'],
    [['a.png', '-o', 'nowhere/x.png'], 'There is no folder nowhere'],
    [['a.png', '-o', 'x.pdf', '--pieces'], 'cannot be saved in pieces'],
    [['https://a.example', 'https://b.example'], 'One web page at a time'],
    [['https://a.example', '--width', 'wide'], '--width needs a number, not wide'],
    [['https://a.example', '--cookie', 'session'], '--cookie needs a name and a value'],
    [['--look', 'true'], '--look and --scroll belong together'],
    [['diff'], 'A diff needs two pages, or pictures of them'],
    [['diff', 'before.png', 'http://localhost:3000'], 'There is no before.png'],
  ])('%j is a mistake', async (args, message) => {
    const { code, out, error } = await dachshot(args);
    expect([code, out]).toEqual([1, '']);
    expect(error).toContain(message);
    expect(error.trim().split('\n')).toHaveLength(1);
  });
});

test('joins files, and does not overwrite what nobody has named', async () => {
  const first = await dachshot([shot('10'), shot('2'), shot('1')]);
  expect(first).toEqual({ code: 0, out: 'dachshot.png  390 x 1,844, from 3 screenshots. Every join is certain\n', error: '' });
  expect(readPng(readFileSync(join(here, 'dachshot.png')))).toMatchObject({ width: WIDTH, height: 1844 });
  await dachshot([shot('1'), shot('2')]);
  expect(readdirSync(here).sort()).toEqual(['dachshot-2.png', 'dachshot.png']);
  await dachshot([shot('1'), shot('2'), '-o', 'dachshot.png']);
  expect(readPng(readFileSync(join(here, 'dachshot.png'))).height).toBe(1324);
});

test('takes a folder or a pattern, says what is missing, and fails if it should', async () => {
  const [all, pattern, twice] = await Promise.all([dachshot([shots, '--strict']), dachshot([join(shots, '1*.png'), '--no-marks', '-o', 'x.pdf']), dachshot([shot('1'), shot('2'), shot('1'), '-o', 'twice.png'])]);
  expect(all.code).toBe(2);
  expect(all.out).toMatch(/from 4 screenshots\nSomething is missing between 10\.png and 11\.png, at row 1,\d{3}\n$/);
  expect(pattern).toMatchObject({ code: 0, out: expect.stringContaining('x.pdf  390 x') });
  expect(existsSync(join(here, 'x.pdf'))).toBe(true);
  expect(twice.out).toMatch(/from 2 screenshots\. Every join is certain\nLeft out, because others show all of it: 1\.png\n$/);
});

test('tells programs what happened', async () => {
  const { out } = await dachshot([shots, '--json', '--pieces', '3', '-o', 'part.jpg']);
  const told = JSON.parse(out);
  expect(told).toMatchObject({ files: ['part-1.jpg', 'part-2.jpg', 'part-3.jpg'], width: WIDTH, direction: 'down', certain: false, order: ['1', '2', '10', '11'].map(shot) });
  expect(told.joins).toMatchObject([{ upper: shot('1'), lower: shot('2'), state: 'certain' }, { state: 'certain' }, { upper: shot('10'), lower: shot('11'), state: 'gap' }]);
  const heights = (told.files as string[]).map((file) => readJpeg(readFileSync(join(here, file))).height);
  expect(heights.reduce((sum, height) => sum + height)).toBe(told.height);
});

test('shows what has changed, and fails if it should', async () => {
  const other = readPng(readFileSync(shot('1')));
  fill(other, 0, 300, WIDTH, 40, [250, 200, 60]);
  writeFileSync(join(here, 'other.png'), await pngOf(other));
  const [found, strict, same] = [await dachshot(['diff', shot('1'), 'other.png']), await dachshot(['diff', shot('1'), 'other.png', '--strict']), await dachshot(['diff', shot('1'), shot('1'), '--strict'])];
  expect(found).toEqual({ code: 0, out: expect.stringMatching(/^changes\.png {2}796 x \d+, 1 change\. Everything else is the same\n {2}1 {2}changed {2}390 x 40 at 0, 300, before \d+ x \d+ at \d+, 300\n$/), error: '' });
  // Nothing is overwritten that nobody has named.
  expect(strict).toEqual({ code: 2, out: found.out.replace('changes', 'changes-2'), error: '' });
  expect(same).toEqual({ code: 0, out: 'Nothing has changed\n', error: '' });
  expect(readdirSync(here).sort()).toEqual(['changes-2.png', 'changes.png', 'other.png']);
});

describe('photographs what is on a phone', () => {
  const phone = join(folder, 'phone');
  const env = { PATH: `${join(folder, 'bin')}:${process.env.PATH}`, PHONE: phone };
  beforeAll(() => {
    mkdirSync(join(folder, 'bin'));
    writeFileSync(join(folder, 'bin', 'adb'), `#!${process.execPath}\nimport(${JSON.stringify(resolve('test/node/adb.ts'))});\n`);
    chmodSync(join(folder, 'bin', 'adb'), 0o755);
  });

  test('from the top to the end', { timeout: 60_000 }, async () => {
    writeFileSync(phone, '500');
    const { code, out, error } = await dachshot(['android', '--top'], env);
    expect([code, error]).toEqual([0, '']);
    expect(out).toMatch(/^dachshot\.png {2}390 x 2,544, from \d screenshots\. Every join is certain\n$/);
    const [seen, whole] = [readPng(readFileSync(join(here, 'dachshot.png'))), screen(page(5, WIDTH, 4000), 0, 2544, { top: 80, bottom: 60 })];
    expect(Buffer.compare(Buffer.from(seen.data), Buffer.from(whole.data))).toBe(0);
  });

  test('or as much of it as was asked for', { timeout: 60_000 }, async () => {
    writeFileSync(phone, '0');
    const { out } = await dachshot(['android', '--most', '2', '--json', '--device', 'emulator-5554'], env);
    expect(JSON.parse(out)).toMatchObject({ goesOn: true, order: ['screenshot 1', 'screenshot 2'] });
  });

  test.each([
    ['', 'No Android device is connected'],
    ['R58\tunauthorized', 'does not trust this computer yet'],
    ['R58\tdevice;emulator-5554\tdevice', 'There are several devices. Choose one with --device: R58, emulator-5554'],
  ])('and says what to do if that is not possible', async (devices, message) => {
    const { code, error } = await dachshot(['android'], { ...env, DEVICES: devices });
    expect([code, error]).toEqual([1, expect.stringContaining(message)]);
  });

  test('or on anything else, with two commands', { timeout: 60_000 }, async () => {
    writeFileSync(phone, '1200');
    const { code, out } = await dachshot(['--look', 'adb exec-out screencap -p', '--scroll', 'adb shell input swipe 200 600 200 250 500'], env);
    expect([code, out]).toEqual([0, 'dachshot.png  390 x 1,344, from 3 screenshots. Every join is certain\n']);
    // There are only a few rows left. Which screenshot shows them is nobody's business.
    writeFileSync(phone, '1697');
    const end = await dachshot(['--look', 'adb exec-out screencap -p', '--scroll', 'adb shell input swipe 200 600 200 250 500'], env);
    expect(end.out).toBe('dachshot-2.png  390 x 844, from 1 screenshot\n');
    const { error } = await dachshot(['--look', 'echo hello', '--scroll', 'true'], env);
    expect(error).toBe('That is not a screenshot: hello\n');
  });
});
