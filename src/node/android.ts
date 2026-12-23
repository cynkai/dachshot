import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { Screen } from './capture.ts';

/** From where to where a finger goes, as a part of the screen, and how many milliseconds that takes. Faster, and the page would fly on by itself. */
const ON = { from: 0.72, to: 0.34, time: 800 };
const BACK = { from: 0.3, to: 0.8, time: 200 };

/** Finds adb where Android Studio and the package managers put it. */
export function findAdb(env = process.env): string {
  const sdks = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT, join(homedir(), 'Library/Android/sdk'), join(homedir(), 'Android/Sdk'), env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Android/Sdk')];
  const folders = [...(env.PATH ?? '').split(delimiter), ...sdks.map((sdk) => sdk && join(sdk, 'platform-tools'))].filter((folder) => folder);
  const found = folders.map((folder) => join(folder!, process.platform === 'win32' ? 'adb.exe' : 'adb')).find((file) => existsSync(file));
  if (!found) throw new Error('adb was not found. It comes with Android Studio, or by itself: https://developer.android.com/tools/releases/platform-tools');
  return found;
}

/** An Android phone that is connected to this computer, or an emulator. */
export class Android implements Screen {
  private readonly adb: string;
  private readonly serial: string;
  private size: { width: number; height: number } | null = null;

  private constructor(adb: string, serial: string) {
    this.adb = adb;
    this.serial = serial;
  }

  /** Without a serial number, there has to be exactly one. */
  static async connect(serial?: string, adb = findAdb()): Promise<Android> {
    const lines = (await run(adb, ['devices'])).toString().split('\n').map((line) => line.trim().split('\t')).filter((parts) => parts.length === 2);
    const ready = lines.filter(([, state]) => state === 'device').map(([name]) => name);
    if (serial) {
      if (ready.includes(serial)) return new Android(adb, serial);
      throw new Error(`There is no device ${serial}. Connected: ${ready.join(', ') || 'none'}`);
    }
    if (ready.length === 1) return new Android(adb, ready[0]);
    if (ready.length > 1) throw new Error(`There are several devices. Choose one with --device: ${ready.join(', ')}`);
    if (lines.some(([, state]) => state === 'unauthorized')) throw new Error('The phone does not trust this computer yet. Unlock it, and allow USB debugging');
    throw new Error('No Android device is connected. Turn on USB debugging in its developer options and plug it in, or start an emulator');
  }

  async look(): Promise<Uint8Array> {
    const file = pictureIn(await run(this.adb, ['-s', this.serial, 'exec-out', 'screencap', '-p']));
    const view = new DataView(file.buffer, file.byteOffset);
    this.size = { width: view.getUint32(16), height: view.getUint32(20) };
    return file;
  }

  scroll(): Promise<unknown> {
    return this.swipe(ON);
  }

  back(): Promise<unknown> {
    return this.swipe(BACK);
  }

  private async swipe({ from, to, time }: typeof ON): Promise<unknown> {
    if (!this.size) await this.look();
    const { width, height } = this.size!;
    const [x, y0, y1] = [width / 2, height * from, height * to].map((n) => String(Math.round(n)));
    return run(this.adb, ['-s', this.serial, 'shell', 'input', 'swipe', x, y0, x, y1, String(time)]);
  }
}

/** What a program has printed. Of phones with two screens, there is a warning before the picture. */
export function pictureIn(out: Buffer): Uint8Array {
  if (out[0] === 0xff && out[1] === 0xd8) return new Uint8Array(out);
  const start = out.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  if (start < 0) throw new Error(`That is not a screenshot: ${out.toString('latin1').slice(0, 200).trim() || 'nothing'}`);
  return new Uint8Array(out.subarray(start));
}

function run(program: string, args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(program, args, { encoding: 'buffer', maxBuffer: 1 << 28, windowsHide: true }, (error, stdout, stderr) => (error ? reject(new Error(stderr.toString().trim() || error.message)) : resolve(stdout)));
  });
}
