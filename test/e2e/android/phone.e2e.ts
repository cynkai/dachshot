import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Android, findAdb } from '../../../src/node/android.ts';
import { capture } from '../../../src/node/capture.ts';
import { readPng } from '../../../src/node/png.ts';
import { rowsOn, rowsPage } from '../../node/rows.ts';

const ROWS = 60;
/** What became of it can be looked at here. */
const OUT = 'test-results/android';

let server: Server;
let phone: Android;
const adb = (...args: string[]): string => execFileSync(findAdb(), args).toString();
const wait = (time: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, time));

beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  server = createServer((_, answer) => answer.setHeader('content-type', 'text/html').end(rowsPage(ROWS)));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  phone = await Android.connect();
});
afterAll(() => server.close());

it('photographs a list in an app, from the first row to the last one', async () => {
  const { port } = server.address() as AddressInfo;
  adb('reverse', `tcp:${port}`, `tcp:${port}`);
  adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', `http://localhost:${port}/`);
  await wait(5000);
  const long = await capture(phone);
  const png = await long.png();
  writeFileSync(`${OUT}/rows.png`, png);
  expect(rowsOn(readPng(png)).map(({ row }) => row)).toEqual([...Array(ROWS).keys()]);
  expect(long.isCertain).toBe(true);
});

it('photographs the settings, with a title that gets smaller, and goes back to the top first', async () => {
  adb('shell', 'am', 'start', '-W', '-a', 'android.settings.SETTINGS');
  await wait(3000);
  await phone.look();
  await phone.scroll();
  const long = await capture(phone, { fromTop: true });
  writeFileSync(`${OUT}/settings.png`, await long.png());
  expect(long.isCertain).toBe(true);
  // It is not quite as long as two screens.
  expect(long.height / 2400).toBeGreaterThan(1.7);
  expect(long.height / 2400).toBeLessThan(2.2);
});
