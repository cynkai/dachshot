import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join, parse } from 'node:path';
import { parseArgs } from 'node:util';
import about from '../../package.json' with { type: 'json' };
import type { PageOptions } from './page.ts';
import type { LongImage } from './stitch.ts';

export const { version } = about;
export const PAGE = 'https://cynkai.github.io/dachshot/';

export const HELP = `Dachshot ${version}. Many screenshots in, one long picture out. Nothing leaves this computer.

  dachshot *.png                 join screenshots that overlap, whatever their order is
  dachshot https://example.com   photograph a whole web page, with the Chrome that is installed
  dachshot android               photograph all of the app that is open on a phone or an emulator
  dachshot diff <a> <b>          show what has changed between two web pages, or pictures of them

What comes out
  -o, --output <file>    .png, .jpg or .pdf. Without it: dachshot.png, or changes.png
      --pieces [<n>]     cut between two lines of text, into <n> pieces, or into as many as it
                         takes for Claude to see every pixel
      --a4               a PDF with sheets of paper instead of one long page
      --no-marks         do not mark where something is missing
      --json             say what happened as JSON
      --strict           fail if anything is missing or unclear, if a site shows no page, or if a
                         diff finds a change

Web pages
      --phone            as a phone shows it
      --dark             in dark mode
      --width <n>        size of the window. Without it: 1280 x 800
      --height <n>
      --scale <n>        pixels of the picture for one of the page. Without it: 1, on a phone 3
      --scroller <css>   what to scroll. Without it: the page, or the largest part that scrolls
      --hide <css>       what to leave out, such as a banner
      --cookie <n>=<v>   be signed in. Only the site itself gets it, and there can be several
      --wait <ms>        wait before the first screenshot

Android
      --device <id>      which one, if there are several
      --top              go to the top first, instead of starting with what is on the screen

Anything else that can be scrolled
      --look <command>   prints a screenshot, as a PNG or a JPEG
      --scroll <command> goes on by about half a screen

      --most <n>         take at most <n> screenshots. Without it: 50
      --right            it goes on to the right instead of down
  -h, --help
  -v, --version

In the browser, with nothing to install: ${PAGE}`;

const OPTIONS = {
  output: { type: 'string', short: 'o' },
  pieces: { type: 'string' },
  a4: { type: 'boolean' },
  marks: { type: 'boolean', default: true },
  json: { type: 'boolean' },
  strict: { type: 'boolean' },
  phone: { type: 'boolean' },
  dark: { type: 'boolean' },
  width: { type: 'string' },
  height: { type: 'string' },
  scale: { type: 'string' },
  scroller: { type: 'string' },
  hide: { type: 'string' },
  cookie: { type: 'string', multiple: true },
  wait: { type: 'string' },
  device: { type: 'string' },
  top: { type: 'boolean' },
  look: { type: 'string' },
  scroll: { type: 'string' },
  most: { type: 'string' },
  right: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const;

export type Values = ReturnType<typeof read>['values'];

export function read(args: string[]) {
  // `--pieces` can stand alone.
  const given = args.map((arg, k) => (arg === '--pieces' && !/^\d+$/.test(args[k + 1] ?? '') ? '--pieces=auto' : arg));
  try {
    return parseArgs({ args: given, options: OPTIONS, allowPositionals: true, allowNegative: true });
  } catch (error) {
    throw new Error(`${(error as Error).message.split('. ')[0]}. This shows what there is: dachshot --help`, { cause: error });
  }
}

/** An address, or a page that is on this computer. */
export function addressOf(given: string): string | null {
  if (/^(https?|file):\/\//.test(given)) return given;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(given)) return `http://${given}`;
  if (/\.html?$/i.test(given) && existsSync(given)) return new URL(given, `file://${process.cwd()}/`).href;
  return null;
}

/** How to open a web page. */
export function pageOptions(values: Values): PageOptions {
  const { phone, dark, scroller, hide } = values;
  const cookies = Object.fromEntries((values.cookie ?? []).map(pair));
  const [width, height, scale, wait, most] = (['width', 'height', 'scale', 'wait', 'most'] as const).map((name) => number(values, name));
  return { phone, dark, scroller, hide, cookies, width, height, scale, wait, most };
}

export interface Output {
  folder: string;
  name: string;
  ending: '.png' | '.jpg' | '.pdf';
  isChosen: boolean;
}

/** Where to put what comes out. `usual` is what it is called if nobody says anything else. */
export function outputOf({ output, pieces, a4 }: Values, usual: string): Output {
  const { dir, name, ext } = parse(output ?? `${usual}${a4 ? '.pdf' : '.png'}`);
  const ending = ext.toLowerCase().replace('.jpeg', '.jpg');
  if (ending !== '.png' && ending !== '.jpg' && ending !== '.pdf') throw new Error(`The name of the file has to end with .png, .jpg or .pdf, not ${ext ? `with ${ext}` : 'without any of them'}`);
  if (a4 && ending !== '.pdf') throw new Error('Only a PDF can have sheets of paper');
  if (pieces && ending === '.pdf') throw new Error('A PDF cannot be saved in pieces. With --a4, it gets pages');
  if (dir && !existsSync(dir)) throw new Error(`There is no folder ${dir}`);
  return { folder: dir, name, ending, isChosen: output !== undefined };
}

export async function save(long: Pick<LongImage, 'png' | 'jpeg' | 'pdf' | 'pieces'>, { pieces, a4 }: Values, { folder, name, ending, isChosen }: Output): Promise<string[]> {
  const count = pieces && pieces !== 'auto' ? Number(pieces) : undefined;
  const format = ending === '.jpg' ? 'jpeg' : 'png';
  const parts = ending === '.pdf' ? [await long.pdf(a4 ? 'a4' : 'long')] : pieces ? await long.pieces(count, format) : [await long[format]()];
  const names = (own: string): string[] => parts.map((_, k) => join(folder, `${own}${parts.length > 1 ? `-${String(k + 1).padStart(String(parts.length).length, '0')}` : ''}${ending}`));
  let files = names(name);
  // Nothing is overwritten that nobody has named.
  for (let k = 2; !isChosen && files.some((file) => existsSync(file)); k++) files = names(`${name}-${k}`);
  for (const [k, file] of files.entries()) await writeFile(file, parts[k]);
  return files;
}

export function number(values: Values, name: 'width' | 'height' | 'scale' | 'wait' | 'most'): number | undefined {
  const given = values[name];
  if (given === undefined) return undefined;
  const value = Number(given);
  if (!(value > 0) && !(name === 'wait' && value === 0)) throw new Error(`--${name} needs a number, not ${given}`);
  return value;
}

function pair(cookie: string): [string, string] {
  const at = cookie.indexOf('=');
  if (at < 1) throw new Error('--cookie needs a name and a value: --cookie session=abc');
  return [cookie.slice(0, at), cookie.slice(at + 1)];
}
