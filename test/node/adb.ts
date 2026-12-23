import { readFileSync, writeFileSync } from 'node:fs';
import { PngWriter } from '../../src/encode/png.ts';
import { page, screen } from '../pictures.ts';

/** Stands in for adb, and for a phone that shows a page. Where that is scrolled to is in the file PHONE. */
const [WIDTH, HEIGHT, END] = [390, 844, 1700];
const { PHONE = '', DEVICES = 'emulator-5554\tdevice' } = process.env;
const args = process.argv.slice(2);
const command = args.filter((arg, k) => arg !== '-s' && args[k - 1] !== '-s').join(' ');

if (command === 'devices') process.stdout.write(`List of devices attached\n${DEVICES.replaceAll(';', '\n')}\n\n`);
else if (command === 'exec-out screencap -p') {
  const { width, height, data } = screen(page(5, WIDTH, 4000), Number(readFileSync(PHONE, 'utf8')), HEIGHT, { top: 80, bottom: 60 });
  const writer = new PngWriter(width, height);
  await writer.write(new Uint8ClampedArray(data));
  // As phones with two screens do.
  process.stdout.write('[Warning] Multiple displays were found.\n');
  process.stdout.write(new Uint8Array(await (await writer.finish()).arrayBuffer()));
} else if (command.startsWith('shell input swipe ')) {
  const [, from, , to] = command.split(' ').slice(3).map(Number);
  writeFileSync(PHONE, String(Math.max(0, Math.min(END, Number(readFileSync(PHONE, 'utf8')) + from - to))));
} else {
  process.stderr.write(`adb: unknown command ${command}\n`);
  process.exitCode = 1;
}
